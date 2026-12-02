import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { paddleCheckoutProof } from '@/lib/billing/providers'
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
    provider: z.enum(['razorpay', 'paddle']), currency: z.string().regex(/^[A-Z]{3}$/), interval: z.enum(['month', 'year']).optional() }).strict(),
  z.object({ action: z.enum(['cancel', 'payment']), brandId: z.string().min(1).max(150) }).strict(),
  z.object({ action: z.literal('gstin'), brandId: z.string().min(1).max(150), gstin: z.string().trim().toUpperCase().regex(/^(?:[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])?$/) }).strict(),
])

async function workspaceFor(brandId: string, need: 'read' | 'admin') {
  const access = await checkBrandAccess(brandId, need)
  if (!access.ok) return fail(access.error, access.status)
  const admin = getAdmin()
  if (!admin) return fail('Billing is unavailable.', 503)
  const brand = await admin.from('brands').select('workspace_id').eq('id', brandId).maybeSingle()
  if (!brand.data?.workspace_id) return fail('This brand has no workspace.', 404)
  return { admin, workspaceId: brand.data.workspace_id as string, userId: access.userId }
}

export const GET = withApiTelemetry("api/billing", async function GET(req: Request) {
  if (!billingEnabled()) return reply({ enabled: false })
  const brandId = new URL(req.url).searchParams.get('brandId') || ''
  const found = await workspaceFor(brandId, 'read')
  if (found instanceof Response) return found
  const entitlement = await workspaceEntitlement(found.admin, found.workspaceId)
  if (!entitlement) return fail('Billing could not be checked.', 503)
  const manager = await checkBrandAccess(brandId, 'admin')
  const canManage = manager.ok && Boolean(manager.userId)
  const subscription = canManage ? await found.admin.from('workspace_subscriptions')
    .select('gstin,provider,status,subscription_id,cancel_at_period_end').eq('workspace_id', found.workspaceId).maybeSingle() : null
  if (subscription?.error) return fail('Billing could not be checked.', 503)
  const row = subscription?.data
  return reply({ enabled: true, access: entitlement.access, reason: entitlement.reason, endsAt: entitlement.endsAt,
    plan: { id: entitlement.plan.id, name: entitlement.plan.name }, canManage,
    status: row?.subscription_id ? row.status : entitlement.access === 'full' ? 'trialing' : entitlement.access,
    gstin: row?.gstin, subscription: row?.subscription_id ? { provider: row.provider, cancelPending: row.cancel_at_period_end } : null,
    plans: canManage ? planConfig().plans.map(plan => ({ id: plan.id, name: plan.name, limits: plan.limits, price: priceLabel(plan),
      choices: plan.prices.flatMap(entry => (['razorpay', 'paddle'] as const).filter(provider =>
        provider === 'razorpay' ? entry.razorpayPlanId : entry.paddlePriceId)
        .map(provider => ({ currency: entry.currency, interval: entry.interval, amount: entry.amount, provider }))) })) : [],
  })
})

async function razorpay(path: string, body?: Record<string, unknown>, method = body ? 'POST' : 'GET') {
  const id = process.env.RAZORPAY_KEY_ID
  const secret = process.env.RAZORPAY_KEY_SECRET
  if (!id || !secret) throw new Error('Razorpay is not configured.')
  const res = await fetch('https://api.razorpay.com/v1/' + path, { method, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
    headers: { Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64'), 'Content-Type': 'application/json' } })
  if (!res.ok) throw new Error('Razorpay refused the request.')
  return res.json() as Promise<{ id?: string; short_url?: string; current_end?: number }>
}

async function paddle(path: string, body?: Record<string, unknown>, method = body ? 'POST' : 'GET') {
  const key = process.env.PADDLE_API_KEY
  if (!key) throw new Error('Paddle is not configured.')
  const base = process.env.PADDLE_ENV === 'production' ? 'https://api.paddle.com/' : 'https://sandbox-api.paddle.com/'
  const res = await fetch(base + path, { method, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' } })
  if (!res.ok) throw new Error('Paddle refused the request.')
  return res.json()
}

export const POST = withApiTelemetry("api/billing", async function POST(req: Request) {
  if (!billingEnabled()) return fail('Billing is turned off.', 404)
  const parsed = input.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail('Check the billing request.', 400)
  const found = await workspaceFor(parsed.data.brandId, 'admin')
  if (found instanceof Response) return found
  if (!found.userId) return fail('Sign in as a workspace admin.', 403)
  const { admin, workspaceId } = found
  try {
    if (parsed.data.action === 'gstin') {
      const saved = await admin.from('workspace_subscriptions').upsert([{
        workspace_id: workspaceId, gstin: parsed.data.gstin || null,
      }], { onConflict: 'workspace_id', defaultToNull: false })
      return saved.error ? fail('The GSTIN could not be saved.', 503) : reply({ gstin: parsed.data.gstin || null })
    }
    const subscription = await admin.from('workspace_subscriptions').select('*').eq('workspace_id', workspaceId).maybeSingle()
    if (subscription.error) return fail('Billing could not be checked.', 503)
    const row = subscription.data as SubscriptionRow | null
    const active = row?.subscription_id && row.status !== 'canceled'
    if (parsed.data.action === 'payment') {
      if (!active) return fail('Choose a plan to set up your payment method.')
      const path = `subscriptions/${encodeURIComponent(row.subscription_id)}`
      const url = row.provider === 'paddle' ? (await paddle(path)).data?.management_urls?.update_payment_method : (await razorpay(path)).short_url
      return typeof url === 'string' && url.startsWith('https://') ? reply({ url }) : fail('Payment management is unavailable. Contact support.', 502)
    }
    if (parsed.data.action === 'checkout') {
      const { planId, provider, currency, interval } = parsed.data
      const price = findPlan(planId)?.prices.find(entry => entry.currency === currency && (!interval || entry.interval === interval) &&
        (provider === 'razorpay' ? entry.razorpayPlanId : entry.paddlePriceId))
      const providerId = provider === 'razorpay' ? price?.razorpayPlanId : price?.paddlePriceId
      if (!price || !providerId) return fail('This plan has no price set for that currency yet.')
      if (active) {
        if (row.provider !== provider) return fail('Cancel your current subscription before changing payment providers.')
        if (row.status === 'past_due' || row.cancel_at_period_end) return fail('Resolve your current subscription before changing plans.')
        const path = `subscriptions/${encodeURIComponent(row.subscription_id)}`
        if (provider === 'razorpay') await razorpay(path, { plan_id: providerId, schedule_change_at: 'cycle_end' }, 'PATCH')
        else await paddle(path, { items: [{ price_id: providerId, quantity: 1 }], proration_billing_mode: 'prorated_next_billing_period' }, 'PATCH')
        return reply({ changed: true, message: 'Your provider accepted the plan change. Billing will update when it is confirmed.' })
      }
      if (provider === 'razorpay') {
        // Hosted Razorpay page: card or UPI AutoPay mandate. BLANC never sees payment details.
        const sub = await razorpay('subscriptions', { plan_id: providerId, total_count: price.interval === 'year' ? 10 : 120,
          customer_notify: 1, notes: { workspace_id: workspaceId, ...(subscription.data?.gstin ? { gstin: subscription.data.gstin } : {}) } })
        return sub.short_url ? reply({ provider, url: sub.short_url }) : fail('Razorpay did not return a checkout link.', 502)
      }
      // Paddle.js overlay checkout in the browser, with the workspace in custom data for the webhook.
      if (!process.env.PADDLE_CLIENT_TOKEN || !process.env.PADDLE_API_KEY) return fail('Paddle is not configured.', 503)
      return reply({ provider, clientToken: process.env.PADDLE_CLIENT_TOKEN, environment: process.env.PADDLE_ENV === 'production' ? 'production' : 'sandbox',
        items: [{ priceId: providerId, quantity: 1 }], customData: { workspace_id: workspaceId, checkout_proof: paddleCheckoutProof(workspaceId, process.env.PADDLE_API_KEY) } })
    }
    if (!active) return fail('There is no active plan to cancel.')
    // Cancel at the end of the paid period. Access continues until then; the webhook records the change.
    if (row.cancel_at_period_end) return reply({ canceled: true, endsAt: row.current_period_end })
    const path = `subscriptions/${encodeURIComponent(row.subscription_id)}/cancel`
    const date = row.provider === 'razorpay'
      ? (await razorpay(path, { cancel_at_cycle_end: 1 })).current_end
      : (await paddle(path, { effective_from: 'next_billing_period' })).data?.scheduled_change?.effective_at
    const endsAt = (typeof date === 'number' ? new Date(date * 1000).toISOString() : date) || row.current_period_end
    await admin.from('workspace_subscriptions').update({ cancel_at_period_end: true, current_period_end: endsAt })
      .eq('workspace_id', workspaceId).eq('subscription_id', row.subscription_id).eq('last_event_at', row.last_event_at)
    return reply({ canceled: true, endsAt })
  } catch {
    return fail('The billing provider could not complete the request. Try again or contact support.', 502)
  }
})
