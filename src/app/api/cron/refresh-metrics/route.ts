import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { getAdmin } from '@/lib/server/admin'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { inboxAccount, type InboxAccount } from '@/lib/inbox/graph'
import { refuseUnlessCron } from '@/lib/server/cron-auth'
import { fetchPostMetrics } from '@/lib/server/metrics'
import type { PostPerformanceMetrics } from '@/stores/brand'

export const maxDuration = 300
export const dynamic = 'force-dynamic'

/** Daily: real results of posts BLANC published in the last 30 days, so the next plan learns from them. */
export const GET = withApiTelemetry("api/cron/refresh-metrics", async function GET(req: NextRequest) {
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

  const byBrand = new Map<string, Map<string, { platform: string; metrics: PostPerformanceMetrics }>>()
  const accounts = new Map<string, InboxAccount | null>()
  const started = Date.now()
  for (const row of rows || []) {
    if (Date.now() - started > 200_000) break
    if (row.platform !== 'facebook' && row.platform !== 'instagram') continue
    const key = row.brand_id + ':' + row.platform
    if (!accounts.has(key)) accounts.set(key, await inboxAccount(admin, row.brand_id, row.platform))
    const connection = accounts.get(key)
    if (!connection) continue
    const metrics = await fetchPostMetrics(row.platform, row.external_id, connection.token, nowIso)
    if (!metrics) continue
    const brand = byBrand.get(row.brand_id) || new Map()
    brand.set(`${row.post_id}|${row.platform}`, { platform: row.platform, metrics })
    byBrand.set(row.brand_id, brand)
  }
  let updated = 0
  for (const [brandId, found] of byBrand) {
    const saved = await updateBrandDocument(brandId, (doc) => ({
      ...doc,
      calendar: (doc.calendar || []).map((p) => {
        // A post on two platforms shows the result of its main one
        const own = found.get(`${p.id}|${normalizePublishPlatformKey(p.platform)}`) || found.get(`${p.id}|instagram`) || found.get(`${p.id}|facebook`)
        return own ? { ...p, performanceMetrics: { ...own.metrics, snapshots: p.performanceMetrics?.snapshots || [] } } : p
      }),
    }))
    if (saved) updated += found.size
  }
  return NextResponse.json({ ok: true, updated })
})
