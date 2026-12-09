import type { CalendarPost } from '@/stores/brand'
import { newOffer, webLink, type Offer, type OfferPhoto } from './catalog'
import { PRICE_QUESTION } from '../required-fact-copy'

export interface OnboardingOfferDraft {
  id: string
  name: string
  type: Offer['type']
  importedOffer?: Offer
}

const SKIP_REPLY = /\b(just write|skip|leave it out|bas likh)\b/i
const BUNDLE_WORDS = /\b(bundle|kit|pack|combo|box|starter set|gift set|trio|duo|value set)\b/i
const EVENT_WORDS = /\b(workshop|webinar|event|retreat|meetup|conference|summit|pop[- ]?up|festival|live session|masterclass|open house)\b/i
const SERVICE_WORDS = /\b(service|consulting|consultation|coaching|audit|agency|therapy|salon|spa|cleaning|maintenance|repair|mentoring|training|tutoring|massage|facial|haircut|retainer|management|treatment|styling|session|design package|advisory)\b/i
const SERVICE_INDUSTRY = /\b(consulting|agency|salon|clinic|coaching|legal|accounting|dental|plumbing|photography|therapy|wellness studio|fitness studio|hospitality|cleaning|repair)\b/i

function foldName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * Picks a sensible default offer type from the item name and brand research.
 * Always defaults to 'product' when unsure.
 */
export function inferOfferType(
  name: string,
  research?: { industry?: string; summary?: string } | null
): Offer['type'] {
  const clean = (name || '').trim()
  if (BUNDLE_WORDS.test(clean)) return 'bundle'
  if (EVENT_WORDS.test(clean)) return 'event'
  if (SERVICE_WORDS.test(clean)) return 'service'
  const context = [research?.industry || '', research?.summary || ''].join(' ')
  if (SERVICE_INDUSTRY.test(context) && !/\b(coffee|roast|tea|shirt|bottle|cream|serum|app|software|desktop|workspace|device|bag|shoe|candle|snack|drink|oil|supplement)\b/i.test(clean)) {
    return 'service'
  }
  return 'product'
}

/**
 * Seeds Step 7 editable offer drafts from research coreProducts and any already-saved offers.
 */
export function seedOnboardingOfferDrafts(
  coreProducts: string[],
  existingOffers: Offer[],
  research?: { industry?: string; summary?: string } | null
): OnboardingOfferDraft[] {
  const activeExisting = existingOffers.filter((o) => !o.removedAt)
  const existingByName = new Map(activeExisting.map((o) => [foldName(o.name), o]))
  const seen = new Set<string>()
  const out: OnboardingOfferDraft[] = []

  const add = (rawName: string, fallbackType?: Offer['type'], idPrefix = 'draft') => {
    const clean = rawName.trim()
    const key = foldName(clean)
    if (!clean || seen.has(key)) return
    seen.add(key)
    const match = existingByName.get(key)
    out.push({
      id: match?.id || `${idPrefix}_${out.length + 1}_${key.replace(/[^a-z0-9]+/g, '').slice(0, 12) || 'item'}`,
      name: clean,
      type: match?.type || fallbackType || inferOfferType(clean, research),
    })
  }

  for (const name of coreProducts) {
    add(name)
  }
  for (const offer of activeExisting) {
    add(offer.name, offer.type, 'existing')
  }

  return out
}

/**
 * Merges newly imported offers into the current Step 7 drafts without duplicating names.
 */
export function mergeImportedIntoDrafts(
  current: OnboardingOfferDraft[],
  imported: Offer[]
): OnboardingOfferDraft[] {
  const next = [...current]
  const indexByName = new Map(next.map((item, idx) => [foldName(item.name), idx]))

  for (const offer of imported) {
    const clean = offer.name.trim()
    const key = foldName(clean)
    if (!clean) continue
    const existingIdx = indexByName.get(key)
    if (existingIdx !== undefined) {
      // Enrich the matching draft with the imported details while keeping one row
      next[existingIdx] = {
        ...next[existingIdx],
        type: offer.type || next[existingIdx].type,
        importedOffer: offer,
      }
    } else {
      indexByName.set(key, next.length)
      next.push({
        id: offer.id,
        name: clean,
        type: offer.type,
        importedOffer: offer,
      })
    }
  }
  return next
}

/**
 * Turns kept Step 7 drafts into new Offer cards ready for POST /api/offers (method: 'confirm', initial: false).
 * - Never duplicates an offer that already exists with the same name (case-insensitive).
 * - Never deletes or modifies existing saved offers.
 * - Removed names are simply absent from drafts and are not created.
 */
export function buildNewOffersFromOnboardingDrafts(
  drafts: OnboardingOfferDraft[],
  existingOffers: Offer[],
  makeId: () => string = () =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `onboarding:${crypto.randomUUID()}`
      : `onboarding:${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
): Offer[] {
  const existingNames = new Set(
    existingOffers
      .filter((o) => !o.removedAt)
      .map((o) => foldName(o.name))
      .filter(Boolean)
  )
  const existingIds = new Set(existingOffers.map((o) => o.id))
  const seen = new Set<string>()
  const created: Offer[] = []

  for (const draft of drafts) {
    const cleanName = draft.name.trim().slice(0, 500)
    const key = foldName(cleanName)
    if (!cleanName || seen.has(key) || existingNames.has(key)) continue
    seen.add(key)

    if (draft.importedOffer) {
      const id = existingIds.has(draft.importedOffer.id) ? makeId() : draft.importedOffer.id
      existingIds.add(id)
      created.push({
        ...draft.importedOffer,
        id,
        name: cleanName,
        type: draft.type,
      })
    } else {
      const id = makeId()
      existingIds.add(id)
      created.push(newOffer(id, cleanName, draft.type))
    }
  }

  return created
}

/**
 * Checks whether the post's pending question state unambiguously asks ONLY for the price.
 * Matches on the exact question from required-facts.ts (`PRICE_QUESTION`) or the exact
 * single missing field `'price'` returned by assessPost. Never guesses when multiple
 * questions are pending.
 */
export function isSolePriceQuestion(
  post: Pick<CalendarPost, 'pendingQuestions' | 'pendingQuestionFields' | 'needsDetails' | 'automaticMissingFacts'>
): boolean {
  const pending = (post.pendingQuestions || []).map((q) => q.trim()).filter(Boolean)
  const fields = (post.pendingQuestionFields || []).map((f) => f.trim()).filter(Boolean)

  if (pending.length > 0) {
    if (pending.length !== 1) return false
    if (fields.length > 0) {
      return fields.length === 1 && fields[0] === 'price'
    }
    return pending[0] === PRICE_QUESTION
  }

  if (post.needsDetails) {
    const autoFields = (post.automaticMissingFacts || []).map((f) => f.trim()).filter(Boolean)
    return autoFields.length === 1 && autoFields[0] === 'price'
  }

  return false
}

/**
 * When a post is linked to exactly one offer (`post.offerSelection.offerId`) and the owner
 * answers that post's sole price question, returns the updated Offer ready to save through
 * POST /api/offers (`method: 'confirm'`, `initial: false`).
 * Returns null if the post is unlinked, multiple questions were pending, the question was not
 * the price question, or the reply is empty / a skip instruction.
 */
export function applyPriceAnswerToOffer(params: {
  post: Pick<
    CalendarPost,
    'offerSelection' | 'pendingQuestions' | 'pendingQuestionFields' | 'needsDetails' | 'automaticMissingFacts'
  >
  offers: Offer[]
  answer: string
  now?: string
}): Offer | null {
  const offerId = params.post.offerSelection?.offerId
  if (!offerId) return null
  if (!isSolePriceQuestion(params.post)) return null

  const price = params.answer.trim().slice(0, 500)
  if (!price || SKIP_REPLY.test(price)) return null

  const offer = params.offers.find((item) => item.id === offerId && !item.removedAt)
  if (!offer) return null

  return ownerPriceUpdate(offer, price, params.post.offerSelection?.variantId, params.now)
}

/**
 * Sets an owner-given price on one offer, or on one of its variants. Used by the studio
 * (optimistic copy) and by POST /api/offers method 'remember' (the saved copy).
 */
export function ownerPriceUpdate(offer: Offer, rawPrice: string, variantId?: string, now?: string): Offer | null {
  const price = rawPrice.trim().slice(0, 500)
  if (!price) return null
  const confirmedAt = now || new Date().toISOString()

  if (variantId) {
    const hasVariant = offer.variants.some((v) => v.id === variantId)
    if (!hasVariant) return null
    return {
      ...offer,
      priceOnRequest: false,
      priceSource: 'owner',
      priceConfirmedAt: confirmedAt,
      variants: offer.variants.map((v) => (v.id === variantId ? { ...v, price } : v)),
    }
  }

  return {
    ...offer,
    price,
    priceOnRequest: false,
    priceSource: 'owner',
    priceConfirmedAt: confirmedAt,
  }
}

/**
 * Adds an owner-uploaded product photo from a linked post onto the offer's photos list.
 * - Uses role 'main' if the offer has no main photo yet, otherwise 'in-use'.
 * - Uses the existing photo grading result when available.
 * - When no grading result is available, marks it 'use_as_is' ONLY if `ownPhotoTicked` is true;
 *   otherwise returns null (does not add the photo).
 */
export function applyUploadedPhotoToOffer(params: {
  offer: Offer
  variantId?: string
  photoUrl: string
  ownPhotoTicked: boolean
  graded?: { grade: OfferPhoto['grade']; ownPhoto: boolean; reshootTip?: string } | null
  photoId?: string
}): { offer: Offer; photo: OfferPhoto } | null {
  if (!webLink.safeParse(params.photoUrl).success) return null

  const existing = params.offer.photos.find((p) => p.url === params.photoUrl)
  if (existing) {
    const updatedVariants = params.variantId
      ? params.offer.variants.map((v) =>
          v.id === params.variantId && !v.photoIds.includes(existing.id)
            ? { ...v, photoIds: [...v.photoIds, existing.id] }
            : v
        )
      : params.offer.variants
    return { offer: { ...params.offer, variants: updatedVariants }, photo: existing }
  }

  let grade: OfferPhoto['grade']
  let reshootTip: string | undefined

  if (params.graded) {
    if (!params.graded.ownPhoto) return null
    grade = params.graded.grade
    reshootTip = params.graded.reshootTip
  } else {
    if (!params.ownPhotoTicked) return null
    grade = 'use_as_is'
  }

  const hasMain = params.offer.photos.some((p) => p.role === 'main')
  const id =
    params.photoId ||
    `post-photo:${typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : Date.now()}`

  const photo: OfferPhoto = {
    id,
    url: params.photoUrl,
    role: hasMain ? 'in-use' : 'main',
    grade,
    ownPhoto: true,
    ...(reshootTip ? { reshootTip } : {}),
  }

  const variants = params.variantId
    ? params.offer.variants.map((v) =>
        v.id === params.variantId && !v.photoIds.includes(photo.id)
          ? { ...v, photoIds: [...v.photoIds, photo.id] }
          : v
      )
    : params.offer.variants

  return {
    offer: {
      ...params.offer,
      photos: [...params.offer.photos, photo].slice(0, 100),
      variants,
    },
    photo,
  }
}
