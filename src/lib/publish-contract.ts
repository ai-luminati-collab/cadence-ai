/**
 * Shared Publish Contract (Pure TypeScript, zero '@/' runtime imports).
 *
 * Single source of truth used by `/api/publish`, Stage 2 Production Modal,
 * Studio Post Workbench, Performance/Calendar views, and `node --test`.
 */

export type PublishResultStatus = 'published' | 'not_connected' | 'needs_media' | 'failed' | 'unknown' | 'processing' | 'queued'

export type PublishResult =
  | {
      status: 'published'
      platform: string
      externalId: string | null
      url: string | null
      message: string
    }
  | { status: 'processing' | 'queued'; platform: string; message: string }
  | {
      status: 'not_connected'
      platform: string
      message: string
    }
  | {
      status: 'needs_media'
      platform: string
      message: string
    }
  | {
      status: 'failed'
      platform: string
      message: string
    }
  | {
      status: 'unknown'
      platform: string
      message: string
    }

export interface CalendarPublishEntry {
  status: 'publishing' | 'published' | 'failed' | 'unknown'
  at: string
  externalId?: string | null
  url?: string | null
}

export const STALE_PUBLISHING_MS = 4 * 60 * 1000

const VALID_PUBLISH_STATUSES = new Set<PublishResultStatus>([
  'published',
  'not_connected',
  'needs_media',
  'failed',
  'unknown', 'processing', 'queued',
])

export function normalizePublishPlatformKey(platform?: string | null): string {
  const raw = (platform || '').trim().toLowerCase()
  if (!raw) return 'unknown'
  if (raw.includes('linkedin')) return 'linkedin'
  if (raw.includes('instagram') || raw === 'ig') return 'instagram'
  if (raw.includes('facebook') || raw === 'fb') return 'facebook'
  if (raw === 'x' || raw.includes('twitter')) return 'x'
  if (raw === 'gbp' || raw === 'google business profile' || raw === 'google business') return 'google_business_profile'
  if (raw.includes('youtube') || raw === 'yt') return 'youtube'
  return raw.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'unknown'
}

export function displayPlatformName(platform?: string | null): string {
  const key = normalizePublishPlatformKey(platform)
  if (key === 'linkedin') return 'LinkedIn'
  if (key === 'instagram') return 'Instagram'
  if (key === 'facebook') return 'Facebook'
  if (key === 'x') return 'X'
  if (key === 'youtube') return 'YouTube Shorts'
  if (key === 'tiktok') return 'TikTok'
  if (key === 'google_business_profile') return 'Google Business Profile'
  if (key === 'pinterest') return 'Pinterest'
  return (platform || 'Platform').trim() || 'Platform'
}

export function httpStatusForPublishResult(status: PublishResultStatus): number {
  switch (status) {
    case 'published':
      return 200
    case 'queued':
    case 'processing':
      return 202
    case 'not_connected':
      return 409
    case 'needs_media':
      return 422
    case 'failed':
      return 502
    case 'unknown':
      return 504
  }
}

export function unknownConfirmationMessage(platform?: string | null): string {
  const label = displayPlatformName(platform)
  return `We could not confirm this post. Check your ${label} account before trying again.`
}

/**
 * Parse a JSON response from `/api/publish` into a strict `PublishResult`.
 *
 * Anything malformed, empty, HTML, or using legacy `{ ok: true, mode: 'queued_*' }`
 * shapes ALWAYS returns `'unknown'` (never `'published'` and never `'failed'`).
 */
export function parsePublishResult(
  json: unknown,
  httpOk: boolean,
  fallbackPlatform?: string
): PublishResult {
  const fallbackName = displayPlatformName(fallbackPlatform)
  const unknownFallback = (plat = fallbackName): PublishResult => ({
    status: 'unknown',
    platform: plat,
    message: unknownConfirmationMessage(plat),
  })

  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    return unknownFallback()
  }

  const obj = json as Record<string, unknown>
  const rawStatus = obj.status
  if (typeof rawStatus !== 'string' || !VALID_PUBLISH_STATUSES.has(rawStatus as PublishResultStatus)) {
    return unknownFallback(typeof obj.platform === 'string' && obj.platform.trim() ? obj.platform.trim() : fallbackName)
  }

  const platform =
    typeof obj.platform === 'string' && obj.platform.trim() ? obj.platform.trim() : fallbackName
  const message =
    typeof obj.message === 'string' && obj.message.trim() ? obj.message.trim() : ''

  if (!message) {
    return unknownFallback(platform)
  }

  if (rawStatus === 'published') {
    if (!httpOk) {
      return unknownFallback(platform)
    }
    const externalId =
      obj.externalId === null || obj.externalId === undefined
        ? null
        : typeof obj.externalId === 'string'
          ? obj.externalId
          : null
    const url =
      obj.url === null || obj.url === undefined
        ? null
        : typeof obj.url === 'string' && /^https?:\/\//i.test(obj.url)
          ? obj.url
          : null
    return {
      status: 'published',
      platform,
      externalId,
      url,
      message,
    }
  }

  if (httpOk && (rawStatus === 'queued' || rawStatus === 'processing')) return { status: rawStatus, platform, message }
  if (rawStatus === 'not_connected') {
    return { status: 'not_connected', platform, message }
  }
  if (rawStatus === 'needs_media') {
    return { status: 'needs_media', platform, message }
  }
  if (rawStatus === 'failed') {
    return { status: 'failed', platform, message }
  }
  return { status: 'unknown', platform, message }
}

/** 'tracking' is a live post whose performance is being scraped, so it counts as published. */
function isPublishedStatus(status?: string): boolean {
  return status === 'published' || status === 'tracking'
}

/** A publish may start only when nothing is live, possibly live, or already on its way. */
export function canStartPublish(entry: CalendarPublishEntry | null): boolean {
  return entry === null || entry.status === 'failed'
}

/**
 * Put one platform back exactly as it was before a publish attempt that never left the browser.
 */
export function restorePublishEntry(
  post: { publishResults?: Record<string, CalendarPublishEntry> },
  platform: string,
  previous: CalendarPublishEntry | null | undefined
): { publishResults: Record<string, CalendarPublishEntry> } {
  const publishResults = { ...(post.publishResults || {}) }
  const key = normalizePublishPlatformKey(platform)
  if (previous) publishResults[key] = previous
  else delete publishResults[key]
  return { publishResults }
}

/**
 * Whether the 'publishing' marker of this exact attempt is safely saved, so a reload or another
 * tab cannot miss it. When nobody is signed in there is no cloud copy, and the server then answers
 * 401 before contacting any platform.
 */
export function isPublishAttemptSaved(params: {
  syncEnabled: boolean
  syncState: string
  savedPost?: { publishResults?: Record<string, CalendarPublishEntry> } | null
  platform: string
  startedAt: string
}): boolean {
  if (!params.syncEnabled) return params.syncState === 'offline'
  const saved = params.savedPost?.publishResults?.[normalizePublishPlatformKey(params.platform)]
  return saved?.status === 'publishing' && saved.at === params.startedAt
}

/**
 * Resolve effective publish state for a specific platform on a post.
 * - Normalizes platform key.
 * - Treats `'publishing'` older than 2 minutes as `'unknown'`.
 * - Treats legacy `publishStatus === 'published'` with no `publishResults` map
 *   as already published on `post.platform`.
 */
export function getEffectivePublishEntry(
  post: {
    platform?: string
    publishStatus?: 'draft' | 'published' | 'tracking'
    publishedAt?: string
    publishedUrl?: string
    publishResults?: Record<string, CalendarPublishEntry>
  },
  platform: string,
  nowMs: number = Date.now()
): CalendarPublishEntry | null {
  const key = normalizePublishPlatformKey(platform)
  const map = post.publishResults
  const entry = map?.[key]
  if (entry) {
    if (entry.status === 'publishing') {
      const startedMs = Date.parse(entry.at)
      if (!Number.isFinite(startedMs) || nowMs - startedMs > STALE_PUBLISHING_MS) {
        return { ...entry, status: 'unknown' }
      }
    }
    return entry
  }

  const hasAnyMapEntries = Boolean(map && Object.keys(map).length > 0)
  if (!hasAnyMapEntries && isPublishedStatus(post.publishStatus)) {
    const postKey = normalizePublishPlatformKey(post.platform)
    if (postKey === key) {
      return {
        status: 'published',
        at: post.publishedAt || '',
        externalId: null,
        url: post.publishedUrl || null,
      }
    }
  }

  return null
}

/**
 * Build merged top-level publish fields (`publishStatus`, `publishedAt`, `publishedUrl`)
 * alongside updated `publishResults` so Performance & Growth keep reading accurate data.
 */
export function mergeCalendarPublishResult(
  post: {
    platform?: string
    publishStatus?: 'draft' | 'published' | 'tracking'
    publishedAt?: string
    publishedUrl?: string
    publishResults?: Record<string, CalendarPublishEntry>
  },
  platform: string,
  entry: CalendarPublishEntry
): {
  publishResults: Record<string, CalendarPublishEntry>
  publishStatus?: 'draft' | 'published' | 'tracking'
  publishedAt?: string
  publishedUrl?: string
} {
  const key = normalizePublishPlatformKey(platform)
  const baseResults: Record<string, CalendarPublishEntry> = { ...(post.publishResults || {}) }

  // Preserve legacy single-platform published state before mutating another platform
  if (
    Object.keys(baseResults).length === 0 &&
    isPublishedStatus(post.publishStatus) &&
    post.platform &&
    normalizePublishPlatformKey(post.platform) !== key
  ) {
    baseResults[normalizePublishPlatformKey(post.platform)] = {
      status: 'published',
      at: post.publishedAt || new Date().toISOString(),
      externalId: null,
      url: post.publishedUrl || null,
    }
  }

  baseResults[key] = entry

  const publishedEntries = Object.values(baseResults).filter((e) => e.status === 'published')
  if (publishedEntries.length > 0) {
    const latestPublished =
      entry.status === 'published' ? entry : publishedEntries[publishedEntries.length - 1]
    return {
      publishResults: baseResults,
      // Keep 'tracking' so performance scraping of an already published post carries on
      publishStatus: post.publishStatus === 'tracking' ? 'tracking' : 'published',
      publishedAt: latestPublished.at || post.publishedAt || new Date().toISOString(),
      publishedUrl: latestPublished.url || post.publishedUrl || undefined,
    }
  }

  return {
    publishResults: baseResults,
    publishStatus: post.publishStatus,
    publishedAt: post.publishedAt,
    publishedUrl: post.publishedUrl,
  }
}

/** Calendar date in the viewer's own time zone (YYYY-MM-DD). */
export function localIsoDate(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function isFuturePostDate(dateStr?: string | null, todayIso?: string): boolean {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) return false
  return dateStr.trim() > (todayIso || localIsoDate())
}

/** The browser waits longer than the server can ever take, so a retry never overlaps a running publish. */
export const PUBLISH_CLIENT_TIMEOUT_MS = 110_000
export const PUBLISH_SAVE_TIMEOUT_MS = 15_000
/** `prepare` covers everything before the one call that publishes, so it can never cause a double post. */
export const PUBLISH_SERVER_TIMEOUTS_MS = { step: 15_000, prepare: 60_000, publish: 15_000, permalink: 3_000 } as const

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function formatPostDateShort(dateStr?: string | null): string {
  if (!dateStr) return ''
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim())
  if (!match) return dateStr
  const monthIdx = Number(match[2]) - 1
  const day = Number(match[3])
  const monthLabel = SHORT_MONTHS[monthIdx]
  if (!monthLabel || !Number.isFinite(day)) return dateStr
  return `${day} ${monthLabel}`
}
