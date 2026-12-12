import type { SupabaseClient } from '@supabase/supabase-js'
import { apifyToken } from '@/lib/competitors/apify'

type JsonObject = Record<string, unknown>

export class ApifyHttpError extends Error {
  readonly status: number
  readonly reason?: string

  constructor(status: number, reason?: string) {
    super('Apify rejected the request.')
    this.status = status
    this.reason = reason
  }
}

export const apifyObject = (value: unknown): JsonObject =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : {}

export function apifyId(value: unknown): string | null {
  return typeof value === 'string' && /^[a-zA-Z0-9]{1,80}$/.test(value) ? value : null
}

export async function apifyRead(path: string, init: RequestInit = {}, timeout = 25_000): Promise<unknown> {
  const token = apifyToken()
  if (!token) throw Error('Apify is unavailable.')
  const headers = new Headers(init.headers)
  headers.set('Authorization', 'Bearer ' + token)
  headers.set('Content-Type', 'application/json')
  const response = await fetch('https://api.apify.com/v2' + path, {
    ...init, headers, redirect: 'error', signal: AbortSignal.timeout(timeout),
  })
  if (!response.ok) {
    const reason = apifyObject(apifyObject(await response.json().catch(() => null)).error).type
    throw new ApifyHttpError(response.status, typeof reason === 'string' && /^[a-z][a-z0-9-]{0,70}$/.test(reason) ? reason : undefined)
  }
  return response.json()
}

export function apifyFinished(status: unknown) {
  return ['SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT'].includes(String(status))
}

/** Keep a reservation open if the final actor record has no confirmed charge yet. */
export function apifyCharge(run: JsonObject): number | null {
  const amount = run.usageTotalUsd
  return apifyFinished(run.status) && typeof amount === 'number' && Number.isFinite(amount) && amount > 0
    ? Math.round(amount * 1_000_000) : null
}

export async function reconcileChatApifyCharges(db: SupabaseClient, brandId?: string) {
  if (!apifyToken()) return 0
  const query = db.from('chat_provider_usage').select('id,receipt')
    .eq('provider', 'apify').is('settled_at', null).not('receipt', 'is', null)
    .gte('created_at', new Date(Date.now() - 7 * 86_400_000).toISOString())
    .lt('created_at', new Date(Date.now() - 120_000).toISOString())
    .order('created_at', { ascending: false }).limit(6)
  const { data, error } = await (brandId ? query.eq('brand_id', brandId) : query)
  if (error) throw error
  const results = await Promise.allSettled(data.map(async row => {
    const id = apifyId(apifyObject(row.receipt).requestId)
    if (!id) return false
    const run = apifyObject(apifyObject(await apifyRead('/actor-runs/' + id, {}, 5000)).data)
    const actual = apifyCharge(run)
    if (actual === null) return false
    const settled = await db.rpc('settle_chat_spend', {
      p_id: row.id, p_actual: actual, p_receipt: { requestId: id, status: String(run.status) },
    })
    return !settled.error && settled.data === true
  }))
  return results.filter(result => result.status === 'fulfilled' && result.value).length
}
