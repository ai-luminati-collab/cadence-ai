import india from '../../knowledge-base/moments/calendar/india.json' with { type: 'json' }
import us from '../../knowledge-base/moments/calendar/us.json' with { type: 'json' }
import uk from '../../knowledge-base/moments/calendar/uk.json' with { type: 'json' }
import uae from '../../knowledge-base/moments/calendar/uae.json' with { type: 'json' }
import eu from '../../knowledge-base/moments/calendar/eu.json' with { type: 'json' }
import australia from '../../knowledge-base/moments/calendar/australia.json' with { type: 'json' }
import events from '../../knowledge-base/moments/calendar/events.json' with { type: 'json' }

export type Market = 'india' | 'us' | 'uk' | 'uae' | 'eu' | 'australia' | 'global'
export interface Moment {
  name: string
  date?: string
  dateRule?: string
  confirmBy?: string
  categories?: string[]
  type: string
  leadTimeDays: number
  risk?: string
  tier: string
  source: string
}

const markets: Record<Market, Moment[]> = { india, us, uk, uae, eu, australia, global: [] }
export const isoDay = (date: Date) => date.toISOString().slice(0, 10)
export const monthStart = (date: Date, offset = 0) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1))
export const dayMs = 86_400_000
const monthPattern = /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b/ig
const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')

export function statedMonths(value: string | undefined, year: number) {
  const matches = [...(value || '').matchAll(monthPattern)]
  return [...new Set(matches.map(match => {
    const following = (value || '').slice((match.index || 0) + match[0].length)
    const chosenYear = /^\s+(20\d{2})\b/.exec(following)?.[1] || /\b(20\d{2})\b/.exec(value || '')?.[1] || year
    return chosenYear + '-' + String(months.indexOf(match[0].slice(0, 3).toLowerCase()) + 1).padStart(2, '0')
  }))]
}

export const momentKey = (name: string) => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/\b20\d{2}\b/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export function marketCalendar(selected: Market[]): Moment[] {
  const records = [...new Set(selected)].flatMap(market => markets[market] || [])
  const allMoments: Moment[] = [...records, ...events]
  return allMoments.filter((moment, index, all) =>
    all.findIndex(other => momentKey(other.name) === momentKey(moment.name) && other.date === moment.date && other.dateRule === moment.dateRule) === index)
}

export function sweepMoments(selected: Market[], now: Date) {
  const from = isoDay(monthStart(now, 1)).slice(0, 7)
  const until = isoDay(monthStart(now, 7)).slice(0, 7)
  return marketCalendar(selected).filter(moment => {
    const months = moment.date ? [moment.date.slice(0, 7)] : [
      ...statedMonths(moment.dateRule, now.getUTCFullYear()), ...statedMonths(moment.confirmBy, now.getUTCFullYear()),
    ]
    return months.some(month => month >= from && month < until)
  })
}
