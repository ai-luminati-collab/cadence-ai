import { getAdmin } from '@/lib/server/admin'
import { resolveInboxBrand, storeInboxItem } from './intake'
import { inboxEnabled } from './types'
import { inboxFailure, receiveInboxWebhook, verifySubscription } from './webhook'

export function inboxWebhookGet(req: Request, provider: 'meta' | 'whatsapp') {
  if (!inboxEnabled()) return new Response(null, { status: 404 })
  return verifySubscription(req, provider === 'meta' ? process.env.BLANC_INBOX_META_VERIFY_TOKEN : process.env.BLANC_INBOX_WHATSAPP_VERIFY_TOKEN)
}

export async function inboxWebhookPost(req: Request, provider: 'meta' | 'whatsapp', added?: (id: string) => void) {
  if (!inboxEnabled()) return new Response(null, { status: 404 })
  const admin = getAdmin()
  if (!admin) return inboxFailure()
  const secret = provider === 'meta' ? process.env.META_APP_SECRET : process.env.BLANC_INBOX_WHATSAPP_APP_SECRET || process.env.META_APP_SECRET
  return receiveInboxWebhook(req, provider, secret, async item => {
    const brand = await resolveInboxBrand(admin, item)
    if (!brand) return
    const id = await storeInboxItem(admin, brand, item)
    if (id) added?.(id)
  })
}
