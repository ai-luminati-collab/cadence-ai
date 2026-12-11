import type { Fact } from '@/lib/plan/reader'
import type { CompetitorPost } from '@/lib/competitors/data'
import type { KitCheck, kitSections } from './kit-check'
import { describeRecommendation, openingRead, readGoalAndFollowers, type Recommendation } from './recommendation'

export const chatJobs = {
  Strategist: 'autonomous_plan',
  Writer: 'copy_narrative',
  Designer: 'art_director',
  'Trend scout': 'moments',
  'Competitor watch': 'competitors',
  Analyst: 'refresh-metrics',
} as const
export type Role = keyof typeof chatJobs
export type ChatReference = { label: string; href: string; role: Role; revision?: number }
export type ChatMessage = {
  id: string; seq: number; actor: 'owner' | 'blanc' | 'system'; kind: string; body: string;
  payload: { role?: Role; job?: string; references?: ChatReference[] }; created_at: string;
}
export type Baseline = {
  source: string; date: string; type: 'connected' | 'public' | 'owner' | 'unavailable'; sample: number;
  followers: number | null; postsPerWeek: number | null; likes: number | null; comments: number | null; views: number | null;
  strongestFormat: string | null; rating: number | null; reviewCount: number | null; sampleLinks: string[]; ownerQuote?: string;
}
export type ChatSetup = {
  domain: string; website: string; instagram: string; timeZone: string;
  stage: 'reading' | 'goal' | 'kit_review' | 'ready'; facts?: Fact[]; baseline?: Baseline; goal?: string; goalDate?: string;
  recommendation?: Recommendation; kitCheck?: KitCheck;
  kitAnswers?: { answer: string; question: string; date: string; section?: (typeof kitSections)[number] }[];
}
export type ChatHome = {
  brandId: string; name: string; setup: ChatSetup | null; messages: ChatMessage[];
  before: number | null; pending: boolean; editable: boolean;
}
export type ShowBrand = { brandId: string; chat: boolean; created: boolean }
export type ChatRun = {
  id: string; attempt: number; brandId: string; name: string; kind: 'onboarding_read' | 'owner_turn';
  setup: ChatSetup | null; body: string; history: Pick<ChatMessage, 'actor' | 'body' | 'kind'>[];
  afterOnboardingQuestion: boolean;
}
export type ChatRpc = <T>(name: string, parameters: Record<string, unknown>) => Promise<T>
export type TurnSize = 'small' | 'big'
export type Research = { facts: Fact[]; baseline: Baseline }
export type Work = {
  read: (run: ChatRun) => Promise<Research>;
  reply: (run: ChatRun, size: TurnSize) => Promise<string | null>;
  recommend?: (run: ChatRun, setup: ChatSetup) => Promise<Recommendation>;
  verify?: (run: ChatRun, setup: ChatSetup) => Promise<KitCheck>;
}

const average = (values: (number | undefined)[]) => {
  const known = values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0)
  return known.length ? Math.round(known.reduce((sum, value) => sum + value, 0) / known.length) : null
}

export function summarizeAccount(
  source: string, type: Baseline['type'], now: Date, posts: CompetitorPost[], followers: number | null = null,
): Baseline {
  const day = 86_400_000
  const exactWindow = now.getTime() - 28 * day
  const recent = posts.filter(post => Date.parse(post.date) >= exactWindow && Date.parse(post.date) <= now.getTime())
  const formats = new Map<string, number[]>()
  for (const post of recent) {
    if (post.views === undefined) continue
    formats.set(post.format, [...(formats.get(post.format) ?? []), post.views])
  }
  const comparable = [...formats].filter(([, values]) => values.length >= 3)
  comparable.sort((a, b) => (average(b[1]) ?? 0) - (average(a[1]) ?? 0))
  const coversWindow = posts.some(post => Date.parse(post.date) <= exactWindow)
  return {
    source, type, date: now.toISOString(), sample: recent.length, followers,
    postsPerWeek: coversWindow ? recent.length / 4 : null,
    likes: average(recent.map(post => post.likes)), comments: average(recent.map(post => post.comments)),
    views: average(recent.map(post => post.views)),
    strongestFormat: comparable.length >= 2 ? comparable[0][0] : null,
    rating: null, reviewCount: null, sampleLinks: recent.map(post => post.link),
  }
}

export function routeTurn(body: string): TurnSize {
  const plain = body.trim().toLowerCase().replaceAll('’', "'").replace(/[!.?]+$/, '')
  if (/^(hi|hello|hey|thanks|thank you|okay|ok|got it|sounds good|yes|no)( blanc)?$/.test(plain)) return 'small'
  if (/\b(money|price|refund|budget|complaint|legal|consent|strategy|campaign|offer|promotion|risky|sales|orders|rebrand|audience|why|wrong|upset|create|write|design|generate|product|picture|booking)\b/.test(plain)) return 'big'
  if (/^(what('s| is| are)|when|where|show me|how many)\b.*\b(week|next|followers|views|numbers|schedule|results|connectors)\b/.test(plain)) return 'small'
  if (/^how (do|can) i (connect|find|see|open)\b/.test(plain)) return 'small'
  if (/^(can you |please )?(remove the emoji|make (it|the caption) shorter|shorten the caption|move (it|the post)|change the date)\b/.test(plain)) return 'small'
  return 'big'
}

export async function runChatWork(service: ChatRpc, work: Work, brandId?: string) {
  const run = await service<ChatRun | null>('claim_chat_run', { p_brand_id: brandId ?? null })
  if (!run) return false
  let setup = run.setup
  let name: string | null = null
  let body: string
  let role: Role = 'Strategist'
  let failed = false
  let kind = 'text'
  try {
    if (run.kind === 'onboarding_read' || (setup?.stage === 'reading' && /^retry$/i.test(run.body.trim()))) {
      if (!setup) throw Error('Onboarding details are missing')
      const result = await work.read(run)
      name = result.facts.find(fact => fact.type === 'Name')?.value.slice(0, 80) ?? null
      setup = { ...setup, ...result, stage: 'goal' }
      kind = 'action'
      body = openingRead(result.baseline, name)
    } else if (setup?.stage === 'goal' && run.afterOnboardingQuestion
      && !run.body.trim().endsWith('?') && routeTurn(run.body) !== 'small') {
      setup = { ...setup, ...readGoalAndFollowers(run.body, setup.baseline), goalDate: new Date().toISOString(), stage: 'ready' }
      setup.recommendation = await work.recommend?.(run, setup).catch(() => undefined)
      body = 'Here’s where I’d put the effort this month.\n\n' + describeRecommendation(setup, setup.recommendation)
      if (work.verify) {
        setup.kitCheck = await work.verify(run, setup)
        if (!setup.kitCheck.ready) {
          setup.stage = 'kit_review'
          body += '\n\n' + (setup.kitCheck.question ?? 'I couldn’t finish checking the kit, so I’ll wait before using it to write posts.')
        }
      }
    } else if (setup?.stage === 'kit_review' && work.verify && (
      /^retry kit\.?$/i.test(run.body.trim()) || Boolean(setup.kitCheck?.question && !run.body.endsWith('?') && routeTurn(run.body) !== 'small')
    )) {
      const question = setup.kitCheck?.question
      if (question && !/^retry kit\.?$/i.test(run.body.trim())) {
        setup = { ...setup, kitAnswers: [...(setup.kitAnswers ?? []), {
          question, answer: run.body, date: new Date().toISOString(), section: setup.kitCheck?.section,
        }] }
      }
      const newPlan = setup.recommendation ? undefined : await work.recommend?.(run, setup).catch(() => undefined)
      if (newPlan) setup = { ...setup, recommendation: newPlan }
      setup.kitCheck = await work.verify(run, setup)
      if (setup.kitCheck.ready) setup.stage = 'ready'
      body = setup.kitCheck.ready ? 'The kit passed the checks. I’ll use it for the next drafts.'
        : setup.kitCheck.question ?? 'I couldn’t finish checking the kit. Say “retry kit” to try again.'
      if (newPlan) body = describeRecommendation(setup, newPlan) + '\n\n' + body
    } else {
      const size = routeTurn(run.body)
      role = size === 'small' ? 'Analyst' : 'Strategist'
      const reply = await work.reply(run, size)
      body = reply?.trim() || 'I couldn’t draft a reply just now. Send the question again to give it another try.'
    }
  } catch {
    failed = true
    body = run.kind === 'onboarding_read' || setup?.stage === 'reading'
      ? 'I couldn’t finish the account read. Send “retry” when you’re ready and I’ll pick it up here.'
      : 'I couldn’t finish that reply. Send the question again to give it another try.'
  }
  const payload = { version: 1, role, job: chatJobs[role], ...(setup?.baseline && (kind === 'action') ? {
    references: [{ label: 'Instagram source', href: setup.baseline.source, role: 'Analyst' }],
  } : {}) }
  return service<boolean>('finish_chat_run', {
    p_run: run.id, p_attempt: run.attempt, p_kind: kind, p_body: body.slice(0, 4000),
    p_payload: payload, p_setup: setup, p_name: name, p_failed: failed,
  })
}
