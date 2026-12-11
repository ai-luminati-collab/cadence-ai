import { z } from 'zod'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import type { Baseline, ChatSetup } from './workflow'
import { kitJson, type KitClaude } from './kit-check'

const route = z.object({
  stage: z.enum(['new', 'growing', 'established', 'unclear']),
  instagram: z.string().trim().min(1).max(130),
  website: z.string().trim().min(1).max(130),
  metric: z.enum(['followers', 'likes', 'views', 'strongestFormat', 'unavailable']),
})

export type Recommendation = z.infer<typeof route>
const count = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(n)

export function openingRead(baseline: Baseline, name: string | null) {
  const intro = name ? `I took a look at ${name.replace(/[™®]/g, '')}.` : 'I’ve had a look at what’s available online.'
  const lines = []
  if (baseline.followers !== null) lines.push(`You have ${count(baseline.followers)} followers on Instagram.`)
  if (baseline.likes !== null) lines.push(`Your recent posts averaged ${count(baseline.likes)} likes.`)
  if (!lines.length && baseline.views !== null) lines.push(`The recent videos I could check averaged ${count(baseline.views)} views.`)
  if (!lines.length) lines.push('I couldn’t check how your Instagram posts are doing.')
  const hint = baseline.followers === null ? ' If you can see your follower count, add it too.' : ''
  return `${intro} ${lines.join(' ')}\n\nWhat would make this month a win for you? That’ll help me decide where to put the effort.${hint}`
}

export async function makeRecommendation(setup: ChatSetup, claude: KitClaude) {
  const model = await claude(
    'You are a senior marketer deciding what Instagram and the verified business website should each do this month. Judge the account stage from the goal, business type and actual metrics together, without hard thresholds. Exposure and likes are not sales. Return only JSON: stage (new,growing,established,unclear), instagram, website (each a plain action sentence, no invented numbers or claims of outcomes), and metric (followers,likes,views,strongestFormat,unavailable). Choose one observed Instagram metric to justify the suggestion. For a local visit goal the website can help someone find the right location or take an existing next step. Never invent channels or assume WhatsApp or Google are connected. Write like a person. Avoid phrases like leverage, funnel, engagement strategy, data available, or sample.',
    JSON.stringify({ goal: setup.goal, basics: (setup.facts ?? []).filter(f => ['Name', 'Industry', 'Product', 'Voice'].includes(f.type)).slice(0, 12), baseline: setup.baseline }),
    undefined, 1100, zodOutputFormat(route),
  )
  const parsed = route.safeParse(kitJson(model))
  if (!parsed.success) {
    console.info('[brand-chat] Recommendation validation failed', parsed.error.issues.map(issue => ({
      field: issue.path.join('.'), code: issue.code,
    })))
    throw Error('Recommendation could not be read.')
  }
  const recommendation = parsed.data
  if (recommendation.metric !== 'unavailable' && setup.baseline?.[recommendation.metric] == null) {
    console.info('[brand-chat] Recommendation referenced a missing metric', recommendation.metric)
    throw Error('Missing metric.')
  }
  return recommendation
}

export function describeRecommendation(setup: ChatSetup, suggestion: Recommendation) {
  const baseline = setup.baseline
  const metric = suggestion.metric
  const reason = baseline && (
    metric === 'likes' && baseline.likes !== null ? `Your recent posts average ${count(baseline.likes)} likes.` :
    metric === 'views' && baseline.views !== null ? `The reels I could check average ${count(baseline.views)} views.` :
    metric === 'followers' && baseline.followers !== null ? `You already have ${count(baseline.followers)} people following you there.` :
    metric === 'strongestFormat' && baseline.strongestFormat ? `Your ${baseline.strongestFormat} posts drew the most views among the formats I could compare.` :
    'I’ll treat this as a test until we have more numbers.'
  )
  return `Instagram. ${suggestion.instagram}${reason ? ' ' + reason : ''}\nWebsite. ${suggestion.website}`
}
