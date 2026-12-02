import { open } from '@/lib/server/secret-box'
import { getConnection } from '@/lib/server/connections'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { InboxPlatform } from './types'
import { graphId } from './webhook'

export type WhatsAppTemplate = { name: string; language: string }
export type InboxAccount = { id: string; token: string; wabaId?: string; templates?: WhatsAppTemplate[] }

export async function graphInbox<T>(token: string, path: string, options?: { body?: object; method?: 'DELETE'; transport?: typeof fetch }) {
  const url = new URL('https://graph.facebook.com/v27.0/' + path)
  const headers = { Authorization: 'Bearer ' + token, ...(options?.body ? { 'Content-Type': 'application/json' } : {}) }
  try {
    const response = await (options?.transport || fetch)(url, {
      method: options?.method || (options?.body ? 'POST' : 'GET'), headers, redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(7000), body: options?.body ? JSON.stringify(options.body) : undefined,
    })
    if (!response.ok) return { ok: false as const, ambiguous: response.status >= 500 || response.status === 408 }
    const data = await response.json() as T
    return { ok: true as const, data }
  } catch {
    return { ok: false as const, ambiguous: true }
  }
}

export const whatsappContext = (brand: string, phone: string) => JSON.stringify(['inbox-whatsapp', brand, phone])

export async function inboxAccount(admin: SupabaseClient, brandId: string, platform: InboxPlatform): Promise<InboxAccount | null> {
  if (platform === 'google_business_profile') return null
  if (platform === 'whatsapp') {
    const result = await admin.from('inbox_whatsapp_accounts').select('phone_id,waba_id,token_enc,templates').eq('brand_id', brandId).maybeSingle()
    const row = result.data
    const token = row && open(row.token_enc, whatsappContext(brandId, row.phone_id))
    return row && token && graphId(row.phone_id) && graphId(row.waba_id)
      ? { id: row.phone_id, token, wabaId: row.waba_id, templates: row.templates as WhatsAppTemplate[] } : null
  }
  const linked = await getConnection(brandId, 'meta')
  const id = graphId(platform === 'instagram' ? linked?.igUserId : linked?.pageId)
  if (!linked || !id) return null
  if (platform === 'instagram') return { id, token: linked.accessToken }
  const page = await graphInbox<{ access_token?: string }>(linked.accessToken, id + '?fields=access_token')
  if (!page.ok || !page.data.access_token) return null
  return { id, token: page.data.access_token }
}
