import type { BrandData } from '@/stores/brand'
import type { AgentItem } from '@/lib/agents/state'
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
  proof?: { text: string; source?: string }
}
export type MomentChoice = 'add' | 'campaign' | 'skip' | 'next'
export interface MomentChoiceRecord {
  choice: MomentChoice
  year: number
  chosenAt: string
  postIds?: string[]
}
export interface MomentSettings {
  shortlist?: { window: string; moments: ShortlistedMoment[] }
  choices?: Record<string, MomentChoiceRecord>
  dates?: Record<string, string>
}

declare module '@/stores/brand' {
  interface BrandData { moments?: MomentSettings }
  interface BrandInfo { markets?: Market[] }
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
  const tokens = (value: string) => momentKey(value).split(' ').filter(word => word.length > 2 && !['the','day','and','season','week'].includes(word))
  const names = tokens(entry.name)
  const profile = new Set(tokens([brand.brandInfo?.industry, ...(brand.brandInfo?.coreProducts || []), ...(entry.categories || [])].join(' ')))
  return library.cases.flatMap(example => {
    const overlap = tokens(example.moment).filter(word => names.includes(word)).length
    if (!overlap) return []
    const local = markets.includes(example.market.toLowerCase() as Market) || markets.some(market => (example.country || '').toLowerCase().includes(market))
    const category = tokens(example.category).some(word => profile.has(word))
    return [{ example, weight: 8 * overlap + 4 * Number(example.size === 'small') + 3 * Number(local) + 2 * Number(category) }]
  }).sort((a, b) => b.weight - a.weight).slice(0, 3).map(row => row.example)
}

export async function runMomentSweep(brand: BrandData, now: Date) {
  const candidates = sweepMoments(brandMarkets(brand), now).filter(moment => !hardSkip(moment))
  const facts = savedFacts({ brandInfo: brand.brandInfo || {}, claimBank: brand.claimBank })
  const shortlist: ShortlistedMoment[] = []
  let failedBatches = 0
  for (let start = 0; start < candidates.length; start += 9) {
    const batches = Array.from({ length: 3 }, (_, index) => candidates.slice(start + index * 3, start + index * 3 + 3))
      .filter(batch => batch.length)
    const results = await Promise.allSettled(batches.map(batch => scoreMoments(facts, batch)))
    for (const [batchIndex, result] of results.entries()) {
      if (result.status === 'rejected' || result.value.every(score => !score)) { failedBatches++; continue }
      for (const [index, moment] of batches[batchIndex].entries()) {
        const score = result.value[index]
        if (!score || judgeScore(moment, score) === 'skip' || typeof score.reason !== 'string' ||
          typeof score.angle !== 'string' || /\b(?:use|show|add|copy|recreate) (?:an? |the )?(?:official |team |event )?(?:logo|trophy|footage|celebrity photo)\b/i.test(score.angle) ||
          typeof score.production !== 'string') continue
        const concise = (value: string, limit: number) => stripLongDashes(value).replace(/\s+/g, ' ').trim().slice(0, limit)
        shortlist.push({ key: momentKey(moment.name), moment, score: { ...score,
          reason: concise(score.reason, 190), angle: concise(score.angle, 210), production: concise(score.production, 145),
        } })
      }
    }
  }
  if (candidates.length && failedBatches === Math.ceil(candidates.length / 3)) throw new Error('The moment shortlist could not be scored.')
  const window = isoDay(monthStart(now)).slice(0, 7)
  return { summary: failedBatches ? 'Saved a partial Moments shortlist. Some dates could not be scored.' : 'Saved the six-month Moments shortlist.', change: (live: BrandData) => ({
    ...live, moments: { ...live.moments, shortlist: { window, moments: shortlist } },
  }) }
}

export function buildMonthlyMenu(brand: BrandData, now: Date): AgentItem | null {
  const next = isoDay(monthStart(now, 1)).slice(0, 7)
  const year = Number(next.slice(0, 4))
  const today = isoDay(now)
  const keys = new Set<string>()
  const cards = [...(brand.moments?.shortlist?.moments || [])].sort((a, b) => totalScore(b.score) - totalScore(a.score)).flatMap(entry => {
    const { key, moment, score } = entry
    if (hardSkip(moment) || judgeScore(moment, score) === 'skip' || keys.has(key) || brand.moments?.choices?.[key]?.year === year) return []
    const date = brand.moments?.dates?.[key + ':' + year] || moment.date
    if (date ? date <= today || !date.startsWith(next) :
      ![...statedMonths(moment.confirmBy, year), ...statedMonths(moment.dateRule, year)].includes(next)) return []
    const [example] = referenceCases(moment, brand)
    keys.add(key)
    return [{
      ...entry, date, ...(date ? { from: [today, isoDay(new Date(Date.parse(date) - moment.leadTimeDays * dayMs))].sort()[1], until: date } : {}),
      proof: example ? { text: stripLongDashes(example.brand + ' · ' + example.ideaToReuse).slice(0, 220), source: sourceUrl(example.link) } : undefined,
    } satisfies MomentCard]
  }).slice(0, 5)
  if (!cards.length) return null
  return { id: 'moments-menu:' + next, agent: 'moments', createdAt: now.toISOString(),
    summary: 'Next month: ' + cards.map(card => stripLongDashes(card.moment.name)).join(', '), momentMenu: { month: next, cards } }
}

export async function runMomentMenu(brand: BrandData, now: Date) {
  const menu = buildMonthlyMenu(brand, now)
  return { summary: menu ? 'Prepared the monthly Moments menu.' : 'No suitable moments next month.', items: menu ? [menu] : [] }
}
