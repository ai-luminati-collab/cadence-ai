import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'

const reviewBranches = ['review/gist-journey', 'claude/blanc-build']
export function gistPreview() {
  return process.env.VERCEL_ENV === 'preview' && reviewBranches.includes(process.env.VERCEL_GIT_COMMIT_REF ?? '')
}

type Part = 'plan' | 'caption' | 'picture'
type Budget = { step: number; part: Part; count: number; reserved: number; pending: number; settled: number; open: number; started: boolean; photo: boolean }
const scope = new AsyncLocalStorage<Budget>()
// Hard limits on what one request may spend: the month plan, then each post's caption and picture as separate requests.
// One plan and eight posts stay within $13.50, keeping $1.50 of the $15 allowance unused.
const caps: Record<Part, number> = { plan: 1_500_000, caption: 800_000, picture: 700_000 }

// The owner ledger atomically refuses a second reservation with the same ID, so each part runs once.
export function reviewBudget<T>(step: number, stage: 'caption' | 'picture' | undefined, work: (usage: Budget) => Promise<T>) {
  const part: Part | undefined = step === 0 ? (stage ? undefined : 'plan') : stage
  if (!gistPreview() || !Number.isInteger(step) || step < 0 || step > 8 || !part) throw Error('Invalid review step.')
  const usage = { step, part, count: 0, reserved: 0, pending: 0, settled: 0, open: 0, started: false, photo: false }
  return scope.run(usage, () => work(usage))
}

export function reviewCharge(provider: string, currency: string, ceiling: number) {
  if (!gistPreview()) return null
  const usage = scope.getStore()
  if (!usage || currency !== 'USD' || !['claude', 'fal'].includes(provider) ||
    !Number.isSafeInteger(ceiling) || ceiling <= 0 || usage.settled + usage.open + usage.pending + ceiling > caps[usage.part] ||
    (usage.count > 0 && !usage.started)) throw Error('Outside the isolated review budget.')
  // Settled calls count at their real cost; open and pending ones at their full reservation, so actual spend never passes the cap.
  usage.reserved += ceiling
  usage.pending += ceiling
  const id = createHash('sha256').update('blanc:gist:v2:' + usage.step + ':' + usage.part + ':' + usage.count++).digest('hex').slice(0, 32)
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
