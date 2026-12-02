import type { BrandData, CalendarPost } from '@/stores/brand'
import { approvedOfferScenes, readOffers, referenceKey, usablePhoto, type Offer } from '@/lib/offers/catalog'
import type { ReelAsset } from './types'

export const reelsEnabled = () => process.env.BLANC_REELS_ENABLED === 'true'

export function reelPhotoSources(offer: Offer, variantId?: string) {
  const variant = offer.variants.find(item => item.id === variantId)
  return offer.photos.filter(photo => usablePhoto(photo) && (!variantId || variant?.photoIds.includes(photo.id)))
    .sort((a, b) => Number(b.role === 'main') - Number(a.role === 'main') || Number(b.grade === 'use_as_is') - Number(a.grade === 'use_as_is'))
}

export function reelOffer(brand: Pick<BrandData, 'brandInfo'>, post: Pick<CalendarPost, 'offerSelection'>) {
  return readOffers(brand.brandInfo).find(item => item.id === post.offerSelection?.offerId && item.confirmedAt && !item.removedAt)
}

export function validReelSources(brand: Pick<BrandData, 'brandInfo'>, post: CalendarPost, reel: ReelAsset) {
  const offer = reelOffer(brand, post)
  if (post.offerSelection && !offer) return false
  if (!offer) return !reel.offerReference && post.uploadedPhotoUrl === reel.sourceUrls[0]
  const variant = post.offerSelection?.variantId
  const allowed = new Set([...reelPhotoSources(offer, variant), ...approvedOfferScenes(offer, variant)].map(asset => asset.url))
  return reel.offerReference === referenceKey(offer, variant) && reel.sourceUrls.length > 0 &&
    reel.sourceUrls.every(url => allowed.has(url))
}

export function reelAutopilotAllowed(brand: Pick<BrandData, 'brandInfo'>, post: CalendarPost) {
  if (post.format !== 'Reel') return !post.reel
  return Boolean(post.reel?.approvedAt && validReelSources(brand, post, post.reel))
}

const reelAngles = ['how it’s made', 'in use', 'close-up detail', 'a customer', 'FAQ']
export function plannedReelAngle(brand: Pick<BrandData, 'brandInfo'>, offer: Offer, variantId: string | undefined,
  history: CalendarPost[], day: string) {
  const offers = readOffers(brand.brandInfo)
  const photos = offers.flatMap(item => reelPhotoSources(item))
  const anyClips = history.some(post => post.reel?.mode === 'owner')
  if (new Set(photos.map(photo => photo.url)).size < 3 && !anyClips) return
  if (!reelPhotoSources(offer, variantId).length) return
  const prior = history.filter(post => post.date <= day && post.offerSelection?.offerId === offer.id)
  return offers.filter(item => item.confirmedAt && !item.removedAt && item.focus !== 'rest').length <= 5
    ? reelAngles[prior.length % reelAngles.length] : 'showcase'
}
