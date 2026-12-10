import type { CalendarPost } from '@/stores/brand'
import type { AgencyTask } from './task-lifecycle'
import { postStage } from './post-stage'
import { getVisibleCaption } from './post-copy'
import { getVerificationStatus } from './verification-status'
import { needsFreshCheck } from './agent-calendar-merge'

export interface LiveCalendarStats {
  livePosts: CalendarPost[]
  liveTasks: AgencyTask[]
  approvedTaskIds: Set<string>
  totalPosts: number
  keptCount: number
  ideaCount: number
  draftedCount: number
  readyCount: number
  approvedCount: number
  unapprovedCount: number
  publishedCount: number
  checkedCount: number
  passedCheckCount: number
  platformCounts: Record<string, number>
}

function taskPostId(task: AgencyTask): string {
  return task.linkedPostId || (typeof task.payload?.postId === 'string' ? task.payload.postId : '')
}

/**
 * Single shared calendar-state summary used by Calendar, Today & Queue, and Performance.
 * Reads directly from live `brand.calendar` posts and ignores orphaned tasks for deleted ideas.
 */
export function computeLiveCalendarStats(
  calendar: CalendarPost[] | null | undefined,
  postTasks: AgencyTask[] | null | undefined,
  industry?: string,
): LiveCalendarStats {
  const livePosts = Array.isArray(calendar) ? calendar : []
  const liveIds = new Set(livePosts.map((p) => p.id))
  const liveTasks = (postTasks || []).filter((t) => {
    const pid = taskPostId(t)
    return Boolean(pid && liveIds.has(pid))
  })

  const approvedTaskIds = new Set<string>()
  for (const t of liveTasks) {
    if (t.status === 'approved') {
      const pid = taskPostId(t)
      if (pid) approvedTaskIds.add(pid)
    }
  }

  let keptCount = 0
  let ideaCount = 0
  let draftedCount = 0
  let readyCount = 0
  let approvedCount = 0
  let publishedCount = 0
  let checkedCount = 0
  let passedCheckCount = 0
  const platformCounts: Record<string, number> = {}

  for (const post of livePosts) {
    const stage = postStage(post, approvedTaskIds, industry)
    if (post.stage1Approved) keptCount++
    if (stage === 'idea') ideaCount++
    if (post.stage2Ready || getVisibleCaption(post).trim().length > 0) draftedCount++
    if (stage === 'ready') readyCount++
    if (stage === 'approved' || stage === 'posted') approvedCount++
    if (stage === 'posted') publishedCount++

    if (needsFreshCheck(post) && post.verificationReport) {
      checkedCount++
      if (getVerificationStatus(post) === 'passed') passedCheckCount++
    }

    const plats = post.platforms?.length ? post.platforms : [post.platform || 'Social']
    for (const plat of plats) {
      platformCounts[plat] = (platformCounts[plat] || 0) + 1
    }
  }

  const totalPosts = livePosts.length
  return {
    livePosts,
    liveTasks,
    approvedTaskIds,
    totalPosts,
    keptCount,
    ideaCount,
    draftedCount,
    readyCount,
    approvedCount,
    unapprovedCount: Math.max(0, totalPosts - approvedCount),
    publishedCount,
    checkedCount,
    passedCheckCount,
    platformCounts,
  }
}
