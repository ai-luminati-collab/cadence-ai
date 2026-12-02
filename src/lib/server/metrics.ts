import type { PostPerformanceMetrics } from '@/stores/brand'

const GRAPH = 'https://graph.facebook.com/v27.0'
type Json = Record<string, unknown>
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const total = (v: unknown) => num(((v as Json)?.summary as Json)?.total_count)

async function graph(path: string, token: string, fetchFn: typeof fetch): Promise<Json | null> {
  try {
    const res = await fetchFn(`${GRAPH}/${path}`, {
      headers: { Authorization: 'Bearer ' + token }, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10_000),
    })
    return res.ok ? ((await res.json()) as Json) : null
  } catch {
    return null
  }
}

/** Real numbers for one published post, or null when the platform does not give them. Never estimated. */
export async function fetchPostMetrics(
  platform: string, externalId: string, token: string, nowIso: string, fetchFn: typeof fetch = fetch
): Promise<PostPerformanceMetrics | null> {
  const id = encodeURIComponent(externalId)
  let m: Omit<PostPerformanceMetrics, 'engagementRate' | 'lastUpdatedAt'>
  if (platform === 'instagram') {
    const [base, insights] = await Promise.all([
      graph(`${id}?fields=like_count,comments_count`, token, fetchFn),
      graph(`${id}/insights?metric=reach,saved,shares,views`, token, fetchFn),
    ])
    if (!base) return null
    const value = (name: string) => {
      const row = ((insights?.data as Json[]) || []).find((d) => d.name === name)
      return ((row?.values as Json[]) || [])[0]?.value
    }
    m = { likes: num(base.like_count), comments: num(base.comments_count), shares: num(value('shares')), saves: num(value('saved')), views: num(value('views')), reach: typeof value('reach') === 'number' ? num(value('reach')) : undefined, snapshots: [],
      availableMetrics: ([
        ['likes', base.like_count], ['comments', base.comments_count],
        ['shares', value('shares')], ['saves', value('saved')], ['views', value('views')],
      ] as const).filter(([, count]) => typeof count === 'number').map(([name]) => name) }
  } else if (platform === 'facebook') {
    const [base, insights] = await Promise.all([
      graph(`${id}?fields=likes.summary(true).limit(0),comments.summary(true).limit(0),shares`, token, fetchFn),
      graph(`${id}/insights?metric=post_total_media_view_unique&period=lifetime`, token, fetchFn),
    ])
    if (!base) return null
    const views = ((insights?.data as Json[]) || []).find(row => row.name === 'post_total_media_view_unique')
    const viewers = (views?.values as Json[] | undefined)?.[0]?.value
    m = { uniqueViewers: typeof viewers === 'number' ? num(viewers) : undefined, likes: total(base.likes), comments: total(base.comments), shares: num((base.shares as Json)?.count), saves: 0, views: 0, snapshots: [],
      availableMetrics: ([
        ['likes', (base.likes as Json)?.summary], ['comments', (base.comments as Json)?.summary],
        ['shares', base.shares],
      ] as const).filter(([, field]) => field != null).map(([name]) => name) }
  } else {
    return null // LinkedIn does not share results of personal posts
  }
  const interactions = m.likes + m.comments + m.shares + m.saves
  return { ...m, engagementRate: m.reach ? Math.round((interactions / m.reach) * 10_000) / 100 : 0, lastUpdatedAt: nowIso }
}
