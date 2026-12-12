import type { OwnerQuestion, PostView, ScreenState } from '@/lib/v1/contract'
import type { CalendarPost, PostPerformanceMetrics } from '@/stores/brand'
import type { PostJobKind, PostJobRow, PostRow, ScheduledPostSummary } from './types'
import { normalizeFormat, normalizePlatform } from './types'

export interface PostStateInput {
  post: Pick<PostRow, 'id' | 'platform' | 'format' | 'content' | 'approved_at' | 'published_at' | 'published_url'>
  jobs: ReadonlyArray<Pick<PostJobRow, 'kind' | 'status' | 'attempt' | 'max_attempts' | 'deadline_at' | 'error' | 'created_at' | 'started_at' | 'updated_at'>>
  openQuestions: ReadonlyArray<Pick<OwnerQuestion, 'id' | 'status' | 'postId'>>
  scheduled?: Pick<ScheduledPostSummary, 'id' | 'status' | 'run_at'> | null
  now?: number
}

export interface PostStateResult {
  state: ScreenState
  etaSeconds?: number
  questionId?: string
  plainError?: string
  isIdea: boolean
  approvedWithoutConnection: boolean
}

export const DEFAULT_JOB_ETA_SECONDS: Record<PostJobKind, number> = {
  copy: 45,
  picture: 55,
  slides: 60,
  reel: 90,
  publish: 20,
}

/** True when the post already has produced copy/script/slides ready to inspect. */
export function hasProducedPostContent(post: Partial<CalendarPost> | null | undefined): boolean {
  if (!post) return false
  if (post.stage2Ready) return true
  if (typeof post.outerCaption === 'string' && post.outerCaption.trim().length > 0) return true
  if (post.platformCaptions && Object.values(post.platformCaptions).some((v) => typeof v === 'string' && v.trim().length > 0)) return true
  if (Array.isArray(post.carouselSlides) && post.carouselSlides.some((s) => s?.headline?.trim())) return true
  if (post.reelShootSheet && Array.isArray(post.reelShootSheet.shots) && post.reelShootSheet.shots.length > 0) return true
  if (post.reel?.url) return true
  return false
}

/** True when facts show the post is already live on a social platform. */
export function isPostPublishedFact(
  post: Pick<PostRow, 'published_at' | 'published_url' | 'content'>,
): boolean {
  if (post.published_at || post.published_url) return true
  const content = post.content
  if (content?.publishStatus === 'published') return true
  return Object.values(content?.publishResults || {}).some((entry) => entry?.status === 'published')
}

/** Estimate honest remaining seconds for an active job. */
export function estimateJobEtaSeconds(
  job: Pick<PostJobRow, 'kind' | 'status' | 'deadline_at' | 'started_at' | 'created_at'>,
  now = Date.now(),
): number {
  const base = DEFAULT_JOB_ETA_SECONDS[job.kind] ?? 45
  if (job.status === 'queued') return base
  const startedMs = job.started_at ? Date.parse(job.started_at) : job.created_at ? Date.parse(job.created_at) : NaN
  if (Number.isFinite(startedMs)) {
    const elapsedSec = Math.max(0, Math.floor((now - startedMs) / 1000))
    const remaining = base - elapsedSec
    if (remaining >= 10) return remaining
  }
  const deadlineMs = job.deadline_at ? Date.parse(job.deadline_at) : NaN
  if (Number.isFinite(deadlineMs) && deadlineMs > now) {
    return Math.max(15, Math.min(180, Math.ceil((deadlineMs - now) / 1000)))
  }
  return 30
}

/**
 * Compute ScreenState strictly from facts: the post row, its post_jobs rows,
 * its open owner_questions rows, and its scheduled_posts row.
 * Never trusts stale UI flags like needsDetails, productionStatus, or copyJobStatus.
 */
export function postState(input: PostStateInput): PostStateResult {
  const now = input.now ?? Date.now()
  const content = input.post.content || ({} as CalendarPost)
  const openForPost = input.openQuestions.filter(
    (q) => q.status === 'open' && (!q.postId || q.postId === input.post.id),
  )

  // 1. Posted: published_at / published_url / published result exists.
  if (isPostPublishedFact(input.post)) {
    return { state: 'posted', isIdea: false, approvedWithoutConnection: false }
  }

  // 2. Active jobs: queued or running -> being_made with honest ETA.
  const activeJobs = input.jobs.filter((j) => j.status === 'queued' || j.status === 'running')
  if (activeJobs.length > 0) {
    const etaSeconds = Math.max(...activeJobs.map((j) => estimateJobEtaSeconds(j, now)))
    return { state: 'being_made', etaSeconds, isIdea: false, approvedWithoutConnection: false }
  }

  // 3. Needs you: ONLY when an open owner_questions row is attached to this post.
  if (openForPost.length > 0) {
    return {
      state: 'needs_you',
      questionId: openForPost[0].id,
      isIdea: false,
      approvedWithoutConnection: false,
    }
  }

  // 4. Failed terminal job: latest job per kind failed (after retries) and post isn't already usable.
  const latestByKind = new Map<PostJobKind, PostStateInput['jobs'][number]>()
  const sortedJobs = [...input.jobs].sort((a, b) => {
    const ta = Date.parse(a.updated_at || a.created_at || '') || 0
    const tb = Date.parse(b.updated_at || b.created_at || '') || 0
    return tb - ta
  })
  for (const job of sortedJobs) {
    if (!latestByKind.has(job.kind)) latestByKind.set(job.kind, job)
  }
  const terminalFailure = Array.from(latestByKind.values()).find(
    (j) => j.status === 'failed' && j.attempt >= (j.max_attempts || 3),
  ) || Array.from(latestByKind.values()).find((j) => j.status === 'failed')

  const produced = hasProducedPostContent(content)
  if (terminalFailure && (!produced || terminalFailure.kind === 'publish' || terminalFailure.kind === 'reel')) {
    return {
      state: 'couldnt_finish',
      plainError: sanitizePlainError(terminalFailure.error),
      isIdea: false,
      approvedWithoutConnection: false,
    }
  }

  // 5. Scheduled: approved AND has an active scheduled_posts row.
  const hasActiveSchedule = Boolean(
    input.scheduled && (input.scheduled.status === 'scheduled' || input.scheduled.status === 'running'),
  )
  if (input.post.approved_at && hasActiveSchedule) {
    return { state: 'scheduled', isIdea: false, approvedWithoutConnection: false }
  }

  // 6. Approved without a connected account -> Ready. Post it yourself.
  if (input.post.approved_at && !hasActiveSchedule) {
    return { state: 'ready', isIdea: false, approvedWithoutConnection: true }
  }

  // 7. Unkept idea (Gate 1 not kept yet and nothing produced yet).
  const isIdea = !content.stage1Approved && !produced
  return { state: 'ready', isIdea, approvedWithoutConnection: false }
}

/** Ensure error text follows contract section 5: plain words, no codes, no exclamation marks. */
export function sanitizePlainError(raw?: string | null): string {
  const fallback = "I couldn't finish this post. Try again."
  if (!raw || !raw.trim()) return fallback
  const cleaned = raw.trim().replace(/!+/g, '.')
  if (
    /an unexpected error occurred/i.test(cleaned) ||
    /\b(?:ECONN|ETIMEDOUT|ENOTFOUND|HTTP\s*[45]\d\d|PGRST\d+|status\s*code\s*\d{3}|stack|trace)\b/i.test(cleaned) ||
    cleaned.startsWith('{') ||
    cleaned.length > 220
  ) {
    return fallback
  }
  return cleaned
}

/** Honest human time estimate per contract section 5. Never returns "Checking...". */
export function formatEtaPlain(etaSeconds?: number): string {
  if (!etaSeconds || !Number.isFinite(etaSeconds) || etaSeconds <= 20) return 'almost done'
  if (etaSeconds <= 45) return 'about 30 seconds'
  if (etaSeconds <= 95) return 'about a minute'
  const mins = Math.max(2, Math.round(etaSeconds / 60))
  return `about ${mins} minutes`
}

/** Owner-facing label for a ScreenState. */
export function screenStateLabel(
  result: Pick<PostStateResult, 'state' | 'isIdea' | 'approvedWithoutConnection' | 'etaSeconds'>,
): string {
  if (result.isIdea) return 'Idea'
  switch (result.state) {
    case 'being_made':
      return `Being made · ${formatEtaPlain(result.etaSeconds)}`
    case 'needs_you':
      return 'Needs you'
    case 'ready':
      return result.approvedWithoutConnection ? 'Ready. Post it yourself' : 'Ready for you'
    case 'scheduled':
      return 'Scheduled'
    case 'posted':
      return 'Posted'
    case 'couldnt_finish':
      return "Couldn't finish"
  }
}

/** Format one concise plain-English results line for a posted post (e.g. "1,240 reach, 3 saves"). */
export function formatMetricsOneLine(metrics?: PostPerformanceMetrics | null): string | null {
  if (!metrics) return null
  const fmt = (n: number) => Math.round(n).toLocaleString('en-US')
  const parts: string[] = []
  if (typeof metrics.reach === 'number' && metrics.reach > 0) {
    parts.push(`${fmt(metrics.reach)} reach`)
  } else if (typeof metrics.uniqueViewers === 'number' && metrics.uniqueViewers > 0) {
    parts.push(`${fmt(metrics.uniqueViewers)} viewers`)
  } else if (typeof metrics.views === 'number' && metrics.views > 0) {
    parts.push(`${fmt(metrics.views)} views`)
  }
  if (typeof metrics.saves === 'number' && metrics.saves > 0) {
    parts.push(`${fmt(metrics.saves)} ${metrics.saves === 1 ? 'save' : 'saves'}`)
  }
  if (parts.length < 2 && typeof metrics.likes === 'number' && metrics.likes > 0) {
    parts.push(`${fmt(metrics.likes)} ${metrics.likes === 1 ? 'like' : 'likes'}`)
  }
  if (parts.length < 2 && typeof metrics.comments === 'number' && metrics.comments > 0) {
    parts.push(`${fmt(metrics.comments)} ${metrics.comments === 1 ? 'comment' : 'comments'}`)
  }
  if (parts.length < 2 && typeof metrics.shares === 'number' && metrics.shares > 0) {
    parts.push(`${fmt(metrics.shares)} ${metrics.shares === 1 ? 'share' : 'shares'}`)
  }
  return parts.length > 0 ? parts.slice(0, 2).join(', ') : null
}

/** Build the contract PostView shape from a PostRow + its facts. */
export function toPostView(input: PostStateInput): PostView {
  const computed = postState(input)
  const content = input.post.content || ({} as CalendarPost)
  const previewUrl =
    content.finishedPictures?.urls?.[0] ||
    content.reel?.coverUrl ||
    content.generatedImageUrl ||
    content.uploadedPhotoUrl ||
    undefined
  return {
    postId: input.post.id,
    platform: normalizePlatform(input.post.platform || content.platform),
    format: normalizeFormat(input.post.format || content.format),
    state: computed.state,
    ...(computed.etaSeconds !== undefined ? { etaSeconds: computed.etaSeconds } : {}),
    ...(computed.questionId ? { questionId: computed.questionId } : {}),
    ...(computed.plainError ? { plainError: computed.plainError } : {}),
    ...(previewUrl ? { previewUrl } : {}),
  }
}
