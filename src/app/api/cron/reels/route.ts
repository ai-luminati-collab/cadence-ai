import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import type { NextRequest } from 'next/server'
import { refuseUnlessCron } from '@/lib/server/cron-auth'
import { getAdmin } from '@/lib/server/admin'
import { reelsEnabled } from '@/lib/reels/catalog'
import { runReelJob } from '@/lib/reels/worker'

export const maxDuration = 300

export const GET = withApiTelemetry("api/cron/reels", async function GET(req: NextRequest) {
  const refused = refuseUnlessCron(req)
  if (refused) return refused
  const admin = getAdmin()
  if (!admin || !reelsEnabled()) return Response.json({ enabled: false })
  const stale = new Date(Date.now() - 6 * 60_000).toISOString()
  await admin.from('reel_jobs').update({ status: 'failed', note: 'Rendering was interrupted. Start a new render.' })
    .eq('status', 'running').lt('started_at', stale)
  const { data } = await admin.from('reel_jobs').select('id').eq('status', 'queued').order('created_at').limit(1).maybeSingle()
  if (data) await runReelJob(admin, data.id)
  return Response.json({ enabled: true, processed: Boolean(data) })
})
