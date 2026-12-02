export interface ScheduledPost {
  id: string
  post_id: string
  platform: string
  run_at: string
  status: 'scheduled' | 'running' | 'published' | 'failed' | 'unknown' | 'needs_attention' | 'cancelled'
  note: string | null
}

/** A scheduled post later than this is not sent on its own: the moment has passed. */
export const MAX_LATE_MS = 6 * 60 * 60 * 1000
export const MIN_AHEAD_MS = 10 * 60 * 1000
export const MAX_AHEAD_MS = 90 * 24 * 60 * 60 * 1000

export function checkRunAt(runAt: string, now = Date.now()): string | null {
  const t = Date.parse(runAt)
  if (!Number.isFinite(t)) return 'Choose a date and time.'
  if (t < now + MIN_AHEAD_MS) return 'Choose a time at least 10 minutes from now.'
  if (t > now + MAX_AHEAD_MS) return 'Choose a time within 90 days.'
  return null
}

type Routine = { id: string; active: boolean; lastRunAt?: string }
const DAY = 86_400_000

/** Which standing routines are due. Only these four exist; anything else is a note, not a job. */
export function isRoutineDue(r: Routine, now: Date): boolean {
  if (!r.active) return false
  const last = r.lastRunAt ? Date.parse(r.lastRunAt) : 0
  const since = now.getTime() - last
  if (r.id === 'sch_trend_3d' || r.id === 'sch_comp_3d') return since >= 3 * DAY - DAY / 4
  if (r.id === 'sch_brain_weekly') return now.getUTCDay() === 0 && since >= 6 * DAY
  if (r.id === 'sch_monthly_cal') {
    const sameMonth = last > 0 && new Date(last).toISOString().slice(0, 7) === now.toISOString().slice(0, 7)
    return now.getUTCDate() >= 20 && !sameMonth
  }
  return false
}

// The shared agents scheduler owns automatic planning and reviews.
export const RUNNABLE_ROUTINES = new Set<string>()
