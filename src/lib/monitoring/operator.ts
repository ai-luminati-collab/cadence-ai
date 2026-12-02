import type { SupabaseClient } from '@supabase/supabase-js'
import { requireUser } from '@/lib/auth/session'
import { workspaceUsage, monthStart } from '@/lib/billing/limits'
import { workspaceEntitlement } from '@/lib/billing/entitlements'
import { billingEnabled } from '@/lib/billing/plans'

export const operatorRole = (user: { app_metadata?: Record<string, unknown> } | null) =>
  user?.app_metadata?.blanc_role === 'operator'

export async function operatorAccess(auth = requireUser) {
  try { return operatorRole((await auth()).user) } catch { return false }
}

export async function pauseAutomation(db: SupabaseClient, brandId: string, now = new Date()) {
  const result = await db.from('brands').update({ automation_paused_at: now.toISOString() })
    .eq('id', brandId).is('archived_at', null).is('automation_paused_at', null).select('id').maybeSingle()
  if (result.error) throw new Error('Automation could not be paused.')
  if (result.data) return true
  const existing = await db.from('brands').select('automation_paused_at').eq('id', brandId).is('archived_at', null).maybeSingle()
  return Boolean(existing.data?.automation_paused_at)
}

export async function operatorBrands(db: SupabaseClient, offset = 0) {
  const rows = await db.from('brands').select('id,name,workspace_id,created_at,automation_paused_at')
    .is('archived_at', null).order('id').range(offset, offset + 24)
  if (rows.error) throw new Error('Brands could not be read.')
  const workspaces = new Map<string, ReturnType<typeof operatorUsage>>()
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString()
  return Promise.all((rows.data ?? []).map(async row => {
    let usage = workspaces.get(row.workspace_id)
    if (!usage) {
      usage = operatorUsage(db, row.workspace_id)
      workspaces.set(row.workspace_id, usage)
    }
    const [billing, document, failures, run, integrations] = await Promise.all([
      usage,
      db.from('brand_documents').select('updated_at').eq('brand_id', row.id).maybeSingle(),
      db.from('monitor_events').select('id', { count: 'exact', head: true }).eq('brand_id', row.id).gte('created_at', since)
        .in('kind', ['worker_error', 'api_error']),
      db.from('publish_ledger').select('finished_at,status').eq('brand_id', row.id).order('finished_at', { ascending: false, nullsFirst: false }).limit(1).maybeSingle(),
      db.from('integration_health').select('channel,status,checked_at,expires_at').eq('brand_id', row.id),
    ])
    const published = await db.from('publish_ledger').select('id', { count: 'exact', head: true }).eq('brand_id', row.id)
      .in('status', ['failed', 'unknown']).gte('finished_at', since)
    return {
      id: row.id, name: row.name, paused: Boolean(row.automation_paused_at), billing,
      lastActivity: [row.created_at, document.data?.updated_at, run.data?.finished_at].filter(Boolean).sort().at(-1),
      errors: failures.error || published.error ? null : (failures.count ?? 0) + (published.count ?? 0),
      integrations: integrations.error ? null : integrations.data,
    }
  }))
}

async function operatorUsage(db: SupabaseClient, workspaceId: string) {
  if (!billingEnabled()) return { access: 'disabled' }
  const ent = await workspaceEntitlement(db, workspaceId)
  if (!ent) return { access: 'unknown' }
  const [brands, channels, reels, seats, ai] = await Promise.all([
    workspaceUsage(db, workspaceId, 'brands').catch(() => null),
    workspaceUsage(db, workspaceId, 'channels').catch(() => null),
    workspaceUsage(db, workspaceId, 'reelsPerMonth').catch(() => null),
    workspaceUsage(db, workspaceId, 'seats').catch(() => null),
    db.from('workspace_ai_usage').select('spent_eur').eq('workspace_id', workspaceId).eq('month', monthStart()).maybeSingle(),
  ])
  return { access: ent.access, plan: ent.plan.name, limits: ent.plan.limits, usage: { brands, channels, reelsPerMonth: reels, seats,
    monthlyAiBudgetEur: ai.error ? null : Number(ai.data?.spent_eur ?? 0) } }
}
