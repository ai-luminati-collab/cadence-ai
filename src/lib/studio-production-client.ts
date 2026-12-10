import type { generateFalVisualAction, produceStage2PostAction } from '@/actions/agencySuite'
import type { FalVisualGenerationResult } from '@/lib/fal-visual-router'
import type { CalendarPost } from '@/stores/brand'
import { BUDGETS, COULD_NOT_FINISH_MESSAGE } from '@/lib/copy-jobs'

type Step = 'copy' | 'picture'

type ProductionAction<Kind extends Step> = Kind extends 'copy' ? typeof produceStage2PostAction : typeof generateFalVisualAction

export type CopyPollOutcome =
  | { success: true; status: 'done'; post: CalendarPost; jobId?: string; version?: number }
  | { success: true; status: 'questions'; questions: string[]; missingFacts?: string[]; post: CalendarPost; jobId?: string }
  | { success: false; status: 'failed' | 'missing' | 'disconnected'; error: string; post?: CalendarPost; jobId?: string }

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
 * Poll a server-owned copy job until it finishes, asks questions, or fails.
 * Network blips retry with backoff and NEVER lose finished server work.
 */
export async function pollCopyJob(
  brandId: string,
  postId: string,
  jobId?: string,
  deadlineAt?: string,
  options?: { signal?: AbortSignal; pollIntervalMs?: number; maxConsecutiveErrors?: number },
): Promise<CopyPollOutcome> {
  const signal = options?.signal
  const parsedDeadline = deadlineAt ? Date.parse(deadlineAt) : NaN
  const deadline = Number.isFinite(parsedDeadline) ? Math.min(parsedDeadline + 15_000, Date.now() + BUDGETS.copyTotalMs + 15_000) : Date.now() + BUDGETS.copyTotalMs
  let delayMs = options?.pollIntervalMs ?? 2000
  const maxDelayMs = 8000
  const maxErrors = options?.maxConsecutiveErrors ?? 8
  let consecutiveErrors = 0

  while (Date.now() < deadline) {
    const jitter = Math.floor(Math.random() * 400)
    await sleep(delayMs + jitter, signal)
    delayMs = Math.min(maxDelayMs, Math.round(delayMs * 1.35))

    try {
      const res = await fetch('/api/studio/production', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ step: 'copy_poll', input: { brandId, postId, jobId } }),
        signal: combineSignals(BUDGETS.pollMs, signal),
      })
      const polled = await res.json().catch(() => null) as
        | { success: true; status: 'running'; jobId?: string; deadlineAt?: string }
        | { success: true; status: 'done'; post: CalendarPost; jobId?: string; version?: number }
        | { success: true; status: 'questions'; questions?: string[]; missingFacts?: string[]; post: CalendarPost; jobId?: string }
        | { success: true; status: 'idle'; post?: CalendarPost; jobId?: string }
        | { success: false; status?: 'failed' | 'missing'; error?: string; post?: CalendarPost; jobId?: string }
        | null

      if (res.status >= 500 || res.status === 429 || !polled || typeof polled !== 'object') {
        consecutiveErrors++
        if (consecutiveErrors >= maxErrors) {
          return { success: false, status: 'disconnected', error: COULD_NOT_FINISH_MESSAGE, jobId }
        }
        continue
      }

      consecutiveErrors = 0

      if (!polled.success) {
        return {
          success: false,
          status: polled.status === 'missing' ? 'missing' : 'failed',
          error: polled.error || COULD_NOT_FINISH_MESSAGE,
          post: polled.post,
          jobId: polled.jobId || jobId,
        }
      }

      if (polled.status === 'done' && polled.post) {
        return { success: true, status: 'done', post: polled.post, jobId: polled.jobId || jobId, version: polled.version }
      }
      if (polled.status === 'questions' && polled.post) {
        return {
          success: true,
          status: 'questions',
          questions: polled.questions || polled.post.pendingQuestions || [],
          missingFacts: polled.missingFacts || polled.post.pendingQuestionFields,
          post: polled.post,
          jobId: polled.jobId || jobId,
        }
      }
      if (polled.status === 'idle') {
        if (polled.post?.stage2Ready && polled.post?.outerCaption) {
          return { success: true, status: 'done', post: polled.post, jobId: polled.jobId || jobId }
        }
        return { success: false, status: 'failed', error: COULD_NOT_FINISH_MESSAGE, post: polled.post, jobId }
      }
    } catch (err) {
      if (signal?.aborted) throw err
      consecutiveErrors++
      if (consecutiveErrors >= maxErrors) {
        return { success: false, status: 'disconnected', error: COULD_NOT_FINISH_MESSAGE, jobId }
      }
    }
  }

  return { success: false, status: 'failed', error: COULD_NOT_FINISH_MESSAGE, jobId }
}

/**
 * Start a durable server-owned copy job (`copy_start`) and poll (`copy_poll`) for completion.
 * The server saves the finished post directly into `brand_documents`, so disconnects or reloads
 * never lose finished work.
 */
export async function runCopyProduction(
  input: Parameters<typeof produceStage2PostAction>[0],
  options?: {
    signal?: AbortSignal
    requestId?: string
    pollIntervalMs?: number
    onStarted?: (info: { jobId: string; deadlineAt?: string }) => void
  },
): Promise<CopyPollOutcome> {
  const signal = options?.signal
  const requestId = options?.requestId || makeRequestId()
  const brandId = input.brandId
  const postId = input.post.id

  type CopyStartResponse =
    | { success: true; status: 'running'; jobId: string; deadlineAt?: string; reused?: boolean }
    | { success: false; error?: string }

  let started: CopyStartResponse | null = null
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal?.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError')
    try {
      const startRes = await fetch('/api/studio/production', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ step: 'copy_start', input: { ...input, requestId } }),
        signal: combineSignals(BUDGETS.enqueueMs, signal),
      })
      const parsed = await startRes.json().catch(() => null) as CopyStartResponse | null
      if (!parsed || typeof parsed !== 'object') {
        if ((startRes.status >= 500 || startRes.status === 429) && attempt === 0) {
          await sleep(1500, signal)
          continue
        }
        return { success: false, status: 'failed', error: COULD_NOT_FINISH_MESSAGE }
      }
      started = parsed
      break
    } catch (err) {
      if (signal?.aborted) throw err
      if (attempt === 0) {
        await sleep(1500, signal)
        continue
      }
      // Even if the start response dropped after reaching the server, check poll once before failing.
      return await pollCopyJob(brandId, postId, undefined, undefined, {
        signal,
        pollIntervalMs: options?.pollIntervalMs ?? 1500,
        maxConsecutiveErrors: 3,
      })
    }
  }

  if (!started || !started.success) {
    return {
      success: false,
      status: 'failed',
      error: (started && !started.success && started.error) || COULD_NOT_FINISH_MESSAGE,
    }
  }

  options?.onStarted?.({ jobId: started.jobId, deadlineAt: started.deadlineAt })

  return await pollCopyJob(brandId, postId, started.jobId, started.deadlineAt, {
    signal,
    pollIntervalMs: options?.pollIntervalMs,
  })
}

/** HTTP requests can run concurrently. Copy and pictures both use 2-step start + poll so no single HTTP request sits idle past proxy timeouts. */
export async function runStudioProduction<Kind extends Step>(
  step: Kind,
  input: Parameters<ProductionAction<Kind>>[0],
  options?: { signal?: AbortSignal },
): Promise<Awaited<ReturnType<ProductionAction<Kind>>>> {
  const signal = options?.signal
  if (step === 'copy') {
    const copyInput = input as Parameters<typeof produceStage2PostAction>[0]
    const outcome = await runCopyProduction(copyInput, { signal })
    if (outcome.success && outcome.status === 'questions') {
      return {
        success: true,
        questions: outcome.questions,
        missingFacts: outcome.missingFacts,
      } as Awaited<ReturnType<ProductionAction<Kind>>>
    }
    if (outcome.success && outcome.status === 'done') {
      const p = outcome.post
      return {
        success: true,
        data: {
          format: p.format,
          deliverableMode: p.deliverableMode,
          assetBrief: p.assetBrief,
          visualLayout: p.visualLayout,
          innerCopyHeadline: p.innerCopyHeadline || '',
          innerCopySubcopy: p.innerCopySubcopy || '',
          carouselSlides: p.carouselSlides,
          reelShootSheet: p.reelShootSheet,
          outerCaption: p.outerCaption || '',
          platformCaptions: p.platformCaptions,
          offerSelection: p.offerSelection,
          needsDetails: p.needsDetails,
          holdReason: p.holdReason,
          automaticMissingFacts: p.automaticMissingFacts,
          qcReport: {
            score: p.qcScore ?? 0,
            passed: Boolean(p.qcPassed),
            issues: [],
          },
          verificationReport: p.verificationReport,
          modelUsed: p.verificationReport?.modelUsed || 'blanc',
        },
      } as unknown as Awaited<ReturnType<ProductionAction<Kind>>>
    }
    return {
      success: false,
      error: outcome.error || COULD_NOT_FINISH_MESSAGE,
    } as Awaited<ReturnType<ProductionAction<Kind>>>
  }

  type StartResponse =
    | { success: true; status: 'done'; data: FalVisualGenerationResult }
    | { success: true; status: 'queued'; jobToken: string }
    | { success: false; error: string; needsApiKey?: boolean }

  let started: StartResponse | null = null
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal?.aborted) {
      throw signal.reason || new DOMException('Aborted', 'AbortError')
    }
    const attemptAt = Date.now()
    try {
      const startRes = await fetch('/api/studio/production', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ step: 'picture_start', input }),
        signal: combineSignals(BUDGETS.pictureStartMs, signal),
      })
      const parsed = await startRes.json().catch(() => null) as StartResponse | null
      if (!parsed || typeof parsed !== 'object') {
        if ((startRes.status >= 500 || startRes.status === 429) && attempt === 0 && Date.now() - attemptAt < 15_000) {
          await sleep(2000, signal)
          continue
        }
        return { success: false, error: COULD_NOT_FINISH_MESSAGE } as Awaited<ReturnType<ProductionAction<Kind>>>
      }
      started = parsed
      break
    } catch (err) {
      if (signal?.aborted) throw err
      // Only retry fast network blips before the server could have queued a fal.ai job.
      if (attempt === 0 && Date.now() - attemptAt < 15_000) {
        await sleep(2000, signal)
        continue
      }
      return { success: false, error: COULD_NOT_FINISH_MESSAGE } as Awaited<ReturnType<ProductionAction<Kind>>>
    }
  }

  if (!started) {
    return { success: false, error: COULD_NOT_FINISH_MESSAGE } as Awaited<ReturnType<ProductionAction<Kind>>>
  }
  if (!started.success) {
    return started as Awaited<ReturnType<ProductionAction<Kind>>>
  }
  if (started.status === 'done') {
    return { success: true, data: started.data } as Awaited<ReturnType<ProductionAction<Kind>>>
  }

  const brandId = (input as { brandId?: string }).brandId || ''
  const deadline = Date.now() + BUDGETS.pictureTotalMs
  let consecutiveNetworkErrors = 0
  while (Date.now() < deadline) {
    await sleep(3000, signal)
    try {
      const pollRes = await fetch('/api/studio/production', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ step: 'picture_poll', input: { brandId, jobToken: started.jobToken } }),
        signal: combineSignals(BUDGETS.picturePollMs, signal),
      })
      const polled = await pollRes.json().catch(() => null) as
        | { success: true; status: 'pending' }
        | { success: true; status: 'done'; data: FalVisualGenerationResult }
        | { success: false; error: string }
        | null
      if (pollRes.status >= 500 || pollRes.status === 429 || !polled || typeof polled !== 'object') {
        consecutiveNetworkErrors++
        if (consecutiveNetworkErrors >= 6) {
          return { success: false, error: COULD_NOT_FINISH_MESSAGE } as Awaited<ReturnType<ProductionAction<Kind>>>
        }
        continue
      }
      consecutiveNetworkErrors = 0
      if (!polled.success) {
        return polled as Awaited<ReturnType<ProductionAction<Kind>>>
      }
      if (polled.status === 'done') {
        return { success: true, data: polled.data } as Awaited<ReturnType<ProductionAction<Kind>>>
      }
    } catch (err) {
      if (signal?.aborted) throw err
      consecutiveNetworkErrors++
      if (consecutiveNetworkErrors >= 6) {
        return { success: false, error: COULD_NOT_FINISH_MESSAGE } as Awaited<ReturnType<ProductionAction<Kind>>>
      }
    }
  }
  return { success: false, error: COULD_NOT_FINISH_MESSAGE } as Awaited<ReturnType<ProductionAction<Kind>>>
}
