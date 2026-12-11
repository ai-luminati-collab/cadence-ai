import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { getAdmin } from '@/lib/server/admin'
import { refuseUnlessCron } from '@/lib/server/cron-auth'
import { runDueRoutines } from '@/lib/server/routines'
import { reconcileChatApifyCharges } from '@/lib/brand-chat/apify-run'
import { drainBrandChat } from '@/lib/brand-chat/schedule'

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
  const results = await runDueRoutines(admin, new Date(), 180_000)
  const [chatRuns] = process.env.BLANC_CHAT_ONBOARDING === '1'
    ? await Promise.all([drainBrandChat(admin), reconcileChatApifyCharges(admin).catch(() => 0)])
    : [0]
  return NextResponse.json({ ok: true, results, chatRuns })
})
