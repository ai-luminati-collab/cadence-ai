import { judgeAccount } from '@/lib/competitors/audit'
import type { Fact } from '@/lib/plan/reader'
import type { CompetitorPost } from '@/lib/competitors/data'
import type { MonthPlan } from './month'
import type { ChatBrandKit } from './brand-kit-document'
import type { BrandVisualKit } from '@/stores/brand'
import type { KitCheck, kitSections } from './kit-check'
import { discoveredChannels, openingRead, recommendationBrief, recommendationMessage, taskForRecommendation, validateRecommendation, type Recommendation, type RecommendationTask } from './recommendation'
import { ChatSpendLimit } from './spend'
import { explicitGoalTurn, isGreeting, type OwnerTurn } from './turn'
import { BRAND_KIT_NAME, type MeasuredMonthWait, type OnboardingStep } from './setup-progress'
import { applyScopeChanges, describeScope, describeScopeSettings, scopeFromProposal, type PostingScope, type RecommendationChannel } from './posting-scope'
import { askAboutSignal, goalSignal, metricNames, proposeSignal, type GoalMetric, type GoalOutcome, type GoalSignal, type PendingGoalSignal } from './goal-signal'

import { chatJobs, type Role } from './roles'
import { logChatFailure } from './chat-failure'

export { chatJobs, type Role } from './roles'
export type ChatReference = { label: string; href: string; role: Role; revision?: number }
export type ChatMessage = {
  id: string; seq: number; actor: 'owner' | 'blanc' | 'system'; kind: string; body: string;
  payload: { role?: Role; job?: string; references?: ChatReference[]; recommendationTask?: boolean; pauseUndo?: string; loopKind?: string; emailPreview?: { subject: string; body: string } }; created_at: string;
}
export type Baseline = {
  source: string; date: string; type: 'connected' | 'public' | 'owner' | 'unavailable'; sample: number;
  followers: number | null; postsPerWeek: number | null; likes: number | null; comments: number | null; views: number | null;
  tryThis?: string[]; strongestFormat: string | null; rating: number | null; reviewCount: number | null; sampleLinks: string[]; ownerQuote?: string; ownerFollowersAt?: string; googleReviewSource?: string; bioLink?: string | null;
}
export type ChatSetup = {
  shareOnlyChannels?: string[];
  domain: string; website: string; instagram: string; timeZone: string;
  stage: 'reading' | 'goal' | 'kit_review' | 'ready'; facts?: Fact[]; baseline?: Baseline; goal?: string; goalDate?: string;
  recommendation?: Recommendation; kitCheck?: KitCheck; goalSignal?: GoalSignal; pendingGoalSignal?: PendingGoalSignal;
  failedStep?: 'research' | 'recommendation' | 'kit'; firstMonthReadyAt?: string; firstMonthApprovedAt?: string; monthWait?: MeasuredMonthWait;
  brandKit?: ChatBrandKit; findingsReviewedAt?: string;
  pauseUndo?: { id: string; started?: string; changes: unknown[] };
  pause?: { at: string; until?: string; recovery?: import('./slot-recovery').TimedRecovery };
  trialWeeks?: 2;
  kitLessons?: { at: string; reason: string; source: string }[];
  priorMonths?: MonthPlan[]; renewal?: { start: string; reviewBy: string; requestedAt: string };
  monthSession?: MonthPlan; monthPlanFailure?: string; monthPlanLease?: { id: string; at: string };
  firstMonthStartedAt?: string; sharePreference?: 'done' | 'share';
  lookPicks?: BrandVisualKit['styleScreenshots'];
  onboardingStep?: OnboardingStep; approvedChannels?: RecommendationChannel[];
  channelBaselines?: Partial<Record<RecommendationChannel, Baseline>>;
  reelsAvailable?: boolean; knownCompetitors?: string[]; competitorSuggestions?: string[];
  scopeProposal?: PostingScope; pendingPostingScope?: PostingScope; postingScope?: PostingScope;
  kitAnswers?: { answer: string; question: string; date: string; section?: (typeof kitSections)[number] }[];
}
export type ChatHome = {
  ownerFirstName?: string;
  brandId: string; name: string; setup: ChatSetup | null; setupVersion?: number; messages: ChatMessage[];
  before: number | null; pending: boolean; editable: boolean; recommendationTasks?: RecommendationTask[];
}
export type ShowBrand = { brandId: string; chat: boolean; created: boolean }
export type ChatRun = {
  id: string; attempt: number; brandId: string; name: string; kind: 'onboarding_read' | 'owner_turn' | 'onboarding_recommend' | 'onboarding_kit' | 'verify_kit';
  setup: ChatSetup | null; body: string; history: Pick<ChatMessage, 'actor' | 'body' | 'kind'>[];
}
export type ChatRpc = <T>(name: string, parameters: Record<string, unknown>) => Promise<T>
export type Research = { competitorSuggestions?: string[]; facts: Fact[]; baseline: Baseline; channelBaselines?: ChatSetup['channelBaselines']; reelsAvailable?: boolean; reviewFindings?: boolean; instagram?: string; timeZone?: string }
export type Work = {
  read: (run: ChatRun) => Promise<Research>;
  understand: (run: ChatRun) => Promise<OwnerTurn>;
  recommend: (run: ChatRun, setup: ChatSetup) => Promise<Recommendation>;
  synthesizeKit?: (run: ChatRun, setup: ChatSetup) => Promise<ChatBrandKit>;
  verifyKit?: (run: ChatRun, setup: ChatSetup) => Promise<KitCheck>;
  timelyPost?: (run: ChatRun, input: Extract<OwnerTurn, { action: 'timely_post' }>) => Promise<{ id: string }>;
  recoverPause?: (run: ChatRun, setup: ChatSetup) => Promise<{ actions: unknown[]; message: string }>;
}

const average = (values: (number | undefined)[]) => {
  const known = values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0)
  return known.length ? Math.round(known.reduce((sum, value) => sum + value, 0) / known.length) : null
}

export function summarizeAccount(
  source: string, type: Baseline['type'], now: Date, posts: CompetitorPost[], followers: number | null = null,
  platform: 'instagram' | 'facebook' | 'linkedin' = 'instagram',
): Baseline {
  const day = 86_400_000
  const exactWindow = now.getTime() - 28 * day
  const recent = posts.filter(post => Date.parse(post.date) >= exactWindow && Date.parse(post.date) <= now.getTime())
  const formats = new Map<string, number[]>()
  for (const post of recent) {
    if (post.views === undefined) continue
    const format = post.format.toLowerCase()
    formats.set(format, [...(formats.get(format) ?? []), post.views])
  }
  const comparable = [...formats].filter(([, values]) => values.length >= 3)
  comparable.sort((a, b) => (average(b[1]) ?? 0) - (average(a[1]) ?? 0))
  const audit = judgeAccount({ side: 'brand', name: 'Your account', platform }, posts, now)
  const coversWindow = posts.some(post => Date.parse(post.date) <= exactWindow)
  return {
    source, type, date: now.toISOString(), sample: recent.length, followers,
    postsPerWeek: coversWindow ? recent.length / 4 : null,
    likes: average(recent.map(post => post.likes)), comments: average(recent.map(post => post.comments)),
    views: average(recent
      .filter(post => post.format.toLowerCase() === 'reel' || (platform !== 'instagram' && post.format.toLowerCase() === 'video'))
      .map(post => post.views)),
    ...(audit.tryThis.length ? { tryThis: audit.tryThis } : {}),
    strongestFormat: comparable.length >= 2 && average(comparable[0][1]) !== average(comparable[1][1]) ? comparable[0][0] : null,
    rating: null, reviewCount: null, sampleLinks: recent.map(post => post.link),
  }
}

export async function runChatWork(service: ChatRpc, work: Work, brandId?: string) {
  const run = await service<ChatRun | null>('claim_chat_run', { p_brand_id: brandId ?? null }).catch(error => {
    logChatFailure('claim_chat_run', error)
    throw error
  })
  if (!run) return false

  const advance = (next: ChatRun['kind'], setup: ChatSetup | null = null, body: string | null = null) =>
    service<boolean>('advance_chat_run', {
      p_run: run.id, p_attempt: run.attempt, p_next: next, p_setup: setup, p_body: body,
    })

  const confirmGoal = (current: ChatSetup, goal: string, metric: GoalMetric | null, outcome: GoalOutcome | null) => {
    const signal = metric ? goalSignal(metric, current.baseline, outcome ?? undefined) : undefined
    const source = signal?.sourceType === 'owner' ? 'the number you shared'
      : signal?.sourceType === 'connected' ? 'your connected account' : 'your public profile'
    const measurement = signal
      ? signal.startingValue === null
        ? ` I’ll track ${metricNames[signal.metric]} once I can read that number.`
        : ` I’ll watch ${metricNames[signal.metric]}, starting at ${signal.startingValue.toLocaleString('en-IN')} from ${source}.`
      : ''
    const limitation = outcome && metric && !current.pendingGoalSignal ? ` I can’t see ${outcome} directly.` : ''
    return advance('onboarding_recommend', {
      ...current, goal, goalDate: new Date().toISOString(), goalSignal: signal, pendingGoalSignal: undefined,
      stage: current.stage === 'goal' ? 'kit_review' : current.stage,
      onboardingStep: current.stage === 'goal' ? 'scope' : current.onboardingStep,
      recommendation: undefined, scopeProposal: undefined, pendingPostingScope: undefined, failedStep: undefined,
    }, `I’ll plan around your goal: ${goal.replace(/[.!?]+$/, '')}.${limitation}${measurement} I’ll work out what goes into your first month.`)
  }

  const saveRecommendation = (current: ChatSetup, scope: PostingScope, draft: Recommendation, edited: boolean) => {
    const recommendation = validateRecommendation({ ...current, pendingPostingScope: scope }, draft)
    const next: ChatSetup = {
      ...current, recommendation, postingScope: scope,
      scopeProposal: undefined, pendingPostingScope: undefined, failedStep: undefined,
      onboardingStep: !current.onboardingStep || current.onboardingStep === 'scope' ? 'photos' : current.onboardingStep,
    }
    const task = taskForRecommendation(next, recommendation)
    const recap = `Here’s the posting plan I’ve saved.\n${describeScope(scope)}`
    return service<boolean>('finish_chat_recommendation', {
      p_run: run.id, p_attempt: run.attempt,
      p_body: edited ? `${recap}\n\n${recommendationMessage(next, recommendation)}` : recap,
      p_setup: next, p_brief: recommendationBrief(recommendation),
      p_booking_link: task?.href ?? null,
    })
  }

  let setup = run.setup
  let reference: ChatReference | undefined
  let name: string | null = null
  let role: Role = 'Strategist'
  let failed = false
  let kind = 'text'
  let body: string
  const retryStep = run.kind === 'onboarding_read' ? 'check your website and public profiles'
    : run.kind === 'onboarding_recommend' ? 'build your posting plan'
    : run.kind === 'onboarding_kit' ? 'build your Brand Kit'
    : run.kind === 'verify_kit' ? 'check draft posts against your Brand Kit'
    : setup?.onboardingStep === 'goal' ? 'save your goal from your last message'
    : 'read your last message'

  try {
    if (run.attempt > 2) throw Error('The previous attempt expired.')
    if (run.kind === 'onboarding_read') {
      if (!setup) throw Error('Onboarding details are missing')
      const result = await work.read(run)
      name = result.facts.find(fact => fact.type === 'Name')?.value.slice(0, 80) ?? null
      setup = { ...setup, ...result, stage: 'goal', onboardingStep: result.reviewFindings ? 'findings' : 'goal', failedStep: undefined }
      kind = 'action'
      body = result.reviewFindings
        ? `${name ? `I found ${name.replace(/[™®]/g, '')}.` : 'I’ve looked through the business link.'} Can you check the details I’ll use?`
        : openingRead(result.baseline, name)
    } else if (run.kind === 'onboarding_recommend') {
      if (!setup?.goal) throw Error('A goal is required for the recommendation.')
      const recommendation = validateRecommendation(setup, await work.recommend(run, setup))
      const agreed = setup.pendingPostingScope ?? setup.postingScope
      if (agreed) return await saveRecommendation(setup, agreed, recommendation, true)
      const proposed = scopeFromProposal(setup, recommendation)
      setup = { ...setup, recommendation, scopeProposal: proposed, failedStep: undefined }
      body = [
        recommendationMessage(setup, recommendation),
        `Here’s the schedule I’d start with.\n${describeScope(proposed)}`,
        describeScopeSettings(proposed),
        'Does that work, or would you change anything?',
      ].join('\n\n')
    } else if (run.kind === 'onboarding_kit') {
      if (!setup || !work.synthesizeKit) throw Error('The Brand Kit writer is unavailable.')
      const brandKit = await work.synthesizeKit(run, setup)
      setup = { ...setup, brandKit, onboardingStep: 'brand_kit', failedStep: undefined }
      kind = 'action'
      body = brandKit.reviewQueue.length
        ? `Your Brand Kit is ready to review. I’ve pulled out ${brandKit.reviewQueue.length} things for you to check.`
        : 'Your Brand Kit is ready to review. Take a look and mark it ready when you’re happy with it.'
    } else if (run.kind === 'verify_kit') {
      if (!setup?.brandKit?.readyAt || !work.verifyKit) throw Error('The Brand Kit checker is unavailable.')
      const kitCheck = await work.verifyKit(run, setup)
      // The check is calibration for the writer. Owner approval remains the only kit readiness gate.
      kind = 'job_update'
      body = kitCheck.ready ? 'I’ve checked how the Brand Kit reads in a few draft posts.'
        : 'I’ll rework any draft that goes beyond what we know.'
    } else if (isGreeting(run.body)) {
      body = 'Hi! What can I help with?'
    } else {
      const turn = explicitGoalTurn(run) ?? await work.understand(run)
      switch (turn.action) {
        case 'answer':
        case 'clarify':
          body = turn.reply
          break
        case 'set_goal': {
          if (setup?.onboardingStep === 'prepare_month') {
            body = 'I’m making the first month now. I’ll keep this run on the goal we agreed so you can review it all at once.'
            break
          }
          if (setup?.onboardingStep === 'findings') {
            body = 'Check what I found about your business first. Then we can pick a goal that fits.'
            break
          }
          if (!setup || setup.stage === 'reading') {
            body = 'I’ll need to finish looking at your business first. Then we can pick a goal that fits.'
            break
          }
          const existing = setup.pendingGoalSignal
          if (existing && existing.goal.trim().toLowerCase() === turn.goal.trim().toLowerCase() && turn.metric) {
            return await confirmGoal(setup, existing.goal, turn.metric, existing.proxyFor)
          }
          const alreadyAgreed = setup.goal === turn.goal && setup.goalSignal?.metric === turn.metric
          if (alreadyAgreed && setup.goalSignal) {
            body = `We’ve already picked ${metricNames[setup.goalSignal.metric]} for that goal.`
            break
          }
          const proposal = proposeSignal(turn.goal, turn.metric, turn.proxyFor, setup.baseline)
          if (!proposal) return await confirmGoal(setup, turn.goal, turn.metric, turn.proxyFor)
          setup = { ...setup, pendingGoalSignal: proposal }
          body = askAboutSignal(proposal, setup.baseline)
          break
        }
        case 'choose_goal_signal': {
          const pending = setup?.pendingGoalSignal
          if (setup && pending) return await confirmGoal(setup, pending.goal, turn.metric, pending.proxyFor)
          body = turn.metric && setup?.goalSignal?.metric === turn.metric
            ? `We’ve already picked ${metricNames[turn.metric]} for that goal.`
            : 'Which goal would you like to measure with that number?'
          break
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
            body = `Which part of your ${BRAND_KIT_NAME} would you like to add that to?`
            break
          }
          setup = {
            ...setup,
            kitAnswers: [...(setup.kitAnswers ?? []), {
              question: setup.kitCheck.question, answer: turn.answer, date: new Date().toISOString(), section: setup.kitCheck.section,
            }],
            kitCheck: { ...setup.kitCheck, question: undefined },
          }
          body = `I’ve saved that with your ${BRAND_KIT_NAME}.`
          break
        case 'skip_kit_question':
          if (!setup?.kitCheck?.question) {
            body = `There’s no ${BRAND_KIT_NAME} question waiting right now.`
            break
          }
          setup = { ...setup, kitCheck: { ...setup.kitCheck, question: undefined } }
          body = `I’ll leave that detail out of your ${BRAND_KIT_NAME} for now.`
          break
        case 'retry':
          if (turn.step === 'research' && setup?.stage === 'reading') {
            return await advance('onboarding_read', null, 'I’ll take another look at your business.')
          }
          if (turn.step === 'recommendation' && setup?.goal) {
            return await advance('onboarding_recommend', null, 'I’ll try the recommendation again with the numbers I have.')
          }
          body = 'There’s nothing I can retry on that step right now.'
          break
        case 'timely_post':
          if (!setup?.firstMonthApprovedAt || !work.timelyPost) {
            body = 'I can make timely posts once the first month is approved.'
            break
          }
          try {
            const post = await work.timelyPost(run, turn)
            reference = { label: 'Open the draft', href: '/brand-chat?' + new URLSearchParams({
              brandId: run.brandId, tab: 'month', postId: post.id,
            }), role: 'Writer' }
            kind = 'action'
            body = 'I’ll make the post now and bring it back for one approval.'
          } catch (error) {
            body = error instanceof Error ? error.message : 'I couldn’t start that post. Try again in a moment.'
          }
          break
        case 'change_post':
          body = 'I can help talk through the change here. Editing posts from this conversation is still being set up.'
          break
        case 'accept_scope':
          if (setup?.scopeProposal && setup.recommendation && !setup.pendingPostingScope) {
            return await saveRecommendation(setup, setup.scopeProposal, setup.recommendation, false)
          }
          body = setup?.pendingPostingScope ? 'I still have your changes. Ask me to try the revised plan again.'
            : setup?.postingScope ? 'Your posting plan is already saved.'
              : 'I’ll need to put together the proposed schedule first.'
          break
        case 'change_scope': {
          const current = setup?.pendingPostingScope ?? setup?.scopeProposal ?? setup?.postingScope
          if (!setup || !current) {
            body = 'I’ll need to put together the proposed schedule first.'
            break
          }
          const updated = applyScopeChanges(current, turn.changes, discoveredChannels(setup), Boolean(setup.reelsAvailable))
          if ('error' in updated) {
            body = updated.error
            break
          }
          return await advance('onboarding_recommend', { ...setup, pendingPostingScope: updated.scope, failedStep: undefined },
            'I’ll update the recommendation to match those changes.')
        }
        case 'pause':
        case 'resume': {
          if (!setup?.firstMonthApprovedAt) { body = 'There’s nothing scheduled to go out yet.'; break }
          const paused = turn.action === 'pause'
          let until: string | null = null
          if (turn.action === 'pause' && turn.until) {
            const { localSlot } = await import('./month')
            until = localSlot(turn.until, setup.timeZone)
            if (Date.parse(until) <= Date.now()) {
              body = 'That date has passed. When should I resume delivery?'
              break
            }
          }
          const recovery = !paused && setup.pause ? await work.recoverPause?.(run, setup) : null
          return await service<boolean>('finish_chat_pause_turn', {
            p_run: run.id, p_attempt: run.attempt, p_paused: paused,
            p_until: until, p_actions: recovery?.actions ?? [], p_body: recovery?.message ?? null,
          })
        }
        case 'remember_preference': {
          if (!setup) { body = 'Finish setting up the business first.'; break }
          if (setup.brandKit) {
            const { editBrandKit } = await import('./brand-kit-document')
            setup = { ...setup, brandKit: editBrandKit(setup.brandKit, {
              section: 'Voice', action: 'add', title: 'Owner preference', detail: turn.preference,
              reason: 'Owner asked BLANC to remember this',
            }) }
          } else setup = { ...setup, kitAnswers: [
            ...setup.kitAnswers ?? [], { answer: turn.preference, question: 'Owner asked BLANC to remember this', section: 'Voice', date: new Date().toISOString() },
          ] }
          body = 'I’ve saved that for the Brand Kit.'
          break
        }
      }
    }
  } catch (error) {
    logChatFailure(run.kind, error, run)
    if (error instanceof ChatSpendLimit) {
      body = error.message
    } else if (run.attempt < 2) {
      await service('send_chat_blanc_message', {
        p_brand_id: run.brandId, p_event_key: 'retry:' + run.id + ':' + run.kind, p_kind: 'job_update',
        p_body: `I’m trying again to ${retryStep}. Your work is saved.`,
        p_payload: { version: 1, role, job: chatJobs[role] },
      }).catch(issue => logChatFailure('send_retry_update', issue, run))
      try {
        return await advance(run.kind)
      } catch (issue) {
        logChatFailure('queue_retry', issue, run)
        body = `I couldn’t start another attempt to ${retryStep}. Your work is saved.`
      }
    } else {
      body = run.kind === 'onboarding_read'
        ? 'I couldn’t finish looking up your business. You can ask me to try again.'
        : run.kind === 'onboarding_recommend'
          ? setup?.pendingPostingScope
            ? 'I kept your changes. Ask me to try the revised recommendation again.'
            : 'Your goal is saved. I couldn’t finish working out where to focus. Ask me to try the recommendation again.'
          : run.kind === 'onboarding_kit'
            ? 'I couldn’t finish your Brand Kit. Your choices are saved and you can try again.'
            : run.kind === 'verify_kit'
              ? 'I couldn’t finish checking the test drafts. Your Brand Kit is ready.'
              : `I tried again to ${retryStep} and couldn’t finish. Your message is saved.`
    }
    failed = true
    if (setup && run.kind !== 'owner_turn' && run.kind !== 'verify_kit') {
      setup = { ...setup, failedStep: run.kind === 'onboarding_read' ? 'research' : run.kind === 'onboarding_kit' ? 'kit' : 'recommendation' }
    }
  }
  const payload = { version: 1, role, job: chatJobs[role], ...(reference ? { references: [reference] } : setup?.baseline && kind === 'action' ? {
    references: [{ label: 'Instagram source', href: setup.baseline.source, role: 'Analyst' }],
  } : {}) }
  return service<boolean>('finish_chat_run', {
    p_run: run.id, p_attempt: run.attempt, p_kind: kind, p_body: body.slice(0, 4000),
    p_payload: payload, p_setup: setup !== run.setup ? setup : null, p_name: name, p_failed: failed,
  }).catch(error => {
    logChatFailure('finish_chat_run', error, run)
    throw error
  })
}
