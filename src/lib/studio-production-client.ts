import type { generateFalVisualAction, produceStage2PostAction } from '@/actions/agencySuite'
import type { FalVisualGenerationResult, FalVisualQueuedJob } from '@/lib/fal-visual-router'

type Step = 'copy' | 'picture'

type ProductionAction<Kind extends Step> = Kind extends 'copy' ? typeof produceStage2PostAction : typeof generateFalVisualAction

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** HTTP requests can run concurrently. Pictures use 2-step queue polling so no single HTTP request ever sits idle past proxy timeouts. */
export async function runStudioProduction<Kind extends Step>(step: Kind, input: Parameters<ProductionAction<Kind>>[0]): Promise<Awaited<ReturnType<ProductionAction<Kind>>>> {
  if (step === 'copy') {
    const response = await fetch('/api/studio/production', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ step, input }),
      signal: AbortSignal.timeout(300_000),
    })
    return await response.json() as Awaited<ReturnType<ProductionAction<Kind>>>
  }

  const startRes = await fetch('/api/studio/production', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ step: 'picture_start', input }),
    signal: AbortSignal.timeout(90_000),
  })
  const started = await startRes.json() as
    | { success: true; status: 'done'; data: FalVisualGenerationResult }
    | { success: true; status: 'queued'; job: FalVisualQueuedJob }
    | { success: false; error: string; needsApiKey?: boolean }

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
    await sleep(3000)
    try {
      const pollRes = await fetch('/api/studio/production', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ step: 'picture_poll', input: { brandId, job: started.job } }),
        signal: AbortSignal.timeout(25_000),
      })
      if (pollRes.status >= 500) {
        consecutiveNetworkErrors++
        if (consecutiveNetworkErrors >= 6) {
          return { success: false, error: 'The picture could not be made. Try again.' } as Awaited<ReturnType<ProductionAction<Kind>>>
        }
        continue
      }
      consecutiveNetworkErrors = 0
      const polled = await pollRes.json() as
        | { success: true; status: 'pending' }
        | { success: true; status: 'done'; data: FalVisualGenerationResult }
        | { success: false; error: string }
      if (!polled.success) {
        return polled as Awaited<ReturnType<ProductionAction<Kind>>>
      }
      if (polled.status === 'done') {
        return { success: true, data: polled.data } as Awaited<ReturnType<ProductionAction<Kind>>>
      }
    } catch {
      consecutiveNetworkErrors++
      if (consecutiveNetworkErrors >= 6) {
        return { success: false, error: 'The picture took too long. Please retry.' } as Awaited<ReturnType<ProductionAction<Kind>>>
      }
    }
  }
  return { success: false, error: 'The picture took too long. Please retry.' } as Awaited<ReturnType<ProductionAction<Kind>>>
}
