import type { SupabaseClient } from '@supabase/supabase-js'
import { getAdmin } from '@/lib/server/admin'
import { chatRpc } from './production'
import { reserveChatSpend } from './spend'

export async function reserveChatPicture(brandId: string | undefined, endpoint: string, references: number, prompt: string) {
  // The new-brand SQL assigns this prefix only to brands entering the chat flow.
  if (!brandId?.startsWith('brand_chat_')) return null
  const admin = getAdmin()
  if (!admin) throw Error('I can’t check the picture budget right now.')
  // High-quality, one-image request. Keep the conservative reservation until a billing receipt is available.
  const ceiling = 300_000 + 60_000 * references + Buffer.byteLength(prompt) * 5
  return reserveChatSpend(chatRpc(admin), brandId, null, { provider: 'fal', model: endpoint, currency: 'USD', ceiling })
}

type FalBillingEvent = { request_id?: unknown; cost_total?: unknown; cost_estimate_nano_usd?: unknown }
const publicId = /^[A-Za-z0-9_-]{8,100}$/

export function falActualCharges(events: FalBillingEvent[]) {
  const totals = new Map<string, number>()
  for (const event of events) {
    if (typeof event.request_id !== 'string' || !publicId.test(event.request_id)) continue
    const total = event.cost_total
    const usd = typeof total === 'number' ? total : typeof total === 'string' && /^\d+(?:\.\d+)?$/.test(total) ? Number(total) : NaN
    const nano = Number.isFinite(usd) && usd >= 0 ? Math.round(usd * 1_000_000_000) : event.cost_estimate_nano_usd
    if (typeof nano !== 'number' || !Number.isSafeInteger(nano) || nano < 0) continue
    totals.set(event.request_id, (totals.get(event.request_id) ?? 0) + nano)
  }
  return new Map([...totals].map(([id, nano]) => [id, Math.round(nano / 1000)]))
}

export async function reconcileChatFalCharges(db: SupabaseClient, brandId?: string) {
  const key = (process.env.FAL_BILLING_KEY || process.env.FAL_KEY || process.env.FAL_API_KEY || '').trim()
  if (!key) return 0
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString()
  const pending = db.from('chat_provider_usage').select('id,receipt,created_at')
    .eq('provider', 'fal').is('settled_at', null).not('receipt', 'is', null)
    .gte('created_at', since).lt('created_at', new Date(Date.now() - 90_000).toISOString())
    .order('created_at', { ascending: false }).limit(40)
  const { data, error } = await (brandId ? pending.eq('brand_id', brandId) : pending)
  if (error) throw error
  const receipts = (data || []).flatMap(row => {
    const requestId = (row.receipt as { requestId?: string } | null)?.requestId
    return requestId && publicId.test(requestId) ? [{ id: row.id, requestId, createdAt: row.created_at }] : []
  })
  if (!receipts.length) return 0
  const start = receipts.map(row => row.createdAt).sort()[0]
  const url = new URL('https://api.fal.ai/v1/models/billing-events')
  url.searchParams.set('start', new Date(Date.parse(start) - 120_000).toISOString())
  url.searchParams.set('limit', '200')
  for (const requestId of new Set(receipts.map(row => row.requestId))) url.searchParams.append('request_id', requestId)
  const response = await fetch(url, { headers: { Authorization: 'Key ' + key }, redirect: 'error', signal: AbortSignal.timeout(8000) })
  if (!response.ok) {
    console.warn('[brand-chat] picture billing unavailable', { status: response.status })
    return 0
  }
  const result = await response.json() as { billing_events?: FalBillingEvent[]; has_more?: boolean }
  if (!Array.isArray(result.billing_events) || result.has_more) return 0
  const totals = falActualCharges(result.billing_events)
  const settled = await Promise.all(receipts.map(async row => {
    const actual = totals.get(row.requestId)
    if (actual === undefined) return false
    const saved = await db.rpc('settle_chat_spend', {
      p_id: row.id, p_actual: actual, p_receipt: { requestId: row.requestId, source: 'fal_billing_events' },
    })
    return !saved.error && saved.data === true
  }))
  return settled.filter(Boolean).length
}
