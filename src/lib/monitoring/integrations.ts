import type { SupabaseClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { addAgentItems } from '@/lib/agents/state'
import { CHANNEL_NAMES, isChannel, channelEnabled } from '@/lib/channels/catalog'
import { channelAccess, readChannelConnection } from '@/lib/channels/connections'
import { tiktokCreator } from '@/lib/channels/tiktok'
import { youtubeTargets } from '@/lib/channels/youtube'
import { businessTargets } from '@/lib/channels/google-business'
import { pinterestTargets } from '@/lib/channels/pinterest'
import { ChannelError } from '@/lib/channels/http'
import { inboxEnabled } from '@/lib/inbox/types'
import { graphInbox, inboxAccount } from '@/lib/inbox/graph'
import { openSavedConnection } from '@/lib/server/connections'
import { updateBrandDocument } from '@/lib/server/brand-document'

type Status = 'healthy' | 'reconnect' | 'unavailable'
type Outcome = { status: Status; expiresAt?: string | null }
type Check = { brand_id: string; channel: string }
const day = 86_400_000
const targets = { tiktok: async (token: string, transport: typeof fetch) => {
  const value = await tiktokCreator(token, transport)
  return value.username ? [{ id: value.username }] : []
}, youtube: youtubeTargets, google_business_profile: businessTargets, pinterest: pinterestTargets }

function hasScope(granted: string[], needed: string[]) {
  return needed.every(scope => granted.includes(scope))
}

async function checkMeta(token: string, account: { pageId?: string | null; igUserId?: string | null }, transport: typeof fetch): Promise<Outcome> {
  const appId = process.env.META_APP_ID || '4780941765525594'
  const secret = process.env.META_APP_SECRET
  if (!secret) return { status: 'unavailable' }
  const query = new URLSearchParams({ input_token: token })
  const meta = await graphInbox<{ data?: { is_valid?: boolean; scopes?: string[]; expires_at?: number; data_access_expires_at?: number } }>(
    appId + '|' + secret, 'debug_token?' + query, { transport })
  if (!meta.ok) return { status: meta.ambiguous ? 'unavailable' : 'reconnect' }
  const data = meta.data.data
  const expiry = Math.min(...[data?.expires_at, data?.data_access_expires_at].filter(value => value && value > 0).map(Number))
  const expiresAt = Number.isFinite(expiry) ? new Date(expiry * 1000).toISOString() : null
  const needed = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts',
    ...(account.igUserId ? ['instagram_basic', 'instagram_content_publish'] : []),
    ...(inboxEnabled() ? ['pages_read_user_content', 'pages_manage_engagement', 'pages_messaging',
      ...(account.igUserId ? ['instagram_manage_comments', 'instagram_manage_messages'] : [])] : [])]
  if (!data?.is_valid || !hasScope(data.scopes || [], needed) || !account.pageId) return { status: 'reconnect', expiresAt }
  const page = await graphInbox<{ id?: string; instagram_business_account?: { id: string } }>(
    token, account.pageId + '?fields=id,instagram_business_account', { transport })
  if (!page.ok) return { status: page.ambiguous ? 'unavailable' : 'reconnect', expiresAt }
  return { status: page.data.id === account.pageId && (!account.igUserId || page.data.instagram_business_account?.id === account.igUserId)
    ? 'healthy' : 'reconnect', expiresAt }
}

export async function checkIntegration(db: SupabaseClient, brandId: string, channel: string, transport = fetch): Promise<Outcome> {
  try {
    if (isChannel(channel)) {
      if (!channelEnabled(channel)) return { status: 'unavailable' }
      const row = await readChannelConnection(db, brandId, channel)
      if (!row?.vault) return { status: 'reconnect' }
      const { tokens } = await channelAccess(db, brandId, channel, true, transport)
      const available = await targets[channel](tokens.access, transport)
      return { status: available.length && row.chosen.every(id => available.some(target => target.id === id)) ? 'healthy' : 'reconnect',
        expiresAt: tokens.refreshExpiresAt ?? null }
    }
    if (channel === 'whatsapp') {
      const account = await inboxAccount(db, brandId, 'whatsapp')
      if (!account) return { status: 'reconnect' }
      const result = await graphInbox<{ data?: Array<{ id: string }> }>(account.token, account.wabaId + '/phone_numbers?fields=id', { transport })
      if (!result.ok) return { status: result.ambiguous ? 'unavailable' : 'reconnect' }
      const permissions = await graphInbox(account.token, account.wabaId + '/message_templates?fields=name&limit=1', { transport })
      if (!permissions.ok) return { status: permissions.ambiguous ? 'unavailable' : 'reconnect' }
      return { status: result.data.data?.some(phone => phone.id === account.id) ? 'healthy' : 'reconnect' }
    }
    if (channel !== 'meta' && channel !== 'linkedin') return { status: 'unavailable' }
    const result = await db.from('brand_connections').select('token_enc,account,expires_at')
      .eq('brand_id', brandId).eq('provider', channel).maybeSingle()
    if (result.error) return { status: 'unavailable' }
    const token = result.data && openSavedConnection(brandId, channel, result.data.token_enc)
    const expiresAt = result.data?.expires_at as string | null
    if (!token || expiresAt && Date.parse(expiresAt) <= Date.now()) return { status: 'reconnect', expiresAt }
    if (channel === 'meta') return checkMeta(token, result.data?.account || {}, transport)
    const client = process.env.LINKEDIN_CLIENT_ID
    const secret = process.env.LINKEDIN_CLIENT_SECRET
    if (!client || !secret) return { status: 'unavailable', expiresAt }
    const response = await transport('https://www.linkedin.com/oauth/v2/introspectToken', {
      method: 'POST', body: new URLSearchParams({ token, client_id: client, client_secret: secret }), signal: AbortSignal.timeout(7000),
    })
    if (!response.ok) return { status: 'unavailable', expiresAt }
    const info = await response.json()
    return { status: info.active === true && hasScope(String(info.scope || '').split(/[ ,]+/), ['w_member_social']) ? 'healthy' : 'reconnect', expiresAt }
  } catch (error) {
    return { status: error instanceof ChannelError && (error.code === 'revoked' || error.code === 'permission') ? 'reconnect' : 'unavailable' }
  }
}

export function reconnectNotice(channel: string, issue: string, now: Date) {
  const name = isChannel(channel) ? CHANNEL_NAMES[channel] : { meta: 'Facebook and Instagram', linkedin: 'LinkedIn', whatsapp: 'WhatsApp' }[channel]
  if (!name) return null
  return { id: 'integration:' + issue, agent: 'safety' as const, integrationReconnect: channel,
    summary: name + ' access needs attention. Reconnect to restore it.', createdAt: now.toISOString() }
}

export async function runIntegrationChecks(db: SupabaseClient, now: Date,
  validate = checkIntegration, saveNotice = updateBrandDocument) {
  const work = await db.rpc('due_integration_checks', { p_limit: 24 })
  if (work.error || !work.data?.length) return
  const checks = work.data as Check[]
  for (let offset = 0; offset < checks.length; offset += 6) {
    await Promise.all(checks.slice(offset, offset + 6).map(async ({ brand_id, channel }) => {
      const lease = await db.rpc('claim_monitor_lease', { p_key: 'integration:' + brand_id + ':' + channel, p_lease: randomUUID(), p_seconds: 180 })
      if (lease.error || !lease.data) return
      const prior = await db.from('integration_health').select('status,notified_at,checked_at,expires_at')
        .match({ brand_id, channel }).maybeSingle()
      if (prior.error) return
      const check = await validate(db, brand_id, channel)
      const timestamp = now.toISOString()
      const episode = prior.data?.status === 'reconnect' ? prior.data.notified_at || prior.data.checked_at : timestamp
      const notice = reconnectNotice(channel, channel + ':' + episode, now)
      const notified = check.status === 'reconnect' && notice
        ? await saveNotice(brand_id, live => addAgentItems(live, [notice])) : false
      await db.from('integration_health').upsert({
        brand_id, channel, status: check.status, checked_at: timestamp, notified_at: notified ? episode : null,
        expires_at: check.expiresAt ?? (check.status === 'unavailable' ? prior.data?.expires_at : null),
        next_check_at: new Date(+now + (check.status === 'unavailable' || check.status === 'reconnect' && !notified ? 3_600_000 : day)).toISOString(),
      }, { onConflict: 'brand_id,channel' })
    }))
  }
}
