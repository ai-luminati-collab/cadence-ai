import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { getAdmin } from '@/lib/server/admin'
import { handleBillingWebhook } from '@/lib/billing/webhook'

export const runtime = 'nodejs'

export const POST = withApiTelemetry("api/webhooks/paddle", async function POST(req: Request) {
  return handleBillingWebhook('paddle', req, getAdmin())
})
