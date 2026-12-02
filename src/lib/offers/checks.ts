import type { BrandData, CalendarPost } from '@/stores/brand'
import { approvedOfferScenes, available, checkedStock, offerFacts, readOffers, selectedPrice, usablePhoto, type Offer } from './catalog'

export const scarcity = /\b(?:only \d+ left|(?:only )?(?:a )?few left|low stock|almost sold out|selling fast|limited stock|last chance|while stocks? last|hurry|act now|running out|grab (?:it|yours) before|stock is limited)\b/iu
const stockLanguage = /\b(?:in stock|out of stock|sold out|available now|still available|made to order|back in stock|pre[- ]?order)\b/iu
const currencies = 'USD|EUR|GBP|INR|CAD|AUD|AED|JPY|CHF|SGD|NZD|Rs\\.?|rupees?|dirhams?|dollars?|euros?|pounds?'
const prices = new RegExp(`(?:\\p{Sc}|\\b(?:${currencies})(?=\\s*\\d))\\s*\\d[\\d,.]*(?:[–-]\\d[\\d,.]*)?|\\b\\d[\\d,.]*\\s*(?:\\p{Sc}|(?:${currencies})\\b)|\\b(?:priced at|costs?|price is)\\s+\\d[\\d,.]*`, 'giu')
const urlPattern = /(?:https?:\/\/|www\.)[^\s<>]+/giu
const fold = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ')
const canonical = (value: string) => {
  try { return new URL(value.replace(/^www\./i, 'https://www.')).href.replace(/\/$/, '') } catch { return '' }
}
const priceKey = (value: string) => fold(value).replace(/^(?:priced at|costs?|price is)\s+/, '').replace(/[.,](?=\s|$)/g, '').replace(/\s+/g, '')

export function offerOnPost(offers: Offer[], post: Pick<CalendarPost, 'topic' | 'offerSelection'>): Offer | undefined {
  if (post.offerSelection) return offers.find(offer => offer.id === post.offerSelection?.offerId)
  const topic = fold(post.topic || '')
  const matches = offers.filter(offer => RegExp(`(?:^|[^\\p{L}\\p{N}])${fold(offer.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^\\p{L}\\p{N}])`, 'u').test(topic))
  return matches.length === 1 ? matches[0] : undefined
}

export function offerWriterContext(offer: Offer, post: Pick<CalendarPost, 'offerSelection'>) {
  const variant = post.offerSelection?.variantId
  return `OFFER CARD FOR THIS POST: ${offerFacts(offer, variant).join(' | ')}. Use only these facts for prices, variants, sizes, offers and links. ${offer.priceOnRequest && offer.confirmedAt ? 'DM for price is the owner’s exact instruction.' : 'Do not add contact instructions.'} ${checkedStock(offer, variant) ? `Stock state: ${offer.variants.find(item => item.id === variant)?.stock || offer.stock}.` : 'Omit stock, scarcity and urgency claims.'} ${offer.claimsBanned.length ? `Never use these claims: ${offer.claimsBanned.join(' | ')}.` : ''} Never infer size, fit or how the product sits from a photo.`
}

export function offerCopyIssues(offer: Offer, selection: CalendarPost['offerSelection'], copy: string, media: string[] = [], now = Date.now()) {
  const issues: string[] = []
  const variant = offer.variants.find(item => item.id === selection?.variantId)
  const price = selectedPrice(offer, variant?.id)
  const amounts = [...copy.matchAll(prices)].map(match => match[0]).filter(value => /\d/.test(value))
  if (amounts.some(value => !price || ![priceKey(price), ...[...price.matchAll(prices)].map(match => priceKey(match[0]))].includes(priceKey(value))) ||
      /\b(?:dm|message) (?:us )?for (?:the )?price\b/iu.test(copy) && !(offer.priceOnRequest && offer.confirmedAt)) {
    issues.push('The price in the post must match the confirmed Offer card.')
  }
  if (scarcity.test(copy) && (!checkedStock(offer, variant?.id, now) || (variant?.stock || offer.stock) !== 'low')) {
    issues.push('Remove scarcity or urgency wording unless low stock was checked within 24 hours.')
  }
  const quantities = [...copy.matchAll(/\b(?:only )?\d+ (?:units? |items? )?left\b/giu)].map(match => match[0].toLowerCase())
  if (quantities.some(quantity => !offer.claimsAllowed.some(claim => claim.toLowerCase().includes(quantity)))) {
    issues.push('Remove the exact number remaining unless the Offer card confirms that quantity.')
  }
  const advertisedAvailability = /\b(?:in stock|available now|still available|back in stock|made to order)\b/iu.test(copy)
  if (advertisedAvailability && !checkedStock(offer, variant?.id, now)) issues.push('Remove the availability claim until stock is checked.')
  if (selection?.variantId && (!variant || variant.stock === 'out') || variant && offer.variants.some(item => item.id !== variant.id &&
      !fold(variant.name).includes(fold(item.name)) && fold(copy).includes(fold(item.name)))) {
    issues.push('Use the selected available variant from the Offer card.')
  }
  const statedVariant = [...copy.matchAll(/\b(?:variant|colou?r|size|flavou?r)\s*:\s*([^.!?;\n]+)/giu)].map(match => fold(match[1]))
  if (statedVariant.some(value => !offer.variants.some(item => fold(item.name) === value))) issues.push('Use a variant listed on the Offer card.')
  const destinations = new Set([offer.link, offer.bookingLink].flatMap(link => link ? [canonical(link)] : []))
  if ([...copy.matchAll(urlPattern)].some(match => !destinations.has(canonical(match[0].replace(/[).,!]+$/, ''))))) {
    issues.push('Every link must point to this offer’s confirmed listing or booking page.')
  }
  const photos = offer.photos.filter(photo => usablePhoto(photo) && (!variant || variant.photoIds.includes(photo.id)))
  const scenes = approvedOfferScenes(offer, variant?.id)
  if (selection?.photoId && !photos.some(photo => photo.id === selection.photoId) ||
      media.some(url => !photos.some(photo => photo.url === url) && !scenes.some(scene => scene.url === url))) {
    issues.push('Use a photo that belongs to this offer and its selected variant.')
  }
  if (scenes.some(scene => scene.aiMade && media.includes(scene.url)) && /\b(?:as seen on (?:the|our) model|fits like|fits (?:small|large|true to size)|runs (?:small|large)|sits (?:high|low|snug)|hugs your|falls to (?:the|your))\b/iu.test(copy)) {
    issues.push('Remove fit or sizing claims inferred from the AI scene.')
  }
  if (offer.claimsBanned.some(claim => claim && fold(copy).includes(fold(claim)))) issues.push('Remove the claim banned on the Offer card.')
  return issues
}

export function hasAiOfferMedia(brand: BrandData, post: CalendarPost, media: string[]) {
  const offer = offerOnPost(readOffers(brand.brandInfo), post)
  return Boolean(offer && approvedOfferScenes(offer, post.offerSelection?.variantId).some(scene => scene.aiMade && media.includes(scene.url)))
}

export function offerAutopilotAllowed(brand: BrandData, post: CalendarPost, now = Date.now()) {
  const offer = offerOnPost(readOffers(brand.brandInfo), post)
  if (!offer) return !post.offerSelection
  const variantId = post.offerSelection?.variantId
  if (post.generatedImageUrl && !approvedOfferScenes(offer, variantId).some(scene => scene.url === post.generatedImageUrl)) return false
  return Boolean(available(offer, post.date) && offer.stock !== 'one_of_a_kind' && selectedPrice(offer, variantId) && checkedStock(offer, variantId, now) &&
    offer.photos.some(photo => photo.ownPhoto && usablePhoto(photo) && photo.id === post.offerSelection?.photoId &&
      (!variantId || offer.variants.find(variant => variant.id === variantId)?.photoIds.includes(photo.id))))
}

export async function recheckOffer(brand: BrandData, post: CalendarPost, copy: string, media: string[], options: {
  now?: number; autopilot?: boolean; source?: (offer: Offer) => Promise<Offer | null>
} = {}): Promise<string | null> {
  const now = options.now ?? Date.now()
  const offers = readOffers(brand.brandInfo)
  const card = offerOnPost(offers, post)
  if (!card) return post.offerSelection ? 'This offer was removed. Choose another offer before publishing.' : null
  const variantId = post.offerSelection?.variantId
  const source = await Promise.resolve().then(() => options.source ? options.source(card) : card).catch(() => undefined)
  const dependsOnSource = [...copy.matchAll(prices)].length || scarcity.test(copy) || stockLanguage.test(copy) || /\b(?:dm|message) (?:us )?for (?:the )?price\b/iu.test(copy)
  if (source === undefined && (dependsOnSource || options.autopilot)) return `${card.name}: the source could not be reached. Check the price and stock before publishing.`
  if (source === null || card.removedAt || card.stock === 'out' || source?.removedAt || source?.stock === 'out') return `${card.name} is out of stock or removed. The post is on hold.`
  const current = source || card
  const today = new Date(now).toISOString().slice(0, 10)
  if (!available(card, today)) return `${card.name} is outside its promotion window or is marked Rest.`
  if (variantId && !current.variants.some(variant => variant.id === variantId && variant.stock !== 'out')) {
    return `${card.name}’s selected variant is out of stock or removed. The post is on hold.`
  }
  const oldPrice = post.offerSelection?.price || selectedPrice(card, variantId)
  const newPrice = selectedPrice(current, variantId)
  if (oldPrice !== newPrice) return `${card.name} price changed from ${oldPrice || 'unlisted'} to ${newPrice || 'unlisted'}. Check the draft again.`
  const confirmed = Date.parse(post.offerAvailableAt || '')
  if ([card.stock, current.stock].includes('one_of_a_kind') && (options.autopilot || !(confirmed <= now && now - confirmed < 15 * 60_000))) {
    return `${card.name} is one of a kind. Is it still available? Confirm before publishing.`
  }
  if (options.autopilot && !offerAutopilotAllowed({ ...brand, brandInfo: brand.brandInfo && { ...brand.brandInfo, offers: [current] } }, post, now)) {
    return `${card.name} does not meet the offer requirements for Autopilot.`
  }
  return offerCopyIssues({ ...card, stock: current.stock, stockCheckedAt: current.stockCheckedAt, variants: current.variants }, post.offerSelection, copy, media, now)[0] || null
}
