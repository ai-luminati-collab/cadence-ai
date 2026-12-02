import { after } from 'next/server'
import { processInboxMessage } from './worker'
import { getAdmin } from '@/lib/server/admin'
import { resolveInboxBrand, storeInboxItem } from './intake'
import { inboxEnabled } from './types'
import { inboxFailure, receiveInboxWebhook, verifySubscription } from './webhook'

export function inboxWebhookGet(req: Request, provider: 'meta' | 'whatsapp') {
  if (!inboxEnabled()) return new Response(null, { status: 404 })
  return verifySubscription(req, provider === 'meta' ? process.env.BLANC_INBOX_META_VERIFY_TOKEN : process.env.BLANC_INBOX_WHATSAPP_VERIFY_TOKEN)
}

export async function inboxWebhookPost(req: Request, provider: 'meta' | 'whatsapp') {
  if (!inboxEnabled()) return new Response(null, { status: 404 })
  const admin = getAdmin()
  if (!admin) return inboxFailure()
  const secret = provider === 'meta' ? process.env.META_APP_SECRET : process.env.BLANC_INBOX_WHATSAPP_APP_SECRET || process.env.META_APP_SECRET
  const ids: string[] = []
  const response = await receiveInboxWebhook(req, provider, secret, async item => {
    const brand = await resolveInboxBrand(admin, item)
    if (!brand) return
    const id = await storeInboxItem(admin, brand, item)
    if (id && ids.length < 6) ids.push(id)
  })
  if (ids.length) after(async () => {
    const deadline = Date.now() + 160_000
    for (let index = 0; index < ids.length && Date.now() < deadline - 10_000; index += 3) {
      await Promise.allSettled(ids.slice(index, index + 3).map(id => processInboxMessage(admin, id, deadline)))
    }
  })
  return response
}
