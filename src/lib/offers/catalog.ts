import { computePostTextFingerprint } from '@/lib/verification-status'
import { z } from 'zod'

const text = z.string().trim().max(500)
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const timestamp = z.iso.datetime()
export const webLink = z.url({ protocol: /^https?$/ }).max(2000)
const source = z.enum(['store', 'website', 'owner'])
export const stockSchema = z.enum(['in', 'low', 'out', 'unknown', 'made_to_order', 'one_of_a_kind'])
export const photoSchema = z.object({
  id: text.min(1), url: webLink, role: z.enum(['main', 'detail', 'in-use']),
  grade: z.enum(['use_as_is', 'use_after_cleanup', 'not_usable']), ownPhoto: z.boolean(),
  rightsConfirmed: z.boolean().optional(), reshootTip: text.optional(),
  beforeAfter: z.boolean().optional(), consent: z.boolean().optional(),
})
const sceneSchema = z.object({ id: text, url: webLink, model: text, checkedAt: timestamp, approvedAt: timestamp.optional(),
  picturePlacement: z.object({ layout: z.enum(['top-left', 'bottom-band', 'split', 'big-number', 'quote']), textSpace: text }).optional(),
  variantId: text.optional(), placement: z.enum(['worn', 'held', 'in use', 'in a setting']).optional(), referenceKey: text, aiMade: z.boolean(), author: z.literal('claude').optional() })
export type OfferScene = z.infer<typeof sceneSchema>
export const offerDetailSchema = z.object({ feature: text.min(1), value: text.min(1), exact: z.boolean() })
export const offerSchema = z.object({
  id: text.min(1), name: text.min(1), type: z.enum(['product', 'service', 'bundle', 'event']),
  description: text.optional(), category: text.optional(), targetSegment: text.optional(),
  price: text.optional(), priceSource: source.optional(), priceConfirmedAt: timestamp.optional(), priceOnRequest: z.boolean().default(false),
  variants: z.array(z.object({ id: text.min(1), name: text.min(1), photoIds: z.array(text), stock: stockSchema,
    price: text.optional(), stockCheckedAt: timestamp.optional() })).max(250).default([]),
  photos: z.array(photoSchema).max(100).default([]),
  stock: stockSchema.default('unknown'), stockSource: source.optional(), stockCheckedAt: timestamp.optional(), link: webLink.optional(),
  claimsAllowed: z.array(text).default([]), claimsBanned: z.array(text).default([]),
  focus: z.enum(['hero', 'push', 'normal', 'rest']).default('normal'),
  window: z.object({ start: date.optional(), end: date.optional() }).optional(),
  marginBand: z.enum(['high', 'normal', 'low']).optional(),
  duration: text.optional(), included: z.array(text).default([]), bookingLink: webLink.optional(), timing: text.optional(), leadTime: text.optional(),
  detailList: z.array(offerDetailSchema).max(40).default([]),
  detailListConfirmed: z.boolean().default(false), confirmedAt: timestamp.optional(), removedAt: timestamp.optional(),
  scenes: z.array(sceneSchema).optional(),
  sceneChecks: z.array(z.object({ id: text, model: text, at: timestamp, passed: z.boolean(), issue: text.optional() })).optional(),
  lastSellingConfirmedAt: timestamp.optional(),
  sourceId: text.optional(), language: text.optional(), noTracking: z.boolean().optional(), allowClickTracking: z.boolean().optional(),
})
export type Offer = z.infer<typeof offerSchema>
export type OfferPhoto = z.infer<typeof photoSchema>
export type OfferStock = z.infer<typeof stockSchema>
export type OfferSelection = { offerId: string; variantId?: string; photoId?: string; angle?: string; price?: string }

type LegacyItem = { name: string; description?: string; features?: string[]; deliverables?: string[]; priceRange?: string; targetSegment?: string }
type CatalogInput = { offers?: Offer[]; productImages?: Array<{ id: string; url: string; linkedProductName?: string }> }

export function readOffers(info?: CatalogInput | null): Offer[] {
  if (!info) return []
  if (info.offers) return info.offers
  const legacy = info as CatalogInput & { productCatalog?: LegacyItem[]; serviceOfferings?: LegacyItem[] }
  return ([['product', legacy.productCatalog], ['service', legacy.serviceOfferings]] as const).flatMap(([type, items]) =>
    (items || []).filter(item => item.name?.trim()).map((item, index) => ({
      ...newOffer(`legacy:${type}:${index}`, item.name, type), description: item.description,
      targetSegment: item.targetSegment, price: item.priceRange, priceSource: item.priceRange ? 'owner' : undefined,
      claimsAllowed: item.features || [], included: item.deliverables || [],
      photos: (info.productImages || []).filter(photo => photo.linkedProductName === item.name && webLink.safeParse(photo.url).success)
        .map(photo => ({ id: photo.id, url: photo.url, role: 'main', grade: 'use_after_cleanup', ownPhoto: true })),
    })))
}

export function newOffer(id: string, name: string, type: Offer['type'] = 'product'): Offer {
  return { id, name, type, stock: 'unknown', focus: 'normal', priceOnRequest: false, claimsAllowed: [], claimsBanned: [],
    variants: [], photos: [], included: [], detailList: [], detailListConfirmed: false }
}

export function available(offer: Offer, day: string) {
  return !offer.removedAt && offer.stock !== 'out' && offer.focus !== 'rest' &&
    (!offer.window?.start || day >= offer.window.start) && (!offer.window?.end || day <= offer.window.end) &&
    (offer.focus !== 'push' || Boolean(offer.window?.start && offer.window.end))
}

export function usablePhoto(photo: OfferPhoto) {
  return photo.grade !== 'not_usable' && (photo.ownPhoto || photo.rightsConfirmed === true) && (!photo.beforeAfter || photo.consent === true)
}

export function sceneRefs(offer: Offer, variantId?: string) {
  const variant = offer.variants.find(item => item.id === variantId)
  if (variantId && !variant) return []
  const photos = offer.photos.filter(photo => photo.ownPhoto && usablePhoto(photo) && (!variant || variant.photoIds.includes(photo.id)))
  return [...new Map(photos.map(photo => [photo.url, photo])).values()].slice(0, 5)
}

export function referenceKey(offer: Offer, variantId?: string) {
  return computePostTextFingerprint({ outerCaption: JSON.stringify([variantId, sceneRefs(offer, variantId).map(photo => photo.url), offer.detailList]) })
}

export function approvedOfferScenes(offer: Offer, variantId?: string) {
  if (!offer.detailListConfirmed) return []
  const key = referenceKey(offer, variantId)
  return (offer.scenes || []).filter(scene => scene.approvedAt && scene.referenceKey === key && scene.variantId === variantId)
}

export function selectPhoto(offer: Offer, variantId?: string) {
  const variant = offer.variants.find(item => item.id === variantId)
  const eligible = offer.photos.filter(photo => usablePhoto(photo) && (!variantId || variant?.photoIds.includes(photo.id)))
  return eligible.find(photo => photo.role === 'main') || eligible[0]
}

export function selectedPrice(offer: Offer, variantId?: string) {
  if (offer.priceOnRequest || !offer.priceConfirmedAt) return undefined
  return offer.variants.find(variant => variant.id === variantId)?.price || offer.price
}

export function checkedStock(offer: Offer, variantId?: string, now = Date.now()) {
  const variant = offer.variants.find(item => item.id === variantId)
  const stock = variant?.stock ?? offer.stock
  const at = Date.parse(variant ? variant.stockCheckedAt || '' : offer.stockCheckedAt || '')
  return stock === 'made_to_order' || (['in', 'low'].includes(stock) && at <= now && now - at < 86_400_000)
}

export function offerFacts(offer: Offer, variantId?: string) {
  const price = selectedPrice(offer, variantId)
  const variant = offer.variants.find(item => item.id === variantId)
  return [offer.name, offer.description, offer.priceOnRequest && offer.confirmedAt ? 'DM for price' : price,
    variant ? variant.name : offer.variants.map(item => item.name).join(', '), offer.link, offer.bookingLink,
    offer.duration, offer.timing, offer.leadTime, ...offer.included, ...offer.claimsAllowed,
    ...(offer.detailListConfirmed ? offer.detailList.map(detail => detail.value) : [])].filter((value): value is string => Boolean(value))
}
