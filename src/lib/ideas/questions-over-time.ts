import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData } from '@/stores/brand'
import type { BeliefKind, BrandPlan, OwnerQuestion } from '@/lib/v1/contract'
import { goals } from '@/lib/plan/model'
import { isMissingTable } from '@/lib/server/admin'
import {
  resolveBrandPlanAndLimits,
  saveDailyQuestion,
  toOwnerQuestion,
  type OwnerQuestionRow,
} from './engine'
import { cleanBlancText } from './voice'

const DAY_MS = 86_400_000

function isPriceOrClaimStatement(statement: string): boolean {
  return (
    /[₹$€£]|CHF|INR|USD|EUR|\b\d+(?:[.,]\d+)?\s*(?:%|rs|rupees|years|since|hours|mins|days)\b/i.test(statement) ||
    /\b(handmade|organic|free|award|best|only|first|certified|fresh|daily|price)\b/i.test(statement)
  )
}

async function pickUpcomingRealPost(
  admin: SupabaseClient,
  brandId: string,
): Promise<{ id: string; topic: string } | null> {
  const res = await admin
    .from('posts')
    .select('id, content, scheduled_for, created_at')
    .eq('brand_id', brandId)
    .is('published_at', null)
    .order('scheduled_for', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(5)

  if (res.error || !res.data?.length) return null
  const first = res.data[0] as { id: string; content?: Record<string, unknown> | null }
  const topic =
    typeof first.content?.topic === 'string' && first.content.topic.trim()
      ? cleanBlancText(first.content.topic)
      : 'your upcoming post'
  return { id: String(first.id), topic }
}

function brandAgeDays(brand: BrandData, now: Date): number {
  const finished = brand.brandInfo?.onboarding?.finishedAt || brand.brandInfo?.onboarding?.startedAt
  if (!finished) return 1
  const parsed = Date.parse(finished)
  if (!Number.isFinite(parsed)) return 1
  return Math.max(0, Math.floor((now.getTime() - parsed) / DAY_MS))
}

function ensureAnswerButtons(
  answers: OwnerQuestion['answers'],
  fallback: OwnerQuestion['answers'],
): OwnerQuestion['answers'] {
  const valid = (answers || []).filter((a) => a.label?.trim() && a.value?.trim())
  return valid.length >= 2 ? valid : fallback
}

/**
 * Runs daily for each active brand and asks at most ONE new question per day:
 * 1. Week 1: one question a day, tied to a real post, about facts still marked `proposed` (prices, claims, etc.).
 * 2. Skipped onboarding questions: re-asked on a real post with answer buttons.
 * 3. Monthly: 3 questions across 3 separate days (Anything coming up? Same goal? Did customers mention a post?).
 */
export async function runQuestionsOverTime(
  brand: BrandData,
  now: Date,
  admin: SupabaseClient,
): Promise<{ summary: string; question?: OwnerQuestion }> {
  const historyRes = await admin
    .from('owner_questions')
    .select('*')
    .eq('brand_id', brand.id)
    .eq('kind', 'question')
    .order('created_at', { ascending: false })
    .limit(200)

  if (historyRes.error) {
    if (isMissingTable(historyRes.error)) {
      return { summary: 'Questions table is not active yet.' }
    }
    throw new Error("I couldn't read this brand's past questions.")
  }

  const history = ((historyRes.data || []) as OwnerQuestionRow[]).map(toOwnerQuestion)
  const todayStr = now.toISOString().slice(0, 10)
  if (history.some((q) => q.createdAt.slice(0, 10) === todayStr)) {
    return { summary: 'Already asked one question today.' }
  }

  const askedBeliefIds = new Set<string>()
  const reaskedOnboardingIds = new Set<string>()
  for (const q of history) {
    const meta = q.action?.undo
    if (typeof meta?.beliefId === 'string') askedBeliefIds.add(meta.beliefId)
    if (typeof meta?.reaskedFromId === 'string') reaskedOnboardingIds.add(meta.reaskedFromId)
  }

  const realPost = await pickUpcomingRealPost(admin, brand.id)
  const ageDays = brandAgeDays(brand, now)

  // 1. Week 1 (or any remaining unconfirmed proposed price/claim facts when a real post exists):
  // Ask one question a day, tied to a real post, about facts still marked `proposed`.
  const proposedRes = await admin
    .from('beliefs')
    .select('id, kind, polarity, statement')
    .eq('brand_id', brand.id)
    .eq('status', 'proposed')
    .in('kind', ['fact', 'rule', 'audience_trait'])
    .limit(30)

  if (!proposedRes.error && proposedRes.data?.length && (ageDays <= 7 || realPost)) {
    const candidates = (proposedRes.data as Array<{ id: string; kind: BeliefKind; polarity: 'do' | 'avoid' | 'neutral'; statement: string }>)
      .filter((b) => !askedBeliefIds.has(b.id) && b.statement?.trim())
      .sort((a, b) => Number(isPriceOrClaimStatement(b.statement)) - Number(isPriceOrClaimStatement(a.statement)))

    const pick = candidates[0]
    if (pick && (realPost || ageDays <= 7)) {
      const cleanFact = cleanBlancText(pick.statement).replace(/[.?!]+$/, '').slice(0, 140)
      const postRef = realPost ? `Next post on "${realPost.topic.slice(0, 48)}"` : "Tomorrow's post"
      const prompt = isPriceOrClaimStatement(cleanFact)
        ? `${postRef} uses "${cleanFact}". Still right?`
        : `For ${postRef.toLowerCase()}, should I lean on "${cleanFact}"?`

      const saved = await saveDailyQuestion(
        admin,
        {
          brandId: brand.id,
          postId: realPost?.id ?? null,
          source: realPost ? 'post' : 'weekly',
          prompt,
          why: 'I want to confirm this before putting it in a post.',
          answers: [
            { label: "Yes, that's right", value: 'confirm' },
            { label: 'Update it', value: 'update' },
            { label: 'Leave it out', value: 'remove' },
          ],
          allowText: true,
          allowVoice: true,
          savesTo: {
            belief: { kind: pick.kind, polarity: pick.polarity },
          },
          meta: { beliefId: pick.id },
        },
        now,
      )

      if (saved.saved && saved.question) {
        return { summary: 'Asked one question to confirm a proposed fact.', question: saved.question }
      }
    }
  }

  // 2. Skipped onboarding questions: re-ask them on a real post.
  const skippedOnboarding = history.find(
    (q) => q.source === 'onboarding' && q.status === 'skipped' && !reaskedOnboardingIds.has(q.id),
  )
  if (skippedOnboarding && realPost) {
    const answers = ensureAnswerButtons(skippedOnboarding.answers, [
      { label: 'Share a quick detail', value: 'share_detail' },
      { label: 'Keep it simple for now', value: 'keep_simple' },
    ])
    const basePrompt = cleanBlancText(skippedOnboarding.prompt)
    const prompt = `Before I finish "${realPost.topic.slice(0, 44)}": ${basePrompt.charAt(0).toLowerCase()}${basePrompt.slice(1)}`

    const saved = await saveDailyQuestion(
      admin,
      {
        brandId: brand.id,
        postId: realPost.id,
        source: 'post',
        prompt,
        why: 'You skipped this during setup, and it helps me get this post right.',
        answers,
        multi: skippedOnboarding.multi,
        allowText: true,
        allowVoice: true,
        savesTo: skippedOnboarding.savesTo ?? { belief: { kind: 'fact', polarity: 'neutral' } },
        meta: { reaskedFromId: skippedOnboarding.id },
      },
      now,
    )

    if (saved.saved && saved.question) {
      return { summary: 'Re-asked a skipped setup question on an upcoming post.', question: saved.question }
    }
  }

  // 3. Monthly: 3 questions (Anything coming up? Same goal? Did customers mention a post?)
  const monthPrefix = now.toISOString().slice(0, 7)
  const monthlyAskedKeys = new Set(
    history
      .filter((q) => q.source === 'monthly' && q.createdAt.startsWith(monthPrefix))
      .map((q) => String(q.action?.undo?.monthlyKey || '')),
  )

  const { plan } = await resolveBrandPlanAndLimits(admin, brand, now)
  const currentGoalLabel = goals[plan.goal] || 'Stay consistent'
  const alternateGoals = (Object.entries(goals) as Array<[BrandPlan['goal'], string]>)
    .filter(([key]) => key !== plan.goal && key !== 'other')
    .slice(0, 3)

  const monthlyMenu: Array<{
    key: string
    prompt: string
    why: string
    answers: OwnerQuestion['answers']
    allowText: boolean
    allowVoice: boolean
    savesTo: OwnerQuestion['savesTo']
  }> = [
    {
      key: 'coming_up',
      prompt: 'Anything coming up soon, like a launch, an event or a busy season?',
      why: "I'll shape next month's posts around it.",
      answers: [
        { label: 'A launch or new item', value: 'launch' },
        { label: 'An event or holiday', value: 'event' },
        { label: 'Nothing special right now', value: 'steady' },
      ],
      allowText: true,
      allowVoice: true,
      savesTo: { belief: { kind: 'fact', polarity: 'do' } },
    },
    {
      key: 'same_goal',
      prompt: `Still aiming for "${currentGoalLabel.toLowerCase()}", or has your goal changed?`,
      why: 'Your goal sets the mix of statics, carousels and reels each week.',
      answers: [
        { label: `Same goal (${currentGoalLabel})`, value: plan.goal },
        ...alternateGoals.map(([value, label]) => ({ label, value })),
      ],
      allowText: false,
      allowVoice: false,
      savesTo: { plan: 'goal' },
    },
    {
      key: 'customer_mentions',
      prompt: 'Did any customers mention one of your posts this month?',
      why: "Hearing what people bring up in person or in DMs tells me what's landing.",
      answers: [
        { label: 'Yes, in person or DM', value: 'yes_mentioned' },
        { label: 'Someone asked about a product', value: 'product_inquiry' },
        { label: 'Not that I heard', value: 'not_heard' },
      ],
      allowText: true,
      allowVoice: true,
      savesTo: { belief: { kind: 'lesson', polarity: 'do' } },
    },
  ]

  // Only start monthly check-in after Week 1 so Week 1 stays focused on confirming facts
  if (ageDays >= 7) {
    const nextMonthly = monthlyMenu.find((item) => !monthlyAskedKeys.has(item.key))
    if (nextMonthly) {
      const saved = await saveDailyQuestion(
        admin,
        {
          brandId: brand.id,
          postId: null,
          source: 'monthly',
          prompt: nextMonthly.prompt,
          why: nextMonthly.why,
          answers: nextMonthly.answers,
          allowText: nextMonthly.allowText,
          allowVoice: nextMonthly.allowVoice,
          savesTo: nextMonthly.savesTo,
          meta: { monthlyKey: nextMonthly.key, month: monthPrefix },
        },
        now,
      )
      if (saved.saved && saved.question) {
        return { summary: `Asked monthly question (${nextMonthly.key}).`, question: saved.question }
      }
    }
  }

  return { summary: 'No new question needed today.' }
}
