import { formatName, postLink, profileLink, type CompetitorPlatform, type CompetitorPost } from './data'

/**
 * Reads a competitor's recent public posts through Apify. Instagram uses Meta's official feed first (sources.ts);
 * LinkedIn and Facebook only have this route. Actor inputs and outputs: the actors' Apify pages, read 9 Dec 2026,
 * and a real test run the same day (briefs: BLA-107).
 *
 * Rules: one pull at a time (the free Apify plan allows 5 runs at once), one retry, then move on. A missing token,
 * an empty answer, an error record or a bad status all mean "no data" and never stop onboarding. The token goes in a
 * header, never in the URL, and is only ever sent to api.apify.com.
 */
const POSTS = 20
const ACTORS: Record<CompetitorPlatform, string> = {
  linkedin: 'harvestapi~linkedin-company-posts',
  instagram: 'apify~instagram-post-scraper',
  facebook: 'apify~facebook-posts-scraper',
}

export function apifyInput(platform: CompetitorPlatform, profile: string): Record<string, unknown> | null {
  const canonical = profileLink(platform, profile)
  if (!canonical) return null
  if (platform === 'linkedin') return { targetUrls: [canonical], maxPosts: POSTS, scrapeReactions: false, scrapeComments: false }
  if (platform === 'instagram') {
    return { username: [new URL(canonical).pathname.split('/')[1]], resultsLimit: POSTS, includeMusicData: false, dataDetailLevel: 'basicData' }
  }
  return { startUrls: [{ url: canonical }], resultsLimit: POSTS, captionText: false }
}

const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
const first = (text: unknown) => typeof text === 'string' && text.trim() ? text.trim().split('\n')[0].slice(0, 300) : undefined
const isoDate = (value: unknown) => {
  const time = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : null
}
type Row = Record<string, any>

function fromLinkedIn(row: Row): CompetitorPost | null {
  const link = postLink(String(row.linkedinUrl || ''))
  const date = isoDate(row.postedAt?.date ?? row.postedAt?.timestamp)
  const reactions = Array.isArray(row.engagement?.reactions)
    ? row.engagement.reactions.reduce((sum: number, item: Row) => sum + (count(item?.count) || 0), 0) : undefined
  const likes = count(row.engagement?.likes) ?? count(reactions)
  const format = formatName(row.document ? 'document' : row.postVideo ? 'video' : row.postImages?.length ? 'image' : 'text')
  if (!link || link.platform !== 'linkedin' || !date || !format) return null
  return { link: link.url, date, format, firstLine: first(row.content), likes, comments: count(row.engagement?.comments) }
}

function fromInstagram(row: Row): CompetitorPost | null {
  const link = postLink(String(row.url || ''))
  const date = isoDate(row.timestamp)
  const format = formatName(row.productType === 'clips' ? 'reel' : String(row.type || ''))
  if (!link || link.platform !== 'instagram' || !date || !format) return null
  // Instagram reports -1 when a likes count is hidden: that is "unknown", not zero.
  return { link: link.url, date, format, firstLine: first(row.caption), likes: count(row.likesCount), comments: count(row.commentsCount), views: count(row.videoPlayCount) }
}

function fromFacebook(row: Row): CompetitorPost | null {
  const link = postLink(String(row.url || ''))
  const date = isoDate(row.time ?? (typeof row.timestamp === 'number' ? row.timestamp * 1000 : undefined))
  const kind = /\/reel\//.test(String(row.url)) ? 'reel' : row.isVideo || row.media?.[0]?.__typename === 'Video' ? 'video'
    : row.media?.length ? 'photo' : 'text'
  const format = formatName(kind)
  if (!link || link.platform !== 'facebook' || !date || !format) return null
  return { link: link.url, date, format, firstLine: first(row.text), likes: count(row.likes), comments: count(row.comments), views: count(row.viewsCount) }
}

const READERS: Record<CompetitorPlatform, (row: Row) => CompetitorPost | null> = {
  linkedin: fromLinkedIn, instagram: fromInstagram, facebook: fromFacebook,
}

export async function readApifyPosts(
  token: string | undefined, platform: CompetitorPlatform, profile: string, transport: typeof fetch = fetch,
): Promise<{ posts: CompetitorPost[] } | null> {
  const input = apifyInput(platform, profile)
  if (!token || !input) return null
  const url = 'https://api.apify.com/v2/actors/' + ACTORS[platform] +
    '/run-sync-get-dataset-items?timeout=100&maxItems=' + POSTS + '&maxTotalChargeUsd=0.15&format=json'
  for (let attempt = 1; attempt <= 2; attempt++) {
    const response = await transport(url, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(input), signal: AbortSignal.timeout(110_000),
    }).catch(() => null)
    // A bad token or no credit cannot be fixed by trying again; anything else gets one more try.
    if (response && (response.status === 401 || response.status === 402 || response.status === 403)) return null
    if (response?.ok) {
      const rows = await response.json().catch(() => null)
      if (!Array.isArray(rows)) return null
      const seen = new Set<string>()
      const posts = rows.slice(0, POSTS).flatMap((row: Row) => {
        if (!row || typeof row !== 'object' || row.error) return []
        const post = READERS[platform](row)
        if (!post || seen.has(post.link)) return []
        seen.add(post.link)
        return [post]
      })
      return { posts }
    }
    if (attempt === 2) return null
    await new Promise(resolve => setTimeout(resolve, 3000))
  }
  return null
}
