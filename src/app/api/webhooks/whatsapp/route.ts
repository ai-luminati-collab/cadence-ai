import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { inboxWebhookGet, inboxWebhookPost } from '@/lib/inbox/webhook-route'

export const runtime = 'nodejs'
export const maxDuration = 240
export const GET = withApiTelemetry("api/webhooks/whatsapp", (req: Request) => inboxWebhookGet(req, 'whatsapp'))
export const POST = withApiTelemetry("api/webhooks/whatsapp", (req: Request) => inboxWebhookPost(req, 'whatsapp'))
