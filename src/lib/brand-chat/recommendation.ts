import { z } from 'zod'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import type { Baseline, ChatSetup } from './workflow'
import { kitJson, type KitClaude } from './kit-check'

const focusLabels = {
  show_the_work: 'show how the work gets done and what customers can expect',
  show_products: 'show what you sell and when people might use it',
  answer_questions: 'answer the questions people have before they get in touch',
}

const schema = z.strictObject({
  stage: z.enum(['new', 'growing', 'established', 'unclear']),
  metric: z.enum(['followers', 'likes', 'comments', 'views', 'strongestFormat', 'unavailable']),
  work: z.strictObject({
    action: z.literal('prepare_instagram_posts'),
    focus: z.enum(['show_the_work', 'show_products', 'answer_questions']),
  }),
  ownerTask: z.enum(['add_instagram_booking_link']).nullable(),
})

export type Recommendation = z.infer<typeof schema>
export type RecommendationTask = {
  id: string
  prompt: string
  href: string
  status: 'open' | 'answered' | 'skipped' | 'expired'
}

const count = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 }).format(n)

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

function eligibleBookingLink(setup: ChatSetup) {
  if (setup.baseline?.bioLink !== null) return null
  for (const fact of setup.facts ?? []) {
    if (fact.type !== 'BookingLink') continue
    try {
      const link = new URL(fact.value)
      if (link.protocol === 'https:' && !link.username && !link.password) return link.href
    } catch { /* An unusable source can’t become a task. */ }
  }
  return null
}

export function taskForRecommendation(setup: ChatSetup, recommendation: Recommendation) {
  const href = recommendation.ownerTask === 'add_instagram_booking_link' ? eligibleBookingLink(setup) : null
  return href ? { href } : null
}

export function validateRecommendation(setup: ChatSetup, output: unknown): Recommendation {
  const parsed = schema.safeParse(output)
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
  if (recommendation.ownerTask && !taskForRecommendation(setup, recommendation)) {
    throw Error('Recommendation task has no verified booking link or open bio field.')
  }
  if (recommendation.work.focus === 'show_products' && !setup.facts?.some(fact => fact.type === 'Product')) {
    throw Error('Recommendation has no verified product.')
  }
  return recommendation
}

export async function makeRecommendation(setup: ChatSetup, claude: KitClaude) {
  const model = await claude(
    `You are a senior marketer planning Instagram for a small business. Judge the stage from the goal, business type and observed metrics together. Pick the work BLANC can prepare for Month: show_the_work for service and craft, show_products if products are verified, or answer_questions for purchase or booking questions. Choose a metric actually observed for context, or unavailable. Likes, comments and followers do not count sales or bookings. Only choose add_instagram_booking_link if it is listed in eligibleOwnerTasks and fits the goal. Use null otherwise. An owner task is optional. Never recommend website edits, account changes or publication. Return only the structured object.`,
    JSON.stringify({
      goal: setup.goal, signal: setup.goalSignal,
      basics: (setup.facts ?? []).filter(f => ['Name', 'Industry', 'Product', 'Voice'].includes(f.type)).slice(0, 12),
      baseline: setup.baseline,
      eligibleOwnerTasks: eligibleBookingLink(setup) ? ['add_instagram_booking_link'] : [],
    }),
    undefined, 850, zodOutputFormat(schema),
  )
  return validateRecommendation(setup, kitJson(model))
}

export function fallbackRecommendation(setup: ChatSetup) {
  const metric = setup.baseline?.comments != null ? 'comments'
    : setup.baseline?.views != null ? 'views'
    : setup.baseline?.followers != null ? 'followers' : 'unavailable'
  return validateRecommendation(setup, {
    stage: 'unclear', metric, work: { action: 'prepare_instagram_posts', focus: 'answer_questions' }, ownerTask: null,
  })
}

export function recommendationBrief(suggestion: Recommendation) {
  return `Instagram posts that ${focusLabels[suggestion.work.focus]}.`
}

export function describeRecommendation(setup: ChatSetup, suggestion: Recommendation) {
  const baseline = setup.baseline
  const metric = suggestion.metric
  const reason = baseline && (
    metric === 'likes' && baseline.likes != null ? `Your recent posts averaged ${count(baseline.likes)} likes.` :
    metric === 'comments' && baseline.comments != null ? `Your recent posts averaged ${count(baseline.comments)} comments.` :
    metric === 'views' && baseline.views != null ? `The reels I could check averaged ${count(baseline.views)} views.` :
    metric === 'followers' && baseline.followers != null ? `About ${count(baseline.followers)} people follow you on Instagram.` :
    metric === 'strongestFormat' && baseline.strongestFormat ? `Your ${baseline.strongestFormat.toLowerCase()} posts drew the most views among the formats I could compare.` :
    'We can start small and see what people respond to.'
  )
  return `For Instagram, I’ve added posts that ${focusLabels[suggestion.work.focus]} to your month brief. I’ll prepare them for review after the kit. ${reason ?? ''}`.trim()
}
