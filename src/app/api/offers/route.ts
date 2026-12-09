import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { after } from 'next/server'
import { execFile } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'
import type { BrandData } from '@/stores/brand'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { getConnection } from '@/lib/server/connections'
import { readOffers, offerSchema, webLink, sceneRefs, type Offer } from '@/lib/offers/catalog'
import { applyUploadedPhotoToOffer, ownerPriceUpdate } from '@/lib/offers/remember'
import { parseSpreadsheet } from '@/lib/offers/intake'
import { ownerSite, readWebsite } from '@/lib/offers/website'
import { draftOfferPosts } from '@/lib/offers/planning'
import { saveSuggestedDetails } from '@/lib/offers/scenes'
import { offersFromMenu, offersFromPhotos } from '@/lib/offers/vision'
import { getShopConnection, shopifyEnabled, shopProducts } from '@/lib/offers/shopify'

export const maxDuration = 180
const fail = (error: string, status = 400) => Response.json({ error }, { status })
const filesOk = /^image\/(?:png|jpeg|webp)$/
const readImages = async (file: File) => {
  if (file.size > 4_000_000) throw new Error('Use a menu under 4 MB, or send individual photos.')
  if (filesOk.test(file.type)) return [`data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString('base64')}`]
  if (file.type !== 'application/pdf') throw new Error('Choose a PDF, JPEG, PNG, or WebP menu.')
  const folder = await mkdtemp(join(tmpdir(), 'blanc-menu-'))
  try {
    const input = join(folder, 'menu.pdf')
    await writeFile(input, Buffer.from(await file.arrayBuffer()))
    await promisify(execFile)('pdftoppm', ['-f', '1', '-l', '10', '-scale-to', '1400', '-png', input, join(folder, 'page')], { timeout: 12_000 })
    const pages = (await readdir(folder)).filter(name => /^page-\d+\.png$/.test(name)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    if (!pages.length) throw new Error('Empty PDF.')
    return Promise.all(pages.map(async name => `data:image/png;base64,${(await readFile(join(folder, name))).toString('base64')}`))
  } catch {
    throw new Error('Can’t read this PDF on this server. Upload a photo of each menu page.')
  } finally { await rm(folder, { recursive: true, force: true }) }
}

const getDoc = async (brandId: string) => (await getAdmin()?.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle())?.data?.data as BrandData | undefined

export const GET = withApiTelemetry("api/offers", async function GET(req: Request) {
  const brandId = new URL(req.url).searchParams.get('brandId') || ''
  const access = await checkBrandAccess(brandId, 'read')
  if (!access.ok || !access.userId) return fail('Sign in and choose a brand.', 403)
  const doc = await getDoc(brandId)
  if (!doc?.brandInfo) return fail('Save the brand profile before adding offers.', 404)
  const [shop, meta] = await Promise.all([getShopConnection(brandId), getConnection(brandId, 'meta')])
  return Response.json({ offers: readOffers(doc.brandInfo), website: doc.brandInfo.website, shopifyEnabled: shopifyEnabled(),
    shop: shop?.shop, instagram: Boolean(meta?.igUserId), focusGuess: doc.brandInfo.offerFocusGuess, websiteReviews: doc.brandInfo.offerWebsiteReviews })
})

const confirmPayload = z.object({ offers: z.array(offerSchema).min(1).max(350), requestId: z.uuid(), initial: z.boolean().optional(), guess: z.boolean().optional(), website: webLink.optional() })
const photoInput = z.array(z.object({ url: webLink, own: z.boolean() })).min(1).max(12)
const rememberPayload = z.object({
  offerId: z.string().min(1).max(300), variantId: z.string().min(1).max(300).optional(), price: z.string().trim().min(1).max(500).optional(),
  photo: z.object({ id: z.string().min(1).max(300), url: webLink, grade: z.enum(['use_as_is', 'use_after_cleanup', 'not_usable']),
    reshootTip: z.string().max(500).optional() }).optional(),
}).refine(input => input.price || input.photo)
const ownBrandMedia = (link: string, userId: string, brandId: string) => {
  const origin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://unconfigured.invalid').origin
  const url = new URL(link)
  return url.origin === origin && url.pathname.startsWith(`/storage/v1/object/public/brand-media/${userId}/${brandId}/`)
}

export const POST = withApiTelemetry("api/offers", async function POST(req: Request) {
  const multipart = req.headers.get('content-type')?.startsWith('multipart/form-data')
  const form = multipart ? await req.formData().catch(() => null) : null
  const payload = multipart ? null : await req.json().catch(() => null)
  const brandId = form?.get('brandId') || payload?.brandId
  if (typeof brandId !== 'string') return fail('Choose a brand.')
  const access = await checkBrandAccess(brandId, 'edit')
  if (!access.ok || !access.userId) return fail('Sign in with edit access to this brand.', 403)
  const doc = await getDoc(brandId)
  if (!doc?.brandInfo) return fail('Save the brand profile first.', 404)
  const now = new Date()
  const method = form ? 'menu' : payload?.method
  try {
    if (method === 'still-selling' && typeof payload.offerId === 'string' && typeof payload.selling === 'boolean') {
      let changed = false
      const saved = await updateBrandDocument(brandId, live => {
        changed = false
        if (!live.brandInfo) return null
        const offers = readOffers(live.brandInfo)
        if (!offers.some(offer => offer.id === payload.offerId && !offer.removedAt)) return null
        changed = true
        return { ...live, brandInfo: { ...live.brandInfo, offers: offers.map(offer => offer.id === payload.offerId ? { ...offer,
          lastSellingConfirmedAt: now.toISOString(), focus: payload.selling ? offer.focus : 'rest' } : offer) },
          agentItems: live.agentItems?.map(item => item.momentMenu?.focusReview?.some(row => row.id === payload.offerId && row.stillSelling) ? { ...item,
            momentMenu: { ...item.momentMenu, focusReview: item.momentMenu.focusReview.filter(row => row.id !== payload.offerId) } } : item) }
      })
      return saved && changed ? Response.json({ ok: true }) : fail('This offer could not be updated.', 409)
    }
    if (method === 'remember') {
      // A price or photo the owner gave inside a post. Changes only that field on the saved
      // offer: never resends the whole card, never confirms an unconfirmed card.
      const parsed = rememberPayload.safeParse(payload)
      if (!parsed.success) return fail('Check the price or photo, then try again.')
      const { offerId, variantId, price, photo } = parsed.data
      if (photo && !ownBrandMedia(photo.url, access.userId, brandId)) return fail('Upload this photo through this brand’s library first.')
      let remembered: Offer | undefined
      const saved = await updateBrandDocument(brandId, live => {
        remembered = undefined
        if (!live.brandInfo) return null
        const offers = readOffers(live.brandInfo)
        let offer = offers.find(item => item.id === offerId && !item.removedAt)
        if (!offer) return null
        if (price) offer = ownerPriceUpdate(offer, price, variantId, now.toISOString()) || undefined
        if (offer && photo) offer = applyUploadedPhotoToOffer({ offer, variantId, photoUrl: photo.url, photoId: photo.id, ownPhotoTicked: false,
          graded: { grade: photo.grade, ownPhoto: true, reshootTip: photo.reshootTip } })?.offer
        if (!offer) return null
        const next = offer
        remembered = next
        return { ...live, brandInfo: { ...live.brandInfo, offers: offers.map(item => item.id === next.id ? next : item) } }
      })
      return saved && remembered ? Response.json({ offer: remembered }) : fail('This offer could not be updated.', 409)
    }
    if (method === 'confirm') {
      const parsed = confirmPayload.safeParse(payload)
      if (!parsed.success) return fail('Check the offer fields and dates, then try saving again.')
      const { offers, requestId, initial, guess, website } = parsed.data
      const verifiedWebsite = website && offers.some(offer => offer.id.startsWith('website:')) ? ownerSite(website, doc.brandInfo.website).href : undefined
      if (offers.filter(offer => offer.focus === 'hero').length > 3) return fail('Choose up to three Hero offers.')
      if (offers.some(offer => offer.priceOnRequest && offer.price || offer.window?.start && offer.window.end && offer.window.start > offer.window.end ||
          offer.focus === 'push' && !(offer.window?.start && offer.window.end))) return fail('Choose one price option, and set valid start and end dates for each Push.')
      if (new Set(offers.map(offer => offer.id)).size !== offers.length) return fail('Each offer must have a unique ID.')
      let posts: NonNullable<BrandData['calendar']> = []
      let confirmed = offers
      let tooManyHeroes = false
      const saved = await updateBrandDocument(brandId, live => {
        if (!live.brandInfo) return null
        const prior = readOffers(live.brandInfo)
        tooManyHeroes = false
        confirmed = offers.map(offer => {
          const old = prior.find(item => item.id === offer.id)
          const available = offer.stock === old?.stock
          return { ...offer, scenes: old?.scenes, sceneChecks: old?.sceneChecks, confirmedAt: old?.confirmedAt || now.toISOString(),
            priceConfirmedAt: offer.price || offer.priceOnRequest || offer.variants.some(variant => variant.price) ? now.toISOString() : undefined,
            priceSource: offer.priceSource || (offer.price || offer.priceOnRequest ? 'owner' : undefined),
            stockSource: offer.stock === 'unknown' ? undefined : offer.stockSource || 'owner',
            stockCheckedAt: offer.stock === 'unknown' ? undefined : available ? offer.stockCheckedAt || old?.stockCheckedAt : now.toISOString(),
          }
        })
        const ids = new Set(confirmed.map(offer => offer.id))
        const merged = [...prior.filter(offer => !ids.has(offer.id)), ...confirmed]
        tooManyHeroes = merged.filter(offer => !offer.removedAt && offer.focus === 'hero').length > 3
        if (tooManyHeroes) return null
        const next = { ...live, brandInfo: { ...live.brandInfo, offerWebsite: verifiedWebsite || live.brandInfo.offerWebsite,
          offerWebsiteReviews: live.brandInfo.offerWebsiteReviews?.filter(offer => !ids.has(offer.id)),
          offerFocusGuess: guess ?? live.brandInfo.offerFocusGuess, offers: merged } }
        const existing = (live.calendar || []).filter(post => post.id.startsWith(`offer-intro:${requestId}:`))
        posts = existing.length || !initial ? existing : draftOfferPosts(next, confirmed, requestId, now)
        return { ...next, calendar: existing.length || !posts.length ? live.calendar : [...(live.calendar || []), ...posts] }
      })
      if (tooManyHeroes) return fail('Choose up to three Hero offers across the catalog.')
      if (saved) {
        const awaiting = confirmed.filter(offer => !offer.detailListConfirmed && !offer.detailList.length && sceneRefs(offer).length).slice(0, 4)
        if (awaiting.length) after(() => Promise.allSettled(awaiting.map(offer => saveSuggestedDetails(brandId, offer))))
      }
      return saved ? Response.json({ offers: confirmed, posts }) : fail('The offer cards could not be saved. Try again.', 503)
    }
    if (method === 'website' && typeof payload.url === 'string' && payload.ownsDomain === true) {
      const website = ownerSite(payload.url, doc.brandInfo.website)
      return Response.json({ offers: await readWebsite(website), website: website.href })
    }
    if (method === 'sheet' && typeof payload.text === 'string' && payload.text.length <= 150_000) {
      const offers = parseSpreadsheet(payload.text, now)
      return offers.length ? Response.json({ offers }) : fail('No rows found. Paste name, price, link and stock columns.')
    }
    if (method === 'photos') {
      const parsed = photoInput.safeParse(payload.photos)
      if (!parsed.success) return fail('Choose up to 12 JPG, PNG, or WebP product photos at a time.')
      if (parsed.data.some(photo => !ownBrandMedia(photo.url, access.userId!, brandId))) return fail('Upload these photos through this brand’s library first.')
      return Response.json({ offers: await offersFromPhotos(parsed.data.map(photo => ({ readUrl: photo.url, storedUrl: photo.url, owner: photo.own }))) })
    }
    if (method === 'instagram') {
      const connection = await getConnection(brandId, 'meta')
      if (!connection?.igUserId) return fail('Connect your brand Instagram account, or upload photos instead.')
      const url = new URL(`https://graph.facebook.com/v25.0/${encodeURIComponent(connection.igUserId)}/media`)
      url.search = new URLSearchParams({ fields: 'id,media_type,media_url,children{media_type,media_url}', limit: '15' }).toString()
      const response = await fetch(url, { headers: { Authorization: `Bearer ${connection.accessToken}` }, signal: AbortSignal.timeout(10_000) })
      type Media = { media_type: string; media_url: string; children?: { data?: Media[] } }
      const result = response.ok ? await response.json() as { data?: Media[] } : null
      const images = (result?.data || []).flatMap(item => item.media_type === 'CAROUSEL_ALBUM' ? item.children?.data || [] : [item])
        .filter(item => item.media_type === 'IMAGE' && webLink.safeParse(item.media_url).success).slice(0, 12)
      if (!images.length) return fail('No images were available from the connected Instagram account. Upload photos instead.')
      return Response.json({ offers: await offersFromPhotos(images.map(item => ({ readUrl: item.media_url, storedUrl: item.media_url, owner: true }))) })
    }
    if (method === 'menu') {
      const file = form?.get('file')
      if (!(file instanceof File)) return fail('Choose a menu photo or PDF.')
      const offers = await offersFromMenu(await readImages(file))
      return offers.length ? Response.json({ offers }) : fail('No menu lines found. Try a clearer image or paste a spreadsheet.')
    }
    if (method === 'shopify') {
      const shop = await getShopConnection(brandId)
      if (!shop) return fail('Shopify is unavailable. Connect a store or try the photos path.')
      const offers = await shopProducts(shop)
      return offers.length ? Response.json({ offers }) : fail('Your store has no active products. Add one in Shopify or try the photos path.')
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : ''
    const safe = /^(?:Can’t read|Use your own|No active|Check the name|Close the quoted|Choose a PDF|Use a menu|Image reading is unavailable|Some photos|Shopify could not be read)/u.test(detail)
    return fail(safe ? detail : 'This import could not finish. Try again, or use photos, manual entry or a spreadsheet.', 422)
  }
  return fail('Choose an import method and provide the requested details.')
})
