import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { getAdmin } from '@/lib/server/admin'
import { refuseUnlessCron } from '@/lib/server/cron-auth'
import { runDueRoutines } from '@/lib/server/routines'

export const maxDuration = 300
export const dynamic = 'force-dynamic'

/** Runs the standing routines people switched on under Schedules. */
export const GET = withApiTelemetry('api/cron/run-routines', async function GET(req: NextRequest) {
  const refused = refuseUnlessCron(req)
  if (refused) return refused
  const admin = getAdmin()
  if (!admin) {
    return NextResponse.json(
      { error: "I couldn't connect to the database. Check the server setup and try again." },
      { status: 503 },
    )
  }
  return NextResponse.json({ ok: true, results: await runDueRoutines(admin, new Date(), 180_000) })
})
