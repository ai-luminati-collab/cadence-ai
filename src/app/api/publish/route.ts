import { NextRequest, NextResponse } from 'next/server'
import { executePublishRequest } from '@/lib/publish-service'
import { hasAiOfferMedia, offerOnPost, recheckOffer } from '@/lib/offers/checks'
import { publishCaption } from '@/lib/sales/redirects'
import { readOffers, type Offer } from '@/lib/offers/catalog'
import { readLiveOffer } from '@/lib/offers/shopify'
import { noteOfferHold, prepareOfferMedia } from '@/lib/offers/publish'
import { updateBrandDocument } from '@/lib/server/brand-document'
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

// Preparing (60s) + publishing (15s) + link (3s) always end before this, and before the browser gives up
export const maxDuration = 100

/** Publish one post now. Needs publish permission for the brand; the database allows it only once. */
export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  const admin = getAdmin()
  let checkedPost: CalendarPost | undefined
  let reel: ReelAsset | undefined
  let aiMade = false
  let catalog: Offer[] = []
  let linkedOffer: Offer | undefined
  let sentText: string | undefined
  const result = await executePublishRequest(rawBody, {
    authenticate: async (brandId) => {
      const access = await checkBrandAccess(brandId, 'publish')
      if (access.ok) return { userId: access.userId }
      return { errorStatus: access.status, errorMessage: access.status === 401 ? 'Sign in to publish.' : access.error }
    },
    guardContent: async ({ brandId, postId, platform, text, imageUrls }) => {
      const row = await admin?.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle()
      const doc = row?.data?.data as BrandData | undefined
      const post = doc?.calendar?.find(item => item.id === postId)
      if (!doc || !post || getVerificationStatus(post) !== 'passed' || getPublishText(post, platform).trim() !== text) {
        return 'Save and check this exact draft before publishing.'
      }
      if (pausePromotion(doc, post)) return 'Sales and offers are paused while a service problem is open.'
      if (needsServiceRecheck(doc, post)) return 'There is a new service alert. Check this draft again before publishing.'
      if (post.format === 'Reel') {
        if (!admin || imageUrls.length) return 'Use the checked reel and cover from Studio.'
        reel = await checkedReelForPublish(admin, { ...doc, id: brandId }, post) || undefined
        if (!reel) return 'Render, verify and review the reel in Studio before publishing.'
      }
      const checked = { ...post, ...(reel ? { reel } : {}), offerAvailableAt: rawBody?.confirmedOfferAvailable === true ? new Date().toISOString() : undefined }
      const hold = await recheckOffer(doc, checked, text, reel?.sourceUrls || imageUrls, { source: offer => readLiveOffer(brandId, offer) })
      if (hold) {
        await updateBrandDocument(brandId, live => noteOfferHold(live, post, hold))
        return hold
      }
      checkedPost = checked
      aiMade = reel?.aiMade || hasAiOfferMedia(doc, post, imageUrls)
      catalog = readOffers(doc.brandInfo)
      linkedOffer = offerOnPost(catalog, post)
      return null
    },
    readBrandCookie: (provider, brandId) => getConnection(brandId, provider, req),
    aiMade: () => aiMade,
    video: () => reel,
    prepareText: (text, platform) => publishCaption(admin, String(rawBody.brandId).trim(), linkedOffer, checkedPost!.id, platform, text, catalog),
    onSentText: text => { sentText = text },
    prepareMedia: urls => linkedOffer && !reel ? prepareOfferMedia(String(rawBody.brandId).trim(), urls) : Promise.resolve(urls),
    claim: claimPublish,
    finish: finishPublish,
  })
  if (admin && checkedPost && sentText !== undefined && 'status' in result.body && result.body.status === 'published') {
    const mediaCount = reel ? 1 : Array.isArray(rawBody?.imageUrls) ? rawBody.imageUrls.length : rawBody?.imageUrl ? 1 : 0
    const notice = await notePublishedCheck(admin, String(rawBody.brandId).trim(), checkedPost, result.body.platform,
      result.body.externalId, mediaCount, result.body.url, sentText).catch(() => 'The post was sent but its live version could not be checked.')
    if (notice) return NextResponse.json({ ...result.body, message: notice }, { status: result.httpStatus })
  }
  return NextResponse.json(result.body, { status: result.httpStatus })
}

/** "It is live": the founder checked the account themselves. */
export async function PATCH(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { brandId?: string; postId?: string; platform?: string }
  if (!body.brandId || !body.postId || !body.platform) return NextResponse.json({ error: 'Missing details.' }, { status: 400 })
  const access = await checkBrandAccess(body.brandId, 'publish')
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })
  await markLive(body.brandId, body.postId, body.platform)
  return NextResponse.json({ ok: true })
}
