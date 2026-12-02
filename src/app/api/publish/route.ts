import { NextRequest, NextResponse } from 'next/server'
import { executePublishRequest } from '@/lib/publish-service'
import { hasAiOfferMedia, offerOnPost, recheckOffer } from '@/lib/offers/checks'
import { readOffers } from '@/lib/offers/catalog'
import { readLiveOffer } from '@/lib/offers/shopify'
import { noteOfferHold, prepareOfferMedia } from '@/lib/offers/publish'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getConnection } from '@/lib/server/connections'
import { getAdmin } from '@/lib/server/admin'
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
  let aiMade = false
  let usesOffer = false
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
      const checked = { ...post, offerAvailableAt: rawBody?.confirmedOfferAvailable === true ? new Date().toISOString() : undefined }
      const hold = await recheckOffer(doc, checked, text, imageUrls, { source: offer => readLiveOffer(brandId, offer) })
      if (hold) {
        await updateBrandDocument(brandId, live => noteOfferHold(live, post, hold))
        return hold
      }
      checkedPost = post
      aiMade = hasAiOfferMedia(doc, post, imageUrls)
      usesOffer = Boolean(offerOnPost(readOffers(doc.brandInfo), post))
      return null
    },
    readBrandCookie: (provider, brandId) => getConnection(brandId, provider, req),
    aiMade: () => aiMade,
    prepareMedia: urls => usesOffer ? prepareOfferMedia(String(rawBody.brandId).trim(), urls) : Promise.resolve(urls),
    claim: claimPublish,
    finish: finishPublish,
  })
  if (admin && checkedPost && 'status' in result.body && result.body.status === 'published') {
    const mediaCount = Array.isArray(rawBody?.imageUrls) ? rawBody.imageUrls.length : rawBody?.imageUrl ? 1 : 0
    const notice = await notePublishedCheck(admin, String(rawBody.brandId).trim(), checkedPost, result.body.platform,
      result.body.externalId, mediaCount, result.body.url).catch(() => 'The post was sent but its live version could not be checked.')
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
