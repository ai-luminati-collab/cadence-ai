import type { BrandData, CalendarPost } from '@/stores/brand'
import { available, readOffers, selectPhoto, selectedPrice, type Offer } from './catalog'

const angles = ['in use', 'detail', 'customer question', 'how it’s made', 'who it’s for', 'FAQ', 'comparison']
const focusOrder = ['hero', 'hero', 'push', 'hero', 'normal'] as const
const goal = (offer: Offer) => offer.focus === 'hero' ? 3 : offer.focus === 'push' ? 1 : 1

export function offerForSlot(offers: Offer[], history: CalendarPost[], day: string) {
  const eligible = offers.filter(offer => offer.confirmedAt && available(offer, day) &&
    (!offer.variants.length || offer.variants.some(variant => variant.stock !== 'out')))
  if (!eligible.length) return
  const historyByDay = history.filter(post => post.date <= day && post.offerSelection).sort((a, b) => a.date.localeCompare(b.date))
  const attempted = new Map(historyByDay.map((post, index) => [post.offerSelection!.offerId, index]))
  const preferred = focusOrder[historyByDay.length % focusOrder.length]
  const ordered = [...eligible].sort((a, b) => (attempted.get(a.id) ?? -1) - (attempted.get(b.id) ?? -1))
  const offer = ordered.find(candidate => candidate.focus === preferred) ||
    [...ordered].sort((a, b) => goal(b) - goal(a))[0]
  const priorAngles = historyByDay.filter(post => post.offerSelection?.offerId === offer.id).length
  const angle = eligible.length <= 5 ? angles[priorAngles % angles.length] : undefined
  const variants = offer.variants.filter(variant => variant.stock !== 'out' && selectPhoto(offer, variant.id))
  const variant = variants.length ? variants[priorAngles % variants.length] : undefined
  const photo = selectPhoto(offer, variant?.id)
  return { offer, selection: { offerId: offer.id, variantId: variant?.id, photoId: photo?.id, angle, price: selectedPrice(offer, variant?.id) }, photo }
}

export function draftOfferPosts(brand: BrandData, offers: Offer[], requestId: string, now: Date): CalendarPost[] {
  const history = [...(brand.calendar || [])]
  const posts: CalendarPost[] = []
  const platform = brand.brandInfo?.platforms[0] || 'Instagram'
  for (let offset = 0; offset < 28 && posts.length < 3; offset++) {
    const day = new Date(now.getTime() + 86_400_000 * offset).toISOString().slice(0, 10)
    if (history.some(post => post.date === day && (post.platform === platform || post.platforms?.includes(platform)))) continue
    const row = offerForSlot(offers, history, day)
    if (!row) continue
    const { offer, selection, photo } = row
    const variant = offer.variants.find(item => item.id === selection.variantId)?.name
    const facts = [variant, offer.timing, offer.duration, offer.leadTime, selection.price || (offer.priceOnRequest ? 'DM for price' : undefined),
      offer.bookingLink || offer.link].filter(Boolean)
    const headline = variant ? `${offer.name} · ${variant}` : offer.name
    const post: CalendarPost = {
      id: `offer-intro:${requestId}:${posts.length}`, date: day, platform, format: platform === 'Instagram' || photo ? 'Static' : 'Text',
      pillar: 'Offer', topic: `${headline}${selection.angle ? ` · ${selection.angle}` : ''}`, offerSelection: selection,
      outerCaption: [headline, ...facts.filter(fact => fact !== variant)].join('\n'), innerCopyHeadline: headline,
      uploadedPhotoUrl: photo?.url, needsDetails: offer.type === 'event' && !offer.timing,
      automaticMissingFacts: offer.type === 'event' && !offer.timing ? ['event or session timing'] : undefined, stage2Ready: true, productionStatus: 'ready', agentDraft: true,
      deliverableMode: photo || platform === 'Instagram' ? 'photo_required' : 'text_only',
      ...(!photo && platform === 'Instagram' ? { assetBrief: `Take a sharp, well-lit photo of ${offer.name} in front of a plain background.` } : {}),
    }
    posts.push(post)
    history.push(post)
  }
  return posts
}

export function focusReview(brand: BrandData, results?: ReadonlyMap<string, { clicks: number; leads: number; orders: number }>) {
  const offers = readOffers(brand.brandInfo).filter(offer => !offer.removedAt && offer.confirmedAt)
  if (!offers.length) return undefined
  const candidates = offers.flatMap(offer => {
    if (['low', 'out'].includes(offer.stock)) return [{ id: offer.id, text: `${offer.name} has ${offer.stock === 'low' ? 'low' : 'no'} stock. Consider Rest.`, rank: 3 }]
    const result = !offer.noTracking && results?.get(offer.id)
    if (result && (result.orders || result.leads || result.clicks)) {
      const details = [result.clicks ? result.clicks + ' link clicks' : '', result.leads ? result.leads + ' inbox leads' : '',
        result.orders ? result.orders + ' Shopify orders' : ''].filter(Boolean)
      const suggestion = result.orders || result.leads ? 'Consider Hero.' : 'Review whether to keep its focus.'
      return [{ id: offer.id, text: `${offer.name} had ${details.join(', ')} (tracked in the last 30 days). ${suggestion}`,
        rank: result.orders ? 2.9 : result.leads ? 2.7 : 2.2 }]
    }
    const evidence = brand.agentItems?.findLast(item => item.evidence?.result === 'winner' && !item.undoneAt &&
      brand.calendar?.some(post => post.id === item.postId && post.offerSelection?.offerId === offer.id))
    if (evidence) {
      const angle = brand.calendar?.find(post => post.id === evidence.postId)?.offerSelection?.angle
      return [{ id: offer.id, text: `${offer.name}${angle ? ` (${angle})` : ''} beat its usual ${evidence.evidence?.metric}. Consider Hero.`, rank: 2 }]
    }
    const ongoing = !['store', 'website'].includes(offer.priceSource || '') && (!offer.lastSellingConfirmedAt ||
      Date.parse(offer.lastSellingConfirmedAt) < Date.now() - 30 * 86_400_000)
    return [{ id: offer.id, text: ongoing ? `Still selling ${offer.name}?` : `${offer.name} is marked ${offer.focus}.`, rank: 1, stillSelling: ongoing }]
  }).sort((a, b) => b.rank - a.rank)
  return (candidates.length ? candidates : offers.filter(offer => offer.focus === 'hero').map(offer => ({ id: offer.id, text: `${offer.name} is a Hero.` }))).slice(0, 3)
}
