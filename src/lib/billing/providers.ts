// Payment providers. BLANC never sees card numbers: checkout is hosted by Razorpay or Paddle.
// Webhooks are verified with a constant-time compare before anything is read.
import { createHmac, timingSafeEqual } from 'node:crypto'
import { planForProviderId } from './plans'

export type Provider = 'razorpay' | 'paddle'
export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled'
export interface BillingEvent {
  provider: Provider
  eventId: string
  workspaceId: string
  subscriptionId: string
  planId?: string
  status?: SubscriptionStatus
  paymentFailed?: boolean
  currentPeriodEnd?: string
  cancelAtPeriodEnd?: boolean
  occurredAt: string
}

const same = (a: string, b: string) => {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}
export const paddleCheckoutProof = (workspaceId: string, secret: string) =>
  createHmac('sha256', secret).update('blanc-paddle-checkout:' + workspaceId).digest('hex')
export const validPaddleProof = (workspaceId: string, proof: string | undefined, secret: string | undefined) =>
  Boolean(secret && proof && same(proof, paddleCheckoutProof(workspaceId, secret)))

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function verifyRazorpay(raw: string, signature: string | null, secret: string | undefined) {
  if (!secret || !signature) return false
  return same(createHmac('sha256', secret).update(raw).digest('hex'), signature)
}

/** Paddle-Signature: "ts=1671552777;h1=<hex>". The signed payload is `${ts}:${raw}`. Old signatures are refused. */
export function verifyPaddle(raw: string, header: string | null, secret: string | undefined, now = Date.now(), toleranceSeconds = 300) {
  if (!secret || !header) return false
  const parts = Object.fromEntries(header.split(';').map(part => part.split('=') as [string, string]))
  const ts = Number(parts.ts)
  if (!parts.ts || !parts.h1 || !Number.isFinite(ts) || Math.abs(now / 1000 - ts) > toleranceSeconds) return false
  return same(createHmac('sha256', secret).update(`${parts.ts}:${raw}`).digest('hex'), parts.h1)
}

const iso = (seconds?: number | null) => typeof seconds === 'number' && seconds > 0 ? new Date(seconds * 1000).toISOString() : undefined

type RazorpaySubscription = { id?: string; plan_id?: string; status?: string; current_end?: number | null; notes?: Record<string, string> }
export function razorpayEvent(body: { event?: string; created_at?: number; payload?: { subscription?: { entity?: RazorpaySubscription } } },
  eventId: string | null): BillingEvent | null {
  const sub = body.payload?.subscription?.entity
  const workspaceId = sub?.notes?.workspace_id
  if (!eventId || !sub?.id || !workspaceId || !uuid.test(workspaceId) || !body.event?.startsWith('subscription.')) return null
  const map: Record<string, SubscriptionStatus | undefined> = {
    'subscription.authenticated': 'trialing', 'subscription.activated': 'active', 'subscription.charged': 'active',
    'subscription.resumed': 'active', 'subscription.pending': 'past_due', 'subscription.halted': 'past_due',
    'subscription.cancelled': 'canceled', 'subscription.completed': 'canceled',
  }
  return { provider: 'razorpay', eventId, workspaceId, subscriptionId: sub.id, planId: planForProviderId('razorpay', sub.plan_id)?.id,
    status: map[body.event], paymentFailed: body.event === 'subscription.pending' || body.event === 'subscription.halted',
    currentPeriodEnd: iso(sub.current_end), occurredAt: iso(body.created_at) || new Date().toISOString() }
}

type PaddleData = { id?: string; status?: string; custom_data?: { workspace_id?: string; checkout_proof?: string } | null; items?: Array<{ price?: { id?: string } }>;
  current_billing_period?: { ends_at?: string } | null; scheduled_change?: { action?: string } | null; subscription_id?: string }
export function paddleEvent(body: { event_id?: string; event_type?: string; occurred_at?: string; data?: PaddleData }): BillingEvent | null {
  const data = body.data
  const workspaceId = data?.custom_data?.workspace_id
  const subscriptionId = body.event_type?.startsWith('transaction.') ? data?.subscription_id : data?.id
  if (!body.event_id || !subscriptionId || !workspaceId || !uuid.test(workspaceId)) return null
  if (body.event_type === 'transaction.payment_failed') {
    return { provider: 'paddle', eventId: body.event_id, workspaceId, subscriptionId, status: 'past_due', paymentFailed: true,
      occurredAt: body.occurred_at || new Date().toISOString() }
  }
  if (!body.event_type?.startsWith('subscription.')) return null
  const map: Record<string, SubscriptionStatus> = { trialing: 'trialing', active: 'active', past_due: 'past_due', paused: 'past_due', canceled: 'canceled' }
  return { provider: 'paddle', eventId: body.event_id, workspaceId, subscriptionId,
    planId: planForProviderId('paddle', data?.items?.[0]?.price?.id)?.id, status: data?.status ? map[data.status] : undefined,
    paymentFailed: data?.status === 'past_due', currentPeriodEnd: data?.current_billing_period?.ends_at || undefined,
    cancelAtPeriodEnd: data?.scheduled_change?.action === 'cancel', occurredAt: body.occurred_at || new Date().toISOString() }
}
