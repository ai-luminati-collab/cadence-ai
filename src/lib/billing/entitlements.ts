// Billing state and what it allows. Non-payment never deletes data: it ends in read-only mode,
// where nothing publishes or runs automatically but the owner can still read and export everything.
import type { SupabaseClient } from '@supabase/supabase-js'
import { billingEnabled, findPlan, planConfig, trialPlan, type Plan, type PlanLimits } from './plans'
import type { BillingEvent, Provider, SubscriptionStatus } from './providers'

export const GRACE_DAYS = 7
const day = 86_400_000

export interface SubscriptionRow {
  workspace_id: string
  provider: Provider
  subscription_id: string
  plan_id: string | null
  status: SubscriptionStatus
  current_period_end: string | null
  cancel_at_period_end: boolean
  grace_until: string | null
  last_event_at: string
}
export type Access = 'full' | 'grace' | 'read_only'
export interface Entitlement { access: Access; plan: Plan; reason: string; endsAt?: string }

const time = (value?: string | null) => value ? Date.parse(value) : NaN

export function entitlementFor(row: SubscriptionRow | null, workspaceCreatedAt: string, now = Date.now(), cfg = planConfig()): Entitlement {
  if (!row) {
    const trialEnd = time(workspaceCreatedAt) + cfg.trialDays * day
    const endsAt = new Date(trialEnd).toISOString()
    return now < trialEnd
      ? { access: 'full', plan: trialPlan(cfg), reason: `Free trial until ${endsAt.slice(0, 10)}.`, endsAt }
      : { access: 'read_only', plan: trialPlan(cfg), reason: 'Your free trial has ended. Choose a plan to keep publishing.', endsAt }
  }
  const plan = findPlan(row.plan_id, cfg) || cfg.plans[0]
  const end = time(row.current_period_end)
  if (row.status === 'past_due') {
    const grace = time(row.grace_until)
    return now < grace
      ? { access: 'grace', plan, reason: `Your last payment failed. Update your payment method by ${row.grace_until!.slice(0, 10)} to avoid read-only mode.`, endsAt: row.grace_until! }
      : { access: 'read_only', plan, reason: 'Payment is overdue, so BLANC is read-only. Nothing publishes until billing is fixed. Your data is safe and can be exported.' }
  }
  if (row.status === 'canceled' || row.cancel_at_period_end) {
    return Number.isFinite(end) && now < end
      ? { access: 'full', plan, reason: `Your plan ends on ${row.current_period_end!.slice(0, 10)}.`, endsAt: row.current_period_end! }
      : { access: 'read_only', plan, reason: 'Your plan has ended, so BLANC is read-only. Your data is safe and can be exported.' }
  }
  return { access: 'full', plan, reason: row.status === 'trialing' ? 'Trial on your chosen plan.' : 'Active.' , endsAt: row.current_period_end || undefined }
}

/** Applies one provider event to the stored row. Older events never overwrite newer state. */
export function nextSubscription(row: SubscriptionRow | null, event: BillingEvent, now = Date.now()): SubscriptionRow | null {
  if (row?.subscription_id && time(event.occurredAt) < time(row.last_event_at)) return null
  const existing = row?.subscription_id === event.subscriptionId && row.provider === event.provider
  if (!existing && (!event.planId || !event.status || (row?.subscription_id && row.status !== 'canceled'))) return null
  const base: SubscriptionRow = existing ? row : {
    workspace_id: event.workspaceId, provider: event.provider, subscription_id: event.subscriptionId, plan_id: null,
    status: 'trialing', current_period_end: null, cancel_at_period_end: false, grace_until: null, last_event_at: event.occurredAt,
  }
  const status = event.paymentFailed ? 'past_due' : event.status || base.status
  const stillInGrace = base.status === 'past_due' && base.grace_until
  return {
    ...base,
    plan_id: event.planId || base.plan_id,
    status,
    current_period_end: event.currentPeriodEnd || base.current_period_end,
    cancel_at_period_end: event.cancelAtPeriodEnd ?? (status === 'active' ? false : base.cancel_at_period_end),
    grace_until: status === 'past_due' ? (stillInGrace ? base.grace_until : new Date(now + GRACE_DAYS * day).toISOString()) : null,
    last_event_at: event.occurredAt,
  }
}

export function withinLimit(limits: PlanLimits, key: 'brands' | 'channels' | 'reelsPerMonth' | 'seats', used: number) {
  return used < limits[key]
}

/** 80% warns; 100% stops automatic work only. Owner-started work shows a message instead of failing silently. */
export function aiBudgetLevel(spentEur: number, limits: PlanLimits): 'ok' | 'warn' | 'stop' {
  if (limits.monthlyAiBudgetEur <= 0) return 'stop'
  const share = spentEur / limits.monthlyAiBudgetEur
  return share >= 1 ? 'stop' : share >= 0.8 ? 'warn' : 'ok'
}

export async function workspaceEntitlement(admin: SupabaseClient, workspaceId: string, now = Date.now()): Promise<Entitlement | null> {
  const [workspace, subscription] = await Promise.all([
    admin.from('workspaces').select('created_at').eq('id', workspaceId).maybeSingle(),
    admin.from('workspace_subscriptions').select('*').eq('workspace_id', workspaceId).maybeSingle(),
  ])
  if (!workspace.data || workspace.error || subscription.error) return null
  const row = subscription.data as SubscriptionRow | null
  return entitlementFor(row?.subscription_id ? row : null, workspace.data.created_at as string, now)
}

/** The single gate for publishing and automatic jobs. Always allows when billing is switched off. */
export async function brandMayRun(admin: SupabaseClient, brandId: string, now = Date.now()): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!billingEnabled()) return { ok: true }
  const brand = await admin.from('brands').select('workspace_id').eq('id', brandId).maybeSingle()
  if (!brand.data?.workspace_id) return { ok: false, reason: 'This brand has no workspace.' }
  const entitlement = await workspaceEntitlement(admin, brand.data.workspace_id as string, now)
  if (!entitlement) return { ok: false, reason: 'Billing could not be checked.' }
  return entitlement.access === 'read_only' ? { ok: false, reason: entitlement.reason } : { ok: true }
}

export async function applyBillingEvent(admin: SupabaseClient, event: BillingEvent, now = Date.now()) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await admin.from('workspace_subscriptions').select('*').eq('workspace_id', event.workspaceId).maybeSingle()
    if (current.error) break
    const row = current.data as SubscriptionRow | null
    const outcome = await admin.rpc('commit_billing_event', {
      p_provider: event.provider, p_event: event.eventId, p_workspace: event.workspaceId,
      p_previous: row?.subscription_id ? row.last_event_at : null, p_next: nextSubscription(row, event, now),
    })
    if (outcome.error) break
    if (outcome.data === 'applied' || outcome.data === 'duplicate' || outcome.data === 'stale') return outcome.data
  }
  throw new Error('Billing state could not be saved.')
}
