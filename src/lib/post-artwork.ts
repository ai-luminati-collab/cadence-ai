import type { BrandData, CalendarPost } from '@/stores/brand'
import { usesPostPicture, channelArtworkUrls, pictureInputs, postDesign, sameArtworkUrls } from './post-design'
import { approvedOfferScenes, readOffers, usablePhoto } from './offers/catalog'
import { offerOnPost } from './offers/checks'
import { seal, open, sha256 } from './server/secret-box'

export interface FinishedPictures {
  key: string
  urls: string[]
  source?: string
  proof: string
  author?: 'claude'
}

export function currentArtworkKey(brand: BrandData, post: CalendarPost) {
  return sha256(pictureInputs(brand, post))
}

export function artworkOfferSource(brand: BrandData, post: CalendarPost) {
  const offer = offerOnPost(readOffers(brand.brandInfo), post)
  if (!offer && !post.offerSelection) return
  const url = postDesign(brand, post).photo
  const variant = post.offerSelection?.variantId
  if (!offer?.confirmedAt || offer.removedAt || !url
    || variant && !offer.variants.some(item => item.id === variant)) throw new Error('Choose a product photo from the offer before making this picture.')
  const photos = offer.photos.filter(photo => usablePhoto(photo)
    && (!variant || offer.variants.find(item => item.id === variant)?.photoIds.includes(photo.id)))
  if (!photos.some(photo => photo.url === url) && !approvedOfferScenes(offer, variant).some(scene => scene.url === url)) {
    throw new Error('Choose a photo that belongs to this offer and its selected variant.')
  }
  return url
}

const context = (brandId: string, postId: string) => JSON.stringify(['finished-post-pictures-v1', brandId, postId])
const content = ({ key, urls, source, author }: Omit<FinishedPictures, 'proof'>) =>
  JSON.stringify(author ? [key, urls, source ?? null, author] : [key, urls, source ?? null])

export function claudeArtworkKey(brand: BrandData, post: CalendarPost) {
  const offer = offerOnPost(readOffers(brand.brandInfo), post)
  const clean = { ...post, designPlan: undefined, designPlanHash: undefined, generatedImageUrl: undefined, picturePlacement: undefined }
  return sha256(JSON.stringify([
    'claude-post-artwork-v1', pictureInputs(brand, clean), post.offerSelection, offer?.photos, offer?.variants,
    (brand.brandInfo?.productImages || []).map(({ id, url, linkedProductName }) => [id, url, linkedProductName]),
    brand.visualKit?.approvedAt, post.kitVersion ?? brand.chatOnboarding?.brandKit?.version, post.topic, post.conceptSummary, post.assetBrief,
  ]))
}

export function attestArtwork(brand: BrandData, post: CalendarPost, urls: string[]): FinishedPictures {
  const data = { key: currentArtworkKey(brand, post), urls, source: artworkOfferSource(brand, post) }
  return { ...data, proof: seal(content(data), context(brand.id, post.id)) }
}

export function attestClaudeArtwork(brand: BrandData, post: CalendarPost, urls: string[], source?: string): FinishedPictures {
  const data = { key: claudeArtworkKey(brand, post), urls, source, author: 'claude' as const }
  return { ...data, proof: seal(content(data), context(brand.id, post.id)) }
}

export function checkedArtwork(brand: BrandData, post: CalendarPost): FinishedPictures | undefined {
  const data = post.finishedPictures
  if (!data || !Array.isArray(data.urls) || !data.urls.length || data.urls.length > 20
    || !data.urls.every(url => typeof url === 'string' && url.startsWith('https://'))
    || typeof data.proof !== 'string' || data.key !== (data.author === 'claude' ? claudeArtworkKey(brand, post) : currentArtworkKey(brand, post))) return
  try {
    if (data.author !== 'claude' && data.source !== artworkOfferSource(brand, post)) return
    if (open(data.proof, context(brand.id, post.id)) === content(data)) return data
  } catch { /* The offer or its selected product photo changed. */ }
}

export function deliveredArtwork(brand: BrandData, post: CalendarPost, platform: string, urls: string[]) {
  const artwork = checkedArtwork(brand, post)
  return artwork && sameArtworkUrls(channelArtworkUrls(artwork.urls, platform), urls) ? artwork : undefined
}

const isComposed = (url: string) => {
  try { return new URL(url).pathname.split('/').includes('studio-artwork') }
  catch { return false }
}

/** Map the exact authorized output back to its product source for the existing offer checks. */
export function resolvePublishArtwork(brand: BrandData, post: CalendarPost, platform: string, urls: string[], expectFinished = false) {
  const artwork = deliveredArtwork(brand, post, platform, urls)
  if (artwork && (artwork.author === 'claude' || !brand.id.startsWith('brand_chat_'))) return { ok: true, artwork, sourceUrls: artwork.source ? [artwork.source] : urls } as const
  if (expectFinished || urls.some(isComposed) || brand.id.startsWith('brand_chat_') && usesPostPicture(post, brand.brandInfo?.industry)) {
    return { ok: false, error: 'The picture changed or could not be checked. Open the post to review it again.' } as const
  }
  // Older scheduled and manually published posts may still carry their original product photo.
  return { ok: true, sourceUrls: urls, artwork: undefined } as const
}
