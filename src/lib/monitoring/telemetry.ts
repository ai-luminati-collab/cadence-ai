import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getAdmin } from '@/lib/server/admin'

const brandPattern = /^[A-Za-z0-9_-]{1,80}$/
const context = new AsyncLocalStorage<{ id: string; component: string; brandId?: string }>()
const signatureProviders = new Set(['meta', 'whatsapp', 'shopify', 'razorpay', 'paddle'])
export const cronIntervals = { agents: 60, 'publish-due': 5, reels: 1440, 'run-routines': 1440, 'morning-ping': 1440, 'refresh-metrics': 1440, 'algo-scout': 10080 }
type Event = 'webhook_signature' | 'model_ok' | 'model_error' | 'worker_error' | 'api_error'

export function safeLog(event: 'complete' | 'failed' | 'progress', status?: number, durationMs?: number) {
  const active = context.getStore()
  console.info(JSON.stringify({ event, requestId: active?.id ?? randomUUID(), component: active?.component ?? 'server', status, durationMs }))
}

export function identifyMonitorBrand(brandId: string) {
  const active = context.getStore()
  if (active && brandPattern.test(brandId)) active.brandId = brandId
}

export async function monitorEvent(kind: Event, component: string, brandId?: string, db = getAdmin()) {
  if (!db || !/^[a-z][a-z0-9/_-]{1,100}$/.test(component)) return
  const active = context.getStore()
  try {
    await db.from('monitor_events').insert({ request_id: active?.id ?? randomUUID(), kind, component, brand_id: brandId ?? active?.brandId }).abortSignal(AbortSignal.timeout(2000))
  } catch { /* An unavailable monitoring sink cannot change an application result. */ }
}

export function withApiTelemetry<Req extends Request, T extends unknown[]>(component: string, handler: (request: Req, ...args: T) => Response | Promise<Response>) {
  return async (request: Req, ...args: T) => context.run({ id: randomUUID(), component }, async () => {
    const started = Date.now()
    let response: Response
    try { response = await handler(request, ...args) } catch {
      response = Response.json({ error: 'BLANC could not complete this request.' }, { status: 500 })
    }
    const id = context.getStore()!.id
    const job = component.startsWith('api/cron/') ? component.slice(9) : ''
    const provider = component.startsWith('api/webhooks/') ? component.slice(13) : ''
    if (Object.hasOwn(cronIntervals, job) && response.status !== 401) {
      try {
        await getAdmin()?.from('monitor_crons').upsert({ job, last_run: new Date(started).toISOString(), last_status: response.status }, { onConflict: 'job' }).abortSignal(AbortSignal.timeout(2000))
      } catch { /* Cron results take precedence over telemetry. */ }
    }
    if (request && request.method === 'POST' && signatureProviders.has(provider) && (response.status === 401 || response.status === 403)) {
      await monitorEvent('webhook_signature', provider)
    }
    if (response.status >= 500) await monitorEvent('api_error', component)
    safeLog('complete', response.status, Date.now() - started)
    try {
      response.headers.set('X-Request-Id', id)
      return response
    } catch {
      const headers = new Headers(response.headers)
      headers.set('X-Request-Id', id)
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
    }
  })
}

export function withWorkerTelemetry<T extends unknown[], Result>(
  component: string, work: (db: SupabaseClient, ...args: T) => Promise<Result>,
) {
  return (db: SupabaseClient, ...args: T) => context.run({ id: context.getStore()?.id ?? randomUUID(), component }, async () => {
    const started = Date.now()
    try {
      const result = await work(db, ...args)
      safeLog('complete', undefined, Date.now() - started)
      return result
    } catch (error) {
      await monitorEvent('worker_error', component, undefined, db)
      safeLog('failed', undefined, Date.now() - started)
      throw error
    }
  })
}
