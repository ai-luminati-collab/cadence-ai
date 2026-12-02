import type { SupabaseClient } from '@supabase/supabase-js'
import { offerSalesSignals, readSalesActivity } from '@/lib/sales/results'
import type { BrandChatThread, BrandData } from '@/stores/brand'
import type { AgentItem } from '@/lib/agents/state'
import { agentBudget } from '@/lib/agents/ai-budget'
import { available, readOffers } from '@/lib/offers/catalog'
import { offerOnPost } from '@/lib/offers/checks'
import { focusReview } from '@/lib/offers/planning'
import { savedFacts } from '@/lib/required-facts'
import { stripLongDashes } from '@/lib/text-hygiene'
import library from '../../knowledge-base/moments/cases.json' with { type: 'json' }
import { dayMs, isoDay, monthStart, momentKey, statedMonths, sweepMoments, type Market, type Moment } from './sources'
import { judgeScore, hardSkip, scoreMoments, totalScore, type MomentScore } from './scoring'

// Old brand documents can still contain the first version of a Moments suggestion.
export interface MomentSuggestion {
  name: string
  date: string
  from: string
  until: string
  angle: string
  risk: string
  fit: number
  timing: number
  riskScore: number
  crowding: number
  restrictedNames: string[]
}
export interface ShortlistedMoment {
  key: string
  moment: Moment
  score: MomentScore
}
export interface MomentCard extends ShortlistedMoment {
  date?: string
  from?: string
  until?: string
  offerId?: string
  offerName?: string
  proof?: { text: string; source?: string }
}
export const MOMENTS_THREAD_ID = 'blanc:moment-menus'
export type MomentChoice = 'add' | 'campaign' | 'skip' | 'next'
export interface MomentChoiceRecord {
  choice: MomentChoice
  year: number
  chosenAt: string
  postIds?: string[]
}
export interface MomentSettings {
  shortlist?: { window: string; moments: ShortlistedMoment[]; pending?: Array<{ moment: Moment; attempts: number }>; unavailable?: number }
  choices?: Record<string, MomentChoiceRecord>
  dates?: Record<string, string>
}

declare module '@/stores/brand' {
  interface BrandData { moments?: MomentSettings }
  interface BrandInfo { markets?: Market[] }
  interface NiksChatMessage { momentMenuId?: string }
}

export function brandMarkets(brand: BrandData): Market[] {
  if (brand.brandInfo?.markets?.length) return brand.brandInfo.markets
  if (brand.brandInfo?.market) return [brand.brandInfo.market]
  const text = [brand.brandInfo?.name, brand.brandInfo?.industry, ...(brand.brandInfo?.primaryAudiences || []), brand.brandInfo?.website].join(' ')
  const markets: Array<[Market, RegExp]> = [
    ['india', /\b(?:india|indian)\b|\.in(?:\/|\s|$)/i],
    ['us', /\b(?:united states|u\.s\.|usa)\b/i],
    ['uk', /\b(?:united kingdom|british|england)\b|\.uk(?:\/|\s|$)/i],
    ['uae', /\b(?:uae|united arab emirates|dubai)\b|\.ae(?:\/|\s|$)/i],
    ['eu', /\b(?:europe|european union|france|germany)\b|\.(?:eu|fr|de)(?:\/|\s|$)/i],
    ['australia', /\b(?:australia|australian)\b|\.au(?:\/|\s|$)/i],
  ]
  const found = markets.flatMap(([market, pattern]) => pattern.test(text) ? [market] : [])
  return found.length ? found : ['global']
}

export function sourceUrl(source: string | undefined) {
  return source?.match(/https:\/\/[^\s)]+/u)?.[0]
}

export function referenceCases(entry: Moment, brand: BrandData) {
  const markets = brandMarkets(brand)
  const tokens = (value: string) => [...new Set(momentKey(value).split(' ').filter(word =>
    word.length > 2 && !['the','day','and','season','week','event','campaign','with','brand'].includes(word)))]
  const names = tokens(entry.name)
  const profile = new Set(tokens([brand.brandInfo?.industry, ...(brand.brandInfo?.coreProducts || []), ...(entry.categories || [])].join(' ')))
  return library.cases.flatMap(example => {
    const overlap = tokens(example.moment).filter(word => names.includes(word)).length
    if (!overlap || !sourceUrl(example.link) || !example.ideaToReuse.trim()) return []
    const local = markets.includes(example.market.toLowerCase() as Market) || markets.some(market => (example.country || '').toLowerCase().includes(market))
    const category = tokens(example.category).some(word => profile.has(word))
    return [{ example, weight: 8 * overlap + 4 * Number(example.size === 'small') + 3 * Number(local) + 2 * Number(category) }]
  }).sort((a, b) => b.weight - a.weight).slice(0, 3).map(row => row.example)
}

export const momentFacts = (brand: BrandData) => savedFacts({ brandInfo: brand.brandInfo || {}, claimBank: brand.claimBank })

const scoreOrder = (moment: Moment, year: number) => moment.date?.slice(0, 7) ||
  [...statedMonths(moment.confirmBy, year), ...statedMonths(moment.dateRule, year)].sort()[0] || ''

export function momentMenuWaitingForSweep(brand: BrandData, now: Date) {
  const shortlist = brand.moments?.shortlist
  const next = isoDay(monthStart(now, 1)).slice(0, 7)
  return shortlist?.window === isoDay(monthStart(now)).slice(0, 7) && shortlist.pending?.some(({ moment }) =>
    moment.date ? moment.date.startsWith(next) :
      [...statedMonths(moment.confirmBy, Number(next.slice(0, 4))), ...statedMonths(moment.dateRule, Number(next.slice(0, 4)))].includes(next))
}

export async function runMomentSweep(brand: BrandData, now: Date) {
  const window = isoDay(monthStart(now)).slice(0, 7)
  const previous = brand.moments?.shortlist?.window === window ? brand.moments.shortlist : undefined
  const facts = momentFacts(brand)
  const pending = (previous?.pending || (previous ? [] : sweepMoments(brandMarkets(brand), now)
    .sort((a, b) => scoreOrder(a, now.getUTCFullYear()).localeCompare(scoreOrder(b, now.getUTCFullYear())))
    .map(moment => ({ moment, attempts: 0 })))).filter(({ moment }) => !hardSkip(moment, facts))
  const shortlist = [...(previous?.moments || [])]
  let unavailable = previous?.unavailable || 0
  const remaining = pending.slice(9)
  const batches = [pending.slice(0, 3), pending.slice(3, 6), pending.slice(6, 9)].filter(batch => batch.length)
  const results = await Promise.allSettled(batches.map(batch => scoreMoments(facts, batch.map(row => row.moment))))
  const budget = agentBudget.getStore()
  const deadlineReached = budget?.deadline !== undefined && budget.deadline - Date.now() < 1500
  for (const [batchIndex, result] of results.entries()) {
    for (const [index, { moment, attempts }] of batches[batchIndex].entries()) {
      const score = result.status === 'fulfilled' ? result.value[index] : null
      if (!score) {
        if (budget?.exhausted) remaining.push({ moment, attempts })
        else if (deadlineReached && attempts < 2) remaining.push({ moment, attempts: attempts + 1 })
        else unavailable++
        continue
      }
      if (judgeScore(moment, score, facts) === 'skip' || !score.angle.trim() ||
        /\b(?:use|show|add|copy|recreate) (?:an? |the )?(?:official |team |event )?(?:logo|trophy|footage|celebrity photo)\b/i.test(score.angle)) continue
      const concise = (value: string, limit: number) => stripLongDashes(value).replace(/\s+/g, ' ').trim().slice(0, limit)
      shortlist.push({ key: momentKey(moment.name), moment, score: { ...score,
        reason: concise(score.reason, 190), angle: concise(score.angle, 210), production: concise(score.production, 145),
      } })
    }
  }
  const summary = remaining.length ? 'Saved Moments scores. The remaining dates will be checked in the next run.'
    : unavailable ? 'Saved a partial Moments shortlist. Some dates could not be scored.' : 'Saved the six-month Moments shortlist.'
  return { summary, change: (live: BrandData) => {
    const latest = live.moments?.shortlist
    if (latest?.window === window && JSON.stringify(latest) !== JSON.stringify(previous)) return live
    return { ...live, moments: { ...live.moments, shortlist: { window, moments: shortlist, pending: remaining, unavailable } } }
  } }
}

export function buildMonthlyMenu(brand: BrandData, now: Date, results?: ReturnType<typeof offerSalesSignals>): AgentItem | null {
  const next = isoDay(monthStart(now, 1)).slice(0, 7)
  const year = Number(next.slice(0, 4))
  const today = isoDay(now)
  const keys = new Set<string>()
  const facts = momentFacts(brand)
  const cards = [...(brand.moments?.shortlist?.moments || [])].sort((a, b) => totalScore(b.score) - totalScore(a.score)).flatMap(entry => {
    const { key, moment, score } = entry
    if (judgeScore(moment, score, facts) === 'skip' || keys.has(key) || brand.moments?.choices?.[key]?.year === year) return []
    const date = brand.moments?.dates?.[key + ':' + year] || moment.date
    if (date ? date <= today || !date.startsWith(next) :
      ![...statedMonths(moment.confirmBy, year), ...statedMonths(moment.dateRule, year)].includes(next)) return []
    // A publishable recommendation needs both a linked calendar source and real case evidence.
    const calendarSource = sourceUrl(moment.source)
    const [example] = referenceCases(moment, brand)
    const evidenceSource = sourceUrl(example?.link)
    if (!calendarSource || !example || !evidenceSource) return []
    keys.add(key)
    const eligible = readOffers(brand.brandInfo).filter(offer => offer.confirmedAt && available(offer, date || next + '-01'))
    const match = offerOnPost(eligible, { topic: score.angle })
    return [{
      offerId: match?.id, offerName: match?.name,
      ...entry, date, ...(date ? { from: [today, isoDay(new Date(Date.parse(date) - moment.leadTimeDays * dayMs))].sort()[1], until: date } : {}),
      proof: { text: stripLongDashes(example.brand + ' · ' + example.ideaToReuse).slice(0, 220), source: evidenceSource },
    } satisfies MomentCard]
  }).slice(0, 5)
  const review = focusReview(brand, results)
  if (!cards.length && !review?.length) return null
  return { id: 'moments-menu:' + next, agent: 'moments', createdAt: now.toISOString(),
    summary: cards.length ? 'Next month: ' + cards.map(card => stripLongDashes(card.moment.name)).join(', ') : 'Still your focus?', momentMenu: { month: next, cards, focusReview: review } }
}

export async function runMomentMenu(brand: BrandData, now: Date, admin?: SupabaseClient) {
  const results = admin ? offerSalesSignals(await readSalesActivity(admin, brand.id, now, 30)) : undefined
  const menu = buildMonthlyMenu(brand, now, results)
  if (!menu) return { summary: 'No suitable moments with sources next month.' }
  return { summary: 'Prepared the monthly Moments menu.', items: [menu], change: (live: BrandData) => {
    const threads = live.chatThreads || []
    const existing = threads.find(thread => thread.id === MOMENTS_THREAD_ID)
    if (existing?.messages.some(message => message.id === menu.id)) return live
    const thread: BrandChatThread = {
      id: MOMENTS_THREAD_ID, title: 'Moments', scopeLabel: 'Monthly menus', createdAt: existing?.createdAt || menu.createdAt,
      updatedAt: menu.createdAt, messages: [...(existing?.messages || []), {
        id: menu.id, momentMenuId: menu.id, mode: 'blanc', role: 'niks', deskLabel: 'Moments',
        content: menu.summary, createdAt: menu.createdAt,
      }],
    }
    return { ...live, chatThreads: [thread, ...threads.filter(item => item.id !== thread.id)] }
  } }
}
