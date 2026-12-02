import india from '../../knowledge-base/moments/india.json' with { type: 'json' }
import us from '../../knowledge-base/moments/us.json' with { type: 'json' }
import uk from '../../knowledge-base/moments/uk.json' with { type: 'json' }
import uae from '../../knowledge-base/moments/uae.json' with { type: 'json' }
import eu from '../../knowledge-base/moments/eu.json' with { type: 'json' }
import events from '../../knowledge-base/moments/events.json' with { type: 'json' }

export type Market = 'india' | 'us' | 'uk' | 'uae' | 'eu' | 'global'
export interface Moment {
  id: string
  name: string
  publicName?: string
  date?: string
  annual?: string
  dateRule?: string
  confirmBy?: string
  categories: string[]
  markets?: string[]
  leadDays: number
  riskNotes: string
  riskTags?: string[]
  protectedTerms?: string[]
  source: string
}
export interface MomentSource {
  list: (market: Market, from: string, to: string) => Promise<Moment[]>
}

const markets: Record<Market, Moment[]> = { india, us, uk, uae, eu, global: [] }

export const calendarMoments: MomentSource = {
  list: async market => [
    ...markets[market],
    ...events.filter(moment => moment.markets.includes('global') || moment.markets.includes(market)),
  ],
}

// A future provider can implement the same contract for confirmed breaking moments.
export type SearchMomentSource = MomentSource
