import type { generateFalVisualAction, produceStage2PostAction } from '@/actions/agencySuite'
import type { FalVisualGenerationResult } from '@/lib/fal-visual-router'
import type { OwnerQuestion, PostRequest, PostView } from '@/lib/v1/contract'
import type { PostJobKind, PostJobRow, PostRow, ScheduledPostSummary } from '@/lib/posts/types'
import type { CalendarPost } from '@/stores/brand'
import { BUDGETS } from '@/lib/copy-jobs'

type Step = 'copy' | 'picture'
type ProductionAction<Kind extends Step> = Kind extends 'copy' ? typeof produceStage2PostAction : typeof generateFalVisualAction

const PLAIN_FINISH_ERROR = "I couldn't finish this post. Try again."

export type CopyStartOutcome =
  | { success: true; status: 'running'; jobId: string; deadlineAt?: string; reused?: boolean }
  | { success: true; status: 'done'; post?: CalendarPost; data?: unknown; jobId?: string }
  | { success: true; status: 'questions'; questions: string[]; missingFacts?: string[]; post?: CalendarPost; jobId?: string }
  | { success: false; status: 'failed'; error: string; jobId?: string }

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason || new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason || new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function combineSignals(timeoutMs: number, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

function makeRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

/**
 * Start a durable server-owned `post_jobs` copy job.
 * There is NO polling loop here: live updates arrive over Supabase Realtime on
 * `posts`, `post_jobs`, and `owner_questions`.
 */
export async function startPostCopyJob(
  input: Parameters<typeof produceStage2PostAction>[0],
  options?: {
    signal?: AbortSignal
    requestId?: string
    onStarted?: (info: { jobId: string; deadlineAt?: string }) => void
  },
): Promise<CopyStartOutcome> {
  const signal = options?.signal
  const requestId = options?.requestId || makeRequestId()

  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal?.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError')
    try {
      const res = await fetch('/api/studio/production', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ step: 'copy_start', input: { ...input, requestId } }),
        signal: combineSignals(BUDGETS.enqueueMs, signal),
      })
      const parsed = (await res.json().catch(() => null)) as CopyStartOutcome | null
      if (!parsed || typeof parsed !== 'object') {
        if ((res.status >= 500 || res.status === 429) && attempt === 0) {
          await sleep(1500, signal)
          continue
        }
        return { success: false, status: 'failed', error: PLAIN_FINISH_ERROR }
      }
      if (parsed.success && parsed.status === 'running') {
        options?.onStarted?.({ jobId: parsed.jobId, deadlineAt: parsed.deadlineAt })
      }
      return parsed
    } catch (err) {
      if (signal?.aborted) throw err
      if (attempt === 0) {
        await sleep(1500, signal)
        continue
      }
      return { success: false, status: 'failed', error: PLAIN_FINISH_ERROR }
    }
  }

  return { success: false, status: 'failed', error: PLAIN_FINISH_ERROR }
}

/** Alias kept for callers that only need to kick off a durable copy job (no polling loop). */
export const runCopyProduction = startPostCopyJob

export interface BrandPostsSnapshot {
  ok: boolean
  migrated: boolean
  tableAvailable: boolean
  connectedPlatforms?: Record<string, boolean>
  rows: PostRow[]
  posts: CalendarPost[]
  jobs: PostJobRow[]
  openQuestions: OwnerQuestion[]
  schedules: ScheduledPostSummary[]
  views: PostView[]
}

/** One-shot initial load of per-row posts, jobs, and open questions for a brand. Never polls. */
export async function fetchBrandPostsSnapshot(brandId: string, signal?: AbortSignal): Promise<BrandPostsSnapshot | null> {
  if (!brandId) return null
  try {
    const res = await fetch(`/api/studio/posts?brandId=${encodeURIComponent(brandId)}`, {
      method: 'GET',
      cache: 'no-store',
      signal,
    })
    if (!res.ok) return null
    return (await res.json()) as BrandPostsSnapshot
  } catch {
    return null
  }
}

/** Create a post through the contract `RequestPost` route. */
export async function requestStudioPost(req: PostRequest): Promise<{ ok: boolean; postId?: string; error?: string }> {
  const res = await fetch('/api/studio/posts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'request', request: req }),
  })
  return (await res.json().catch(() => ({ ok: false, error: PLAIN_FINISH_ERROR }))) as {
    ok: boolean
    postId?: string
    error?: string
  }
}

/** Save a patch to ONE post row (version-checked server side; never rewrites `brand_documents`). */
export async function saveSinglePostRow(
  brandId: string,
  postId: string,
  patch: Partial<CalendarPost>,
  scheduledFor?: string | null,
): Promise<{ ok: boolean; version?: number; error?: string }> {
  const res = await fetch(`/api/studio/posts/${encodeURIComponent(postId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ brandId, action: 'update', patch, scheduledFor }),
  })
  return (await res.json().catch(() => ({ ok: false, error: PLAIN_FINISH_ERROR }))) as {
    ok: boolean
    version?: number
    error?: string
  }
}

/** Approve ONE post row (schedules it if connected, otherwise marks Ready. Post it yourself). */
export async function approveSinglePostRow(
  brandId: string,
  postId: string,
  opts?: { imageUrls?: string[]; runAt?: string },
): Promise<{ ok: boolean; scheduled?: boolean; manualPosting?: boolean; message?: string; error?: string }> {
  const res = await fetch(`/api/studio/posts/${encodeURIComponent(postId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ brandId, action: 'approve', ...opts }),
  })
  return (await res.json().catch(() => ({ ok: false, error: PLAIN_FINISH_ERROR }))) as {
    ok: boolean
    scheduled?: boolean
    manualPosting?: boolean
    message?: string
    error?: string
  }
}

/** Answer one `owner_questions` row attached to a post. */
export async function answerSingleOwnerQuestion(
  brandId: string,
  postId: string,
  questionId: string,
  answer: { values?: string[]; text?: string },
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/studio/posts/${encodeURIComponent(postId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ brandId, action: 'answer_question', questionId, ...answer }),
  })
  return (await res.json().catch(() => ({ ok: false, error: PLAIN_FINISH_ERROR }))) as { ok: boolean; error?: string }
}

/** Retry a failed `post_jobs` step for one post. */
export async function retrySinglePostJob(
  brandId: string,
  postId: string,
  kind: PostJobKind = 'copy',
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/studio/posts/${encodeURIComponent(postId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ brandId, action: 'retry', kind }),
  })
  return (await res.json().catch(() => ({ ok: false, error: PLAIN_FINISH_ERROR }))) as { ok: boolean; error?: string }
}

/** Delete one dropped post row. */
export async function deleteSinglePostRow(brandId: string, postId: string): Promise<boolean> {
  const res = await fetch(
    `/api/studio/posts/${encodeURIComponent(postId)}?brandId=${encodeURIComponent(brandId)}`,
    { method: 'DELETE' },
  )
  return res.ok
}

/** Upsert a batch of generated calendar posts into per-row `public.posts`. */
export async function upsertStudioPostRows(
  brandId: string,
  posts: CalendarPost[],
  source: PostRequest['source'] = 'plan',
): Promise<{ ok: boolean; rows?: PostRow[]; missingTable?: boolean }> {
  if (!brandId || !posts.length) return { ok: true, rows: [] }
  try {
    const res = await fetch('/api/studio/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'upsert_many', brandId, posts, source }),
    })
    return (await res.json().catch(() => ({ ok: false }))) as { ok: boolean; rows?: PostRow[]; missingTable?: boolean }
  } catch {
    return { ok: false }
  }
}

/** Gate 1 Drop: ask BLANC for a replacement idea in the exact same slot. */
export async function replaceDroppedIdeaSlot(
  brandId: string,
  droppedPost: CalendarPost,
  existingTopics?: string[],
): Promise<{ ok: boolean; post?: CalendarPost; row?: PostRow | null }> {
  try {
    const res = await fetch('/api/studio/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'replace_idea', brandId, droppedPost, existingTopics }),
    })
    return (await res.json().catch(() => ({ ok: false }))) as { ok: boolean; post?: CalendarPost; row?: PostRow | null }
  } catch {
    return { ok: false }
  }
}

/** Start picture generation (and wait for fal visual completion if needed). */
export async function runStudioProduction<Kind extends Step>(
  step: Kind,
  input: Parameters<ProductionAction<Kind>>[0],
  options?: { signal?: AbortSignal },
): Promise<Awaited<ReturnType<ProductionAction<Kind>>>> {
  const signal = options?.signal
  if (step === 'copy') {
    const copyInput = input as Parameters<typeof produceStage2PostAction>[0]
    const outcome = await startPostCopyJob(copyInput, { signal })
    if (outcome.success && outcome.status === 'questions') {
      return {
        success: true,
        questions: outcome.questions,
        missingFacts: outcome.missingFacts,
      } as Awaited<ReturnType<ProductionAction<Kind>>>
    }
    if (outcome.success && outcome.status === 'done' && outcome.data) {
      return { success: true, data: outcome.data } as Awaited<ReturnType<ProductionAction<Kind>>>
    }
    if (outcome.success && outcome.status === 'running') {
      return { success: true, jobId: outcome.jobId, status: 'running' } as unknown as Awaited<ReturnType<ProductionAction<Kind>>>
    }
    return {
      success: false,
      error: (!outcome.success && outcome.error) || PLAIN_FINISH_ERROR,
    } as Awaited<ReturnType<ProductionAction<Kind>>>
  }

  type StartResponse =
    | { success: true; status: 'done'; data: FalVisualGenerationResult }
    | { success: true; status: 'queued'; jobToken: string }
    | { success: false; error: string; needsApiKey?: boolean }

  let started: StartResponse | null = null
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal?.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError')
    const attemptAt = Date.now()
    try {
      const startRes = await fetch('/api/studio/production', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ step: 'picture_start', input }),
        signal: combineSignals(BUDGETS.pictureStartMs, signal),
      })
      const parsed = (await startRes.json().catch(() => null)) as StartResponse | null
      if (!parsed || typeof parsed !== 'object') {
        if ((startRes.status >= 500 || startRes.status === 429) && attempt === 0 && Date.now() - attemptAt < 15_000) {
          await sleep(2000, signal)
          continue
        }
        return { success: false, error: PLAIN_FINISH_ERROR } as Awaited<ReturnType<ProductionAction<Kind>>>
      }
      started = parsed
      break
    } catch (err) {
      if (signal?.aborted) throw err
      if (attempt === 0 && Date.now() - attemptAt < 15_000) {
        await sleep(2000, signal)
        continue
      }
      return { success: false, error: PLAIN_FINISH_ERROR } as Awaited<ReturnType<ProductionAction<Kind>>>
    }
  }

  if (!started) return { success: false, error: PLAIN_FINISH_ERROR } as Awaited<ReturnType<ProductionAction<Kind>>>
  if (!started.success) return started as Awaited<ReturnType<ProductionAction<Kind>>>
  if (started.status === 'done') return { success: true, data: started.data } as Awaited<ReturnType<ProductionAction<Kind>>>

  const brandId = (input as { brandId?: string }).brandId || ''
  const deadline = Date.now() + BUDGETS.pictureTotalMs
  let consecutiveNetworkErrors = 0
  while (Date.now() < deadline) {
    await sleep(3000, signal)
    try {
      const pollRes = await fetch('/api/studio/production', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ step: 'picture_poll', input: { brandId, jobToken: started.jobToken } }),
        signal: combineSignals(BUDGETS.picturePollMs, signal),
      })
      const polled = (await pollRes.json().catch(() => null)) as
        | { success: true; status: 'pending' }
        | { success: true; status: 'done'; data: FalVisualGenerationResult }
        | { success: false; error: string }
        | null
      if (pollRes.status >= 500 || pollRes.status === 429 || !polled || typeof polled !== 'object') {
        consecutiveNetworkErrors++
        if (consecutiveNetworkErrors >= 6) {
          return { success: false, error: PLAIN_FINISH_ERROR } as Awaited<ReturnType<ProductionAction<Kind>>>
        }
        continue
      }
      consecutiveNetworkErrors = 0
      if (!polled.success) return polled as Awaited<ReturnType<ProductionAction<Kind>>>
      if (polled.status === 'done') return { success: true, data: polled.data } as Awaited<ReturnType<ProductionAction<Kind>>>
    } catch (err) {
      if (signal?.aborted) throw err
      consecutiveNetworkErrors++
      if (consecutiveNetworkErrors >= 6) {
        return { success: false, error: PLAIN_FINISH_ERROR } as Awaited<ReturnType<ProductionAction<Kind>>>
      }
    }
  }
  return { success: false, error: PLAIN_FINISH_ERROR } as Awaited<ReturnType<ProductionAction<Kind>>>
}
