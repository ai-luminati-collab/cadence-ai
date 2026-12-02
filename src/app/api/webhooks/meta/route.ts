import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { inboxWebhookGet, inboxWebhookPost } from '@/lib/inbox/webhook-route'

export const runtime = 'nodejs'
export const maxDuration = 240
export const GET = withApiTelemetry("api/webhooks/meta", (req: Request) => inboxWebhookGet(req, 'meta'))
export const POST = withApiTelemetry("api/webhooks/meta", (req: Request) => inboxWebhookPost(req, 'meta'))
