import {
  generateFullMonthCalendarAction,
  generatePresentationStrategyAction,
  generateTwoWeekSprintCalendarAction,
  verifyPostAction,
} from '@/actions/agencySuite'
import { runListedJob } from '@/lib/parallel-call'

export const runtime = 'nodejs'
export const maxDuration = 300

/** The studio's slow server actions, run side by side so post checks never wait behind a calendar build. */
const JOBS = { generatePresentationStrategyAction, generateTwoWeekSprintCalendarAction, generateFullMonthCalendarAction, verifyPostAction }

export async function POST(req: Request) {
  return runListedJob(req, JOBS, 2_000_000)
}
