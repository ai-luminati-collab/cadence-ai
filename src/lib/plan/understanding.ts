import type { OwnerQuestion, BeliefKind } from '@/lib/v1/contract'
import type { Fact } from './reader'
import { goals } from './model'

/**
 * What BLANC understood about a business after reading its site, plus the questions it wants to ask.
 * Claude writes this on the server (see understand.server.ts). When Claude is unavailable we fall back
 * to `basicUnderstanding`, which is plain and business-neutral, never shop-only.
 */
export type GoalId = keyof typeof goals
export const goalIds = Object.keys(goals) as GoalId[]
export const askKeys = ['goal', 'audience', 'push', 'proof', 'coming', 'voice', 'never', 'story', 'competitor'] as const
export type AskKey = (typeof askKeys)[number]
export type Option = { value: string; label: string }
export type Ask = { prompt: string; why: string; options: Option[] }

export interface Understanding {
  source: 'claude' | 'basic'
  name: string
  industry: string
  what: string
  who: string
  why: string
  proof: string[]
  voice: string
  tone: string[]
  sounds: string[]
  asks: Record<AskKey, Ask>
}

type Shape = {
  multi: boolean
  allowText: boolean
  allowVoice: boolean
  savesTo: OwnerQuestion['savesTo']
}
const belief = (kind: BeliefKind, polarity: 'do' | 'avoid' | 'neutral') => ({ kind, polarity })
export const shapes: Record<AskKey, Shape> = {
  goal: { multi: false, allowText: true, allowVoice: false, savesTo: { plan: 'goal', belief: belief('user_preference', 'do') } },
  audience: { multi: true, allowText: true, allowVoice: false, savesTo: { belief: belief('audience_trait', 'neutral') } },
  push: { multi: true, allowText: true, allowVoice: false, savesTo: { plan: 'pushProducts', belief: belief('user_preference', 'do') } },
  proof: { multi: true, allowText: true, allowVoice: false, savesTo: { belief: belief('fact', 'neutral') } },
  coming: { multi: true, allowText: true, allowVoice: false, savesTo: { belief: belief('fact', 'neutral') } },
  voice: { multi: false, allowText: true, allowVoice: false, savesTo: { belief: belief('user_preference', 'do') } },
  never: { multi: true, allowText: true, allowVoice: false, savesTo: { belief: belief('rule', 'avoid') } },
  story: { multi: false, allowText: true, allowVoice: true, savesTo: { belief: belief('fact', 'neutral') } },
  competitor: { multi: true, allowText: true, allowVoice: false, savesTo: { belief: belief('audience_trait', 'neutral') } },
}

/** Scraped text can carry soft hyphens, zero-width marks and odd glyphs. Show it clean or not at all. */
export function clean(value: string, max = 160) {
  const text = value
    .normalize('NFKC')
    .replace(/[­​-‏⁠﻿]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 20)).replace(/[\s,;:·-]+$/, '') + '…'
}

const chips = (labels: string[]): Option[] =>
  [...new Set(labels.map((l) => clean(l, 90)).filter(Boolean))].map((label) => ({ label, value: label }))

export function toQuestion(brandId: string, key: AskKey, u: Understanding, id: string = crypto.randomUUID()): OwnerQuestion {
  const ask = u.asks[key]
  const shape = shapes[key]
  return {
    id,
    brandId,
    createdAt: new Date().toISOString(),
    source: 'onboarding',
    kind: 'question',
    status: 'open',
    prompt: clean(ask.prompt, 200),
    why: ask.why ? clean(ask.why, 140) : undefined,
    answers: ask.options
      .map((o) => ({ value: clean(o.value, 200), label: clean(o.label, 120) }))
      .filter((o) => o.value && o.label)
      .slice(0, 8),
    ...shape,
  }
}

/** Lines from a site that are worth quoting back. Menus, footers and cut-off fragments are left out. */
export function readable(line: string) {
  const text = clean(line, 400)
  if (text.length < 12 || text.length > 220) return false
  if ((text.match(/·|\|/g) || []).length >= 2) return false
  if (!/[.!?…"”')]$/.test(text) && text.split(' ').length > 6) return false
  return /[a-z]/i.test(text)
}

export function basicUnderstanding(fallbackName: string, facts: Fact[]): Understanding {
  // The name the site uses ("Gist"), not the web address ("readthegist").
  const name = clean(facts.find((f) => f.type === 'Name')?.value || '', 60) || fallbackName
  const products = [
    ...new Set(facts.filter((f) => f.type === 'Product').map((f) => clean(f.value.split(' · ')[0], 60))),
  ].slice(0, 3)
  const sounds = facts
    .filter((f) => f.type === 'Voice' && readable(f.value))
    .map((f) => clean(f.value, 200))
    .slice(0, 2)
  const industry = clean(facts.find((f) => f.type === 'Industry')?.value || '', 60)
  return {
    source: 'basic',
    name,
    industry,
    what: industry ? `${name} works in ${industry.toLowerCase()}.` : '',
    who: '',
    why: '',
    proof: [],
    voice: '',
    tone: [],
    sounds,
    asks: {
      goal: {
        prompt: 'What should your posts do for you in the next 3 months?',
        why: 'So every post pulls the same way.',
        options: [
          { value: 'more_orders', label: 'More sales or sign-ups' },
          { value: 'launch', label: 'Launch something new' },
          { value: 'look_premium', label: 'Look more premium' },
          { value: 'stay_consistent', label: 'Post regularly without the effort' },
          { value: 'more_followers', label: 'Grow a following' },
        ],
      },
      audience: {
        prompt: `Who should ${name}'s posts reach?`,
        why: 'So I write for the people who buy.',
        options: chips(['People who already know us', 'People who have never heard of us', 'Other businesses', 'People nearby']),
      },
      push: {
        prompt: 'What should the first posts be about?',
        why: 'I’ll start with these.',
        options: chips([...products, `What ${name} does, in plain words`, `Why ${name} started`, 'How it works']),
      },
      proof: {
        prompt: 'What can we proudly say about you?',
        why: 'Posts land better with something real behind them.',
        options: chips(['Happy customers', 'How long we’ve been doing this', 'Awards or press', 'A number we’re proud of']),
      },
      coming: {
        prompt: 'Anything coming up in the next 6 weeks?',
        why: 'So the plan makes room for it.',
        options: chips(['Something new to launch', 'An event', 'An offer', 'Nothing planned yet']),
      },
      voice: {
        prompt: 'How should your posts sound?',
        why: 'So every post sounds like you wrote it.',
        options: chips(['Like our website', 'Warm and friendly', 'Short and confident', 'Playful']),
      },
      never: {
        prompt: 'Anything I should never do?',
        why: 'I’ll stay away from these in every post.',
        options: chips(['Talk about prices', 'Use emojis', 'Do memes', 'Mention competitors', 'Show people’s faces', 'Make big promises']),
      },
      story: {
        prompt: `In your own words, why should someone pick ${name}?`,
        why: 'Your words are the best start for your posts.',
        options: [],
      },
      competitor: {
        prompt: 'Who else do people look at before they pick you?',
        why: 'So I can keep an eye on what they post.',
        options: chips(['No one in particular']),
      },
    },
  }
}

/** One short plain line the cards and the brain can use. Never the question text itself. */
export function labelFor(u: Understanding | undefined, key: AskKey, values: string[] = []) {
  if (!values.length) return []
  const options = u?.asks[key]?.options || []
  // Goal answers are stored as ids like "more_orders". Show the words, never the id.
  return values.map(
    (v) => options.find((o) => o.value === v)?.label || (key === 'goal' && v in goals ? goals[v as GoalId] : v),
  )
}
