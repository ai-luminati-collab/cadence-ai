import { z } from 'zod'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { findVoiceViolations } from '@/lib/ideas/voice'
import { hasLongDash } from '@/lib/text-hygiene'
import type { Baseline, ChatSetup } from './workflow'
import { kitJson, type KitClaude } from './kit-check'
import { BRAND_KIT_NAME } from './setup-progress'

import {
  availableFormats, cadenceIssue, cadenceSchema, channelLabels, channelSchema,
  recommendationChannels, startingCadence, type RecommendationChannel,
} from './posting-scope'

const metricLabels = {
  followers: 'followers',
  postsPerWeek: 'posts per week',
  likes: 'likes per post',
  comments: 'comments per post',
  views: 'views per video',
  reviewCount: 'Google reviews',
}
const metrics = ['followers', 'postsPerWeek', 'likes', 'comments', 'views', 'reviewCount', 'unmeasured'] as const

const schema = z.strictObject({
  stage: z.enum(['new', 'growing', 'established', 'unclear']),
  plans: z.array(z.strictObject({
    channel: channelSchema,
    cadence: cadenceSchema,
    action: z.literal('prepare_posts'),
    focus: z.enum(['show_the_work', 'show_products', 'answer_questions']),
    job: z.string().trim().min(12).max(220),
    reason: z.string().trim().min(18).max(240),
    evidence: z.enum(metrics),
  })).min(1).max(recommendationChannels.length),
  ownerTask: z.enum(['add_instagram_booking_link']).nullable(),
})

export type Recommendation = z.infer<typeof schema>
type ChannelPlan = Recommendation['plans'][number]
type MeasuredMetric = Exclude<ChannelPlan['evidence'], 'unmeasured'>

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

export function discoveredChannels(setup: ChatSetup): RecommendationChannel[] {
  const found: RecommendationChannel[] = setup.instagram ? ['instagram'] : []
  for (const fact of setup.facts ?? []) {
    if (fact.type === 'Account' && fact.platform && recommendationChannels.includes(fact.platform)) found.push(fact.platform)
  }
  for (const channel of recommendationChannels) {
    if (setup.channelBaselines?.[channel]) found.push(channel)
  }
  const available = [...new Set(found)].filter(channel => availableFormats(channel, Boolean(setup.reelsAvailable)).length)
  return available.length ? available : ['instagram']
}

function eligibleChannels(setup: ChatSetup) {
  const scope = setup.pendingPostingScope ?? setup.postingScope
  return scope?.channels.map(row => row.channel) ?? setup.approvedChannels ?? discoveredChannels(setup)
}

function observedMetrics(setup: ChatSetup, channel: RecommendationChannel) {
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

function eligibleBookingLink(setup: ChatSetup) {
  if (setup.baseline?.bioLink !== null || !eligibleChannels(setup).includes('instagram')) return null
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
  const expected = new Set(eligibleChannels(setup))
  for (const plan of recommendation.plans) {
    if (!expected.delete(plan.channel)) throw Error('Unexpected or repeated recommendation channel.')
    if (cadenceIssue({ channel: plan.channel, ...plan.cadence }, Boolean(setup.reelsAvailable))) {
      throw Error('Recommendation has an invalid cadence.')
    }
    const agreed = (setup.pendingPostingScope ?? setup.postingScope)?.channels.find(row => row.channel === plan.channel)
    if (agreed && (plan.cadence.postsPerWeek !== agreed.postsPerWeek
      || (Object.keys(agreed.split) as Array<keyof typeof agreed.split>).some(format => plan.cadence.split[format] !== agreed.split[format]))) {
      throw Error('Recommendation changed the accepted posting cadence.')
    }
    if (plan.focus === 'show_products' && !setup.facts?.some(fact => fact.type === 'Product')) {
      throw Error('Recommendation has no verified product.')
    }
    const observed = observedMetrics(setup, plan.channel)
    const hasData = Object.keys(observed).length > 0
    const tokens = plan.reason.match(/\{[^{}]*\}/g) ?? []
    if (plan.evidence === 'unmeasured'
      ? hasData || tokens.length > 0
      : observed[plan.evidence] == null || tokens.length !== 1 || tokens[0] !== '{number}') {
      throw Error('Recommendation reason needs evidence from its channel.')
    }
    const condition = plan.reason.replace('{number}', '')
    const prose = plan.job + ' ' + condition
    const namesChannel = new RegExp(`\\b${channelLabels[plan.channel]}\\b`, 'i').test(plan.job)
    if (!namesChannel || condition.trim().split(/\s+/).length < 6
      || /[{}\d<>]|https?:\/\/|brand guide/i.test(prose)
      || /\{number\}\s+(?:comments|likes|followers|views|reviews|posts)\b/i.test(plan.reason)
      || /\b(?:publish|go live|edit your website|update your website)\b/i.test(prose)
      || hasLongDash(prose) || findVoiceViolations(prose).length) {
      throw Error('Recommendation copy needs an explanation with supported work and sourced numbers.')
    }
  }
  if (expected.size) throw Error('Recommendation skipped an eligible channel.')
  if (recommendation.ownerTask && !taskForRecommendation(setup, recommendation)) {
    throw Error('Recommendation task has no verified booking link or open bio field.')
  }
  return recommendation
}

export async function makeRecommendation(setup: ChatSetup, claude: KitClaude) {
  const channels = eligibleChannels(setup).map(channel => ({
    channel, label: channelLabels[channel], evidence: observedMetrics(setup, channel),
    formats: availableFormats(channel, Boolean(setup.reelsAvailable)),
    agreedCadence: (setup.pendingPostingScope ?? setup.postingScope)?.channels.find(row => row.channel === channel),
  }))
  if (!channels.length) throw Error('A confirmed channel is required.')
  const model = await claude(
    `Write BLANC’s reply in the voice of a warm, plainspoken senior marketer. Write two short sentences per channel: the job for this month and why that job fits the business, the goal, and the channel’s numbers. Use the supplied channel list exactly once each, and name each channel in its job. Give them different jobs where the evidence supports it. Propose a manageable weekly cadence and format split for each channel based on the measured cadence, goal and stage. Only use formats listed for the channel. Counts must add up, with zeros for formats you don’t use. When agreedCadence is supplied, use it unchanged and give advice that fits it. Put counts only in cadence, so the app can show one accurate proposal. If posting preferences are supplied, honor them. Explain what the number changes about the recommendation instead of repeating it. For a measured channel, name one evidence key from that channel and use {number} exactly once in reason wherever the full value and unit should appear. Do not write digits or units next to the slot. If there are no measured numbers for that channel, use unmeasured, say so plainly, and propose a sensible test based on what we know. Write the actual owner-facing sentences in first person with natural contractions. Use concrete next steps and everyday words. No headings, list markers, links, markup, em dashes, emojis or marketing jargon. Call the Brand Kit “${BRAND_KIT_NAME}” if mentioned.
For work choose prepare_posts and match it to a real focus: show_the_work for services or craft, show_products only when a product is verified, or answer_questions. Promise only work BLANC can prepare for review. Avoid suggesting edits to the owner’s website or claiming a post is published or scheduled. Aim to help the business get found, trusted and chosen. Keep followers, views and comments separate from bookings or sales. An optional add_instagram_booking_link task is allowed only if listed in eligibleOwnerTasks and useful for the goal. The task card explains the steps. Return only the structured object.`,
    JSON.stringify({
      goal: setup.goal, signal: setup.goalSignal, postingPreferences: setup.pendingPostingScope ?? setup.postingScope,
      basics: (setup.facts ?? []).filter(f => ['Name', 'Industry', 'Product', 'Voice'].includes(f.type)).slice(0, 12),
      channels, eligibleOwnerTasks: eligibleBookingLink(setup) ? ['add_instagram_booking_link'] : [],
    }),
    undefined, 1900, zodOutputFormat(schema),
  )
  return validateRecommendation(setup, kitJson(model))
}

export function fallbackRecommendation(setup: ChatSetup) {
  return validateRecommendation(setup, {
    stage: 'unclear',
    plans: eligibleChannels(setup).map(channel => {
      const stats = observedMetrics(setup, channel)
      const priorities = ['comments', 'views', 'likes', 'postsPerWeek', 'reviewCount', 'followers'] as const
      const evidence = priorities.find(key => stats[key] != null) ?? 'unmeasured'
      const { postsPerWeek, split } = (setup.pendingPostingScope ?? setup.postingScope)?.channels.find(row => row.channel === channel)
        ?? startingCadence(channel, Boolean(setup.reelsAvailable), Math.min(3, Math.max(1, Math.round(stats.postsPerWeek ?? 2))))
      return {
        channel, action: 'prepare_posts', focus: 'answer_questions', evidence,
        cadence: { postsPerWeek, split },
        job: `I’ll use ${channelLabels[channel]} to answer the questions people have before they get in touch.`,
        reason: evidence === 'unmeasured'
          ? 'I don’t have reliable numbers here yet, so we can start small and see which questions lead to more interest.'
          : 'We’re starting with {number}. I’ll use that as a baseline and see whether useful answers draw more interest.',
      }
    }),
    ownerTask: null,
  })
}

export function recommendationBrief(suggestion: Recommendation) {
  return suggestion.plans.map(plan => plan.job).join('\n')
}

export function recommendationReason(setup: ChatSetup, plan: Recommendation['plans'][number]) {
  const evidence = plan.evidence
  const raw = evidence === 'unmeasured' ? undefined : observedMetrics(setup, plan.channel)[evidence]
  return evidence === 'unmeasured' ? plan.reason
    : typeof raw === 'number' ? plan.reason.replace('{number}', displayMetric(evidence, raw, plan.channel))
      : 'I’ll check how this channel responds once I have a fresh reading.'
}

export function recommendationMessage(setup: ChatSetup, suggestion: Recommendation) {
  return suggestion.plans.map(plan => `${plan.job} ${recommendationReason(setup, plan)}`).join('\n\n')
}
