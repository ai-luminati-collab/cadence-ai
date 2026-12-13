import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'

export function gistPreview() {
  return process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'review/gist-journey'
}

type Budget = { step: number; count: number; reserved: number; settled: number; open: number; started: boolean; photo: boolean }
const scope = new AsyncLocalStorage<Budget>()

// One planning step and eight posts. Keep $1.50 of the $15 allowance unused.
// The owner ledger atomically refuses a second reservation with the same ID.
export function reviewBudget<T>(step: number, work: (usage: Budget) => Promise<T>) {
  if (!gistPreview() || !Number.isInteger(step) || step < 0 || step > 8) throw Error('Invalid review step.')
  const usage = { step, count: 0, reserved: 0, settled: 0, open: 0, started: false, photo: false }
  return scope.run(usage, () => work(usage))
}

export function reviewCharge(provider: string, currency: string, ceiling: number) {
  if (!gistPreview()) return null
  const usage = scope.getStore()
  if (!usage || currency !== 'USD' || !['claude', 'fal'].includes(provider) ||
    !Number.isSafeInteger(ceiling) || ceiling <= 0 || usage.reserved + ceiling > 1_500_000 ||
    (usage.count > 0 && !usage.started)) throw Error('Outside the isolated review budget.')
  usage.reserved += ceiling
  const id = createHash('sha256').update('blanc:gist:2026-12-14:' + usage.step + ':' + usage.count++).digest('hex').slice(0, 32)
  return {
    id,
    accepted() {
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
