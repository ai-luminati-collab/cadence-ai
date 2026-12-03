import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { z } from 'zod'
import type { BrandData } from '@/stores/brand'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import { CHANNELS, CHANNEL_NAMES, channelEnabled, isChannel, visibilityNotice } from '@/lib/channels/catalog'
import { channelAccess, channelProblem, disconnectChannel, readChannelConnection, reconnectMessage, type ChannelConnection } from '@/lib/channels/connections'
import { channelOAuth } from '@/lib/channels/oauth'
import { approveChannelPost, channelFingerprint, channelPostSettings, checkedTitleChoices, savedChannelImages } from '@/lib/channels/post'
import { ChannelError } from '@/lib/channels/http'
import { tiktokCreator } from '@/lib/channels/tiktok'
import { youtubeLimit, youtubeQuotaDay } from '@/lib/channels/youtube'
import { getPublishText } from '@/lib/post-copy'
import { getVerificationStatus } from '@/lib/verification-status'
import { offerOnPost } from '@/lib/offers/checks'
import { targetFor } from '@/lib/sales/links'
import { readOffers } from '@/lib/offers/catalog'

const respond = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
const failure = (message: string, status = 409) => respond({ error: message }, status)
const input = z.object({ brandId: z.string().min(1).max(160), channel: z.enum(CHANNELS) })
const mutation = z.discriminatedUnion('action', [
  input.extend({ action: z.literal('disconnect') }),
  input.extend({ action: z.literal('choose'), chosen: z.array(z.string().min(1).max(160)).min(1).max(200) }),
  input.extend({ action: z.literal('approve'), postId: z.string().min(1).max(160), settings: z.unknown(), consent: z.literal(true), preview: z.string().regex(/^[a-f0-9]{64}$/) }),
])

export const GET = withApiTelemetry("api/channels", async function GET(req: Request) {
  const params = new URL(req.url).searchParams
  const brandId = params.get('brandId') || ''
  const channel = params.get('channel')
  const postId = params.get('postId')
  const access = await checkBrandAccess(brandId, 'read')
  if (!access.ok || !access.userId) return failure('Sign in with access to this brand.', 403)
  const admin = getAdmin()
  if (!admin) return failure('Channel storage is unavailable.', 503)
  if (postId && isChannel(channel)) {
    if (!channelEnabled(channel)) return failure(CHANNEL_NAMES[channel] + ' is turned off.', 404)
    const manager = await checkBrandAccess(brandId, 'publish')
    if (!manager.ok) return failure('Publishing permission is required.', 403)
    const document = await admin.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle()
    const brand = document.data?.data as BrandData | undefined
    const post = brand?.calendar?.find(item => item.id === postId)
    if (!brand || !post) return failure('Save the draft before opening channel settings.')
    const [approval, delivery, pending, saved] = await Promise.all([
      channelPostSettings(admin, { ...brand, id: brandId }, post, channel).catch(() => null),
      admin.from('channel_deliveries').select('note, completed_at, provider_id, publish_ledger(status,external_id,url)')
        .match({ brand_id: brandId, post_id: postId, channel }).order('next_check', { ascending: false }).limit(1).maybeSingle(),
      admin.from('scheduled_posts').select('id,run_at,note').match({ brand_id: brandId, post_id: postId, platform: channel })
        .in('status', ['scheduled','running']).limit(1).maybeSingle(),
      readChannelConnection(admin, brandId, channel).catch(() => null),
    ])
    const latest = delivery.data
    const ledger = (Array.isArray(latest?.publish_ledger) ? latest?.publish_ledger[0] : latest?.publish_ledger) as
      { status: string; external_id: string | null; url: string | null } | undefined
    const processing = !!latest?.provider_id && !latest.completed_at && ['unknown','publishing'].includes(ledger?.status || '')
    const notice = visibilityNotice(channel)
    let creator: Awaited<ReturnType<typeof tiktokCreator>> | null = null
    if (channel === 'tiktok' && params.get('creator') === 'true' && saved?.vault && !processing && !pending.data) {
      const auth = await channelAccess(admin, brandId, channel).catch(() => null)
      if (auth) {
        try { creator = await tiktokCreator(auth.tokens.access) }
        catch (error) {
          if (error instanceof ChannelError && error.code === 'revoked') await channelProblem(admin, auth.row, reconnectMessage(channel), true)
        }
      }
    }
    const offer = offerOnPost(readOffers(brand.brandInfo), post)
    return respond({ connected: !!saved?.vault && !!saved.chosen.length, notice, creator, approved: !!approval,
      settings: approval?.settings, targets: saved?.targets.filter(target => saved.chosen.includes(target.id)) || [],
      preview: channelFingerprint(brand, post, channel), listing: targetFor(offer, 'listing'), booking: targetFor(offer, 'booking'),
      terms: offer?.claimsAllowed || [], titles: checkedTitleChoices(post, channel), text: getPublishText(post, channel), image: savedChannelImages(post, { ...brand, id: brandId }, channel)[0],
      video: post.reel?.url, duration: post.reel?.duration, commercial: Boolean(offer?.confirmedAt), verified: getVerificationStatus(post) === 'passed',
      delivery: latest?.note ? { note: latest.note, processing, status: ledger?.status, externalId: ledger?.external_id, url: ledger?.url } : null,
      queued: pending.data })
  }
  const enabled = CHANNELS.filter(channelEnabled)
  if (!enabled.length) return respond({ channels: [], canManage: false })
  const [rows, role, quota] = await Promise.all([
    admin.from('channel_connections').select('*').eq('brand_id', brandId).in('channel', enabled),
    checkBrandAccess(brandId, 'admin'),
    enabled.includes('youtube') ? admin.from('youtube_upload_quota').select('attempts').eq('day', youtubeQuotaDay(new Date())).maybeSingle() : null,
  ])
  if (rows.error) return failure('Channel setup is unavailable.', 503)
  return respond({ canManage: role.ok && !!role.userId, channels: enabled.map(channel => {
    const saved = (rows.data as ChannelConnection[] || []).find(row => row.channel === channel)
    let configured = false
    try { configured = !!channelOAuth(channel) && !!process.env.NEXT_PUBLIC_APP_URL?.startsWith('https://') } catch { /* provider setup pending */ }
    return { channel, configured, authorized: !!saved?.vault, connected: !!saved?.vault && !!saved.chosen.length,
      targets: (saved?.vault ? saved.targets : []), chosen: saved?.chosen || [], notice: visibilityNotice(channel),
      lastError: saved?.last_error, quota: channel === 'youtube' && !quota?.error ? { used: quota?.data?.attempts || 0, limit: youtubeLimit() } : null }
  }) })
})

export const POST = withApiTelemetry("api/channels", async function POST(req: Request) {
  if (req.headers.get('origin') && req.headers.get('origin') !== new URL(req.url).origin) return failure('Open Studio to make this change.', 403)
  const result = mutation.safeParse(await req.json().catch(() => null))
  if (!result.success) return failure('Choose a valid channel action.', 400)
  const body = result.data
  const { brandId, channel } = body
  const access = await checkBrandAccess(brandId, body.action === 'approve' ? 'publish' : 'admin')
  if (!access.ok || !access.userId) return failure('Your workspace role cannot make this change.', 403)
  const admin = getAdmin()
  if (!admin) return failure('Channel storage is unavailable.', 503)
  try {
    if (body.action === 'disconnect') {
      const revoked = await disconnectChannel(admin, brandId, channel)
      return respond({ ok: true, notice: revoked ? 'Channel disconnected.' :
        'Channel disconnected in BLANC. Remove BLANC in the provider’s connected-app settings to finish revoking access there.' })
    }
    if (!channelEnabled(channel)) return failure('This channel is turned off.', 404)
    const row = await readChannelConnection(admin, brandId, channel)
    if (!row?.vault) return failure(reconnectMessage(channel))
    if (body.action === 'choose') {
      const chosen = [...new Set(body.chosen)]
      if ((channel !== 'google_business_profile' && chosen.length !== 1) ||
          chosen.some(id => !row.targets.some(target => target.id === id))) return failure('Choose from the connected account’s destinations.')
      const saved = await admin.from('channel_connections').update({ chosen }).match({ brand_id: brandId, channel, grant_id: row.grant_id })
        .not('vault', 'is', null).select('channel').maybeSingle()
      return saved.data ? respond({ ok: true }) : failure('The connection changed. Reopen the channel settings.')
    }
    const doc = await admin.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle()
    const brand = doc.data?.data as BrandData | undefined
    const post = brand?.calendar?.find(item => item.id === body.postId)
    if (!brand || !post) return failure('Save the draft before approving its publishing settings.')
    await approveChannelPost(admin, brand, post, row, body.settings, body.preview, access.userId)
    return respond({ ok: true })
  } catch (error) {
    return failure(error instanceof ChannelError ? error.message : 'Channel settings could not be saved.')
  }
})
