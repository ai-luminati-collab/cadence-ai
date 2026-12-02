import { z } from 'zod'
import { getAdmin } from '@/lib/server/admin'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { billingEnabled, findPlan, planConfig, priceLabel } from '@/lib/billing/plans'
import { workspaceEntitlement, type SubscriptionRow } from '@/lib/billing/entitlements'

export const runtime = 'nodejs'
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
const fail = (error: string, status = 409) => reply({ error }, status)
const input = z.discriminatedUnion('action', [
  z.object({ action: z.literal('checkout'), brandId: z.string().min(1).max(150), planId: z.string().min(1).max(40),
    provider: z.enum(['razorpay', 'paddle']), currency: z.string().regex(/^[A-Z]{3}$/) }).strict(),
  z.object({ action: z.literal('cancel'), brandId: z.string().min(1).max(150) }).strict(),
])

async function workspaceFor(brandId: string, need: 'read' | 'admin') {
  const access = await checkBrandAccess(brandId, need)
  if (!access.ok) return fail(access.error, access.status)
  const admin = getAdmin()
  if (!admin) return fail('Billing is unavailable.', 503)
  const brand = await admin.from('brands').select('workspace_id').eq('id', brandId).maybeSingle()
  if (!brand.data?.workspace_id) return fail('This brand has no workspace.', 404)
  return { admin, workspaceId: brand.data.workspace_id as string }
}

export async function GET(req: Request) {
  if (!billingEnabled()) return reply({ enabled: false })
  const brandId = new URL(req.url).searchParams.get('brandId') || ''
  const found = await workspaceFor(brandId, 'read')
  if (found instanceof Response) return found
  const entitlement = await workspaceEntitlement(found.admin, found.workspaceId)
  if (!entitlement) return fail('Billing could not be checked.', 503)
  return reply({ enabled: true, ...entitlement, plans: planConfig().plans.map(plan => ({ id: plan.id, name: plan.name, limits: plan.limits, price: priceLabel(plan) })) })
}

async function razorpay(path: string, body: Record<string, unknown>) {
  const id = process.env.RAZORPAY_KEY_ID
  const secret = process.env.RAZORPAY_KEY_SECRET
  if (!id || !secret) throw new Error('Razorpay is not configured.')
  const res = await fetch('https://api.razorpay.com/v1/' + path, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
    headers: { Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64'), 'Content-Type': 'application/json' } })
  if (!res.ok) throw new Error('Razorpay refused the request.')
  return res.json() as Promise<{ id?: string; short_url?: string }>
}

async function paddle(path: string, body: Record<string, unknown>) {
  const key = process.env.PADDLE_API_KEY
  if (!key) throw new Error('Paddle is not configured.')
  const base = process.env.PADDLE_ENV === 'production' ? 'https://api.paddle.com/' : 'https://sandbox-api.paddle.com/'
  const res = await fetch(base + path, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' } })
  if (!res.ok) throw new Error('Paddle refused the request.')
  return res.json()
}

export async function POST(req: Request) {
  if (!billingEnabled()) return fail('Billing is turned off.', 404)
  const parsed = input.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail('Check the billing request.', 400)
  const found = await workspaceFor(parsed.data.brandId, 'admin')
  if (found instanceof Response) return found
  const { admin, workspaceId } = found
  try {
    if (parsed.data.action === 'checkout') {
      const { planId, provider, currency } = parsed.data
      const price = findPlan(planId)?.prices.find(entry => entry.currency === currency)
      const providerId = provider === 'razorpay' ? price?.razorpayPlanId : price?.paddlePriceId
      if (!price || !providerId) return fail('This plan has no price set for that currency yet.')
      if (provider === 'razorpay') {
        // Hosted Razorpay page: card or UPI AutoPay mandate. BLANC never sees payment details.
        const sub = await razorpay('subscriptions', { plan_id: providerId, total_count: price.interval === 'year' ? 10 : 120,
          customer_notify: 1, notes: { workspace_id: workspaceId } })
        return sub.short_url ? reply({ provider, url: sub.short_url }) : fail('Razorpay did not return a checkout link.', 502)
      }
      // Paddle.js overlay checkout in the browser, with the workspace in custom data for the webhook.
      if (!process.env.PADDLE_CLIENT_TOKEN) return fail('Paddle is not configured.', 503)
      return reply({ provider, clientToken: process.env.PADDLE_CLIENT_TOKEN, environment: process.env.PADDLE_ENV === 'production' ? 'production' : 'sandbox',
        items: [{ priceId: providerId, quantity: 1 }], customData: { workspace_id: workspaceId } })
    }
    const row = (await admin.from('workspace_subscriptions').select('*').eq('workspace_id', workspaceId).maybeSingle()).data as SubscriptionRow | null
    if (!row || row.status === 'canceled') return fail('There is no active plan to cancel.')
    // Cancel at the end of the paid period. Access continues until then; the webhook records the change.
    if (row.provider === 'razorpay') await razorpay(`subscriptions/${encodeURIComponent(row.subscription_id)}/cancel`, { cancel_at_cycle_end: 1 })
    else await paddle(`subscriptions/${encodeURIComponent(row.subscription_id)}/cancel`, { effective_from: 'next_billing_period' })
    return reply({ canceled: true, endsAt: row.current_period_end })
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'Billing failed.', 502)
  }
}
