import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { getAdmin } from '@/lib/server/admin'
import { refuseUnlessCron } from '@/lib/server/cron-auth'
import { runDueRoutines } from '@/lib/server/routines'
import { reconcileChatFalCharges } from '@/lib/brand-chat/picture-spend'
import { reconcileChatApifyCharges } from '@/lib/brand-chat/apify-run'
import { progressDueChatMonths } from '@/lib/brand-chat/month-runtime'
import { drainBrandChat, runDueChatTeams } from '@/lib/brand-chat/schedule'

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
  const now = new Date()
  const [results, chatRuns] = await Promise.all([
    runDueRoutines(admin, now, 180_000),
    process.env.BLANC_CHAT_ONBOARDING === '1'
      ? Promise.all([drainBrandChat(admin), reconcileChatApifyCharges(admin), reconcileChatFalCharges(admin), progressDueChatMonths(admin), runDueChatTeams(admin, now)])
        .then(([runs]) => runs).catch(() => 0)
      : 0,
  ])
  return NextResponse.json({ ok: true, results, chatRuns })
})
