import type { Baseline } from './workflow'

export const goalMetrics = ['followers', 'likes', 'comments', 'views', 'reviewCount'] as const
export type GoalMetric = typeof goalMetrics[number]
export const goalOutcomes = ['sales', 'bookings', 'walk-ins'] as const
export type GoalOutcome = typeof goalOutcomes[number]

export type GoalSignal = {
  metric: GoalMetric; source: string | null; sourceType: 'connected' | 'public' | 'owner' | 'pending';
  startingValue: number | null; observedAt: string | null; proxyFor?: GoalOutcome;
}

export type PendingGoalSignal = {
  goal: string
  requested: GoalMetric | null
  suggested: GoalMetric
  proxyFor: GoalOutcome | null
}

export const metricNames: Record<GoalMetric, string> = {
  followers: 'Instagram followers',
  likes: 'average likes on Instagram posts',
  comments: 'average comments on Instagram posts',
  views: 'average views on Instagram reels',
  reviewCount: 'Google reviews',
}

export function goalSignal(metric: GoalMetric, baseline?: Baseline, proxyFor?: GoalOutcome): GoalSignal {
  const source = metric === 'reviewCount' ? baseline?.googleReviewSource : baseline?.source
  const startingValue = source ? (baseline?.[metric] ?? null) : null
  const ownerCorrected = metric === 'followers' ? baseline?.ownerFollowersAt : undefined
  const sourceType = ownerCorrected ? 'owner' : baseline?.type
  return {
    metric, startingValue, proxyFor,
    source: startingValue === null || !baseline ? null : ownerCorrected ? baseline.ownerQuote ?? null : source ?? null,
    sourceType: startingValue === null || !sourceType || sourceType === 'unavailable' ? 'pending' : sourceType,
    observedAt: startingValue === null || !baseline ? null : ownerCorrected ?? baseline.date,
  }
}

export function proposeSignal(
  goal: string, requested: GoalMetric | null, proxyFor: GoalOutcome | null, baseline?: Baseline,
): PendingGoalSignal | null {
  if (requested && !(requested === 'followers' && proxyFor)) return null
  const preferences: GoalMetric[] = proxyFor === 'walk-ins' ? ['reviewCount', 'comments']
    : proxyFor ? ['comments'] : ['views', 'followers', 'comments', 'likes', 'reviewCount']
  const suggested = preferences.find(metric => goalSignal(metric, baseline).startingValue !== null) ?? requested
  return suggested ? { goal, requested, suggested, proxyFor } : null
}

export function askAboutSignal(draft: PendingGoalSignal, baseline?: Baseline) {
  const { requested, suggested, proxyFor } = draft
  const signal = goalSignal(suggested, baseline)
  const number = signal.startingValue?.toLocaleString('en-IN')
  if (requested === 'followers' && proxyFor) {
    const limitation = `Followers tell us how big your Instagram audience is. They tell us little about ${proxyFor}.`
    if (suggested === 'comments') {
      return `${limitation} I can see about ${number} comments per Instagram post. That’s a closer sign of interest, though I can’t tell how many people asked to ${proxyFor === 'bookings' ? 'book' : proxyFor === 'sales' ? 'buy' : 'visit'}. Want to watch comments or stick with followers?`
    }
    if (suggested === 'reviewCount') {
      return `${limitation} New Google reviews are a closer sign that people are engaging with the business. You’re starting at ${number} reviews. Want to watch reviews or stick with followers?`
    }
    return `${limitation} I don’t have a number closer to ${proxyFor} yet. Want to keep followers as a measure of reach?`
  }
  const limitation = proxyFor ? `I can’t see ${proxyFor} directly. ` : ''
  return `${limitation}I’d watch ${metricNames[suggested]}, starting at ${number}. Does that work for you, or is there another number you’d prefer?`
}
