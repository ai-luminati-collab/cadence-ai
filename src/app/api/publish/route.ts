import { manualChatDelivery } from '@/lib/brand-chat/manual-delivery'
import { sameArtworkUrls } from '@/lib/post-design'
import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { channelEnabled, CHANNEL_NAMES, isChannel } from '@/lib/channels/catalog'
import { ChannelError } from '@/lib/channels/http'
import { channelPostSettings, savedChannelImages } from '@/lib/channels/post'
import { deliverChannel } from '@/lib/channels/delivery'
import { queueYouTube } from '@/lib/channels/queue'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { executePublishRequest } from '@/lib/publish-service'
import { hasAiOfferMedia, offerOnPost, recheckOffer } from '@/lib/offers/checks'
import { publishCaption } from '@/lib/sales/redirects'
import { readOffers, type Offer } from '@/lib/offers/catalog'
import { readLiveOffer } from '@/lib/offers/shopify'
import { resolvePublishArtwork } from '@/lib/post-artwork'
import { noteOfferHold, prepareOfferMedia } from '@/lib/offers/publish'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { brandMayRun } from '@/lib/billing/entitlements'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getConnection } from '@/lib/server/connections'
import { getAdmin } from '@/lib/server/admin'
import { checkedReelForPublish } from '@/lib/reels/records'
import type { ReelAsset } from '@/lib/reels/types'
import { getVerificationStatus } from '@/lib/verification-status'
import { getPublishText } from '@/lib/post-copy'
import { needsServiceRecheck, pausePromotion } from '@/lib/agents/autonomy-rules'
import { notePublishedCheck } from '@/lib/agents/published-check'
import type { BrandData, CalendarPost } from '@/stores/brand'
import { claimPublish, finishPublish, markLive } from '@/lib/server/ledger'
import { calendarPostFromRow, getPostRow, updatePostRowVersioned } from '@/lib/posts'
import { mergeCalendarPublishResult } from '@/lib/publish-contract'

// Preparing (60s) + publishing (15s) + link (3s) always end before this, and before the browser gives up
export const maxDuration = 100

/** Publish one post now. Needs publish permission for the brand; the database allows it only once. */
export const POST = withApiTelemetry("api/publish", async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  const admin = getAdmin()
  let checkedPost: CalendarPost | undefined
  let reel: ReelAsset | undefined
  let aiMade = false
  let catalog: Offer[] = []
  let linkedOffer: Offer | undefined
  let sentText: string | undefined
  let composed = false
  let checkedBrand: BrandData | undefined
  let approval: string | undefined
  let actor: string | null = null
  const channel = normalizePublishPlatformKey(typeof rawBody?.platform === 'string' ? rawBody.platform : '')
  const newChannel = isChannel(channel)
  const result = await executePublishRequest(rawBody, {
    authenticate: async (brandId) => {
      const access = await checkBrandAccess(brandId, 'publish')
      if (access.ok) {
        const billing = admin ? await brandMayRun(admin, brandId) : { ok: true as const }
        if (!billing.ok) return { errorStatus: 403, errorMessage: billing.reason }
        actor = access.userId; return { userId: access.userId }
      }
      return { errorStatus: access.status, errorMessage: access.status === 401 ? 'Sign in to publish.' : access.error }
    },
    guardContent: async ({ brandId, postId, platform, text, imageUrls }) => {
      if (newChannel && !channelEnabled(channel)) return CHANNEL_NAMES[channel] + ' is turned off.'
      const row = await admin?.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle()
      const doc = row?.data?.data as BrandData | undefined
      const postLookup = admin ? await getPostRow(brandId, postId, admin) : { row: null, fromTable: false }
      const post = postLookup.row ? calendarPostFromRow(postLookup.row) : doc?.calendar?.find(item => item.id === postId)
      if (!doc || !post || getVerificationStatus(post) !== 'passed' || getPublishText(post, platform).trim() !== text) {
        return 'Save and check this exact draft before publishing.'
      }
      if (post.chatMonth && !postLookup.row?.approved_at) return 'Approve the finished post in Month first.'
      if (manualChatDelivery(brandId, Boolean(post.chatMonth))) return 'Download the finished post and share it yourself.'
      if (pausePromotion(doc, post)) return 'Sales and offers are paused while a service problem is open.'
      if (needsServiceRecheck(doc, post)) return 'There is a new service alert. Check this draft again before publishing.'
      if (post.format === 'Reel') {
        if (!admin || imageUrls.length) return 'Use the checked reel and cover from Studio.'
        reel = await checkedReelForPublish(admin, { ...doc, id: brandId }, post) || undefined
        if (!reel) return 'Render, verify and review the reel in Studio before publishing.'
      }
      const checked = { ...post, ...(reel ? { reel } : {}), offerAvailableAt: rawBody?.confirmedOfferAvailable === true ? new Date().toISOString() : undefined }
      const brand = { ...doc, id: brandId }
      const approvedMedia = newChannel ? savedChannelImages(checked, brand, channel) : []
      if (newChannel && imageUrls.length && !sameArtworkUrls(imageUrls, approvedMedia)) return 'Review the current pictures in the channel settings before publishing.'
      const media = newChannel ? approvedMedia : imageUrls
      const resolution = resolvePublishArtwork(brand, checked, platform, media, Boolean(!reel && checked.finishedPictures))
      if (!resolution.ok) return resolution.error
      composed = Boolean(resolution.artwork)
      const hold = await recheckOffer(brand, checked, text, reel?.sourceUrls || resolution.sourceUrls, { source: offer => readLiveOffer(brandId, offer) })
      if (hold) {
        await updateBrandDocument(brandId, live => noteOfferHold(live, post, hold))
        return hold
      }
      if (newChannel && admin) {
        const active = await admin.from('scheduled_posts').select('id, note').match({ brand_id: brandId, post_id: postId, platform: channel })
          .in('status', ['scheduled','running']).limit(1)
        if (active.error) return 'Could not check scheduled deliveries.'
        if (active.data?.length) return active.data[0].note || 'This post is already scheduled for this channel.'
        try { approval = (await channelPostSettings(admin, { ...doc, id: brandId }, checked, channel)).key }
        catch (error) { return error instanceof ChannelError ? error.message : 'Could not check channel publishing approval.' }
      }
      checkedBrand = { ...doc, id: brandId }
      checkedPost = checked
      aiMade = reel?.aiMade || hasAiOfferMedia(brand, post, resolution.sourceUrls) || (newChannel && post.aiMadeVisual === true)
      catalog = readOffers(doc.brandInfo)
      linkedOffer = offerOnPost(catalog, post)
      return null
    },
    readBrandCookie: (provider, brandId) => getConnection(brandId, provider, req),
    aiMade: () => aiMade,
    video: () => reel,
    prepareText: (text, platform) => publishCaption(admin, String(rawBody.brandId).trim(), linkedOffer, checkedPost!.id, platform, text, catalog),
    onSentText: text => { sentText = text },
    prepareMedia: urls => !newChannel && !reel && (channel === 'instagram' || linkedOffer && !composed) ? prepareOfferMedia(String(rawBody.brandId).trim(), urls) : Promise.resolve(urls),
    sendChannel: admin && newChannel ? (ledgerId, text) => deliverChannel(admin, checkedBrand!, checkedPost!, channel, {
      ledgerId, text, aiMade, approval,
      queued: () => queueYouTube(admin, checkedBrand!.id, checkedPost!, actor, approval!),
    }) : undefined,
    claim: claimPublish,
    finish: finishPublish,
  })
  if (admin && checkedPost && sentText !== undefined && 'status' in result.body && result.body.status === 'published') {
    const published = result.body
    const publishedBrandId = String(rawBody.brandId).trim()
    const nowIso = new Date().toISOString()
    await updatePostRowVersioned(
      publishedBrandId,
      checkedPost.id,
      (existing) => ({
        published_at: nowIso,
        published_url: published.url || existing.published_url,
        content: {
          ...existing.content,
          ...mergeCalendarPublishResult(existing.content, published.platform || channel, {
            status: 'published',
            at: nowIso,
            externalId: published.externalId,
            url: published.url,
          }),
        },
      }),
      admin,
    ).catch(() => {})
    const mediaCount = reel ? 1 : Array.isArray(rawBody?.imageUrls) ? rawBody.imageUrls.length : rawBody?.imageUrl ? 1 : 0
    const notice = await notePublishedCheck(admin, publishedBrandId, checkedPost, published.platform,
      published.externalId, mediaCount, published.url, sentText).catch(() => 'The post was sent but its live version could not be checked.')
    if (notice) return NextResponse.json({ ...published, message: notice }, { status: result.httpStatus })
  }
  return NextResponse.json(result.body, { status: result.httpStatus })
})

/** "It is live": the founder checked the account themselves. */
export const PATCH = withApiTelemetry("api/publish", async function PATCH(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { brandId?: string; postId?: string; platform?: string }
  if (!body.brandId || !body.postId || !body.platform) return NextResponse.json({ error: 'Missing details.' }, { status: 400 })
  const access = await checkBrandAccess(body.brandId, 'publish')
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })
  if (!await markLive(body.brandId, body.postId, body.platform)) {
    return NextResponse.json({ error: 'BLANC is still checking this delivery with the provider.' }, { status: 409 })
  }
  return NextResponse.json({ ok: true })
})
