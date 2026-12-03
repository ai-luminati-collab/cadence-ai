import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { withBrandLimit } from '@/lib/billing/limits'
import { randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import { open, seal } from '@/lib/server/secret-box'
import { channelEnabled, isChannel, type Channel, type ChannelTarget } from '@/lib/channels/catalog'
import { authorizationUrl, requestTokens } from '@/lib/channels/oauth'
import { saveChannelConnection } from '@/lib/channels/connections'
import { tiktokCreator } from '@/lib/channels/tiktok'
import { youtubeTargets } from '@/lib/channels/youtube'
import { businessTargets } from '@/lib/channels/google-business'
import { pinterestTargets } from '@/lib/channels/pinterest'

const path = '/api/auth/channels'
const cookie = 'blanc_channel_oauth'
const lifetime = 600
type State = { brandId: string; channel: Channel; actor: string; nonce: string; verifier: string; until: number }

async function targetsFor(channel: Channel, token: string): Promise<ChannelTarget[]> {
  switch (channel) {
    case 'tiktok': {
      const creator = await tiktokCreator(token)
      return creator.username ? [{ id: creator.username, label: creator.label || creator.username }] : []
    }
    case 'youtube': return youtubeTargets(token)
    case 'google_business_profile': return businessTargets(token)
    case 'pinterest': return pinterestTargets(token)
  }
}

export const GET = withApiTelemetry("api/auth/channels", async function GET(req: NextRequest) {
  const app = process.env.NEXT_PUBLIC_APP_URL
  if (!app?.startsWith('https://')) return Response.json({ error: 'Set the public HTTPS app URL before connecting a channel.' }, { status: 503 })
  const callback = new URL(path, app).href
  const params = req.nextUrl.searchParams
  const redirect = (brandId: string, status: string) => {
    const url = new URL('/studio', app)
    url.search = new URLSearchParams({ brandId, tab: 'connectors', channelConnection: status }).toString()
    const response = NextResponse.redirect(url)
    response.cookies.set(cookie, '', { path, maxAge: 0, httpOnly: true, secure: true, sameSite: 'lax' })
    return response
  }
  if (params.has('state') || params.has('code') || params.has('error')) {
    const sealed = req.cookies.get(cookie)?.value
    const data = sealed && open(sealed, callback)
    const state = data ? JSON.parse(data) as State : null
    if (!state || state.until < Date.now() || !isChannel(state.channel) || params.get('state') !== state.nonce) return redirect('', 'expired')
    if (!channelEnabled(state.channel) || !params.get('code')) return redirect(state.brandId, 'cancelled')
    const access = await checkBrandAccess(state.brandId, 'admin')
    if (!access.ok || access.userId !== state.actor) return redirect(state.brandId, 'expired')
    const admin = getAdmin()
    if (!admin) return redirect(state.brandId, 'unavailable')
    try {
      const tokens = await requestTokens(state.channel, { code: params.get('code')!, callback, verifier: state.verifier })
      const targets = await targetsFor(state.channel, tokens.access)
      if (!targets.length) return redirect(state.brandId, 'no_destination')
      const saved = await withBrandLimit(admin, state.brandId, 'channels',
        () => saveChannelConnection(admin, state.brandId, state.channel, tokens, targets), [state.channel])
      if (!saved.ok) return redirect(state.brandId, saved.error)
      return redirect(state.brandId, 'connected')
    } catch {
      return redirect(state.brandId, 'unavailable')
    }
  }
  const brandId = params.get('brandId') || ''
  const channel = params.get('channel')
  if (!brandId || !isChannel(channel) || !channelEnabled(channel)) return Response.json({ error: 'This channel is unavailable.' }, { status: 404 })
  const access = await checkBrandAccess(brandId, 'admin')
  if (!access.ok || !access.userId) return Response.json({ error: 'Only a signed-in workspace admin can connect this channel.' }, { status: 403 })
  const nonce = randomBytes(24).toString('base64url')
  const verifier = randomBytes(32).toString('base64url')
  try {
    const response = NextResponse.redirect(authorizationUrl(channel, callback, nonce, verifier))
    const state: State = { brandId, channel, actor: access.userId, nonce, verifier, until: Date.now() + lifetime * 1000 }
    response.cookies.set(cookie, seal(JSON.stringify(state), callback), { path, maxAge: lifetime, httpOnly: true, secure: true, sameSite: 'lax' })
    return response
  } catch {
    return redirect(brandId, 'unavailable')
  }
})
