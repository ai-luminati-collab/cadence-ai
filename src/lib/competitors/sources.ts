import { formatName, postLink, profileLink, type CompetitorPost } from './data'

export interface CompetitorAd {
  link: string
  startedAt: string
  active: boolean
}

export interface CompetitorAdSource {
  listActiveAds(approvedProfile: string): Promise<CompetitorAd[]>
}

export async function readInstagramBusiness(
  own: { igUserId: string; accessToken: string },
  approvedProfile: string,
  transport = fetch,
): Promise<{ posts: CompetitorPost[]; followers?: number; pause: boolean } | null> {
  const canonical = profileLink('instagram', approvedProfile)
  if (!canonical || !/^\d+$/.test(own.igUserId)) return null
  const handle = new URL(canonical).pathname.split('/')[1]
  const query = new URLSearchParams({
    fields: 'business_discovery.username(' + handle + '){followers_count,media.limit(20){permalink,timestamp,media_type,media_product_type,like_count,comments_count,caption}}',
  })
  const response = await transport('https://graph.facebook.com/v22.0/' + own.igUserId + '?' + query, {
    headers: { Authorization: 'Bearer ' + own.accessToken }, signal: AbortSignal.timeout(8000),
  }).catch(() => null)
  if (response?.status === 429) return { posts: [], pause: true }
  if (!response?.ok) return null
  const usage = response.headers.get('x-app-usage')
  let pause = false
  if (usage) {
    try { pause = (Object.values(JSON.parse(usage)) as unknown[]).some(value => typeof value === 'number' && value >= 70) } catch {}
  }
  const data = (await response.json().catch(() => null))?.business_discovery
  if (!data) return null
  const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
  const posts = (Array.isArray(data.media?.data) ? data.media.data.slice(0, 20) : []).flatMap((item: Record<string, unknown>) => {
    if (typeof item?.permalink !== 'string' || typeof item.timestamp !== 'string') return []
    const link = postLink(item.permalink)
    const format = formatName(String(item.media_product_type === 'REELS' ? 'reel' : item.media_type))
    if (!link || link.platform !== 'instagram' || !format || !Number.isFinite(Date.parse(item.timestamp))) return []
    return [{
      link: link.url, date: new Date(item.timestamp).toISOString().slice(0, 10), format,
      firstLine: typeof item.caption === 'string' ? item.caption.split('\n')[0].slice(0, 300) : undefined,
      likes: count(item.like_count), comments: count(item.comments_count),
    }]
  })
  return { posts, followers: count(data.followers_count), pause }
}
