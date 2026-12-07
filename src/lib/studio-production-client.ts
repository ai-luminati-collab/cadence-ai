import type { generateFalVisualAction, produceStage2PostAction } from '@/actions/agencySuite'

type Step = 'copy' | 'picture'

type ProductionAction<Kind extends Step> = Kind extends 'copy' ? typeof produceStage2PostAction : typeof generateFalVisualAction

/** HTTP requests can run concurrently. The tab queue limits how many posts use them. */
export async function runStudioProduction<Kind extends Step>(step: Kind, input: Parameters<ProductionAction<Kind>>[0]): Promise<Awaited<ReturnType<ProductionAction<Kind>>>> {
  const response = await fetch('/api/studio/production', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ step, input }),
    signal: AbortSignal.timeout(step === 'copy' ? 300_000 : 260_000),
  })
  return await response.json() as Awaited<ReturnType<ProductionAction<Kind>>>
}
