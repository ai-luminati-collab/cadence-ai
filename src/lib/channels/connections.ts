import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { open, seal } from '@/lib/server/secret-box'
import { CHANNEL_NAMES, channelEnabled, type Channel, type ChannelTarget } from './catalog'
import { ChannelError } from './http'
import { requestTokens, revokeTokens, type ChannelTokens } from './oauth'

export type ChannelConnection = {
  brand_id: string; channel: Channel; grant_id: string; vault: string | null; expires_at: string | null;
  refresh_until: string | null; targets: ChannelTarget[]; chosen: string[]; last_error: string | null;
}
const context = (brandId: string, channel: Channel) => 'channel:' + brandId + ':' + channel
export const sealChannelTokens = (brandId: string, channel: Channel, tokens: ChannelTokens) => seal(JSON.stringify(tokens), context(brandId, channel))

export function openChannelTokens(brandId: string, channel: Channel, vault: string | null): ChannelTokens | null {
  const json = vault && open(vault, context(brandId, channel))
  if (!json) return null
  const tokens = JSON.parse(json) as ChannelTokens
  return tokens.access && tokens.refresh ? tokens : null
}

export const reconnectMessage = (channel: Channel) => CHANNEL_NAMES[channel] + ' access is disconnected or revoked. Reconnect in Studio.'

export async function saveChannelConnection(admin: SupabaseClient, brandId: string, channel: Channel, tokens: ChannelTokens, targets: ChannelTarget[]) {
  const { error } = await admin.from('channel_connections').upsert({ brand_id: brandId, channel, grant_id: randomUUID(),
    vault: sealChannelTokens(brandId, channel, tokens), expires_at: tokens.expiresAt, refresh_until: null, targets,
    chosen: targets.length === 1 ? [targets[0].id] : [], last_error: null }, { onConflict: 'brand_id,channel' })
  if (error) throw new ChannelError('Could not save the channel connection.')
}

export async function disconnectChannel(admin: SupabaseClient, brandId: string, channel: Channel) {
  const { data, error } = await admin.from('channel_connections').delete().eq('brand_id', brandId).eq('channel', channel).select('vault').maybeSingle()
  if (error) throw new ChannelError('Could not disconnect the channel.')
  const tokens = openChannelTokens(brandId, channel, data?.vault)
  return !tokens || await revokeTokens(channel, tokens).catch(() => false)
}

export async function readChannelConnection(admin: SupabaseClient, brandId: string, channel: Channel): Promise<ChannelConnection | null> {
  const { data, error } = await admin.from('channel_connections').select('*').eq('brand_id', brandId).eq('channel', channel).maybeSingle()
  if (error) throw new ChannelError('Channel connections are unavailable.')
  return data as ChannelConnection | null
}

export async function channelProblem(admin: SupabaseClient, row: ChannelConnection, message: string | null, revoked = false) {
  let query = admin.from('channel_connections').update(revoked ? { last_error: message, vault: null, expires_at: null, refresh_until: null } : { last_error: message })
    .eq('brand_id', row.brand_id).eq('channel', row.channel).eq('grant_id', row.grant_id)
  if (revoked && row.vault) query = query.eq('vault', row.vault)
  await query
}

/** Claim a short refresh lease before sending a refresh token that a provider may rotate. */
export async function channelAccess(admin: SupabaseClient, brandId: string, channel: Channel, validate = false, transport = fetch) {
  if (!channelEnabled(channel)) throw new ChannelError(CHANNEL_NAMES[channel] + ' is turned off.')
  const row = await readChannelConnection(admin, brandId, channel)
  const tokens = row && openChannelTokens(brandId, channel, row.vault)
  if (!row || !row.vault || !tokens) throw new ChannelError(reconnectMessage(channel), 'revoked')
  const now = Date.now()
  if (!validate && Date.parse(tokens.expiresAt) > now + 120_000) return { row, tokens }
  if (tokens.refreshExpiresAt && Date.parse(tokens.refreshExpiresAt) <= now) {
    await channelProblem(admin, row, reconnectMessage(channel), true)
    throw new ChannelError(reconnectMessage(channel), 'revoked')
  }
  const until = new Date(now + 30_000).toISOString()
  const { data } = await admin.from('channel_connections').update({ refresh_until: until }).eq('brand_id', brandId)
    .eq('channel', channel).eq('grant_id', row.grant_id).eq('vault', row.vault)
    .or('refresh_until.is.null,refresh_until.lt.' + new Date(now).toISOString()).select('grant_id').maybeSingle()
  if (!data) throw new ChannelError('The channel connection is being renewed. Try again shortly.')
  try {
    const renewed = await requestTokens(channel, { previous: tokens }, transport)
    const patch = { vault: sealChannelTokens(brandId, channel, renewed), expires_at: renewed.expiresAt, refresh_until: null, last_error: null }
    const { data } = await admin.from('channel_connections').update(patch).eq('brand_id', brandId).eq('channel', channel)
      .eq('grant_id', row.grant_id).eq('refresh_until', until).select('*').maybeSingle()
    if (!data) throw new ChannelError(reconnectMessage(channel), 'revoked')
    return { row: data as ChannelConnection, tokens: renewed }
  } catch (error) {
    const revoked = error instanceof ChannelError && error.code === 'revoked'
    await channelProblem(admin, row, revoked ? reconnectMessage(channel) : 'Could not renew the connection. Try again shortly.', revoked)
    await admin.from('channel_connections').update({ refresh_until: null }).eq('brand_id', brandId).eq('channel', channel)
      .eq('grant_id', row.grant_id).eq('refresh_until', until)
    throw error
  }
}
