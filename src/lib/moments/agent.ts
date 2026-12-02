import type { BrandData } from '@/stores/brand'
import { runSpecialistJson } from '@/lib/agent-runtime'
import { savedFacts } from '@/lib/required-facts'
import { stripLongDashes } from '@/lib/text-hygiene'
import type { AgentItem } from '@/lib/agents/state'
import { calendarMoments, type Market, type Moment, type MomentSource } from './sources'

const dayMs = 86_400_000
const isoDay = (date: Date) => date.toISOString().slice(0, 10)
const restricted = /\b(?:tragedy|disaster|war|religion|religious|caste|protest|memorial|grief)\b/i
const noAffiliation = /\b(?:logo|official sponsor|official partner|official merchandise|team badge|broadcast footage)\b/i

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
interface Candidate {
  id: string
  name: string
  date: string
  categories: string[]
  from: string
  until: string
  risk: string
  source: string
  restrictedNames: string[]
}
interface Score {
  id: string
  fit: number
  timing: number
  risk: number
  crowding: number
  reason: string
  angle: string
}

export function eligibleMoments(moments: Moment[], now: Date): Candidate[] {
  const today = isoDay(now)
  const horizon = isoDay(new Date(now.getTime() + 42 * dayMs))
  return moments.flatMap(moment => {
    if (restricted.test(moment.name + ' ' + (moment.riskTags || []).join(' ')) || !moment.source.startsWith('https://')) return []
    if (moment.protectedTerms?.length && !moment.publicName) return []
    const date = moment.date ?? (moment.annual
      ? [now.getUTCFullYear(), now.getUTCFullYear() + 1].map(year => year + '-' + moment.annual).find(day => day > today)
      : undefined)
    if (!date || date <= today || date > horizon || !Number.isFinite(Date.parse(date))) return []
    const start = new Date(Date.parse(date) - Math.max(moment.leadDays, 1) * dayMs)
    if (isoDay(start) < today) return []
    return [{ id: moment.id, name: moment.publicName || moment.name, date, categories: moment.categories,
      from: isoDay(start), until: date, risk: moment.riskNotes, source: moment.source, restrictedNames: moment.protectedTerms || [] }]
  })
}

function mentionsProtected(text: string, terms: string[]) {
  const normalized = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  return terms.some(term => (' ' + normalized(text) + ' ').includes(' ' + normalized(term) + ' '))
}

export function momentItems(candidates: Candidate[], scores: Score[], previous: AgentItem[], now: Date): AgentItem[] {
  const week = new Date(now)
  week.setUTCDate(week.getUTCDate() - (week.getUTCDay() + 6) % 7)
  week.setUTCHours(0, 0, 0, 0)
  const allowance = 3 - previous.filter(item => item.agent === 'moments' && Date.parse(item.createdAt) >= week.getTime()).length
  if (allowance <= 0) return []
  const known = new Set(previous.map(item => item.id))
  const valid = scores.flatMap(score => {
    const moment = score && candidates.find(item => item.id === score.id)
    if (!moment || typeof score.angle !== 'string' || typeof score.reason !== 'string' ||
      !score.angle.trim() || !score.reason.trim() ||
      ![score.fit, score.timing, score.risk, score.crowding].every(value => Number.isInteger(value) && value >= 1 && value <= 5) ||
      score.fit < 4 || score.timing < 3 || score.risk > 2) return []
    const id = 'moment:' + moment.id + ':' + moment.date
    const output = score.angle + ' ' + score.reason
    if (known.has(id) || restricted.test(output) || noAffiliation.test(output) || mentionsProtected(output, moment.restrictedNames)) return []
    known.add(id)
    return [{ id, score, moment }]
  }).sort((a, b) => (b.score.fit + b.score.timing - b.score.risk - b.score.crowding)
    - (a.score.fit + a.score.timing - a.score.risk - a.score.crowding))
  return valid.slice(0, allowance).map(({ id, score, moment }) => ({
    id, agent: 'moments', summary: moment.name + '. ' + stripLongDashes(score.reason).slice(0, 200),
    createdAt: now.toISOString(), source: moment.source,
    moment: { name: moment.name, date: moment.date, from: moment.from, until: moment.until, angle: stripLongDashes(score.angle).slice(0, 220),
      risk: moment.risk, fit: score.fit, timing: score.timing, riskScore: score.risk, crowding: score.crowding, restrictedNames: moment.restrictedNames },
  }))
}

export function brandMarket(brand: BrandData): Market {
  if (brand.brandInfo?.market) return brand.brandInfo.market
  const text = [brand.brandInfo?.industry, ...(brand.brandInfo?.primaryAudiences || []), brand.brandInfo?.website].join(' ')
  if (/\b(?:india|indian)\b|\.in(?:\/|\s|$)/i.test(text)) return 'india'
  if (/\b(?:united states|u\.s\.|usa)\b/i.test(text)) return 'us'
  if (/\b(?:united kingdom|british|england)\b|\.uk(?:\/|\s|$)/i.test(text)) return 'uk'
  if (/\b(?:uae|united arab emirates|dubai)\b|\.ae(?:\/|\s|$)/i.test(text)) return 'uae'
  if (/\b(?:europe|european union|france|germany)\b|\.(?:eu|fr|de)(?:\/|\s|$)/i.test(text)) return 'eu'
  return 'global'
}

export async function runMoments(brand: BrandData, now: Date, source: MomentSource = calendarMoments) {
  if (!brand.brandInfo) return { summary: 'Add a profile to find brand moments.' }
  const candidates = eligibleMoments(await source.list(brandMarket(brand), isoDay(now), isoDay(new Date(now.getTime() + 42 * dayMs))), now)
  if (!candidates.length) return { summary: 'No suitable dates are coming up.' }
  const previous = brand.agentItems || []
  const week = new Date(now)
  week.setUTCDate(week.getUTCDate() - (week.getUTCDay() + 6) % 7)
  if (previous.filter(item => item.agent === 'moments' && item.createdAt.slice(0, 10) >= isoDay(week)).length >= 3) {
    return { summary: 'This week already has three suggestions.' }
  }
  const result = await runSpecialistJson<{ scores: Score[] }>({
    specialist: 'moments_scorer', temperature: 0, maxTokens: 4000,
    system: 'Score each confirmed date against this brand. Fit is a single direct connection from product to moment. Score fit, timing, risk and crowding as integers from 1 to 5. A higher risk or crowding score is worse. Give one short reason and an original angle grounded only in saved facts. Never imply sponsorship, use protected names or suggest using logos or footage. Skip any tragedy, war, religion, caste or protest. Return JSON with scores, an array of objects with id, fit, timing, risk, crowding, reason and angle.',
    user: JSON.stringify({ facts: savedFacts({ brandInfo: brand.brandInfo, claimBank: brand.claimBank }),
      goals: brand.brandInfo.primaryGoals, dates: candidates.map(({ id, name, date, from, categories }) => ({ id, name, date, from, categories })) }),
  })
  if (!result.ok || !Array.isArray(result.data?.scores)) throw new Error('The moment review could not finish.')
  const items = momentItems(candidates, result.data.scores, previous, now)
  return { summary: items.length ? 'Found ' + items.length + ' timely suggestions.' : 'No moments fit the brand this time.', items }
}
