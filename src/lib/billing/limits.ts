import type { SupabaseClient } from '@supabase/supabase-js'
import { billingEnabled, type PlanLimits } from './plans'
import { withinLimit, workspaceEntitlement } from './entitlements'

type Limit = 'brands' | 'channels' | 'reelsPerMonth' | 'seats' | 'inboxAutoSend' | 'boosts'
const descriptions: Record<Limit, string> = {
  brands: 'brand', channels: 'connected channel', reelsPerMonth: 'monthly reel', seats: 'team seat',
  inboxAutoSend: 'Inbox auto-send', boosts: 'Boosts',
}
export const billingLink = '/studio?tab=billing'
export const monthStart = (now = new Date()) => now.toISOString().slice(0, 7) + '-01'
const count = (table: string, db: SupabaseClient) => db.from(table).select('*', { count: 'exact', head: true })

export function planLimitMessage(limits: PlanLimits, key: Limit, used = 0) {
  const allowed = key === 'inboxAutoSend' || key === 'boosts' ? limits[key] : withinLimit(limits, key, used)
  if (allowed) return null
  return (key === 'inboxAutoSend' || key === 'boosts'
    ? `${descriptions[key]} is unavailable on your plan.`
    : `Your plan’s ${descriptions[key]} limit (${limits[key]}) has been reached.`) + ' Upgrade in Studio Billing: ' + billingLink
}

export async function workspaceUsage(db: SupabaseClient, workspaceId: string, key: Exclude<Limit, 'inboxAutoSend' | 'boosts'>, existingChannel?: { brandId: string; channels: string[] }) {
  if (key === 'seats') {
    const [members, invites] = await Promise.all([
      db.from('workspace_members').select('email').eq('workspace_id', workspaceId),
      db.from('workspace_invites').select('email').eq('workspace_id', workspaceId).is('accepted_at', null),
    ])
    if (members.error || invites.error) throw new Error('Team seats could not be counted.')
    const emails = new Set(members.data?.map(row => row.email?.toLowerCase()).filter(Boolean))
    return (members.data?.length ?? 0) + (invites.data?.filter(row => !emails.has(row.email.toLowerCase())).length ?? 0)
  }
  const brands = await db.from('brands').select('id', { count: 'exact' }).eq('workspace_id', workspaceId).is('archived_at', null)
  if (brands.error) throw new Error('Workspace brands could not be counted.')
  if (key === 'brands') return brands.count ?? 0
  const ids = (brands.data ?? []).map(row => row.id)
  if (!ids.length) return 0
  if (key === 'reelsPerMonth') {
    const result = await count('reel_jobs', db).in('brand_id', ids).gte('created_at', monthStart())
    if (result.error) throw new Error('Reel renders could not be counted.')
    return result.count ?? 0
  }
  const [channels, meta, whatsapp] = await Promise.all([
    db.from('channel_connections').select('brand_id,channel').in('brand_id', ids).not('vault', 'is', null),
    db.from('brand_connections').select('brand_id,provider,account').in('brand_id', ids),
    db.from('inbox_whatsapp_accounts').select('brand_id').in('brand_id', ids),
  ])
  if (channels.error || meta.error || whatsapp.error) throw new Error('Connected channels could not be counted.')
  const keys = new Set<string>()
  for (const row of channels.data ?? []) keys.add(row.brand_id + ':' + row.channel)
  for (const row of meta.data ?? []) {
    if (row.provider === 'linkedin') keys.add(row.brand_id + ':linkedin')
    if (row.provider !== 'meta') continue
    if (row.account?.pageId) keys.add(row.brand_id + ':facebook')
    if (row.account?.igUserId) keys.add(row.brand_id + ':instagram')
  }
  for (const row of whatsapp.data ?? []) keys.add(row.brand_id + ':whatsapp')
  for (const channel of existingChannel?.channels ?? []) keys.delete(existingChannel!.brandId + ':' + channel)
  return keys.size
}

export async function workspacePlanGate(db: SupabaseClient | null, workspaceId: string, key: Limit, options?: { existingChannel?: { brandId: string; channels: string[] }; existingSeat?: string; additional?: number }) {
  if (!billingEnabled()) return null
  const unavailable = 'Billing could not be checked. Try again in Studio Billing: ' + billingLink
  if (!db) return unavailable
  try {
    const entitlement = await workspaceEntitlement(db, workspaceId)
    if (!entitlement) return unavailable
    if (entitlement.access === 'read_only') return entitlement.reason + ' ' + billingLink
    if (key === 'seats' && options?.existingSeat) {
      const [member, invite] = await Promise.all([
        db.from('workspace_members').select('email').eq('workspace_id', workspaceId).eq('email', options.existingSeat).limit(1).maybeSingle(),
        db.from('workspace_invites').select('email').eq('workspace_id', workspaceId).eq('email', options.existingSeat).is('accepted_at', null).maybeSingle(),
      ])
      if (member.data || invite.data) return null
    }
    const used = key === 'inboxAutoSend' || key === 'boosts' ? 0 : await workspaceUsage(db, workspaceId, key, options?.existingChannel)
    return planLimitMessage(entitlement.plan.limits, key, used + (options?.additional ?? 0))
  } catch {
    return unavailable
  }
}

export async function brandPlanGate(db: SupabaseClient, brandId: string, key: Limit, channels: string[] = [], replaced = channels) {
  if (!billingEnabled()) return null
  const brand = await db.from('brands').select('workspace_id').eq('id', brandId).maybeSingle()
  return workspacePlanGate(db, brand.data?.workspace_id ?? '', key, {
    existingChannel: channels.length ? { brandId, channels: replaced } : undefined,
    additional: Math.max(0, channels.length - 1),
  })
}
