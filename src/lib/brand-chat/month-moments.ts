import { marketCalendar, type Market } from '@/lib/moments/sources'
import type { ChatSetup } from './workflow'

/** A dated moment offered to the month planner as an option, never as a quota. */
export type MonthMoment = {
  name: string; date: string; type: string; tier: string; categories: string[]; leadTimeDays: number; risk?: string
}

// The first matching zone wins, so Europe/London is the UK rather than the EU.
const zoneMarkets: Array<[Market, RegExp]> = [
  ['india', /^Asia\/(?:Kolkata|Calcutta)$/],
  ['uae', /^Asia\/Dubai$/],
  ['uk', /^Europe\/(?:London|Belfast)$/],
  ['australia', /^Australia\//],
  ['us', /^(?:America\/(?:New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Boise|Detroit|Indiana\/.+|Kentucky\/.+)|Pacific\/Honolulu)$/],
  ['eu', /^Europe\//],
]
const domainMarkets: Array<[Market, RegExp]> = [
  ['india', /\.in$/], ['uk', /\.uk$/], ['uae', /\.ae$/], ['australia', /\.au$/],
  ['eu', /\.(?:eu|fr|de|it|es|nl|be|at|ie|pt|fi|se|dk|pl|cz|gr|lu)$/],
]

function host(value?: string) {
  try { return value ? new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value).hostname.toLowerCase() : '' } catch { return '' }
}

/** Where a chat brand's customers most likely are: its own domain first, then the owner's time zone. */
export function chatMarkets(setup: Pick<ChatSetup, 'timeZone' | 'website' | 'domain'>): Market[] {
  const site = host(setup.website) || host(setup.domain)
  const found = new Set<Market>(domainMarkets.flatMap(([market, pattern]) => pattern.test(site) ? [market] : []))
  const zone = zoneMarkets.find(([, pattern]) => pattern.test(setup.timeZone || ''))
  if (zone) found.add(zone[0])
  return [...found]
}

const addDays = (date: string, days: number) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10)

/**
 * Dated moments that fall inside the month, or soon after it when their lead time starts inside it.
 * Solemn days are left out: a brand should not market on them.
 */
export function monthMoments(markets: Market[], from: string, to: string, limit = 12): MonthMoment[] {
  return marketCalendar(markets.length ? markets : ['global'])
    .filter(moment => moment.date && moment.tier !== 'solemn' && moment.date >= from
      && moment.date <= addDays(to, Math.min(moment.leadTimeDays || 0, 21)))
    .sort((a, b) => a.date!.localeCompare(b.date!))
    .slice(0, limit)
    .map(moment => ({ name: moment.name, date: moment.date!, type: moment.type, tier: moment.tier,
      categories: moment.categories || [], leadTimeDays: moment.leadTimeDays, ...(moment.risk ? { risk: moment.risk } : {}) }))
}
