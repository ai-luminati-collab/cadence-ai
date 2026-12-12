import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { getAdmin } from '@/lib/server/admin'
import { inboxAccount, type InboxAccount } from '@/lib/inbox/graph'
import { refuseUnlessCron } from '@/lib/server/cron-auth'
import { fetchPostMetrics } from '@/lib/server/metrics'
import { writePostMetricsToRow } from '@/lib/posts'

export const maxDuration = 300
export const dynamic = 'force-dynamic'

/**
 * Daily: real results of posts BLANC published in the last 30 days.
 * Writes directly to each post's `posts` row (falling back to `brand_documents` only if unmigrated).
 */
export const GET = withApiTelemetry('api/cron/refresh-metrics', async function GET(req: NextRequest) {
  const refused = refuseUnlessCron(req)
  if (refused) return refused
  const admin = getAdmin()
  if (!admin) return NextResponse.json({ error: 'Not configured.' }, { status: 503 })
  const nowIso = new Date().toISOString()
  const { data: rows } = await admin
    .from('publish_ledger')
    .select('brand_id, post_id, platform, external_id')
    .eq('status', 'published')
    .in('platform', ['instagram', 'facebook'])
    .not('external_id', 'is', null)
    .gt('finished_at', new Date(Date.now() - 30 * 86_400_000).toISOString())
    .order('finished_at', { ascending: false })
    .limit(200)

  const accounts = new Map<string, InboxAccount | null>()
  const seenPosts = new Set<string>()
  const started = Date.now()
  let updated = 0

  for (const row of rows || []) {
    if (Date.now() - started > 200_000) break
    if (row.platform !== 'facebook' && row.platform !== 'instagram') continue
    const dedupeKey = `${row.brand_id}:${row.post_id}`
    if (seenPosts.has(dedupeKey)) continue

    const key = row.brand_id + ':' + row.platform
    if (!accounts.has(key)) accounts.set(key, await inboxAccount(admin, row.brand_id, row.platform))
    const connection = accounts.get(key)
    if (!connection) continue

    const metrics = await fetchPostMetrics(row.platform, row.external_id, connection.token, nowIso)
    if (!metrics) continue

    const saved = await writePostMetricsToRow(row.brand_id, row.post_id, metrics, admin)
    if (saved) {
      seenPosts.add(dedupeKey)
      updated++
    }
  }

  return NextResponse.json({ ok: true, updated })
})
