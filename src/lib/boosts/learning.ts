import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData, MetricSnapshot } from '@/stores/brand'
import { addAgentItems } from '@/lib/agents/state'
import { postsWithSalesSignals, readSalesActivity } from '@/lib/sales/results'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { fetchPostMetrics } from '@/lib/server/metrics'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { inboxAccount } from '@/lib/inbox/graph'
import { boostPlatforms, boostSuggestions, dayMs, type BoostPlatform } from './rules'

type Published = { brand_id: string; post_id: string; platform: BoostPlatform; external_id: string; finished_at: string }

export async function captureBoostMetrics(admin: SupabaseClient, now: Date) {
  // Run on the hourly timer while the first-day result is still observable.
  const result = await admin.from('publish_ledger').select('brand_id,post_id,platform,external_id,finished_at')
    .eq('status', 'published').in('platform', [...boostPlatforms]).not('external_id', 'is', null)
    .gt('finished_at', new Date(now.getTime() - dayMs).toISOString())
    .lte('finished_at', new Date(now.getTime() - 22 * 3_600_000).toISOString()).order('finished_at').limit(80)
  if (result.error) return
  const deadline = Date.now() + 140_000
  for (const row of (result.data || []) as Published[]) {
    if (Date.now() >= deadline - 12_000) break
    try {
      if (!/^\d+(?:_\d+)?$/.test(row.external_id)) continue
      const stored = await admin.from('brand_documents').select('data').eq('brand_id', row.brand_id).maybeSingle()
      const brand = stored.data?.data as BrandData | undefined
      const post = brand?.calendar?.find(item => item.id === row.post_id)
      const published = Date.parse(post?.publishResults?.[row.platform]?.at || row.finished_at)
      if (!post || normalizePublishPlatformKey(post.platform) !== row.platform || post.performanceMetrics?.snapshots?.some(entry => entry.type === '24h') ||
        now.getTime() - published > dayMs || !brand) continue
      const account = await inboxAccount(admin, row.brand_id, row.platform)
      if (!account) continue
      const metrics = await fetchPostMetrics(row.platform, row.external_id, account.token, now.toISOString())
      if (!metrics?.availableMetrics?.includes('likes')) continue
      const capturedAt = new Date().toISOString()
      if (Date.parse(capturedAt) > published + dayMs) continue
      const snapshot: MetricSnapshot = { type: '24h', capturedAt, likes: metrics.likes,
        comments: metrics.comments, shares: metrics.shares, saves: metrics.saves, views: metrics.views, engagementRate: metrics.engagementRate }
      await updateBrandDocument(row.brand_id, doc => doc.calendar?.some(item => item.id === row.post_id)
        ? { ...doc, calendar: doc.calendar.map(item => item.id !== row.post_id || item.performanceMetrics?.snapshots?.some(entry => entry.type === '24h')
          ? item : { ...item, performanceMetrics: { ...metrics, ...item.performanceMetrics, snapshots: [...(item.performanceMetrics?.snapshots || []), snapshot] } }) }
        : null)
    } catch { /* Another hourly tick can capture any still-eligible post. */ }
  }
}

export async function runBoostLearning(brand: BrandData, now: Date, admin: SupabaseClient) {
  const posts = postsWithSalesSignals(await readSalesActivity(admin, brand.id, now))
  return { summary: 'Reviewed first-day engagement for boost suggestions.',
    change: (live: BrandData) => addAgentItems(live, boostSuggestions({ ...brand, ...live }, now, posts)) }
}
