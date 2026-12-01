import {
  displayPlatformName,
  httpStatusForPublishResult,
  normalizePublishPlatformKey,
  PUBLISH_SERVER_TIMEOUTS_MS,
  unknownConfirmationMessage,
  type PublishResult,
} from './publish-contract'
import { escapeLinkedInCommentary } from './linkedin-text'
import { stripLongDashes } from './text-hygiene'

export interface PublishRequestPayload {
  brandId?: string
  platform?: string
  caption?: string
  imageUrl?: string
  postId?: string
}

export interface PublishServiceResponse {
  httpStatus: number
  body: PublishResult | { error: string }
}

export interface PublishServiceDeps {
  authenticate: () => Promise<{ userId: string } | { errorStatus: number; errorMessage: string }>
  readBrandCookie: <T = Record<string, unknown>>(
    provider: 'meta' | 'linkedin',
    brandId?: string | null
  ) => T | null
  fetchImpl?: typeof fetch
  linkedinApiVersion?: string
}

/** 4xx means the platform refused the post. 408 and 5xx leave it open whether it went live. */
function isDefiniteRejection(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408
}

/** Meta reports temporary faults inside 4xx bodies; those do not prove the post was refused. */
function isTransientMetaError(json: Record<string, unknown>): boolean {
  const err = json?.error as { is_transient?: unknown; code?: unknown } | undefined
  return Boolean(err && typeof err === 'object' && (err.is_transient === true || err.code === 1 || err.code === 2))
}

function makeResult(result: PublishResult): PublishServiceResponse {
  return {
    httpStatus: httpStatusForPublishResult(result.status),
    body: result,
  }
}

export async function executePublishRequest(
  rawBody: unknown,
  deps: PublishServiceDeps
): Promise<PublishServiceResponse> {
  const auth = await deps.authenticate()
  if ('errorStatus' in auth) {
    return {
      httpStatus: auth.errorStatus,
      body: { error: auth.errorMessage },
    }
  }

  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return {
      httpStatus: 400,
      body: { error: 'Invalid publish request payload.' },
    }
  }

  const body = rawBody as PublishRequestPayload
  const brandId = typeof body.brandId === 'string' ? body.brandId.trim() : ''
  const rawPlatform = typeof body.platform === 'string' ? body.platform.trim() : ''
  const platformKey = normalizePublishPlatformKey(rawPlatform)
  const platformName = displayPlatformName(rawPlatform)
  // Sent exactly as verified. Long dashes cannot reach here: they block verification.
  const text = typeof body.caption === 'string' ? body.caption.trim() : ''

  if (!rawPlatform || !text) {
    return {
      httpStatus: 400,
      body: { error: 'Missing platform or post copy.' },
    }
  }

  const fetchFn = deps.fetchImpl || fetch

  // 1. X (Twitter): Single global X_ACCESS_TOKEN breaks brand isolation -> disabled cleanly
  if (platformKey === 'x') {
    return makeResult({
      status: 'not_connected',
      platform: 'X',
      message: 'X publishing is not available yet.',
    })
  }

  // 2. Direct LinkedIn Publishing via official versioned Posts API (`POST /rest/posts`)
  if (platformKey === 'linkedin') {
    const parsed = deps.readBrandCookie<{ accessToken?: string; personUrn?: string }>('linkedin', brandId)
    const token = parsed?.accessToken ? String(parsed.accessToken) : ''
    const author = parsed?.personUrn ? String(parsed.personUrn) : ''
    const liVersion = (deps.linkedinApiVersion || process.env.LINKEDIN_API_VERSION || '202611').trim()

    if (!token || !author) {
      return makeResult({
        status: 'not_connected',
        platform: 'LinkedIn',
        message: 'LinkedIn is not connected for this brand. Connect it under Connectors & MCP first.',
      })
    }

    const postPayload: Record<string, unknown> = {
      author,
      commentary: escapeLinkedInCommentary(text),
      visibility: 'PUBLIC',
      distribution: {
        feedDistribution: 'MAIN_FEED',
        targetEntities: [],
        thirdPartyDistributionChannels: [],
      },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
    }

    let res: Response
    try {
      res = await fetchFn('https://api.linkedin.com/rest/posts', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Linkedin-Version': liVersion,
          'X-Restli-Protocol-Version': '2.0.0',
        },
        body: JSON.stringify(postPayload),
        signal: AbortSignal.timeout(PUBLISH_SERVER_TIMEOUTS_MS.publish),
      })
    } catch {
      return makeResult({
        status: 'unknown',
        platform: 'LinkedIn',
        message: unknownConfirmationMessage('LinkedIn'),
      })
    }

    if (!res.ok) {
      if (isDefiniteRejection(res.status)) {
        const errJson = await res.json().catch(() => ({}))
        const detail =
          errJson && typeof errJson === 'object' && 'message' in errJson && typeof errJson.message === 'string'
            ? stripLongDashes(errJson.message)
            : `LinkedIn rejected the post (HTTP ${res.status}).`
        return makeResult({
          status: 'failed',
          platform: 'LinkedIn',
          message: detail,
        })
      }
      return makeResult({
        status: 'unknown',
        platform: 'LinkedIn',
        message: unknownConfirmationMessage('LinkedIn'),
      })
    }

    const postUrn = res.headers?.get?.('x-restli-id') || null
    const postUrl = postUrn ? `https://www.linkedin.com/feed/update/${encodeURIComponent(postUrn)}` : null
    return makeResult({
      status: 'published',
      platform: 'LinkedIn',
      externalId: postUrn,
      url: postUrl,
      message: 'Published to LinkedIn.',
    })
  }

  // 3. Instagram Business Graph API (strictly per-brand Meta OAuth cookie)
  if (platformKey === 'instagram') {
    const parsed = deps.readBrandCookie<{ accessToken?: string; igUserId?: string; pageId?: string }>('meta', brandId)
    const metaToken = parsed?.accessToken ? String(parsed.accessToken) : ''
    const igUserId = parsed?.igUserId ? String(parsed.igUserId) : ''

    if (!metaToken || !igUserId) {
      return makeResult({
        status: 'not_connected',
        platform: 'Instagram',
        message: 'Instagram is not connected for this brand. Connect Meta under Connectors & MCP first.',
      })
    }

    if (!body.imageUrl || !body.imageUrl.startsWith('https://')) {
      return makeResult({
        status: 'needs_media',
        platform: 'Instagram',
        message: 'Instagram requires a public HTTPS image URL before publishing.',
      })
    }

    // Step 1: Create IG Media Container (any error here means nothing was published -> failed)
    let createRes: Response
    try {
      createRes = await fetchFn(`https://graph.facebook.com/v22.0/${igUserId}/media`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image_url: body.imageUrl,
          caption: text,
          access_token: metaToken,
        }),
        signal: AbortSignal.timeout(PUBLISH_SERVER_TIMEOUTS_MS.container),
      })
    } catch {
      return makeResult({
        status: 'failed',
        platform: 'Instagram',
        message: 'Could not prepare Instagram media container. Nothing was published.',
      })
    }

    const createJson = (await createRes.json().catch(() => ({}))) as Record<string, unknown>
    const creationId = typeof createJson?.id === 'string' && createJson.id.trim() ? createJson.id.trim() : ''
    if (!createRes.ok || !creationId) {
      const apiErr =
        createJson?.error && typeof createJson.error === 'object' && 'message' in createJson.error
          ? stripLongDashes(String((createJson.error as { message?: unknown }).message || ''))
          : ''
      return makeResult({
        status: 'failed',
        platform: 'Instagram',
        message: apiErr || `Instagram container creation failed (HTTP ${createRes.status}). Nothing was published.`,
      })
    }

    // Step 2: Final media_publish call (4xx -> failed, 5xx/network/timeout/missing id -> unknown)
    let pubRes: Response
    try {
      pubRes = await fetchFn(`https://graph.facebook.com/v22.0/${igUserId}/media_publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          creation_id: creationId,
          access_token: metaToken,
        }),
        signal: AbortSignal.timeout(PUBLISH_SERVER_TIMEOUTS_MS.publish),
      })
    } catch {
      return makeResult({
        status: 'unknown',
        platform: 'Instagram',
        message: unknownConfirmationMessage('Instagram'),
      })
    }

    const pubJson = (await pubRes.json().catch(() => ({}))) as Record<string, unknown>
    if (!pubRes.ok) {
      if (isDefiniteRejection(pubRes.status) && !isTransientMetaError(pubJson)) {
        const apiErr =
          pubJson?.error && typeof pubJson.error === 'object' && 'message' in pubJson.error
            ? stripLongDashes(String((pubJson.error as { message?: unknown }).message || ''))
            : ''
        return makeResult({
          status: 'failed',
          platform: 'Instagram',
          message: apiErr || `Instagram rejected the post (HTTP ${pubRes.status}).`,
        })
      }
      return makeResult({
        status: 'unknown',
        platform: 'Instagram',
        message: unknownConfirmationMessage('Instagram'),
      })
    }

    const mediaId = typeof pubJson?.id === 'string' && pubJson.id.trim() ? pubJson.id.trim() : ''
    if (!mediaId) {
      return makeResult({
        status: 'unknown',
        platform: 'Instagram',
        message: unknownConfirmationMessage('Instagram'),
      })
    }

    // Best-effort permalink lookup: MUST NEVER turn a published post into an error
    let permalink: string | null = null
    try {
      const linkRes = await fetchFn(
        `https://graph.facebook.com/v22.0/${encodeURIComponent(mediaId)}?fields=permalink&access_token=${encodeURIComponent(metaToken)}`,
        { signal: AbortSignal.timeout(PUBLISH_SERVER_TIMEOUTS_MS.permalink) }
      )
      if (linkRes.ok) {
        const linkJson = (await linkRes.json().catch(() => ({}))) as Record<string, unknown>
        if (typeof linkJson?.permalink === 'string' && /^https?:\/\//i.test(linkJson.permalink)) {
          permalink = linkJson.permalink
        }
      }
    } catch {
      // Ignore permalink lookup errors; the post is already live
    }

    return makeResult({
      status: 'published',
      platform: 'Instagram',
      externalId: mediaId,
      url: permalink,
      message: 'Published to Instagram.',
    })
  }

  // 4. Facebook Page Graph API (strictly per-brand Meta OAuth cookie; NO fallthrough!)
  if (platformKey === 'facebook') {
    const parsed = deps.readBrandCookie<{ accessToken?: string; igUserId?: string; pageId?: string }>('meta', brandId)
    const metaToken = parsed?.accessToken ? String(parsed.accessToken) : ''
    const pageId = parsed?.pageId ? String(parsed.pageId) : ''

    if (!metaToken || !pageId) {
      return makeResult({
        status: 'not_connected',
        platform: 'Facebook',
        message: 'Facebook Page is not connected for this brand. Connect Meta under Connectors & MCP first.',
      })
    }

    let fbRes: Response
    try {
      fbRes = await fetchFn(`https://graph.facebook.com/v22.0/${pageId}/feed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, access_token: metaToken }),
        signal: AbortSignal.timeout(PUBLISH_SERVER_TIMEOUTS_MS.publish),
      })
    } catch {
      return makeResult({
        status: 'unknown',
        platform: 'Facebook',
        message: unknownConfirmationMessage('Facebook'),
      })
    }

    const fbJson = (await fbRes.json().catch(() => ({}))) as Record<string, unknown>
    if (!fbRes.ok) {
      if (isDefiniteRejection(fbRes.status) && !isTransientMetaError(fbJson)) {
        const apiErr =
          fbJson?.error && typeof fbJson.error === 'object' && 'message' in fbJson.error
            ? stripLongDashes(String((fbJson.error as { message?: unknown }).message || ''))
            : ''
        return makeResult({
          status: 'failed',
          platform: 'Facebook',
          message: apiErr || `Facebook rejected the post (HTTP ${fbRes.status}).`,
        })
      }
      return makeResult({
        status: 'unknown',
        platform: 'Facebook',
        message: unknownConfirmationMessage('Facebook'),
      })
    }

    const fbPostId = typeof fbJson?.id === 'string' && fbJson.id.trim() ? fbJson.id.trim() : ''
    if (!fbPostId) {
      return makeResult({
        status: 'unknown',
        platform: 'Facebook',
        message: unknownConfirmationMessage('Facebook'),
      })
    }

    return makeResult({
      status: 'published',
      platform: 'Facebook',
      externalId: fbPostId,
      url: `https://www.facebook.com/${encodeURIComponent(fbPostId)}`,
      message: 'Published to Facebook.',
    })
  }

  return makeResult({
    status: 'not_connected',
    platform: platformName,
    message: `${platformName} publishing is not available yet.`,
  })
}
