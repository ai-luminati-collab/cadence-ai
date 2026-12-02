import { inboxWebhookGet, inboxWebhookPost } from '@/lib/inbox/webhook-route'

export const runtime = 'nodejs'
export const GET = (req: Request) => inboxWebhookGet(req, 'whatsapp')
export const POST = (req: Request) => inboxWebhookPost(req, 'whatsapp')
