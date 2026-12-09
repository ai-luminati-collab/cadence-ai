import { canonicalOfferLink, linkPattern, trimLink } from '@/lib/sales/links'
import type { BrandData, CalendarPost } from '@/stores/brand'
import { reelAutopilotAllowed } from '../reels/catalog'
import { extractArtboardText } from '../image-text'
import { approvedOfferScenes, available, checkedStock, offerFacts, readOffers, selectPhoto, selectedPrice, usablePhoto, type Offer, type OfferSelection } from './catalog'

export const scarcity = /\b(?:only \d+ left|(?:only |just )?(?:a )?few (?:\p{L}+ )?left|(?:only |just )\d+ (?:\p{L}+ )?left|\d+ (?:pieces|pcs|units|items) left|low stock|almost sold out|selling (?:fast|out)|going fast|limited stock|limited (?:pieces|quantit(?:y|ies)|units)|last chance|while stocks? last|hurry|act now|running out|grab (?:it|yours) before|stock is limited)\b/iu
const stockLanguage = /\b(?:in stock|out of stock|sold out|available now|still available|made to order|back in stock|pre[- ]?order)\b/iu
// Discounts and promotions must come from the Offer card (claimsAllowed), never from the writer.
const promotion = /\b(?:limited[- ]time offer|limited offer|early access|flash (?:offer|sale)|black friday|cyber monday|use code|free gift|buy[- ]one[- ]get[- ]one|\d{1,3}\s?%\s?(?:off|discount)|flat \d+|(?:buy|get) (?:one|1|two|2) (?:get )?(?:one|1|two|2)? ?free|bogo|free (?:shipping|delivery)|discounted|on sale|sale (?:ends|price|now|is live)|clearance|coupon|promo code|cashback)\b/iu

// Money is compared by amount and currency, so "Rs. 4,999", "INR 4999" and "₹4,999" are the same price,
// and cue words ("Price: 3999", "@ 3999", "3999/-", "for just 3,999") are caught even without a currency.
const currencyWord = String.raw`(?:USD|EUR|GBP|INR|CAD|AUD|AED|JPY|CHF|SGD|NZD|Rs\.?|rupees?|dirhams?|dollars?|euros?|pounds?)`
const amount = String.raw`(\d[\d,]*(?:\.\d+)?)`
const notAQuantity = String.raw`(?!\s*(?:hours?|hrs?|mins?|minutes?|days?|weeks?|months?|years?|am|pm|people|persons?|pieces|pcs|items|units|kg|g|gm|ml|l|ltr|cm|mm|m|inch(?:es)?|ft|%)\b)`
const moneyPatterns = [
  { re: new RegExp(String.raw`(\p{Sc}|\b${currencyWord}(?=\s*\d))\s*${amount}`, 'giu'), cur: 1, num: 2 },
  { re: new RegExp(String.raw`\b${amount}\s*(\p{Sc}|${currencyWord}\b)`, 'giu'), cur: 2, num: 1 },
  { re: new RegExp(String.raw`(?:\bpric(?:e|ed|es)\b(?:\s*(?:is|at|of))?\s*[:\-–]?|\bcosts?\b|@|\bfor (?:just|only)\b|\bat (?:just|only)\b|\bstarting (?:at|from)\b)\s*${amount}${notAQuantity}`, 'giu'), cur: 0, num: 1 },
  { re: new RegExp(String.raw`\b${amount}\s*\/-`, 'giu'), cur: 0, num: 1 },
]
const currencyCode = (token = '') => {
  const t = token.toLowerCase().replace(/\.$/, '')
  if (!t) return undefined
  if (/^(?:₹|rs|inr|rupees?)$/u.test(t)) return 'INR'
  if (/^(?:€|eur|euros?)$/u.test(t)) return 'EUR'
  if (/^(?:£|gbp|pounds?)$/u.test(t)) return 'GBP'
  if (/^(?:aed|dirhams?)$/u.test(t)) return 'AED'
  if (/^(?:\$|dollars?)$/u.test(t)) return '$'
  if (/^(?:¥|jpy)$/u.test(t)) return 'JPY'
  return t.toUpperCase()
}
const dollarCodes = new Set(['USD', 'CAD', 'AUD', 'SGD', 'NZD'])
const sameCurrency = (a?: string, b?: string) => !a || !b || a === b || a === '$' && dollarCodes.has(b) || b === '$' && dollarCodes.has(a)
export function moneyMentions(text: string) {
  return moneyPatterns.flatMap(({ re, cur, num }) => [...text.matchAll(re)].map(match => ({
    raw: match[0], value: Number(match[num].replace(/,/g, '')), currency: cur ? currencyCode(match[cur]) : undefined,
  }))).filter(item => Number.isFinite(item.value))
}
export const pickOfferQuestion = 'Which Offer card is this post about?'
export const unlinkedOfferHold = 'Choose the Offer card this post is about.'

export function hasOfferClaims(text: string): boolean {
  return Boolean(moneyMentions(text).length || promotion.test(text) || scarcity.test(text) ||
    stockLanguage.test(text) || /\b(?:dm|message) (?:us )?for (?:the )?price\b/iu.test(text))
}

export function postOfferText(post: Partial<CalendarPost>): string {
  return [post.outerCaption, ...Object.values(post.platformCaptions || {}), post.innerCopyHeadline, post.innerCopySubcopy,
    ...((post.carouselSlides || []).map(slide => [slide.headline, slide.body].join(' '))),
    ...(post.reel?.onScreenText ?? (post.reelShootSheet?.shots || []).flatMap(shot => [shot.onScreenText, shot.spokenLine])),
    post.reel ? undefined : extractArtboardText(post.codeArtboardHtml)].filter(Boolean).join('\n')
}

function priceMatches(cardPrice: string, mention: { value: number; currency?: string }) {
  const card = moneyMentions(cardPrice)
  const values = card.length ? card : [...cardPrice.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map(match => ({ value: Number(match[0].replace(/,/g, '')), currency: undefined }))
  return values.some(item => item.value === mention.value && sameCurrency(item.currency, mention.currency))
}
const fold = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ')

export function offerOnPost(offers: Offer[], post: Pick<CalendarPost, 'topic' | 'offerSelection'>): Offer | undefined {
  if (post.offerSelection) return offers.find(offer => offer.id === post.offerSelection?.offerId)
  const topic = fold(post.topic || '')
  const matches = offers.filter(offer => RegExp(`(?:^|[^\\p{L}\\p{N}])${fold(offer.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^\\p{L}\\p{N}])`, 'u').test(topic))
  return matches.length === 1 ? matches[0] : undefined
}

const wordIn = (name: string, text: string) => {
  const needle = fold(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return Boolean(needle) && RegExp(`(?:^|[^\\p{L}\\p{N}])${needle}(?:$|[^\\p{L}\\p{N}])`, 'u').test(text)
}

/**
 * Picks the Offer card a post is about, so the owner is never asked "Which Offer card is this post about?".
 * Order: the topic names one offer, the brand has one offer, the copy names one offer, the copy's price
 * matches one offer, then the offer the brand is pushing, then the first offer on the list.
 */
export function autoOfferFor(offers: Offer[], post: Partial<CalendarPost>): Offer | undefined {
  const live = offers.filter(offer => !offer.removedAt && offer.name?.trim())
  const confirmed = live.filter(offer => offer.confirmedAt)
  const pool = confirmed.length ? confirmed : live
  if (!pool.length) return undefined
  const byTopic = offerOnPost(pool, { topic: post.topic || '', offerSelection: undefined })
  if (byTopic) return byTopic
  if (pool.length === 1) return pool[0]
  const text = fold([post.topic, postOfferText(post)].filter(Boolean).join(' '))
  const named = pool.filter(offer => wordIn(offer.name, text))
  if (named.length === 1) return named[0]
  const mentions = moneyMentions(text)
  const priced = pool.filter(offer => offer.price && mentions.some(mention => priceMatches(offer.price!, mention)))
  if (priced.length === 1) return priced[0]
  const candidates = named.length ? named : pool
  return candidates.find(offer => offer.focus === 'push') || candidates[0]
}

export function autoOfferSelection(offer: Offer): OfferSelection {
  const photo = selectPhoto(offer)
  return { offerId: offer.id, photoId: photo?.id, price: selectedPrice(offer) }
}

export function offerWriterContext(offer: Offer, post: Pick<CalendarPost, 'offerSelection'>) {
  const variant = post.offerSelection?.variantId
  return `OFFER CARD FOR THIS POST: ${offerFacts(offer, variant).join(' | ')}. Use only these facts for prices, variants, sizes, offers and links. ${offer.priceOnRequest && offer.confirmedAt ? 'DM for price is the owner’s exact instruction.' : 'Do not add contact instructions.'} ${checkedStock(offer, variant) ? `Stock state: ${offer.variants.find(item => item.id === variant)?.stock || offer.stock}.` : 'Omit stock, scarcity and urgency claims.'} ${offer.claimsBanned.length ? `Never use these claims: ${offer.claimsBanned.join(' | ')}.` : ''} Never infer size, fit or how the product sits from a photo.`
}

export function offerCopyIssues(offer: Offer, selection: CalendarPost['offerSelection'], copy: string, media: string[] = [], now = Date.now(),
  options: { allowUnavailableVariant?: boolean } = {}) {
  const issues: string[] = []
  const variant = offer.variants.find(item => item.id === selection?.variantId)
  const price = selectedPrice(offer, variant?.id)
  const amounts = moneyMentions(copy)
  if (amounts.some(mention => !price || !priceMatches(price, mention)) ||
      /\b(?:dm|message) (?:us )?for (?:the )?price\b/iu.test(copy) && !(offer.priceOnRequest && offer.confirmedAt)) {
    issues.push('The price in the post must match the confirmed Offer card.')
  }
  if (scarcity.test(copy) && (!checkedStock(offer, variant?.id, now) || (variant?.stock || offer.stock) !== 'low')) {
    issues.push('Remove scarcity or urgency wording unless low stock was checked within 24 hours.')
  }
  const promos = [...copy.matchAll(new RegExp(promotion.source, 'giu'))].map(match => match[0])
  if (promos.some(promo => !offer.claimsAllowed.some(claim => fold(claim).includes(fold(promo))))) {
    issues.push('Remove the discount or offer unless it is on the Offer card.')
  }
  const quantities = [...copy.matchAll(/\b(?:only )?\d+ (?:units? |items? )?left\b/giu)].map(match => match[0].toLowerCase())
  if (quantities.some(quantity => !offer.claimsAllowed.some(claim => claim.toLowerCase().includes(quantity)))) {
    issues.push('Remove the exact number remaining unless the Offer card confirms that quantity.')
  }
  const advertisedAvailability = /\b(?:in stock|available now|still available|back in stock|made to order)\b/iu.test(copy)
  if (advertisedAvailability && !checkedStock(offer, variant?.id, now)) issues.push('Remove the availability claim until stock is checked.')
  if (selection?.variantId && (!variant || variant.stock === 'out' && !options.allowUnavailableVariant) || variant && offer.variants.some(item => item.id !== variant.id &&
      !fold(variant.name).includes(fold(item.name)) && fold(copy).includes(fold(item.name)))) {
    issues.push('Use the selected available variant from the Offer card.')
  }
  const statedVariant = [...copy.matchAll(/\b(?:variant|colou?r|size|flavou?r)\s*:\s*([^.!?;\n]+)/giu)].map(match => fold(match[1]))
  if (statedVariant.some(value => !offer.variants.some(item => fold(item.name) === value))) issues.push('Use a variant listed on the Offer card.')
  const destinations = new Set([offer.link, offer.bookingLink].flatMap(link => link ? [canonicalOfferLink(link)] : []))
  if ([...copy.matchAll(linkPattern)].some(match => !destinations.has(canonicalOfferLink(trimLink(match[0]))))) {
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
  if (!reelAutopilotAllowed(brand, post) || !post.offerSelection &&
      (post.verificationReport?.mediaHasOfferClaims || hasOfferClaims(postOfferText(post)))) return false
  if (!offer) return !post.offerSelection
  const variantId = post.offerSelection?.variantId
  if (!post.reel && post.generatedImageUrl && !approvedOfferScenes(offer, variantId).some(scene => scene.url === post.generatedImageUrl)) return false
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
  copy = [copy, postOfferText({ ...post, outerCaption: undefined, platformCaptions: undefined })].filter(Boolean).join('\n')
  const dependsOnSource = post.verificationReport?.mediaHasOfferClaims || hasOfferClaims(copy)
  if (!post.offerSelection && dependsOnSource) return unlinkedOfferHold
  if (!card) return post.offerSelection ? 'This offer was removed. Choose another offer before publishing.' : null
  const variantId = post.offerSelection?.variantId
  const source = await Promise.resolve().then(() => options.source ? options.source(card) : card).catch(() => undefined)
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
