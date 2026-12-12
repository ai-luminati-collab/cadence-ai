import type { Recommendation } from './recommendation'
import type { RecommendationChannel } from './posting-scope'
import type { ChatSetup } from './workflow'

const metricLabels = {
  followers: 'followers',
  postsPerWeek: 'posts per week',
  likes: 'likes per post',
  comments: 'comments per post',
  views: 'views per video',
  reviewCount: 'Google reviews',
}
export const metrics = ['followers', 'postsPerWeek', 'likes', 'comments', 'views', 'reviewCount', 'unmeasured'] as const
type ChannelPlan = Recommendation['plans'][number]
type MeasuredMetric = Exclude<ChannelPlan['evidence'], 'unmeasured'>
export const count = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 }).format(n)

export function observedMetrics(setup: ChatSetup, channel: RecommendationChannel) {
  const baseline = setup.channelBaselines?.[channel] ?? (channel === 'instagram' ? setup.baseline : undefined)
  if (!baseline) return {}
  if (baseline.type === 'unavailable') {
    return baseline.ownerFollowersAt && baseline.followers != null ? { followers: baseline.followers } : {}
  }
  const values: Partial<Record<MeasuredMetric, number>> = {}
  for (const key of metrics) {
    if (key === 'unmeasured' || (key === 'reviewCount' && channel !== 'google_business_profile')) continue
    const value = baseline[key]
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) values[key] = value
  }
  return values
}

function displayMetric(key: MeasuredMetric, value: number, channel: RecommendationChannel) {
  const label = channel === 'instagram' && key === 'views' ? 'views per reel' : metricLabels[key]
  return `${count(value)} ${label}`
}

export function recommendationReason(setup: ChatSetup, plan: Recommendation['plans'][number]) {
  const evidence = plan.evidence
  const raw = evidence === 'unmeasured' ? undefined : observedMetrics(setup, plan.channel)[evidence]
  return evidence === 'unmeasured' ? plan.reason
    : typeof raw === 'number' ? plan.reason.replace('{number}', displayMetric(evidence, raw, plan.channel))
      : 'I’ll check how this channel responds once I have a fresh reading.'
}
