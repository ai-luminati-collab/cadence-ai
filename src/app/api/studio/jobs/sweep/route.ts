import { NextRequest, NextResponse } from 'next/server'
import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { getAdmin } from '@/lib/server/admin'
import { refuseUnlessCron } from '@/lib/server/cron-auth'
import { checkExpiringConnectionsAndAsk, runPostJob, sweepStalePostJobs } from '@/lib/posts'

export const maxDuration = 300
export const dynamic = 'force-dynamic'

/**
 * Sweeper route (Phase 1, Item B & H):
 * Picks up `post_jobs` past their deadline, retries up to 3 times, marks terminal failures
 * with a plain reason, and checks for social logins expiring within 24 hours.
 * Invoked every 5 minutes by the existing Supabase `pg_cron` timer (`publish-due` also calls it).
 */
async function handleSweep(req: NextRequest) {
  const refused = refuseUnlessCron(req)
  if (refused) return refused
  const admin = getAdmin()
  if (!admin) return NextResponse.json({ ok: false, error: 'Database is not configured.' }, { status: 503 })

  const [sweep, connections] = await Promise.all([
    sweepStalePostJobs(admin, {
      dispatchJob: async (job) => {
        await runPostJob(job.id, { db: admin })
      },
    }),
    checkExpiringConnectionsAndAsk(admin),
  ])

  return NextResponse.json({ ok: true, sweep, connections })
}

export const GET = withApiTelemetry('api/studio/jobs/sweep', handleSweep)
export const POST = withApiTelemetry('api/studio/jobs/sweep', handleSweep)
