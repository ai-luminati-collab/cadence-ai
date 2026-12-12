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

/** APIFY_TOKEN is the account with credit (set 9 Dec 2026); APIFY_API_TOKEN is an older one kept for older code. */
export function apifyToken(): string | undefined {
  return (process.env.APIFY_TOKEN || process.env.APIFY_API_TOKEN)?.trim() || undefined
}
export const APIFY_POST_ACTORS: Record<CompetitorPlatform, string> = {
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
// Rows are untrusted JSON from outside actors; every field read is checked by count(), first(), web() or postLink().
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>
const web = (value: unknown) => typeof value === 'string' && /^https:\/\/[^\s]+$/.test(value) ? value : undefined

function fromLinkedIn(row: Row): CompetitorPost | null {
  const link = postLink(String(row.linkedinUrl || ''))
  const date = isoDate(row.postedAt?.date ?? row.postedAt?.timestamp)
  const reactions = Array.isArray(row.engagement?.reactions)
    ? row.engagement.reactions.reduce((sum: number, item: Row) => sum + (count(item?.count) || 0), 0) : undefined
  const likes = count(row.engagement?.likes) ?? count(reactions)
  const format = formatName(row.document ? 'document' : row.postVideo ? 'video' : row.postImages?.length ? 'image' : 'text')
  if (!link || link.platform !== 'linkedin' || !date || !format) return null
  const picture = row.postImages?.[0]?.url || row.document?.coverPages?.[0]?.imageUrls?.[0]
  return { link: link.url, date, format, firstLine: first(row.content), likes, comments: count(row.engagement?.comments), picture: web(picture) }
}

function fromInstagram(row: Row): CompetitorPost | null {
  const link = postLink(String(row.url || ''))
  const date = isoDate(row.timestamp)
  const format = formatName(row.productType === 'clips' ? 'reel' : String(row.type || ''))
  if (!link || link.platform !== 'instagram' || !date || !format) return null
  // Instagram reports -1 when a likes count is hidden: that is "unknown", not zero.
  return { link: link.url, date, format, firstLine: first(row.caption), likes: count(row.likesCount), comments: count(row.commentsCount), views: count(row.videoPlayCount), picture: web(row.displayUrl) }
}

function fromFacebook(row: Row): CompetitorPost | null {
  const link = postLink(String(row.url || ''))
  const date = isoDate(row.time ?? (typeof row.timestamp === 'number' ? row.timestamp * 1000 : undefined))
  const kind = /\/reel\//.test(String(row.url)) ? 'reel' : row.isVideo || row.media?.[0]?.__typename === 'Video' ? 'video'
    : row.media?.length ? 'photo' : 'text'
  const format = formatName(kind)
  if (!link || link.platform !== 'facebook' || !date || !format) return null
  const picture = row.media?.[0]?.thumbnail || row.media?.[0]?.photo_image?.uri
  return { link: link.url, date, format, firstLine: first(row.text), likes: count(row.likes), comments: count(row.comments), views: count(row.viewsCount), picture: web(picture) }
}

const READERS: Record<CompetitorPlatform, (row: Row) => CompetitorPost | null> = {
  linkedin: fromLinkedIn, instagram: fromInstagram, facebook: fromFacebook,
}

export function parseApifyPostRows(platform: CompetitorPlatform, rows: unknown): CompetitorPost[] {
  if (!Array.isArray(rows)) return []
  const seen = new Set<string>()
  return rows.slice(0, POSTS).flatMap((row: Row) => {
    if (!row || typeof row !== 'object' || row.error) return []
    const post = READERS[platform](row)
    if (!post || seen.has(post.link)) return []
    seen.add(post.link)
    return [post]
  })
}

export async function readApifyPosts(
  token: string | undefined, platform: CompetitorPlatform, profile: string, transport: typeof fetch = fetch,
): Promise<{ posts: CompetitorPost[]; reason?: string } | null> {
  const input = apifyInput(platform, profile)
  if (!token || !input) return null
  const url = 'https://api.apify.com/v2/actors/' + APIFY_POST_ACTORS[platform] +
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
      const posts = parseApifyPostRows(platform, rows)
      // The actor's own reason when it found nothing (private account, no posts, wrong name), shown to the owner.
      const problem = rows.find((row: Row) => row && typeof row === 'object' && row.error) as Row | undefined
      const reason = !posts.length && problem ? first(problem.errorDescription || problem.error) : undefined
      // No token, no captions: only counts and field names, so a run that keeps nothing can be explained afterwards.
      console.info('[BLANC:apify-posts]', JSON.stringify({ platform, rows: rows.length, kept: posts.length, reason: reason || null,
        firstRowFields: rows[0] && typeof rows[0] === 'object' ? Object.keys(rows[0]).slice(0, 25) : [] }))
      return reason ? { posts, reason } : { posts }
    }
    console.info('[BLANC:google-search]', JSON.stringify({ attempt, status: response?.status ?? 'no answer', body: response ? (await response.text().catch(() => '')).slice(0, 300) : null }))
    if (attempt === 2) return null
    await new Promise(resolve => setTimeout(resolve, 3000))
  }
  return null
}

export type SearchResult = { title: string; url: string; description: string }
export type SearchPage = { query: string; results: SearchResult[] }

/**
 * Google results through Apify's Google Search actor: one results page (about 10 results) per query, no AI add-ons.
 * Input and output from the actor's page, read 9 Dec 2026. About $0.0018 per query. Null means "no data, move on".
 */
export async function searchGoogle(
  token: string | undefined, queries: string[], transport: typeof fetch = fetch,
): Promise<SearchPage[] | null> {
  const clean = [...new Set(queries.map(q => q.replace(/\s+/g, ' ').trim()).filter(Boolean))].slice(0, 30)
  if (!token || !clean.length) return null
  const url = 'https://api.apify.com/v2/actors/apify~google-search-scraper/run-sync-get-dataset-items?timeout=120&maxTotalChargeUsd=0.1&format=json'
  const input = {
    queries: clean.join('\n'), maxPagesPerQuery: 1, countryCode: 'us', languageCode: 'en', mobileResults: false,
    includeUnfilteredResults: false, saveHtml: false, saveHtmlToKeyValueStore: false, maxConcurrency: 10,
  }
  for (let attempt = 1; attempt <= 2; attempt++) {
    const response = await transport(url, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(input), signal: AbortSignal.timeout(130_000),
    }).catch(() => null)
    if (response && [401, 402, 403].includes(response.status)) {
      console.info('[BLANC:google-search]', JSON.stringify({ status: response.status, body: (await response.text().catch(() => '')).slice(0, 300) }))
      return null
    }
    if (response?.ok) {
      const rows = await response.json().catch(() => null)
      if (!Array.isArray(rows)) {
        console.info('[BLANC:google-search]', JSON.stringify({ status: response.status, why: 'answer was not a list' }))
        return null
      }
      return rows.flatMap((row: Row) => {
        const query = typeof row?.searchQuery?.term === 'string' ? row.searchQuery.term : ''
        if (!query || !Array.isArray(row.organicResults)) return []
        const results = row.organicResults.flatMap((item: Row) =>
          typeof item?.url === 'string' && /^https?:\/\//.test(item.url)
            ? [{ title: String(item.title || '').slice(0, 200), url: item.url, description: String(item.description || '').slice(0, 400) }]
            : [])
        return [{ query, results }]
      })
    }
    console.info('[BLANC:google-search]', JSON.stringify({ attempt, status: response?.status ?? 'no answer', body: response ? (await response.text().catch(() => '')).slice(0, 300) : null }))
    if (attempt === 2) return null
    await new Promise(resolve => setTimeout(resolve, 3000))
  }
  return null
}
