import { createHash } from 'node:crypto'
import { CHANNEL_NAMES, type Channel } from './catalog'
import { ChannelError, channelFetch } from './http'

const googleAuthorize = 'https://accounts.google.com/o/oauth2/v2/auth'
const googleToken = 'https://oauth2.googleapis.com/token'
const youtubeScope = 'https://www.googleapis.com/auth/'
const configs = {
  tiktok: { authorize: 'https://www.tiktok.com/v2/auth/authorize/', token: 'https://open.tiktokapis.com/v2/oauth/token/',
    scopes: ['video.publish'], id: 'TIKTOK_CLIENT_KEY', secret: 'TIKTOK_CLIENT_SECRET' },
  youtube: { authorize: googleAuthorize, token: googleToken, scopes: [youtubeScope + 'youtube.upload', youtubeScope + 'youtube.readonly'],
    id: 'YOUTUBE_CLIENT_ID', secret: 'YOUTUBE_CLIENT_SECRET' },
  google_business_profile: { authorize: googleAuthorize, token: googleToken, scopes: [youtubeScope + 'business.manage'],
    id: 'GOOGLE_BUSINESS_PROFILE_CLIENT_ID', secret: 'GOOGLE_BUSINESS_PROFILE_CLIENT_SECRET' },
  pinterest: { authorize: 'https://www.pinterest.com/oauth/', token: 'https://api.pinterest.com/v5/oauth/token',
    scopes: ['boards:read', 'pins:write', 'pins:read'], id: 'PINTEREST_CLIENT_ID', secret: 'PINTEREST_CLIENT_SECRET' },
} as const

export type ChannelTokens = { access: string; refresh: string; expiresAt: string; refreshExpiresAt?: string; subject?: string }
const google = (channel: Channel) => channel === 'youtube' || channel === 'google_business_profile'

export function channelOAuth(channel: Channel) {
  const config = configs[channel]
  const id = process.env[config.id]?.trim()
  const secret = process.env[config.secret]?.trim()
  if (!id || !secret) throw new ChannelError(CHANNEL_NAMES[channel] + ' connection setup is incomplete.')
  return { ...config, id, secret }
}

export function authorizationUrl(channel: Channel, callback: string, state: string, verifier: string) {
  const config = channelOAuth(channel)
  const url = new URL(config.authorize)
  const client = channel === 'tiktok' ? 'client_key' : 'client_id'
  url.search = new URLSearchParams({ [client]: config.id, redirect_uri: callback, response_type: 'code',
    scope: config.scopes.join(google(channel) ? ' ' : ','), state,
    ...(google(channel) ? { access_type: 'offline', prompt: 'consent', code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url') } : {}),
  }).toString()
  return url
}

function clientAuth(channel: Channel, config: ReturnType<typeof channelOAuth>, fields: URLSearchParams) {
  if (channel !== 'pinterest') {
    fields.set(channel === 'tiktok' ? 'client_key' : 'client_id', config.id)
    fields.set('client_secret', config.secret)
  }
  return { 'Content-Type': 'application/x-www-form-urlencoded',
    ...(channel === 'pinterest' ? { Authorization: 'Basic ' + Buffer.from(config.id + ':' + config.secret).toString('base64') } : {}) }
}

export async function requestTokens(channel: Channel, grant: { code: string; callback: string; verifier: string } | { previous: ChannelTokens },
  transport: typeof fetch = fetch, now = Date.now()): Promise<ChannelTokens> {
  const config = channelOAuth(channel)
  const refreshing = 'previous' in grant
  const data = new URLSearchParams(refreshing
    ? { grant_type: 'refresh_token', refresh_token: grant.previous.refresh }
    : { grant_type: 'authorization_code', code: grant.code, redirect_uri: grant.callback,
      ...(google(channel) ? { code_verifier: grant.verifier } : {}) })
  const headers = clientAuth(channel, config, data)
  const response = await channelFetch(config.token, { method: 'POST', headers, body: data }, transport)
  const result = await response.json().catch(() => null)
  if (!response.ok || typeof result?.access_token !== 'string') {
    const invalid = ['invalid_grant', 'access_token_invalid', 'invalid_refresh_token'].includes(result?.error)
    throw new ChannelError(invalid ? CHANNEL_NAMES[channel] + ' access was revoked or expired. Reconnect in Studio.' :
      'Could not authorize ' + CHANNEL_NAMES[channel] + '. Try connecting again.', invalid ? 'revoked' : '')
  }
  if (typeof result.scope !== 'string' && !refreshing ||
      typeof result.scope === 'string' && !config.scopes.every(scope => result.scope.split(/[ ,]+/).includes(scope))) {
    throw new ChannelError('Grant all required ' + CHANNEL_NAMES[channel] + ' permissions and reconnect.', 'permission')
  }
  const refresh = result.refresh_token || (refreshing ? grant.previous.refresh : '')
  if (typeof refresh !== 'string' || !refresh || !Number.isFinite(result.expires_in) || result.expires_in <= 0) {
    throw new ChannelError('The provider did not grant renewable access. Connect again.')
  }
  const refreshAge = result.refresh_expires_in ?? result.refresh_token_expires_in
  return { access: result.access_token, refresh, expiresAt: new Date(now + result.expires_in * 1000).toISOString(),
    refreshExpiresAt: Number.isFinite(refreshAge) && refreshAge > 0 ? new Date(now + refreshAge * 1000).toISOString()
      : refreshing ? grant.previous.refreshExpiresAt : undefined,
    subject: typeof result.open_id === 'string' ? result.open_id : refreshing ? grant.previous.subject : undefined }
}

export async function revokeTokens(channel: Channel, tokens: ChannelTokens, transport: typeof fetch = fetch) {
  const config = channelOAuth(channel)
  const url = channel === 'tiktok' ? 'https://open.tiktokapis.com/v2/oauth/revoke/' :
    channel === 'pinterest' ? 'https://api.pinterest.com/v5/oauth/token/revoke' : 'https://oauth2.googleapis.com/revoke'
  const revoke = async (value: string) => {
    const fields = new URLSearchParams({ token: value })
    const headers = google(channel) ? { 'Content-Type': 'application/x-www-form-urlencoded' } : clientAuth(channel, config, fields)
    const response = await channelFetch(url, { method: 'POST', headers, body: fields }, transport)
    return response.ok
  }
  const results = await Promise.allSettled((channel === 'pinterest' ? [tokens.access, tokens.refresh] :
    [channel === 'tiktok' ? tokens.access : tokens.refresh]).map(revoke))
  return results.every(result => result.status === 'fulfilled' && result.value)
}
