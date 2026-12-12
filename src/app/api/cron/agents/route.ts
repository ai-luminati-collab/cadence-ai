import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { backfillShopOrders } from '@/lib/sales/orders'
import { after, type NextRequest } from 'next/server'
import { runMonitoring } from '@/lib/monitoring/run'
import { getAdmin } from '@/lib/server/admin'
import { refuseUnlessCron } from '@/lib/server/cron-auth'
import { runInboxMaintenance } from '@/lib/inbox/worker'
import { captureBoostMetrics } from '@/lib/boosts/learning'
import { runBoostMaintenance } from '@/lib/boosts/service'
import { boostsEnabled } from '@/lib/boosts/rules'
import { runDueAgents } from '@/lib/agents/scheduler'

export const maxDuration = 300
export const dynamic = 'force-dynamic'

export const GET = withApiTelemetry('api/cron/agents', async function GET(req: NextRequest) {
  const refused = refuseUnlessCron(req)
  if (refused) return refused
  const admin = getAdmin()
  if (!admin) return Response.json({ enabled: false, ran: 0 })
  try {
    const now = new Date()
    after(() => runMonitoring(admin, now).catch(() => undefined))
    const [agents] = await Promise.allSettled([
      runDueAgents(admin, now),
      runInboxMaintenance(admin, now),
      backfillShopOrders(admin, now),
      admin.rpc('expire_sales_data'),
      runBoostMaintenance(admin, now),
      ...(boostsEnabled() ? [captureBoostMetrics(admin, now)] : []),
    ])
    if (agents.status === 'rejected') throw new Error("I couldn't finish running the weekly brain jobs.")
    return Response.json(agents.value)
  } catch {
    return Response.json(
      { error: "I couldn't run the background jobs right now. Try again in a minute." },
      { status: 503 },
    )
  }
})
