import type { Fact } from '@/lib/plan/reader'
import type { CompetitorPost } from '@/lib/competitors/data'
import type { KitCheck, kitSections } from './kit-check'
import { describeRecommendation, openingRead, type Recommendation } from './recommendation'
import { ChatSpendLimit } from './spend'
import { isGreeting, metricNames, type OwnerTurn } from './turn'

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
  strongestFormat: string | null; rating: number | null; reviewCount: number | null; sampleLinks: string[]; ownerQuote?: string; ownerFollowersAt?: string; googleReviewSource?: string;
}
export type GoalMetric = 'followers' | 'likes' | 'comments' | 'views' | 'reviewCount'
export type GoalSignal = {
  metric: GoalMetric; source: string | null; sourceType: 'connected' | 'public' | 'owner' | 'pending';
  startingValue: number | null; observedAt: string | null; proxyFor?: 'sales' | 'bookings' | 'walk-ins';
}
export type ChatSetup = {
  domain: string; website: string; instagram: string; timeZone: string;
  stage: 'reading' | 'goal' | 'kit_review' | 'ready'; facts?: Fact[]; baseline?: Baseline; goal?: string; goalDate?: string;
  recommendation?: Recommendation; kitCheck?: KitCheck; goalSignal?: GoalSignal;
  failedStep?: 'research' | 'recommendation'; firstMonthApprovedAt?: string;
  kitAnswers?: { answer: string; question: string; date: string; section?: (typeof kitSections)[number] }[];
}
export type ChatHome = {
  brandId: string; name: string; setup: ChatSetup | null; messages: ChatMessage[];
  before: number | null; pending: boolean; editable: boolean;
}
export type ShowBrand = { brandId: string; chat: boolean; created: boolean }
export type ChatRun = {
  id: string; attempt: number; brandId: string; name: string; kind: 'onboarding_read' | 'owner_turn' | 'onboarding_recommend';
  setup: ChatSetup | null; body: string; history: Pick<ChatMessage, 'actor' | 'body' | 'kind'>[];
}
export type ChatRpc = <T>(name: string, parameters: Record<string, unknown>) => Promise<T>
export type Research = { facts: Fact[]; baseline: Baseline }
export type Work = {
  read: (run: ChatRun) => Promise<Research>;
  understand: (run: ChatRun) => Promise<OwnerTurn>;
  recommend: (run: ChatRun, setup: ChatSetup) => Promise<Recommendation>;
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
    views: average(recent.filter(post => post.format === 'reel').map(post => post.views)),
    strongestFormat: comparable.length >= 2 ? comparable[0][0] : null,
    rating: null, reviewCount: null, sampleLinks: recent.map(post => post.link),
  }
}

function goalSignal(metric: GoalMetric, baseline?: Baseline): GoalSignal {
  const source = metric === 'reviewCount' ? baseline?.googleReviewSource : baseline?.source
  const startingValue = source ? (baseline?.[metric] ?? null) : null
  const ownerCorrected = metric === 'followers' ? baseline?.ownerFollowersAt : undefined
  const sourceType = ownerCorrected ? 'owner' : baseline?.type
  return {
    metric, startingValue,
    source: startingValue === null || !baseline ? null : ownerCorrected ? baseline.ownerQuote ?? null : source ?? null,
    sourceType: startingValue === null || !sourceType || sourceType === 'unavailable' ? 'pending' : sourceType,
    observedAt: startingValue === null || !baseline ? null : ownerCorrected ?? baseline.date,
  }
}

export async function runChatWork(service: ChatRpc, work: Work, brandId?: string) {
  const run = await service<ChatRun | null>('claim_chat_run', { p_brand_id: brandId ?? null })
  if (!run) return false

  const advance = (next: ChatRun['kind'], setup: ChatSetup | null = null, body: string | null = null) =>
    service<boolean>('advance_chat_run', {
      p_run: run.id, p_attempt: run.attempt, p_next: next, p_setup: setup, p_body: body,
    })

  let setup = run.setup
  let name: string | null = null
  let role: Role = 'Strategist'
  let failed = false
  let kind = 'text'
  let body: string

  try {
    if (run.attempt > 2) throw Error('The previous attempt expired.')
    if (run.kind === 'onboarding_read') {
      if (!setup) throw Error('Onboarding details are missing')
      const result = await work.read(run)
      name = result.facts.find(fact => fact.type === 'Name')?.value.slice(0, 80) ?? null
      setup = { ...setup, ...result, stage: 'goal', failedStep: undefined }
      kind = 'action'
      body = openingRead(result.baseline, name)
    } else if (run.kind === 'onboarding_recommend') {
      if (!setup?.goal) throw Error('A goal is required for the recommendation.')
      const recommendation = await work.recommend(run, setup)
      setup = { ...setup, recommendation, failedStep: undefined }
      body = 'Here’s where I’d put the effort this month.\n\n' + describeRecommendation(setup, recommendation)
    } else if (isGreeting(run.body)) {
      body = 'Hi! What can I help with?'
    } else {
      const turn = await work.understand(run)
      switch (turn.action) {
        case 'answer':
        case 'clarify':
          body = turn.reply
          break
        case 'set_goal': {
          if (!setup || setup.stage === 'reading') {
            body = 'I’ll need to finish looking at your business first. Then we can pick a goal that fits.'
            break
          }
          const signal = turn.metric ? { ...goalSignal(turn.metric, setup.baseline), proxyFor: turn.proxyFor ?? undefined } : undefined
          const updated = {
            ...setup, goal: turn.goal, goalDate: new Date().toISOString(), goalSignal: signal,
            stage: setup.stage === 'goal' ? 'kit_review' as const : setup.stage,
            recommendation: undefined, failedStep: undefined,
          }
          const source = signal?.sourceType === 'owner' ? 'the number you shared'
            : signal?.sourceType === 'connected' ? 'your connected account' : 'your public profile'
          const unavailable = signal?.proxyFor ? ` I can’t see ${signal.proxyFor} directly.` : ''
          const measurement = signal
            ? signal.startingValue === null
              ? ` I’ll track ${metricNames[signal.metric]} once I can read that number.`
              : ` I’ll watch ${metricNames[signal.metric]}, starting at ${signal.startingValue.toLocaleString('en-IN')} from ${source}.`
            : ''
          return advance('onboarding_recommend', updated, `I’ve saved your goal: ${turn.goal}.${unavailable}${measurement} I’ll work out what each channel can do for it.`)
        }
        case 'correct_followers':
          if (!setup?.baseline) {
            body = 'I’ll need to finish the account read before I can add that number.'
            break
          }
          setup = {
            ...setup,
            baseline: {
              ...setup.baseline, followers: turn.count, ownerQuote: run.body, ownerFollowersAt: new Date().toISOString(),
            },
          }
          body = `I’ve recorded ${turn.count.toLocaleString('en-IN')} Instagram followers from your message.`
          role = 'Analyst'
          break
        case 'answer_kit_question':
          if (!setup?.kitCheck?.question) {
            body = 'Which part of the kit would you like to add that to?'
            break
          }
          setup = {
            ...setup,
            kitAnswers: [...(setup.kitAnswers ?? []), {
              question: setup.kitCheck.question, answer: turn.answer, date: new Date().toISOString(), section: setup.kitCheck.section,
            }],
            kitCheck: { ...setup.kitCheck, question: undefined },
          }
          body = 'I’ve saved that with your kit.'
          break
        case 'skip_kit_question':
          if (!setup?.kitCheck?.question) {
            body = 'There’s no kit question waiting right now.'
            break
          }
          setup = { ...setup, kitCheck: { ...setup.kitCheck, question: undefined } }
          body = 'I’ll leave that detail out of the kit for now.'
          break
        case 'retry':
          if (turn.step === 'research' && setup?.stage === 'reading') {
            return advance('onboarding_read', null, 'I’ll take another look at your business.')
          }
          if (turn.step === 'recommendation' && setup?.goal) {
            return advance('onboarding_recommend', null, 'I’ll try the recommendation again with the numbers I have.')
          }
          body = 'There’s nothing I can retry on that step right now.'
          break
        case 'change_post':
          body = 'I can help talk through the change here. Editing posts from this conversation is still being set up.'
          break
        case 'change_scope':
        case 'pause':
        case 'resume':
        case 'remember_preference':
          body = 'That setting can’t be changed from this conversation yet.'
          break
      }
    }
  } catch (error) {
    if (error instanceof ChatSpendLimit) {
      body = error.message
    } else if (run.attempt < 2) {
      return advance(run.kind)
    } else {
      body = run.kind === 'onboarding_read'
        ? 'I couldn’t finish looking up your business. You can ask me to try again.'
        : run.kind === 'onboarding_recommend'
          ? 'Your goal is saved. I couldn’t finish working out where to focus. Ask me to try the recommendation again.'
          : 'I couldn’t finish that reply. Try sending it again.'
    }
    failed = true
    if (setup && run.kind !== 'owner_turn') {
      setup = { ...setup, failedStep: run.kind === 'onboarding_read' ? 'research' : 'recommendation' }
    }
  }
  const payload = { version: 1, role, job: chatJobs[role], ...(setup?.baseline && kind === 'action' ? {
    references: [{ label: 'Instagram source', href: setup.baseline.source, role: 'Analyst' }],
  } : {}) }
  return service<boolean>('finish_chat_run', {
    p_run: run.id, p_attempt: run.attempt, p_kind: kind, p_body: body.slice(0, 4000),
    p_payload: payload, p_setup: setup !== run.setup ? setup : null, p_name: name, p_failed: failed,
  })
}
