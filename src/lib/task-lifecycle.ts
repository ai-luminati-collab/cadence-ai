/**
 * Agency Task Lifecycle & Closed-Loop Signal Engine
 *
 * Pure, deterministic state transitions for the unified BLANC Agency Suite:
 *   research -> strategy -> calendar -> copy -> visual
 *
 * Handles:
 *   - Strict Zod validation for Task payloads & versions
 *   - Versioned revision transitions (v1 -> feedback -> v2 -> approved)
 *   - Edit-distance computation for inline edits (feeds Loop 2: Edit Learning)
 *   - Convergence check triggering BLANC recalibration (Loop 3)
 *   - Automatic downstream task spawning when Calendar is approved
 */

import { z } from 'zod'
import type { QCReport } from './qc-gate'
import type { CalendarPost } from '@/stores/brand'

export type TaskStage = 'research' | 'strategy' | 'calendar' | 'copy' | 'visual'
export type SpecialistRole = 'niks' | 'planner' | 'copywriter' | 'art_director' | 'qc_gate'
export type TaskStatus = 'queued' | 'in_progress' | 'qc_checking' | 'needs_review' | 'revising' | 'approved'

export interface AgencyTaskVersion {
  version: number
  payload: Record<string, unknown>
  qcReport?: QCReport | null
  changeSummary: string
  authorRole: SpecialistRole | 'user'
  feedbackPrompt?: string
  createdAt: string
}

export interface AgencyTask {
  id: string
  brandId: string
  stage: TaskStage
  assignedRole: SpecialistRole
  title: string
  subtitle?: string
  status: TaskStatus
  currentVersion: number
  payload: Record<string, unknown>
  qcReport?: QCReport | null
  needsRecheck?: boolean
  recheckReason?: string | null
  linkedPostId?: string | null
  linkedBeliefIds?: string[]
  versions: AgencyTaskVersion[]
  updatedAt: string
}

export const CreateTaskInputSchema = z.object({
  brandId: z.string().min(1),
  stage: z.enum(['research', 'strategy', 'calendar', 'copy', 'visual']),
  assignedRole: z.enum(['niks', 'planner', 'copywriter', 'art_director', 'qc_gate']),
  title: z.string().min(1).max(200),
  subtitle: z.string().max(300).optional(),
  payload: z.record(z.string(), z.unknown()).default({}),
  linkedPostId: z.string().optional().nullable(),
  linkedBeliefIds: z.array(z.string()).optional(),
})

/**
 * Apply a new specialist or user revision to a task, incrementing version cleanly.
 */
export function applyTaskRevision(
  task: AgencyTask,
  params: {
    newPayload: Record<string, unknown>
    authorRole: SpecialistRole | 'user'
    changeSummary: string
    feedbackPrompt?: string
    qcReport?: QCReport | null
    nextStatus?: TaskStatus
  }
): AgencyTask {
  const nextVersion = task.currentVersion + 1
  const now = new Date().toISOString()

  const versionEntry: AgencyTaskVersion = {
    version: nextVersion,
    payload: params.newPayload,
    qcReport: params.qcReport ?? task.qcReport ?? null,
    changeSummary: params.changeSummary,
    authorRole: params.authorRole,
    feedbackPrompt: params.feedbackPrompt,
    createdAt: now,
  }

  return {
    ...task,
    currentVersion: nextVersion,
    payload: params.newPayload,
    qcReport: params.qcReport ?? task.qcReport ?? null,
    status: params.nextStatus ?? (params.authorRole === 'user' ? task.status : 'needs_review'),
    needsRecheck: false,
    recheckReason: null,
    versions: [...task.versions, versionEntry],
    updatedAt: now,
  }
}

/**
 * Mark a task approved and clear any pending recheck flags.
 */
export function approveTask(task: AgencyTask): AgencyTask {
  return {
    ...task,
    status: 'approved',
    needsRecheck: false,
    recheckReason: null,
    updatedAt: new Date().toISOString(),
  }
}

/**
 * Compute normalized token-level similarity (0 = complete rewrite, 1 = untouched)
 * between original AI draft and human inline edit so Loop 2 learns accurately.
 */
export function computeEditRetentionScore(before: string, after: string): number {
  const a = before.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const b = after.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (a.length === 0 && b.length === 0) return 1
  if (a.length === 0 || b.length === 0) return 0

  const setA = new Set(a)
  const setB = new Set(b)
  let shared = 0
  for (const w of setA) {
    if (setB.has(w)) shared++
  }
  const union = new Set([...setA, ...setB]).size
  return Math.round((shared / union) * 100) / 100
}

export interface InlineEditLearningSignal {
  retentionScore: number
  isSubstantialEdit: boolean
  summary: string
  candidateRuleHint: string | null
}

/**
 * Analyze a user's inline edit on a Task Card and derive a clean learning signal
 * for Loop 2 (Edit Pattern Detector → Brand Brain).
 */
export function analyzeInlineEdit(
  field: string,
  before: string,
  after: string
): InlineEditLearningSignal {
  const retentionScore = computeEditRetentionScore(before, after)
  const isSubstantialEdit = retentionScore < 0.78 && Math.abs(before.trim().length - after.trim().length) >= 6

  let candidateRuleHint: string | null = null
  if (isSubstantialEdit) {
    const beforeLen = before.trim().split(/\s+/).length
    const afterLen = after.trim().split(/\s+/).length
    if (afterLen < beforeLen * 0.65) {
      candidateRuleHint = `User tightened ${field} by ${Math.round((1 - afterLen / Math.max(1, beforeLen)) * 100)}%: prefer shorter, punchier phrasing.`
    } else if (before.includes('!') && !after.includes('!')) {
      candidateRuleHint = `User stripped exclamation marks from ${field}: avoid hyped punctuation.`
    } else if (/\?$/.test(before.trim()) && !/\?$/.test(after.trim())) {
      candidateRuleHint = `User replaced question opener in ${field} with a direct statement.`
    } else {
      candidateRuleHint = `User substantially rewrote ${field} (retention ${Math.round(retentionScore * 100)}%): inspect phrasing shift.`
    }
  }

  return {
    retentionScore,
    isSubstantialEdit,
    summary: isSubstantialEdit
      ? `Substantial edit on ${field} (${Math.round(retentionScore * 100)}% kept)`
      : `Minor polish on ${field} (${Math.round(retentionScore * 100)}% kept)`,
    candidateRuleHint,
  }
}

/** Id of the calendar post a task belongs to. */
export function getTaskPostId(task: AgencyTask): string {
  const fromPayload = task.payload?.postId
  return (typeof fromPayload === 'string' && fromPayload) || task.linkedPostId || ''
}

/**
 * Bring post tasks in line with a changed calendar WITHOUT losing work.
 * Every task whose post still exists keeps its status, copy, visuals and versions and only has
 * its schedule details refreshed. Tasks are added for posts without one, and dropped only for
 * posts that were removed.
 */
export function reconcilePostTasks(
  brandId: string,
  tasks: AgencyTask[],
  calendar: CalendarPost[],
  removedPostIds: string[]
): AgencyTask[] {
  const removed = new Set(removedPostIds)
  const postById = new Map(calendar.map((p) => [p.id, p]))
  const covered = new Set<string>()
  const kept: AgencyTask[] = []

  for (const task of tasks) {
    const postId = getTaskPostId(task)
    if (task.stage !== 'copy' && task.stage !== 'visual') {
      kept.push(task)
      continue
    }
    if (postId && removed.has(postId) && !postById.has(postId)) continue
    const post = postById.get(postId)
    if (!post) {
      kept.push(task)
      continue
    }
    covered.add(postId)
    kept.push({
      ...task,
      title: post.topic,
      subtitle: `${post.date} · ${post.platform} ${post.format} · ${post.pillar}`,
      payload: {
        ...task.payload,
        date: post.date,
        platform: post.platform,
        format: post.format,
        pillar: post.pillar,
        topic: post.topic,
        psychTrigger: post.psychTrigger || '',
        usageStory: post.usageStory || '',
      },
    })
  }

  const missing = calendar.filter((p) => !covered.has(p.id))
  return [...kept, ...spawnPostTasksFromCalendar(brandId, missing, missing.length)]
}

/**
 * Spawn structured Copy/Visual Post Tasks from an approved 2-Week Calendar.
 */
export function spawnPostTasksFromCalendar(
  brandId: string,
  posts: CalendarPost[],
  maxPosts = 10
): AgencyTask[] {
  const now = new Date().toISOString()
  return posts.slice(0, maxPosts).map((post, idx) => {
    const initialPayload: Record<string, unknown> = {
      postId: post.id,
      date: post.date,
      platform: post.platform,
      format: post.format,
      pillar: post.pillar,
      topic: post.topic,
      psychTrigger: post.psychTrigger || '',
      usageStory: post.usageStory || '',
      hook: '',
      caption: '',
      visualDirective: '',
      hashtags: '',
      generatedVisuals: [],
    }
    return {
      id: `task_post_${post.id}`,
      brandId,
      stage: 'copy',
      assignedRole: 'copywriter',
      title: post.topic,
      subtitle: `${post.date} · ${post.platform} ${post.format} · ${post.pillar}`,
      status: 'queued',
      currentVersion: 1,
      payload: initialPayload,
      qcReport: null,
      needsRecheck: false,
      recheckReason: null,
      linkedPostId: post.id,
      linkedBeliefIds: [],
      versions: [
        {
          version: 1,
          payload: initialPayload,
          changeSummary: `Scheduled from approved 2-week calendar (slot #${idx + 1})`,
          authorRole: 'planner',
          createdAt: now,
        },
      ],
      updatedAt: now,
    }
  })
}

/**
 * Compute live status for each role in the Slim Left Team Banner from current tasks.
 */
export function deriveTeamStatuses(
  tasks: AgencyTask[],
  activeStreamingRole?: SpecialistRole | null
): Record<SpecialistRole, { state: 'working' | 'review' | 'idle'; label: string }> {
  const roles: SpecialistRole[] = ['niks', 'planner', 'copywriter', 'art_director', 'qc_gate']
  const result = {} as Record<SpecialistRole, { state: 'working' | 'review' | 'idle'; label: string }>

  for (const role of roles) {
    if (activeStreamingRole === role) {
      result[role] = { state: 'working', label: role === 'qc_gate' ? 'Running QC...' : 'Working now...' }
      continue
    }
    const roleTasks = tasks.filter((t) => t.assignedRole === role)
    const active = roleTasks.find((t) => t.status === 'in_progress' || t.status === 'revising' || t.status === 'qc_checking')
    if (active) {
      result[role] = { state: 'working', label: active.title.slice(0, 26) }
      continue
    }
    const waiting = roleTasks.filter((t) => t.status === 'needs_review')
    if (waiting.length > 0) {
      result[role] = { state: 'review', label: `${waiting.length} ready for review` }
      continue
    }
    result[role] = { state: 'idle', label: 'Standing by' }
  }

  return result
}
