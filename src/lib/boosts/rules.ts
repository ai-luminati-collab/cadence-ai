import { z } from 'zod'
import type { BrandData, CalendarPost } from '@/stores/brand'
import { available, checkedStock, readOffers, selectedPrice, type Offer } from '@/lib/offers/catalog'
import { offerCopyIssues, postOfferText } from '@/lib/offers/checks'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { median } from '@/lib/agents/learning'
import type { AgentItem } from '@/lib/agents/state'

export const boostsEnabled = () => process.env.BLANC_BOOSTS_ENABLED?.trim() === 'true'
export const dayMs = 86_400_000
export const boostPlatforms = ['instagram', 'facebook'] as const
export const boostObjectives = ['engagement', 'profile', 'traffic', 'messages'] as const
export const boostAudience = z.object({
  country: z.string().regex(/^[A-Z]{2}$/),
  ageMin: z.number().int().min(18).max(65),
}).strict()
export const boostInput = z.object({
  objective: z.enum(boostObjectives), dailyBudget: z.number().int().min(1).max(10_000_000),
  days: z.number().int().min(1).max(14), audience: boostAudience,
}).strict()
type BoostInput = z.infer<typeof boostInput>
export type BoostPlatform = typeof boostPlatforms[number]
export type BoostQuote = BoostInput & {
  platform: BoostPlatform; externalId: string; accountId: string; accountName: string; pageId: string;
  instagramId?: string; currency: string; market: string; targetCost: number; monthlyCap: number;
  sourceDigest: string; title: string; url?: string; startsAt: string; endsAt: string;
  reach: [number, number] | null; warnings: string[]; offerId: string; price: string; destination?: string;
  copy: string; tracking: boolean; firstParty: boolean; paidUrl?: string;
}
export type BoostInsights = { spend: number; reach: number | null; results: number | null; negative: number | null }

export function budgetDefaults(currency: string, market: string, minimum: number) {
  // Amounts are in the billing currency, before conversion to minor units.
  const major: Record<string, number> = { INR: 300, JPY: 500, KRW: 6000, IDR: 75000, VND: 120000,
    BRL: 20, MXN: 80, PHP: 220, ZAR: 75, THB: 150, TWD: 150, HUF: 1600, CLP: 4500, COP: 18000 }
  const amount = currency === 'USD' && ['IN', 'PH', 'ID', 'VN'].includes(market) ? 3 : major[currency] ?? 5
  return { dailyBudget: Math.max(minimum, amount * currencyFactor(currency)), days: 3 }
}

export function currencyFactor(currency: string) {
  return 10 ** new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits!
}

export const specialCategories = ['credit / financial services', 'employment', 'housing', 'social issues / elections / politics'] as const
export const restrictions = ['health claims', 'before/after', 'weight loss', 'alcohol', 'financial products', 'dating'] as const
const specialPatterns = [
  /\b(?:credit cards?|loan|lending|mortgage|financing|credit repair|buy now pay later|insurance quote|financial services)\b/iu,
  /\b(?:hiring|job openings?|apply for (?:a |the )?job|recruitment|vacanc(?:y|ies)|employment opportunit)\w*/iu,
  /\b(?:apartments? for rent|for rent|houses? for sale|homes? for sale|housing|real estate listings?|property for sale|rental property)\b/iu,
  /\b(?:elections?|vote for|voter|political|politics|referendum|political party|social issues|immigration policy|abortion|gun control|climate policy)\b/iu,
]
const restrictedPatterns = [
  /\b(?:health claim|clinically (?:tested|proven)|clinical results?|heal(?:s|ing)?|treats?|cures?|supplements?)\b/iu,
  /\bbefore\s*(?:and|&|\/|[-\u2013])\s*after\b/iu,
  /\b(?:weight loss|lose weight|slimming|fat burn\w*|diet pills?)\b/iu,
  /\b(?:alcohol|wine|beer|vodka|whisk[ey]+|cocktails?|gin|spirits)\b/iu,
  /\b(?:investments?|crypto\w*|stocks and shares|financial products|insurance|forex)\b/iu,
  /\b(?:dating|singles event|matchmaking)\b/iu,
]
export function boostPolicy(post: CalendarPost, offer: Offer, copy: string, now: number) {
  const text = [copy, postOfferText(post), post.topic, offer.name, offer.category, offer.description].filter(Boolean).join('\n')
  return {
    text,
    blocks: [
      ...specialCategories.filter((_, i) => specialPatterns[i].test(text)).map(category => 'Meta special category is blocked: ' + category + '.'),
      ...offerCopyIssues(offer, post.offerSelection, [copy, postOfferText(post)].join('\n'), [], now),
    ],
    warnings: restrictions.filter((name, i) => restrictedPatterns[i].test(text) ||
      (name === 'before/after' && offer.photos.some(photo => photo.id === post.offerSelection?.photoId && photo.beforeAfter))),
  }
}

export function boostPauseReason(quote: Pick<BoostQuote, 'dailyBudget' | 'days' | 'targetCost'>, current: BoostInsights | null,
  previous: BoostInsights | null, offerHold?: string | null) {
  if (offerHold) return offerHold
  if (!current) return null
  if (current.spend * 10 >= quote.dailyBudget * quote.days * 3 && current.results !== null &&
    (current.results === 0 || current.spend > 3 * quote.targetCost * current.results)) return 'Cost per result passed 3× your target.'
  if (current.negative !== null && current.negative - (previous?.negative ?? 0) >= 3) return 'Meta reported at least 3 new negative actions since the last check.'
  return null
}

function firstDayLikes(post: CalendarPost) {
  const published = Date.parse(post.publishResults?.[normalizePublishPlatformKey(post.platform)]?.at || post.publishedAt || '')
  const snapshot = post.performanceMetrics?.snapshots?.find(sample => sample.type === '24h' &&
    Date.parse(sample.capturedAt) >= published && Date.parse(sample.capturedAt) <= published + dayMs)
  return snapshot && Number.isFinite(snapshot.likes) && snapshot.likes >= 0 ? snapshot.likes : null
}

export function boostSuggestions(brand: BrandData, now: Date, tracked: ReadonlySet<string> = new Set()): AgentItem[] {
  const known = new Set((brand.agentItems || []).filter(item => item.id.startsWith('boost-suggest:')).map(item => item.id))
  const recent = (brand.agentItems || []).filter(item => known.has(item.id) && Date.parse(item.createdAt) > now.getTime() - 7 * dayMs)
  const slots = Math.max(0, 2 - recent.length)
  if (!slots) return []
  const offers = readOffers(brand.brandInfo)
  const posts = brand.calendar || []
  const candidates = posts.flatMap(post => {
    const id = 'boost-suggest:' + post.id
    const platform = normalizePublishPlatformKey(post.platform)
    const offer = offers.find(card => card.id === post.offerSelection?.offerId)
    const at = Date.parse(post.publishResults?.[platform]?.at || post.publishedAt || '')
    const age = now.getTime() - at
    const day = now.toISOString().slice(0, 10)
    const likes = firstDayLikes(post)
    const stock = offer?.variants.find(variant => variant.id === post.offerSelection?.variantId)?.stock || offer?.stock
    if (known.has(id) || !['instagram', 'facebook'].includes(platform) || post.format === 'Story' ||
      !post.publishResults?.[platform]?.externalId || post.publishResults[platform].status !== 'published' ||
      !(age >= 0 && age <= 7 * dayMs) || likes === null ||
      !offer?.confirmedAt || !['in', 'low'].includes(stock || '') || !['hero', 'push'].includes(offer.focus) || !available(offer, day) ||
      !checkedStock(offer, post.offerSelection?.variantId, now.getTime()) || !selectedPrice(offer, post.offerSelection?.variantId)) return []
    const history = posts.filter(other => other.format === post.format && normalizePublishPlatformKey(other.platform) === platform &&
      Date.parse(other.publishResults?.[platform]?.at || other.publishedAt || '') < at)
      .sort((a, b) => (b.publishResults?.[platform]?.at || b.publishedAt || '').localeCompare(a.publishResults?.[platform]?.at || a.publishedAt || ''))
      .flatMap(other => firstDayLikes(other) ?? []).slice(0, 10)
    const typical = median(history)
    if (history.length < 3 || !typical || likes < typical * 2.5) return []
    return [{ ratio: likes / typical, item: { id, agent: 'learning' as const, postId: post.id, createdAt: now.toISOString(),
      summary: `Consider boosting ${offer.name}. It earned ${likes} likes in its first 24 hours, ${(likes / typical).toFixed(1)}× your usual ${typical} for this format.`,
      boostPlatform: platform as BoostPlatform } }]
  })
  return candidates.sort((a, b) => Number(tracked.has(b.item.postId)) - Number(tracked.has(a.item.postId)) || b.ratio - a.ratio)
    .slice(0, slots).map(candidate => candidate.item)
}
