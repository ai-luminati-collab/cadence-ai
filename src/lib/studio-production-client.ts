import type { generateFalVisualAction, produceStage2PostAction } from '@/actions/agencySuite'
import type { FalVisualGenerationResult } from '@/lib/fal-visual-router'

type Step = 'copy' | 'picture'

type ProductionAction<Kind extends Step> = Kind extends 'copy' ? typeof produceStage2PostAction : typeof generateFalVisualAction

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

/** HTTP requests can run concurrently. Pictures use 2-step signed queue polling so no single HTTP request ever sits idle past proxy timeouts. */
export async function runStudioProduction<Kind extends Step>(
  step: Kind,
  input: Parameters<ProductionAction<Kind>>[0],
  options?: { signal?: AbortSignal },
): Promise<Awaited<ReturnType<ProductionAction<Kind>>>> {
  const signal = options?.signal
  if (step === 'copy') {
    const response = await fetch('/api/studio/production', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ step, input }),
      signal: combineSignals(300_000, signal),
    })
    const parsed = await response.json().catch(() => null)
    if (!parsed || typeof parsed !== 'object') {
      return { success: false, error: 'Could not finish the post. Try again.' } as Awaited<ReturnType<ProductionAction<Kind>>>
    }
    return parsed as Awaited<ReturnType<ProductionAction<Kind>>>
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
        signal: combineSignals(95_000, signal),
      })
      const parsed = await startRes.json().catch(() => null) as StartResponse | null
      if (!parsed || typeof parsed !== 'object') {
        if ((startRes.status >= 500 || startRes.status === 429) && attempt === 0 && Date.now() - attemptAt < 15_000) {
          await sleep(2000, signal)
          continue
        }
        return { success: false, error: 'The picture could not be made. Try again.' } as Awaited<ReturnType<ProductionAction<Kind>>>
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
      return { success: false, error: 'The picture could not be made. Try again.' } as Awaited<ReturnType<ProductionAction<Kind>>>
    }
  }

  if (!started) {
    return { success: false, error: 'The picture could not be made. Try again.' } as Awaited<ReturnType<ProductionAction<Kind>>>
  }
  if (!started.success) {
    return started as Awaited<ReturnType<ProductionAction<Kind>>>
  }
  if (started.status === 'done') {
    return { success: true, data: started.data } as Awaited<ReturnType<ProductionAction<Kind>>>
  }

  const brandId = (input as { brandId?: string }).brandId || ''
  const deadline = Date.now() + 240_000
  let consecutiveNetworkErrors = 0
  while (Date.now() < deadline) {
    await sleep(3000, signal)
    try {
      const pollRes = await fetch('/api/studio/production', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ step: 'picture_poll', input: { brandId, jobToken: started.jobToken } }),
        signal: combineSignals(25_000, signal),
      })
      const polled = await pollRes.json().catch(() => null) as
        | { success: true; status: 'pending' }
        | { success: true; status: 'done'; data: FalVisualGenerationResult }
        | { success: false; error: string }
        | null
      if (pollRes.status >= 500 || pollRes.status === 429 || !polled || typeof polled !== 'object') {
        consecutiveNetworkErrors++
        if (consecutiveNetworkErrors >= 6) {
          return { success: false, error: 'The picture could not be made. Try again.' } as Awaited<ReturnType<ProductionAction<Kind>>>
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
        return { success: false, error: 'The picture took too long. Please retry.' } as Awaited<ReturnType<ProductionAction<Kind>>>
      }
    }
  }
  return { success: false, error: 'The picture took too long. Please retry.' } as Awaited<ReturnType<ProductionAction<Kind>>>
}
