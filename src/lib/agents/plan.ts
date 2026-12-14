import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData, CalendarPost } from '@/stores/brand'
import type { BrandPlan, Platform, PostFormat, PostRequest, RequestPost } from '@/lib/v1/contract'
import { isPostLiveOrPossiblyLive, mergeAgentCalendar } from '@/lib/agent-calendar-merge'
import {
  isoWeekLabel,
  nextWeekMondayUtc,
  resolveBrandPlanAndLimits,
} from '@/lib/ideas/engine'
import { defaultPostAdapter } from '@/lib/ideas/post-adapter'
import { cleanBlancText } from '@/lib/ideas/voice'
import type { Limits } from '@/lib/plan/model'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { isMissingTable } from '@/lib/server/admin'
import { stripLongDashes } from '@/lib/text-hygiene'
import { getTaskPostId, reconcilePostTasks } from '@/lib/task-lifecycle'
import { addAgentItems, type AgentItem } from './state'

export interface PlanChange {
  before: CalendarPost | null
  after: CalendarPost | null
  reason: string
}

const DAY_MS = 86_400_000
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export function occupiedDays(post: CalendarPost) {
  return (post.platforms?.length ? post.platforms : [post.platform]).map(
    (platform) => post.date + ':' + (normalizePublishPlatformKey(platform) || platform.toLowerCase()),
  )
}

export function isProtected(doc: BrandData, post: CalendarPost, scheduled: ReadonlySet<string>) {
  return (
    post.stage1Approved ||
    scheduled.has(post.id) ||
    isPostLiveOrPossiblyLive(post) ||
    (doc.agencyTasks || []).some((task) => task.status === 'approved' && getTaskPostId(task) === post.id)
  )
}

export async function scheduledIds(admin: SupabaseClient, brandId: string) {
  const result = await admin
    .from('scheduled_posts')
    .select('post_id')
    .eq('brand_id', brandId)
    .in('status', ['scheduled', 'running', 'published', 'unknown'])
  if (result.error && !isMissingTable(result.error)) throw new Error("I couldn't check the schedule.")
  return new Set<string>((result.data || []).map((row) => row.post_id))
}

export function applyPlan(
  doc: BrandData,
  changes: PlanChange[],
  scheduled: ReadonlySet<string>,
  now: Date,
): BrandData {
  let calendar = doc.calendar || []
  const items: AgentItem[] = []
  const start = now.toISOString().slice(0, 10)
  const end = new Date(now.getTime() + 14 * DAY_MS).toISOString().slice(0, 10)
  const inWindow = (post: CalendarPost) => post.date >= start && post.date < end
  for (const change of changes) {
    const { before, after, reason } = change
    const postId = before?.id || after?.id
    const live = calendar.find((post) => post.id === postId)
    if (!postId || !reason.trim() || (before && after && before.id !== after.id)) continue
    if (before ? !live || !same(live, before) || !inWindow(live) || isProtected(doc, live, scheduled) : !!live)
      continue
    if (after) {
      const taken = new Set(calendar.filter((post) => post.id !== postId).flatMap(occupiedDays))
      if (!inWindow(after) || occupiedDays(after).some((key) => taken.has(key))) continue
    }
    const beforeIndex = calendar.findIndex((post) => post.id === postId)
    const agent = calendar.filter((post) => post.id !== postId)
    if (after) agent.push(after)
    const merged = mergeAgentCalendar({ base: calendar, agent, live: calendar })
    calendar = merged.calendar
    // A new draft's verification comes from Phase 1, after the planner set its day and format.
    if (!before && after?.verificationReport) {
      calendar = calendar.map((post) =>
        post.id === postId
          ? {
              ...post,
              verificationReport: after.verificationReport,
              qcScore: after.qcScore,
              qcPassed: after.qcPassed,
            }
          : post,
      )
    }
    const result = calendar.find((post) => post.id === postId) || null
    if (same(before, result)) continue
    items.push({
      id: 'plan:' + now.toISOString().slice(0, 10) + ':' + postId,
      agent: 'plan',
      summary: stripLongDashes(reason),
      createdAt: now.toISOString(),
      postId: result?.id,
      calendarChange: { before, after: result, beforeIndex },
    })
  }
  if (!items.length) return doc
  const removed = items.flatMap((item) =>
    item.calendarChange?.before && !item.calendarChange.after ? [item.calendarChange.before.id] : [],
  )
  return addAgentItems(
    { ...doc, calendar, agencyTasks: reconcilePostTasks(doc.id, doc.agencyTasks || [], calendar, removed) },
    items,
  )
}

function expandSplitSequence(split: { static: number; carousel: number; reel: number; text: number }): PostFormat[] {
  const buckets: Array<{ format: PostFormat; left: number }> = [
    { format: 'static', left: Math.max(0, Math.floor(split.static || 0)) },
    { format: 'carousel', left: Math.max(0, Math.floor(split.carousel || 0)) },
    { format: 'reel', left: Math.max(0, Math.floor(split.reel || 0)) },
    { format: 'text', left: Math.max(0, Math.floor(split.text || 0)) },
  ]
  const out: PostFormat[] = []
  while (buckets.some((b) => b.left > 0)) {
    for (const bucket of buckets) {
      if (bucket.left > 0) {
        out.push(bucket.format)
        bucket.left -= 1
      }
    }
  }
  return out
}

function buildTopicSchedule(
  topicMix: Array<{ topic: string; share: number }>,
  totalPosts: number,
  pushProducts: string[],
): string[] {
  if (totalPosts <= 0) return []
  const validTopics = topicMix.filter((t) => t.topic?.trim() && t.share > 0)
  if (!validTopics.length) {
    return Array.from({ length: totalPosts }, (_, idx) =>
      pushProducts[idx % Math.max(1, pushProducts.length)] || 'Weekly update',
    )
  }

  const totalShare = validTopics.reduce((sum, t) => sum + t.share, 0) || 100
  const counts = validTopics.map((t) => ({
    topic: cleanBlancText(t.topic),
    exact: (t.share / totalShare) * totalPosts,
    assigned: Math.floor(((t.share / totalShare) * totalPosts)),
  }))
  let allocated = counts.reduce((sum, c) => sum + c.assigned, 0)
  const byRemainder = [...counts].sort((a, b) => (b.exact - b.assigned) - (a.exact - a.assigned))
  let idx = 0
  while (allocated < totalPosts && byRemainder.length > 0) {
    byRemainder[idx % byRemainder.length].assigned += 1
    allocated += 1
    idx += 1
  }

  const expanded: string[] = []
  const working = counts.map((c) => ({ topic: c.topic, left: c.assigned }))
  let productCursor = 0
  while (working.some((w) => w.left > 0)) {
    for (const w of working) {
      if (w.left <= 0) continue
      const isProductBucket = /\bproduct|menu|shop|offer|item|collection\b/i.test(w.topic)
      if (isProductBucket && pushProducts.length > 0) {
        const featured = cleanBlancText(pushProducts[productCursor % pushProducts.length])
        productCursor += 1
        expanded.push(`${featured} (${w.topic})`)
      } else {
        expanded.push(w.topic)
      }
      w.left -= 1
    }
  }
  return expanded.slice(0, totalPosts)
}

function spreadDayOffsets(postsPerWeek: number): number[] {
  if (postsPerWeek <= 0) return []
  return Array.from({ length: postsPerWeek }, (_, i) => {
    if (postsPerWeek >= 7) return i % 7
    return Math.min(6, Math.floor((i * 7) / postsPerWeek))
  })
}

export interface NextWeekPlannerInputs {
  plan: BrandPlan
  limits: Limits
  remainingReelsThisMonth: number
  now: Date
  existingPlanSlots?: ReadonlySet<string>
  acceptedIdeaTopics?: string[]
  lessons?: string[]
  rationale?: string
  mustUseFacts?: string[]
  avoidRules?: string[]
}

/**
 * Pure builder turning `BrandPlan` + subscription limits + accepted ideas + Brain lessons
 * into `PostRequest[]` with `lane: 'tonight'` and `source: 'plan'`.
 */
export function buildNextWeekPostRequests(inputs: NextWeekPlannerInputs): PostRequest[] {
  const {
    plan,
    limits,
    now,
    existingPlanSlots = new Set<string>(),
    acceptedIdeaTopics = [],
    lessons = [],
    rationale,
    mustUseFacts = [],
    avoidRules = [],
  } = inputs

  const monday = nextWeekMondayUtc(now)
  const weekLabel = isoWeekLabel(monday)
  const allowedPlatforms = plan.platforms.slice(0, Math.max(1, limits.channels))

  let reelsRemaining = Math.max(0, inputs.remainingReelsThisMonth)
  const plannedPlatformFormats: Array<{
    platform: Platform
    slotIndex: number
    planSlot: string
    format: PostFormat
    scheduledFor: string
  }> = []

  for (const row of allowedPlatforms) {
    const rawFormats = expandSplitSequence(row.split)
    const dayOffsets = spreadDayOffsets(rawFormats.length)

    for (let i = 0; i < rawFormats.length; i++) {
      const slotIndex = i + 1
      const planSlot = `${weekLabel}:${row.platform}:${slotIndex}`
      if (existingPlanSlots.has(planSlot)) continue

      let format: PostFormat = rawFormats[i]
      if (format === 'text' && row.platform !== 'linkedin') {
        format = 'static'
      }
      if (format === 'reel') {
        if (reelsRemaining > 0) {
          reelsRemaining -= 1
        } else {
          // Stay strictly within subscription `reelsPerMonth` cap
          format = row.split.carousel > 0 ? 'carousel' : row.platform === 'linkedin' && row.split.text > 0 ? 'text' : 'static'
        }
      }

      const dayOffset = dayOffsets[i] ?? (i % 7)
      const scheduledDate = new Date(monday.getTime() + dayOffset * DAY_MS)

      plannedPlatformFormats.push({
        platform: row.platform,
        slotIndex,
        planSlot,
        format,
        scheduledFor: scheduledDate.toISOString(),
      })
    }
  }

  const topics = buildTopicSchedule(plan.topicMix, plannedPlatformFormats.length, plan.pushProducts)
  const cleanLessons = lessons.map(cleanBlancText).filter(Boolean)
  const cleanAccepted = acceptedIdeaTopics.map(cleanBlancText).filter(Boolean)
  const cleanMustUse = mustUseFacts.map(cleanBlancText).filter(Boolean).slice(0, 4)
  const cleanAvoid = avoidRules.map(cleanBlancText).filter(Boolean).slice(0, 8)
  const cleanRationale = rationale ? cleanBlancText(rationale).slice(0, 180) : undefined

  return plannedPlatformFormats.map((slot, index) => {
    const topic = topics[index] || 'Weekly brand story'
    const lessonHint = cleanLessons.length ? cleanLessons[index % cleanLessons.length] : undefined
    const ideaHint =
      cleanAccepted.length && index < cleanAccepted.length
        ? `Builds on your picked idea: ${cleanAccepted[index]}`
        : undefined
    const angleParts = [
      `Goal: ${plan.goal.replace(/_/g, ' ')}`,
      cleanRationale,
      lessonHint,
      ideaHint,
    ].filter(Boolean)

    return {
      brandId: plan.brandId,
      platform: slot.platform,
      format: slot.format,
      source: 'plan',
      lane: 'tonight',
      planSlot: slot.planSlot,
      scheduledFor: slot.scheduledFor,
      brief: {
        topic,
        angle: angleParts.join('. ').slice(0, 360) || undefined,
        productIds: plan.pushProducts.length ? plan.pushProducts.slice(0, 3) : undefined,
        mustUse: cleanMustUse.length ? cleanMustUse : undefined,
        avoid: cleanAvoid.length ? cleanAvoid : undefined,
      },
    }
  })
}

export async function runPlan(
  brand: BrandData,
  now: Date,
  admin: SupabaseClient,
  options: { requestPost?: RequestPost } = {},
) {
  if (brand.chatOnboarding || brand.id.startsWith('brand_chat_')) return { summary: 'This brand plans its month in chat.' }
  if (!brand.brandInfo) return { summary: 'Add your brand details before planning next week.' }

  const { plan, limits, remainingReelsThisMonth } = await resolveBrandPlanAndLimits(admin, brand, now)
  const monday = nextWeekMondayUtc(now)
  const weekLabel = isoWeekLabel(monday)

  // Check already-created plan slots for next week so re-running never duplicates posts
  const existingPlanSlots = new Set<string>()
  const existingPostsRes = await admin
    .from('posts')
    .select('plan_slot')
    .eq('brand_id', brand.id)
    .like('plan_slot', `${weekLabel}:%`)

  if (!existingPostsRes.error && existingPostsRes.data) {
    for (const row of existingPostsRes.data) {
      if (typeof row.plan_slot === 'string' && row.plan_slot) {
        existingPlanSlots.add(row.plan_slot)
      }
    }
  }

  // Pull accepted ideas (`owner_questions` with kind='idea' and status='answered') from the last 14 days
  const acceptedIdeaTopics: string[] = []
  const ideasCutoff = new Date(now.getTime() - 14 * DAY_MS).toISOString()
  const acceptedIdeasRes = await admin
    .from('owner_questions')
    .select('prompt, action, answer')
    .eq('brand_id', brand.id)
    .eq('kind', 'idea')
    .eq('status', 'answered')
    .gte('created_at', ideasCutoff)
    .limit(10)

  if (!acceptedIdeasRes.error && acceptedIdeasRes.data) {
    for (const row of acceptedIdeasRes.data as Array<{
      prompt?: string
      action?: { makePost?: PostRequest } | null
      answer?: { values?: string[] } | null
    }>) {
      if (row.answer?.values?.includes('make_it')) {
        const ideaSlot = row.action?.makePost?.planSlot
        if (ideaSlot?.startsWith(`${weekLabel}:`)) {
          existingPlanSlots.add(ideaSlot)
        }
        const topic = row.action?.makePost?.brief?.topic || row.prompt
        if (topic) acceptedIdeaTopics.push(topic)
      }
    }
  }

  // Pull Brain rules, lessons (including competitor/trend/Ask BLANC lessons), and plan rationale
  const beliefsRes = await admin
    .from('beliefs')
    .select('kind, polarity, statement, status, origin')
    .eq('brand_id', brand.id)
    .in('status', ['active', 'proposed'])
    .limit(60)

  const avoidRules: string[] = []
  const mustUseFacts: string[] = []
  const lessons: string[] = []
  let rationale: string | undefined

  if (!beliefsRes.error && beliefsRes.data) {
    for (const row of beliefsRes.data as Array<{
      kind: string
      polarity: string
      statement: string
      status: string
      origin: string
    }>) {
      const stmt = cleanBlancText(row.statement || '')
      if (!stmt) continue
      if (row.status === 'active' && row.polarity === 'avoid') {
        avoidRules.push(stmt)
      } else if (row.status === 'active' && (row.kind === 'fact' || row.kind === 'rule') && row.polarity === 'do') {
        mustUseFacts.push(stmt)
      } else if (row.kind === 'lesson') {
        lessons.push(stmt)
      } else if (row.kind === 'plan_rationale' && !rationale) {
        rationale = stmt
      }
    }
  }

  if (!rationale && brand.researchData?.summary) {
    rationale = cleanBlancText(brand.researchData.summary)
  }

  const requests = buildNextWeekPostRequests({
    plan,
    limits,
    remainingReelsThisMonth,
    now,
    existingPlanSlots,
    acceptedIdeaTopics,
    lessons,
    rationale,
    mustUseFacts,
    avoidRules,
  })

  if (!requests.length) {
    return { summary: `Next week (${weekLabel}) is already queued from your plan.` }
  }

  const requestPost = options.requestPost ?? defaultPostAdapter.requestPost
  const postIds: string[] = []
  for (const req of requests) {
    const created = await requestPost(req)
    postIds.push(created.postId)
  }

  const summary = `Queued ${postIds.length} ${postIds.length === 1 ? 'post' : 'posts'} for next week (${weekLabel}) in the overnight lane.`
  const item: AgentItem = {
    id: `plan:${weekLabel}:${now.toISOString().slice(0, 10)}`,
    agent: 'plan',
    summary,
    createdAt: now.toISOString(),
    postId: postIds[0],
  }

  return {
    summary,
    postIds,
    requests,
    items: [item],
  }
}
