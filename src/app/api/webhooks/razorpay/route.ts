import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { getAdmin } from '@/lib/server/admin'
import { handleBillingWebhook } from '@/lib/billing/webhook'

export const runtime = 'nodejs'

export const POST = withApiTelemetry("api/webhooks/razorpay", async function POST(req: Request) {
  return handleBillingWebhook('razorpay', req, getAdmin())
})
