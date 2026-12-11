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

export function readGoalAndFollowers(text: string, baseline?: Baseline) {
  const explicitCount = /(?:^|[.\n]\s*)(?:instagram(?: has| shows)?\s*|we have\s*)?([\d,]{1,13})\s+(?:instagram\s+)?followers(?:[.!]|$)/i
  const match = text.match(explicitCount)
  if (!match || !baseline || baseline.followers !== null) return { goal: text, baseline }
  const followers = Number(match[1].replaceAll(',', ''))
  const goal = text.replace(explicitCount, '').trim()
  if (!goal || !Number.isSafeInteger(followers) || followers < 0) return { goal: text, baseline }
  return {
    goal, baseline: { ...baseline, followers, type: 'owner' as const, date: new Date().toISOString(), ownerQuote: match[0].trim() },
  }
}

export async function makeRecommendation(setup: ChatSetup, claude: KitClaude) {
  const model = await claude(
    'You are a senior marketer deciding what Instagram and the verified business website should each do this month. Judge the account stage from the goal, business type and actual metrics together, without hard thresholds. Exposure and likes are not sales. Return only JSON: stage (new,growing,established,unclear), instagram, website (each a plain action sentence, no numbers or claims of outcomes), and metric (followers,likes,views,strongestFormat,unavailable). Choose one observed Instagram metric to justify the suggestion. For a local visit goal the website can help someone find the right location or take an existing next step. Never invent channels or assume WhatsApp or Google are connected. Write like a person. Avoid phrases like leverage, funnel, engagement strategy, data available, or sample.',
    JSON.stringify({ goal: setup.goal, basics: (setup.facts ?? []).filter(f => ['Name', 'Industry', 'Product', 'Voice'].includes(f.type)).slice(0, 12), baseline: setup.baseline }),
    undefined, 1100, zodOutputFormat(route),
  )
  const parsed = route.parse(kitJson(model))
  if (/\d|guarantee|turn into (orders|sales)|we('ll| will) publish/i.test(parsed.instagram + ' ' + parsed.website)) {
    throw Error('Unverified recommendation')
  }
  if (parsed.metric !== 'unavailable' && setup.baseline?.[parsed.metric] == null) throw Error('Missing metric')
  return parsed
}

export function describeRecommendation(setup: ChatSetup, suggestion?: Recommendation) {
  const baseline = setup.baseline
  const metric = suggestion?.metric ?? (baseline?.likes != null ? 'likes' : baseline?.followers != null ? 'followers' : 'unavailable')
  const reason = baseline && (
    metric === 'likes' && baseline.likes !== null ? `Your recent posts average ${count(baseline.likes)} likes.` :
    metric === 'views' && baseline.views !== null ? `The videos I could check average ${count(baseline.views)} views.` :
    metric === 'followers' && baseline.followers !== null ? `You already have ${count(baseline.followers)} people following you there.` :
    metric === 'strongestFormat' && baseline.strongestFormat ? `Your ${baseline.strongestFormat} posts drew the most views among the formats I could compare.` :
    'I’ll treat this as a test until we have more numbers.'
  )
  const goal = (setup.goal ?? '').normalize('NFKD').replace(/\p{Diacritic}/gu, '')
  const local = /\b(visit|visits|foot traffic|walk.ins|cafe|shop|store|in.person)\b/i.test(goal)
  const instagram = suggestion?.instagram ?? (local
    ? 'Give the people who already follow you a reason to visit. Show them what they can order and which location to try.'
    : 'Give people a quick look at what you offer and help them decide if it’s for them.')
  const site = suggestion?.website ?? (local
    ? 'Put the address, hours and directions together so someone who’s interested can plan a visit.'
    : 'Make the next step easy to find for anyone who wants to buy, book or get in touch.')
  return `Instagram. ${instagram}${reason ? ' ' + reason : ''}\nWebsite. ${site}`
}
