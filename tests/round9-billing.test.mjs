import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'

const { planConfig, planForProviderId, priceLabel } = await import('../src/lib/billing/plans.ts')
const { verifyRazorpay, verifyPaddle, razorpayEvent, paddleEvent } = await import('../src/lib/billing/providers.ts')
const { entitlementFor, nextSubscription, aiBudgetLevel, withinLimit, applyBillingEvent, brandMayRun, GRACE_DAYS } = await import('../src/lib/billing/entitlements.ts')
const { handleBillingWebhook } = await import('../src/lib/billing/webhook.ts')

const ws = '6f1c2a5e-1b2c-4d3e-8f90-123456789abc'
const day = 86_400_000
const now = Date.parse('2026-12-03T10:00:00Z')
const plans = JSON.stringify({ trialDays: 14, plans: [
  { id: 'starter', name: 'Starter', limits: { brands: 1, channels: 3, monthlyAiBudgetEur: 10, reelsPerMonth: 8, inboxAutoSend: false, boosts: false, seats: 1 },
    prices: [{ currency: 'INR', amount: 1, interval: 'month', razorpayPlanId: 'plan_rz_starter' }, { currency: 'USD', amount: 1, interval: 'month', paddlePriceId: 'pri_starter' }] },
  { id: 'growth', name: 'Growth', limits: { brands: 2, channels: 6, monthlyAiBudgetEur: 25, reelsPerMonth: 30, inboxAutoSend: true, boosts: true, seats: 3 }, prices: [] },
] })

test('plans: placeholder config never invents prices, and unknown provider ids map to no plan', () => {
  const placeholder = planConfig('')
  assert.ok(placeholder.plans.every(plan => plan.prices.length === 0 && priceLabel(plan) === 'Pricing to be set'))
  const cfg = planConfig(plans)
  assert.equal(planForProviderId('razorpay', 'plan_rz_starter', cfg)?.id, 'starter')
  assert.equal(planForProviderId('paddle', 'pri_unknown', cfg), undefined)
  assert.throws(() => planConfig('{"trialDays": 14, "plans": []}'), /valid plan/)
})

test('Razorpay and Paddle webhooks: forged or stale signatures are refused', () => {
  const raw = JSON.stringify({ hello: 'world' })
  const rz = createHmac('sha256', 'rzsecret').update(raw).digest('hex')
  assert.equal(verifyRazorpay(raw, rz, 'rzsecret'), true)
  assert.equal(verifyRazorpay(raw, rz.replace(/.$/, c => c === 'a' ? 'b' : 'a'), 'rzsecret'), false)
  assert.equal(verifyRazorpay(raw, rz, undefined), false)
  const ts = Math.floor(now / 1000)
  const h1 = createHmac('sha256', 'pdsecret').update(`${ts}:${raw}`).digest('hex')
  assert.equal(verifyPaddle(raw, `ts=${ts};h1=${h1}`, 'pdsecret', now), true)
  assert.equal(verifyPaddle(raw + ' ', `ts=${ts};h1=${h1}`, 'pdsecret', now), false)
  assert.equal(verifyPaddle(raw, `ts=${ts};h1=${h1}`, 'pdsecret', now + 10 * 60_000), false, 'replayed after 10 minutes')
})

test('provider events map to one normalized shape and need a valid workspace id', () => {
  process.env.BLANC_PLANS_JSON = plans
  const rz = razorpayEvent({ event: 'subscription.charged', created_at: now / 1000, payload: { subscription: { entity: {
    id: 'sub_1', plan_id: 'plan_rz_starter', status: 'active', current_end: now / 1000 + 30 * 86400, notes: { workspace_id: ws } } } } }, 'evt_1')
  assert.equal(rz.planId, 'starter'); assert.equal(rz.status, 'active'); assert.equal(rz.workspaceId, ws)
  assert.equal(razorpayEvent({ event: 'subscription.charged', payload: { subscription: { entity: { id: 'sub_1', notes: { workspace_id: 'nope' } } } } }, 'evt_2'), null)
  const failed = paddleEvent({ event_id: 'evt_p1', event_type: 'transaction.payment_failed', occurred_at: new Date(now).toISOString(),
    data: { subscription_id: 'sub_p', custom_data: { workspace_id: ws } } })
  assert.equal(failed.paymentFailed, true); assert.equal(failed.status, 'past_due')
  const cancel = paddleEvent({ event_id: 'evt_p2', event_type: 'subscription.updated', occurred_at: new Date(now).toISOString(),
    data: { id: 'sub_p', status: 'active', custom_data: { workspace_id: ws }, items: [{ price: { id: 'pri_starter' } }],
      current_billing_period: { ends_at: new Date(now + 20 * day).toISOString() }, scheduled_change: { action: 'cancel' } } })
  assert.equal(cancel.cancelAtPeriodEnd, true); assert.equal(cancel.planId, 'starter')
  delete process.env.BLANC_PLANS_JSON
})

test('failed payment: 7-day grace, then read-only; nothing is deleted and a later payment restores access', () => {
  const cfg = planConfig(plans)
  const base = { provider: 'razorpay', workspaceId: ws, subscriptionId: 'sub_1' }
  let row = nextSubscription(null, { ...base, eventId: 'e1', planId: 'starter', status: 'active', currentPeriodEnd: new Date(now + 30 * day).toISOString(), occurredAt: new Date(now).toISOString() }, now)
  assert.equal(entitlementFor(row, '2026-11-01T00:00:00Z', now, cfg).access, 'full')
  row = nextSubscription(row, { ...base, eventId: 'e2', paymentFailed: true, status: 'past_due', occurredAt: new Date(now + day).toISOString() }, now + day)
  assert.equal(row.grace_until, new Date(now + day + GRACE_DAYS * day).toISOString())
  assert.equal(entitlementFor(row, '2026-11-01T00:00:00Z', now + 3 * day, cfg).access, 'grace')
  // A second failure inside the same episode does not extend the grace period.
  const again = nextSubscription(row, { ...base, eventId: 'e3', paymentFailed: true, occurredAt: new Date(now + 4 * day).toISOString() }, now + 4 * day)
  assert.equal(again.grace_until, row.grace_until)
  const late = entitlementFor(again, '2026-11-01T00:00:00Z', now + 9 * day, cfg)
  assert.equal(late.access, 'read_only'); assert.match(late.reason, /data is safe/)
  const paid = nextSubscription(again, { ...base, eventId: 'e4', status: 'active', occurredAt: new Date(now + 10 * day).toISOString() }, now + 10 * day)
  assert.equal(paid.grace_until, null)
  assert.equal(entitlementFor(paid, '2026-11-01T00:00:00Z', now + 10 * day, cfg).access, 'full')
  // Out-of-order delivery never overwrites newer state.
  assert.equal(nextSubscription(paid, { ...base, eventId: 'e0', paymentFailed: true, occurredAt: new Date(now).toISOString() }, now + 11 * day), null)
})

test('trial and cancellation keep access until the shown end date', () => {
  const cfg = planConfig(plans)
  assert.equal(entitlementFor(null, new Date(now - 3 * day).toISOString(), now, cfg).access, 'full')
  assert.equal(entitlementFor(null, new Date(now - 15 * day).toISOString(), now, cfg).access, 'read_only')
  const row = { workspace_id: ws, provider: 'paddle', subscription_id: 'sub_p', plan_id: 'starter', status: 'active',
    current_period_end: new Date(now + 5 * day).toISOString(), cancel_at_period_end: true, grace_until: null, last_event_at: new Date(now).toISOString() }
  const before = entitlementFor(row, '2026-11-01T00:00:00Z', now, cfg)
  assert.equal(before.access, 'full'); assert.match(before.reason, /ends on/)
  assert.equal(entitlementFor(row, '2026-11-01T00:00:00Z', now + 6 * day, cfg).access, 'read_only')
})

test('limits and AI budget: 80% warns, 100% stops automatic work', () => {
  const { limits } = planConfig(plans).plans[0]
  assert.equal(aiBudgetLevel(7.9, limits), 'ok'); assert.equal(aiBudgetLevel(8, limits), 'warn'); assert.equal(aiBudgetLevel(10, limits), 'stop')
  assert.equal(withinLimit(limits, 'brands', 0), true); assert.equal(withinLimit(limits, 'brands', 1), false)
})

function fakeAdmin(state) {
  return { from(table) {
    const api = { _filters: {},
      insert: async row => {
        if (table !== 'billing_events') return { error: null }
        const key = row.provider + ':' + row.event_id
        if (state.events.has(key)) return { error: { code: '23505' } }
        state.events.add(key); return { error: null }
      },
      select() { return api }, eq(col, val) { api._filters[col] = val; return api },
      maybeSingle: async () => {
        if (table === 'workspace_subscriptions') return { data: state.sub || null }
        if (table === 'brands') return { data: { workspace_id: ws } }
        if (table === 'workspaces') return { data: { created_at: state.createdAt } }
        return { data: null }
      },
      upsert: async row => { state.upserts++; state.sub = row; return { error: null } },
    }
    return api
  } }
}

test('duplicate webhook deliveries are applied once', async () => {
  const state = { events: new Set(), sub: null, upserts: 0, createdAt: new Date(now - 30 * day).toISOString() }
  const admin = fakeAdmin(state)
  const event = { provider: 'razorpay', eventId: 'evt_dup', workspaceId: ws, subscriptionId: 'sub_1', status: 'active', occurredAt: new Date(now).toISOString() }
  assert.equal(await applyBillingEvent(admin, event, now), 'applied')
  assert.equal(await applyBillingEvent(admin, event, now), 'duplicate')
  assert.equal(state.upserts, 1)
})

test('the billing gate: off means allowed; read-only blocks publishing and automation', async () => {
  const state = { events: new Set(), sub: null, upserts: 0, createdAt: new Date(now - 30 * day).toISOString() }
  delete process.env.BLANC_BILLING_ENABLED
  assert.deepEqual(await brandMayRun(fakeAdmin(state), 'brand', now), { ok: true })
  process.env.BLANC_BILLING_ENABLED = 'true'
  const blocked = await brandMayRun(fakeAdmin(state), 'brand', now)
  assert.equal(blocked.ok, false); assert.match(blocked.reason, /trial has ended/)
  state.sub = { workspace_id: ws, provider: 'razorpay', subscription_id: 's', plan_id: 'starter', status: 'active', current_period_end: new Date(now + 9 * day).toISOString(),
    cancel_at_period_end: false, grace_until: null, last_event_at: new Date(now).toISOString() }
  assert.deepEqual(await brandMayRun(fakeAdmin(state), 'brand', now), { ok: true })
  delete process.env.BLANC_BILLING_ENABLED
})

test('webhook endpoint: off returns 404, forged returns 401, unrelated events are acknowledged', async () => {
  const req = (body, headers = {}) => new Request('https://app.test/api/webhooks/razorpay', { method: 'POST', body, headers })
  delete process.env.BLANC_BILLING_ENABLED
  assert.equal((await handleBillingWebhook('razorpay', req('{}'), null)).status, 404)
  process.env.BLANC_BILLING_ENABLED = 'true'
  process.env.RAZORPAY_WEBHOOK_SECRET = 'rzsecret'
  assert.equal((await handleBillingWebhook('razorpay', req('{}', { 'x-razorpay-signature': 'forged' }), null)).status, 401)
  const raw = JSON.stringify({ event: 'payment.captured' })
  const sig = createHmac('sha256', 'rzsecret').update(raw).digest('hex')
  assert.equal((await handleBillingWebhook('razorpay', req(raw, { 'x-razorpay-signature': sig, 'x-razorpay-event-id': 'e9' }), null)).status, 200)
  delete process.env.BLANC_BILLING_ENABLED; delete process.env.RAZORPAY_WEBHOOK_SECRET
})
