import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'

const reviewBranches = ['review/gist-journey', 'claude/blanc-build']
export function gistPreview() {
  return process.env.VERCEL_ENV === 'preview' && reviewBranches.includes(process.env.VERCEL_GIT_COMMIT_REF ?? '')
}

export type ReviewPart = 'plan' | 'caption' | 'picture'
type Budget = {
  step: number; part: ReviewPart; run: string; attempt: number; prior: number;
  count: number; reserved: number; pending: number; settled: number; open: number; started: boolean; photo: boolean
}
const scope = new AsyncLocalStorage<Budget>()
// Runaway limits for one request. Open calls count at their full hold, and a photo's hold stays open until fal bills it,
// so a photo post needs room for the photo hold and the design call's hold at the same time.
export const reviewCaps: Record<ReviewPart, number> = { plan: 1_500_000, caption: 1_200_000, picture: 1_500_000 }
// The whole review, every part, retry and run, stays within $13.50 of the $15 allowance. The ledger is the record:
// all of the brand's spend from reviewSince counts, at real cost once settled and at the full hold while open.
export const reviewTotal = 13_500_000
export const reviewSince = '2026-12-14T17:00:00Z'

type Job = { step: number; stage?: 'caption' | 'picture'; run: string; attempt: number; prior: number }
export function reviewBudget<T>(job: Job, work: (usage: Budget) => Promise<T>) {
  const { step, stage, run, attempt, prior } = job
  const part: ReviewPart | undefined = step === 0 ? (stage ? undefined : 'plan') : stage
  if (!gistPreview() || !Number.isInteger(step) || step < 0 || step > 8 || !part || !/^[a-f0-9]{32}$/.test(run)
    || !Number.isInteger(attempt) || attempt < 0 || attempt > 1 || !Number.isSafeInteger(prior) || prior < 0) throw Error('Invalid review step.')
  const usage: Budget = { step, part, run, attempt, prior, count: 0, reserved: 0, pending: 0, settled: 0, open: 0, started: false, photo: false }
  return scope.run(usage, () => work(usage))
}

export function reviewCharge(provider: string, currency: string, ceiling: number) {
  if (!gistPreview()) return null
  const usage = scope.getStore()
  const used = usage ? usage.settled + usage.open + usage.pending : 0
  if (!usage || currency !== 'USD' || !['claude', 'fal'].includes(provider) ||
    !Number.isSafeInteger(ceiling) || ceiling <= 0 || used + ceiling > reviewCaps[usage.part] || usage.prior + used + ceiling > reviewTotal ||
    (usage.count > 0 && !usage.started)) throw Error('Outside the isolated review budget.')
  // Settled calls count at their real cost; open and pending ones at their full reservation, so actual spend never passes a cap.
  usage.reserved += ceiling
  usage.pending += ceiling
  // The owner ledger atomically refuses a second reservation with the same ID, so each attempt of a part runs once.
  const id = createHash('sha256').update(['blanc:gist:v3', usage.run, usage.step, usage.part, usage.attempt, usage.count++].join(':'))
    .digest('hex').slice(0, 32)
  return {
    id,
    accepted() {
      usage.pending -= ceiling
      usage.started = true
      usage.open += ceiling
      if (provider === 'fal') usage.photo = true
    },
    settled(actual: number) {
      usage.open -= ceiling
      usage.settled += actual
      if (actual > ceiling) throw Error('Provider exceeded the reservation.')
    },
  }
}
