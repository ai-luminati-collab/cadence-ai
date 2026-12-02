import type { SupabaseClient } from '@supabase/supabase-js'
import { open, seal, secretLookup } from '@/lib/server/secret-box'
import { inboxRetention, requestsHuman, type InboxMessage, type IncomingItem } from './types'

const contentContext = (brand: string, key: string, part: 'received' | 'draft' | 'sent') => JSON.stringify(['inbox', brand, key, part])

export function decodeInboxContent(row: InboxMessage) {
  const body = open(row.content_enc, contentContext(row.brand_id, row.event_key, 'received'))
  return body ? JSON.parse(body) as { text: string; eventId: string; customerId: string; parentId?: string; adId?: string; nonText?: boolean; stars?: number; attribution?: string } : null
}

export function sealInboxText(row: InboxMessage, text: string, part: 'draft' | 'sent') {
  return seal(text, contentContext(row.brand_id, row.event_key, part))
}

export function openInboxText(row: InboxMessage, part: 'draft' | 'sent') {
  const encrypted = part === 'draft' ? row.draft_enc : row.sent_enc
  return encrypted ? open(encrypted, contentContext(row.brand_id, row.event_key, part)) : null
}

export async function resolveInboxBrand(admin: SupabaseClient, item: IncomingItem) {
  if (item.platform === 'google_business_profile') return
  if (item.platform === 'whatsapp') {
    const result = await admin.from('inbox_whatsapp_accounts').select('brand_id,brands!inner(archived_at)')
      .eq('phone_id', item.accountId).eq('waba_id', item.businessId || '').is('brands.archived_at', null).maybeSingle()
    if (result.error) throw new Error('Inbox account lookup failed.')
    return result.data?.brand_id as string | undefined
  }
  const result = await admin.from('brand_connections').select('brand_id,account,brands!inner(archived_at)')
    .eq('provider', 'meta').eq(item.platform === 'instagram' ? 'account->>igUserId' : 'account->>pageId', item.accountId)
    .is('brands.archived_at', null).limit(2)
  if (result.error) throw new Error('Inbox account lookup failed.')
  // A shared channel must be assigned to one brand before receiving private customer data.
  if (result.data?.length !== 1) return
  const route = result.data[0]
  const username = route.account?.igUsername
  if (item.platform === 'instagram' && typeof username === 'string' && item.senderHandle?.toLowerCase() === username.toLowerCase()) return
  return route.brand_id as string
}

export async function storeInboxItem(admin: SupabaseClient, brand: string, item: IncomingItem, now = Date.now()) {
  const received = Date.parse(item.receivedAt)
  if (!Number.isFinite(received) || received > now || received < now - inboxRetention) return null
  const namespace = JSON.stringify([brand, item.platform, item.accountId])
  const eventKey = secretLookup(item.eventId, namespace + ':event')
  const customerKey = secretLookup(item.customerId, namespace + ':customer')
  const content = { text: item.text, customerId: item.customerId, eventId: item.eventId, parentId: item.parentId, adId: item.adId, nonText: item.nonText, stars: item.stars, attribution: item.attribution }
  const result = await admin.rpc('inbox_ingest', {
    p_brand: brand, p_platform: item.platform, p_account: item.accountId, p_customer: customerKey,
    p_surface: item.surface, p_event: eventKey, p_received: item.receivedAt,
    p_content: seal(JSON.stringify(content), contentContext(brand, eventKey, 'received')), p_human: requestsHuman(item.text),
  })
  if (result.error) throw new Error('Inbox intake failed.')
  return typeof result.data === 'string' ? result.data : null
}

export async function deleteInboxCustomer(admin: SupabaseClient, brandId: string, threadId: string) {
  const result = await admin.rpc('inbox_delete_customer', { p_brand: brandId, p_thread: threadId })
  if (result.error) throw new Error('Inbox erasure failed.')
  return result.data === true
}
