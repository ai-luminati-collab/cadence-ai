/**
 * Publish one post to one platform. No auth, storage or UI here.
 *
 * Every platform is split in two: preparing (uploading images, creating containers), where any
 * problem is a definite 'failed' because nothing is live yet, and ONE final call that publishes,
 * where anything uncertain is 'unknown'.
 */

import { escapeLinkedInCommentary } from './linkedin-text'
import {
  displayPlatformName,
  normalizePublishPlatformKey,
  PUBLISH_SERVER_TIMEOUTS_MS as T,
  unknownConfirmationMessage,
  type PublishResult,
} from './publish-contract'
import { stripLongDashes } from './text-hygiene'

export interface PlatformCredentials {
  accessToken: string
  personUrn?: string | null
  igUserId?: string | null
  pageId?: string | null
}

export interface PlatformVideo { url: string; coverUrl: string }

export interface PlatformPublishInput {
  link?: string
  platform: string
  text: string
  imageUrls: string[]
  video?: PlatformVideo
  credentials: PlatformCredentials | null
  fetchImpl?: typeof fetch
  linkedinApiVersion?: string
  /** Hosts BLANC itself may download images from. */
  aiMade?: boolean
  allowedMediaHosts?: string[]
  wait?: (ms: number) => Promise<void>
}

export const MAX_IMAGES: Record<string, number> = { linkedin: 20, instagram: 10, facebook: 10 }
const GRAPH = 'https://graph.facebook.com/v22.0'
const MAX_IMAGE_BYTES = 8 * 1024 * 1024

type Json = Record<string, unknown>

class PrepareError extends Error {}

/** 4xx means the platform refused the post. 408 and 5xx leave it open whether it went live. */
const isDefiniteRejection = (status: number) => status >= 400 && status < 500 && status !== 408

/** Meta reports temporary faults inside 4xx bodies; those do not prove the post was refused. */
function isTransientMetaError(json: Json): boolean {
  const err = json?.error as { is_transient?: unknown; code?: unknown } | undefined
  return Boolean(err && typeof err === 'object' && (err.is_transient === true || err.code === 1 || err.code === 2))
}

function apiMessage(json: Json): string {
  const err = json?.error as { message?: unknown } | undefined
  const text = typeof err?.message === 'string' ? err.message : typeof json?.message === 'string' ? json.message : ''
  return stripLongDashes(text)
}

const id = (json: Json, key = 'id') => (typeof json?.[key] === 'string' && (json[key] as string).trim() ? (json[key] as string).trim() : '')

export async function publishToPlatform(input: PlatformPublishInput): Promise<PublishResult> {
  const key = normalizePublishPlatformKey(input.platform)
  const name = displayPlatformName(input.platform)
  const fetchFn = input.fetchImpl || fetch
  const wait = input.wait || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const creds = input.credentials
  const images = input.imageUrls

  const failed = (message: string): PublishResult => ({ status: 'failed', platform: name, message })
  const unknown = (): PublishResult => ({ status: 'unknown', platform: name, message: unknownConfirmationMessage(name) })
  const notConnected = (message: string): PublishResult => ({ status: 'not_connected', platform: name, message })
  const published = (externalId: string | null, url: string | null): PublishResult => ({
    status: 'published', platform: name, externalId, url, message: `Published to ${name}.`,
  })

  if (key !== 'linkedin' && key !== 'instagram' && key !== 'facebook') {
    return notConnected(`${name} publishing is not available yet.`)
  }
  if (key === 'linkedin' && !(creds?.accessToken && creds.personUrn)) {
    return notConnected('LinkedIn is not connected for this brand. Connect it under Connectors & MCP first.')
  }
  if (key === 'instagram' && !(creds?.accessToken && creds.igUserId)) {
    return notConnected('Instagram is not connected for this brand. Connect Meta, and choose the account, under Connectors & MCP first.')
  }
  if (key === 'facebook' && !(creds?.accessToken && creds.pageId)) {
    return notConnected('Facebook Page is not connected for this brand. Connect Meta, and choose the Page, under Connectors & MCP first.')
  }
  if (images.some((u) => !/^https:\/\//i.test(u))) {
    return { status: 'needs_media', platform: name, message: 'The image is not uploaded yet. Reopen the post and publish again.' }
  }
  const reel = input.video
  if (reel && (images.length || ![reel.url, reel.coverUrl].every(url => /^https:\/\//i.test(url)))) {
    return { status: 'needs_media', platform: name, message: 'Use the checked reel and its cover from Studio.' }
  }
  if (key === 'instagram' && images.length === 0 && !reel) {
    return { status: 'needs_media', platform: name, message: 'Instagram needs at least one image. Add a visual to this post first.' }
  }
  if (images.length > MAX_IMAGES[key]) {
    return { status: 'needs_media', platform: name, message: `${name} allows up to ${MAX_IMAGES[key]} images. This post has ${images.length}.` }
  }

  const token = creds!.accessToken
  const deadline = Date.now() + T.prepare
  const left = (max: number) => AbortSignal.timeout(Math.max(1, Math.min(max, deadline - Date.now())))

  /** One preparing request. Anything wrong stops before the final call, so nothing is live. */
  const prepare = async (url: string, init: RequestInit = {}): Promise<Json> => {
    if (Date.now() >= deadline) throw new PrepareError('Preparing the post took too long.')
    let res: Response
    try {
      res = await fetchFn(url, { ...init, signal: left(T.step) })
    } catch {
      throw new PrepareError(`Could not reach ${name}.`)
    }
    const json = (await res.json().catch(() => ({}))) as Json
    if (!res.ok) throw new PrepareError(apiMessage(json) || `${name} answered HTTP ${res.status}.`)
    return json
  }
  const post = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  })

  /** The one call that publishes. */
  const finalCall = async (
    url: string,
    init: RequestInit,
    readId: (res: Response, json: Json) => { done: boolean; externalId: string | null }
  ): Promise<{ result: PublishResult } | { externalId: string | null }> => {
    let res: Response
    try {
      res = await fetchFn(url, { ...init, signal: AbortSignal.timeout(T.publish) })
    } catch {
      return { result: unknown() }
    }
    const json = (await res.json().catch(() => ({}))) as Json
    if (!res.ok) {
      return isDefiniteRejection(res.status) && !isTransientMetaError(json)
        ? { result: failed(apiMessage(json) || `${name} rejected the post (HTTP ${res.status}).`) }
        : { result: unknown() }
    }
    const { done, externalId } = readId(res, json)
    return done ? { externalId } : { result: unknown() }
  }

  try {
    if (key === 'linkedin') {
      const author = creds!.personUrn!
      const headers = {
        Authorization: `Bearer ${token}`,
        'Linkedin-Version': (input.linkedinApiVersion || process.env.LINKEDIN_API_VERSION || '202611').trim(),
        'X-Restli-Protocol-Version': '2.0.0',
      }
      const uploaded: string[] = []
      if (reel) {
        const bytes = await downloadMedia(reel.url, fetchFn, left(T.step), input.allowedMediaHosts, 'video/mp4', 24_000_000)
        const cover = await downloadMedia(reel.coverUrl, fetchFn, left(T.step), input.allowedMediaHosts)
        const upload = await prepare('https://api.linkedin.com/rest/videos?action=initializeUpload',
          post({ initializeUploadRequest: { owner: author, fileSizeBytes: bytes.byteLength, uploadCaptions: false, uploadThumbnail: true } }, headers))
        const session = upload.value as { uploadToken?: string; video?: string; thumbnailUploadUrl?: string;
          uploadInstructions?: Array<{ firstByte: number; lastByte: number; uploadUrl: string }> } | undefined
        if (!session?.video?.startsWith('urn:li:video:') || typeof session.uploadToken !== 'string' ||
            !session.uploadInstructions?.length || !session.thumbnailUploadUrl) throw new PrepareError('LinkedIn did not accept the video.')
        const put = async (url: string, body: ArrayBuffer, contentType: string) => {
          let safe = false
          try {
            const uri = new URL(url)
            safe = uri.protocol === 'https:' && !uri.username && !uri.password && !uri.port &&
              /(?:^|\.)(?:linkedin\.com|licdn\.com)$/i.test(uri.hostname)
          } catch {}
          if (!safe) throw new PrepareError('LinkedIn provided an invalid upload link.')
          const res = await fetchFn(url, { method: 'PUT', redirect: 'error',
            headers: { Authorization: headers.Authorization, 'Content-Type': contentType }, body, signal: left(T.step) }).catch(() => null)
          if (!res?.ok) throw new PrepareError('LinkedIn could not upload the reel.')
          return res
        }
        let offset = 0
        const uploadedPartIds: string[] = []
        for (const part of session.uploadInstructions) {
          if (part.firstByte !== offset || !Number.isSafeInteger(part.lastByte) || part.lastByte < offset || part.lastByte >= bytes.byteLength)
            throw new PrepareError('LinkedIn provided invalid upload ranges.')
          const response = await put(part.uploadUrl, bytes.slice(offset, part.lastByte + 1), 'application/octet-stream')
          const etag = response.headers.get('etag')
          if (!etag) throw new PrepareError('LinkedIn did not confirm the uploaded video part.')
          uploadedPartIds.push(etag.replace(/^"|"$/g, ''))
          offset = part.lastByte + 1
        }
        if (offset !== bytes.byteLength) throw new PrepareError('LinkedIn did not request the full video.')
        await put(session.thumbnailUploadUrl, cover, 'image/jpeg')
        await prepare('https://api.linkedin.com/rest/videos?action=finalizeUpload',
          post({ finalizeUploadRequest: { video: session.video, uploadToken: session.uploadToken, uploadedPartIds } }, headers))
        for (let poll = 0; ; poll++) {
          const state = await prepare('https://api.linkedin.com/rest/videos/' + encodeURIComponent(session.video), { headers })
          if (state.status === 'AVAILABLE') break
          if (poll >= 12 || !['PROCESSING', 'WAITING_UPLOAD'].includes(String(state.status))) throw new PrepareError('LinkedIn could not process the video.')
          await wait(1500)
        }
        uploaded.push(session.video)
      }
      for (const url of images) {
        const init = await prepare(
          'https://api.linkedin.com/rest/images?action=initializeUpload',
          post({ initializeUploadRequest: { owner: author } }, headers)
        )
        const value = (init.value || {}) as { uploadUrl?: string; image?: string }
        if (!value.uploadUrl || !value.image) throw new PrepareError('LinkedIn did not accept the image.')
        const bytes = await downloadMedia(url, fetchFn, left(T.step), input.allowedMediaHosts)
        let put: Response
        try {
          put = await fetchFn(value.uploadUrl, { method: 'PUT', headers: { Authorization: headers.Authorization }, body: bytes, signal: left(T.step) })
        } catch {
          throw new PrepareError('Could not upload the image to LinkedIn.')
        }
        if (!put.ok) throw new PrepareError(`LinkedIn did not accept the image (HTTP ${put.status}).`)
        uploaded.push(value.image)
      }
      const content =
        uploaded.length === 0
          ? {}
          : uploaded.length === 1
            ? { content: { media: { id: uploaded[0] } } }
            : { content: { multiImage: { images: uploaded.map((image) => ({ id: image })) } } }
      const out = await finalCall(
        'https://api.linkedin.com/rest/posts',
        post(
          {
            author,
            commentary: escapeLinkedInCommentary(input.text),
            visibility: 'PUBLIC',
            distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
            ...content,
            lifecycleState: 'PUBLISHED',
            isReshareDisabledByAuthor: false,
          },
          headers
        ),
        (res) => ({ done: true, externalId: res.headers.get('x-restli-id') })
      )
      if ('result' in out) return out.result
      return published(out.externalId, out.externalId ? `https://www.linkedin.com/feed/update/${encodeURIComponent(out.externalId)}` : null)
    }

    if (key === 'instagram') {
      const ig = creds!.igUserId!
      const graph = input.aiMade || reel ? 'https://graph.facebook.com/v27.0' : GRAPH
      const disclosure = input.aiMade ? { is_ai_generated: true } : {}
      const container = async (body: Json) => {
        const json = await prepare(`${graph}/${ig}/media`, post({ ...body, access_token: token }))
        const created = id(json)
        if (!created) throw new PrepareError('Instagram did not accept the media.')
        return created
      }
      const ready = async (containerId: string) => {
        for (let poll = 0; ; poll++) {
          const json = await prepare(`${graph}/${containerId}?fields=status_code&access_token=${encodeURIComponent(token)}`)
          const status = json.status_code
          if (status === 'FINISHED' || !reel && (status === undefined || status === 'PUBLISHED')) return
          if (reel && status === 'PUBLISHED') return 'already-published'
          if (poll >= 20 || status === 'ERROR' || status === 'EXPIRED' || (reel && status !== 'IN_PROGRESS'))
            throw new PrepareError('Instagram could not process the media.')
          await wait(1500)
        }
      }
      let creationId: string
      if (reel) {
        creationId = await container({ media_type: 'REELS', video_url: reel.url, cover_url: reel.coverUrl,
          caption: input.text, share_to_feed: true, ...disclosure })
      } else if (images.length === 1) {
        creationId = await container({ image_url: images[0], caption: input.text, ...disclosure })
      } else {
        const children = await Promise.all(images.map((image_url) => container({ image_url, is_carousel_item: true })))
        creationId = await container({ media_type: 'CAROUSEL', children: children.join(','), caption: input.text, ...disclosure })
      }
      if (await ready(creationId) === 'already-published') return unknown()
      const out = await finalCall(
        `${graph}/${ig}/media_publish`,
        post({ creation_id: creationId, access_token: token }),
        (_res, json) => ({ done: Boolean(id(json)), externalId: id(json) || null })
      )
      if ('result' in out) return out.result
      return published(out.externalId, await permalink(out.externalId!, token, fetchFn))
    }

    // Facebook: a Page posts with its own token
    const page = creds!.pageId!
    const pageToken = await prepare(`${GRAPH}/${page}?fields=access_token&access_token=${encodeURIComponent(token)}`)
      .then((j) => id(j, 'access_token') || token)
      .catch(() => token)
    if (reel) {
      const endpoint = `${GRAPH}/me/video_reels`
      const start = await prepare(endpoint, post({ upload_phase: 'start', access_token: pageToken }))
      const videoId = id(start, 'video_id')
      if (!videoId) throw new PrepareError('Facebook did not accept the video.')
      const uploaded = await prepare(`https://rupload.facebook.com/video-upload/v22.0/${encodeURIComponent(videoId)}`, {
        method: 'POST', redirect: 'error', headers: { Authorization: `OAuth ${pageToken}`, file_url: reel.url },
      })
      if (uploaded.success !== true) throw new PrepareError('Facebook did not upload the reel.')
      const out = await finalCall(endpoint, post({ upload_phase: 'finish', video_id: videoId,
        video_state: 'PUBLISHED', description: input.text, access_token: pageToken }),
      (_res, json) => ({ done: json.success === true, externalId: videoId }))
      if ('result' in out) return out.result
      const statusUrl = `${GRAPH}/${encodeURIComponent(videoId)}?fields=status&access_token=${encodeURIComponent(pageToken)}`
      const until = Date.now() + 12_000
      for (let poll = 0; poll < 6 && Date.now() < until; poll++) {
        const res = await fetchFn(statusUrl, { signal: AbortSignal.timeout(Math.max(1, Math.min(2600, until - Date.now()))) }).catch(() => null)
        const state = res?.ok ? (await res.json().catch(() => null))?.status : null
        if (state?.publishing_phase?.status === 'complete' && state?.publishing_phase?.publish_status === 'published') {
          return published(videoId, `https://www.facebook.com/reel/${encodeURIComponent(videoId)}`)
        }
        if (state?.video_status === 'error' || state?.publishing_phase?.status === 'error') return unknown()
        await wait(1500)
      }
      return unknown()
    }
    let path = 'feed'
    let body: Json = { message: input.text, access_token: pageToken, ...(!images.length && input.link ? { link: input.link } : {}) }
    if (images.length === 1) {
      path = 'photos'
      body = { url: images[0], caption: input.text, access_token: pageToken }
    } else if (images.length > 1) {
      const photos = await Promise.all(
        images.map(async (url) => {
          const photo = id(await prepare(`${GRAPH}/${page}/photos`, post({ url, published: false, access_token: pageToken })))
          if (!photo) throw new PrepareError('Facebook did not accept the image.')
          return photo
        })
      )
      body = { ...body, attached_media: photos.map((media_fbid) => ({ media_fbid })) }
    }
    const out = await finalCall(`${GRAPH}/${page}/${path}`, post(body), (_res, json) => {
      const postId = id(json, 'post_id') || id(json)
      return { done: Boolean(postId), externalId: postId || null }
    })
    if ('result' in out) return out.result
    return published(out.externalId, `https://www.facebook.com/${encodeURIComponent(out.externalId!)}`)
  } catch (err) {
    if (err instanceof PrepareError) return failed(`${err.message} Nothing was published.`)
    throw err
  }
}

/** Best effort: the post is already live, so a missing link is never an error. */
async function permalink(mediaId: string, token: string, fetchFn: typeof fetch): Promise<string | null> {
  try {
    const res = await fetchFn(`${GRAPH}/${encodeURIComponent(mediaId)}?fields=permalink&access_token=${encodeURIComponent(token)}`, {
      signal: AbortSignal.timeout(T.permalink),
    })
    const json = res.ok ? ((await res.json().catch(() => ({}))) as Json) : {}
    const link = json.permalink
    return typeof link === 'string' && /^https?:\/\//i.test(link) ? link : null
  } catch {
    return null
  }
}

/** Download only from BLANC's own storage and image provider, never from an address a post contains. */
async function downloadMedia(url: string, fetchFn: typeof fetch, signal: AbortSignal, hosts = defaultMediaHosts(),
  type = 'image/', limit = MAX_IMAGE_BYTES): Promise<ArrayBuffer> {
  const target = new URL(url)
  if (target.protocol !== 'https:' || target.username || target.password || target.port ||
      !hosts.some(h => target.hostname === h || target.hostname.endsWith(`.${h}`))) {
    throw new PrepareError('This media is stored outside BLANC. Upload it to the post first.')
  }
  const res = await fetchFn(url, { signal, redirect: 'error' }).catch(() => null)
  if (!res?.ok || !res.body || !res.headers.get('content-type')?.toLowerCase().startsWith(type) ||
      Number(res.headers.get('content-length')) > limit) throw new PrepareError('Could not read the media file.')
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const item = await reader.read()
      if (item.done) break
      length += item.value.length
      if (length > limit) throw new PrepareError('The media file is too large.')
      chunks.push(item.value)
    }
  } catch (error) {
    if (error instanceof PrepareError) throw error
    throw new PrepareError('Could not read the media file.')
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes.buffer
}

function defaultMediaHosts(): string[] {
  const hosts = ['fal.media']
  try {
    hosts.push(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || '').hostname)
  } catch {
    // Not configured
  }
  return hosts
}
