import type { SupabaseClient } from '@supabase/supabase-js'
import { getZdrConfig } from '@/lib/zdr-provider'
import { cronIntervals } from './telemetry'

type Cron = { job: string; watch_since: string; last_run: string | null; last_status: number | null }
export function cronHealth(rows: Cron[], now: number) {
  return Object.entries(cronIntervals).map(([job, minutes]) => {
    const row = rows.find(entry => entry.job === job)
    const watched = row && Date.parse(row.last_run || row.watch_since)
    const scheduled = job !== 'algo-scout' || process.env.BLANC_ALGO_SCOUT_MONITORED === 'true'
    return { job, lastRun: row?.last_run ?? null, status: !scheduled ? 'unscheduled' : !row ? 'unknown'
      : now - (watched ?? now) > minutes * 120_000 ? 'missed'
      : (row.last_status ?? 0) >= 500 ? 'failed'
      : row.last_run ? 'ok' : 'pending' }
  })
}

export async function probeModel(transport = fetch) {
  const cfg = getZdrConfig()
  if (!cfg) return 'unconfigured'
  try {
    const response = await transport(cfg.baseURL + '/models', {
      headers: { Authorization: 'Bearer ' + cfg.apiKey }, cache: 'no-store', signal: AbortSignal.timeout(3500),
    })
    if (!response.ok) return 'unavailable'
    const body = await response.json().catch(() => null)
    return Array.isArray(body?.data) && body.data.length ? 'ok' : 'unavailable'
  } catch { return 'unavailable' }
}

export async function healthSnapshot(db: SupabaseClient | null, model: () => Promise<string> = probeModel, now = Date.now()) {
  const when = new Date(now).toISOString()
  const database = async () => {
    if (!db) return { database: 'unavailable', cron: cronHealth([], now), queues: { reels: null, inbox: null, publish: null } }
    const count = (name: string) => db.from(name).select('*', { count: 'exact', head: true }).abortSignal(AbortSignal.timeout(3500))
    try {
      const [reachable, crons, reels, inbox, publish, channel] = await Promise.all([
        count('brands').limit(1),
        db.from('monitor_crons').select('job,watch_since,last_run,last_status').abortSignal(AbortSignal.timeout(3500)),
        count('reel_jobs').in('status', ['queued', 'running']),
        count('inbox_messages').in('status', ['queued', 'processing']),
        count('scheduled_posts').in('status', ['scheduled', 'running']).lte('run_at', when),
        count('channel_deliveries').is('completed_at', null).lte('next_check', when),
      ])
      return { database: reachable.error ? 'unavailable' : 'ok', cron: cronHealth(crons.data || [], now),
        queues: { reels: reels.error ? null : reels.count, inbox: inbox.error ? null : inbox.count,
          publish: publish.error || channel.error ? null : (publish.count || 0) + (channel.count || 0) } }
    } catch { return { database: 'unavailable', cron: cronHealth([], now), queues: { reels: null, inbox: null, publish: null } } }
  }
  const [state, provider] = await Promise.all([database(), model()])
  const ok = state.database === 'ok' && provider === 'ok' && Object.values(state.queues).every(value => value !== null)
    && state.cron.every(row => ['ok', 'pending', 'unscheduled'].includes(row.status))
  return { status: ok ? 'ok' : 'degraded', ...state, model: provider }
}

let cached: { until: number; snapshot: ReturnType<typeof healthSnapshot> } | undefined
export function cachedHealth(db: SupabaseClient | null) {
  if (!cached || cached.until < Date.now()) cached = { until: Date.now() + 60_000, snapshot: healthSnapshot(db) }
  return cached.snapshot
}
