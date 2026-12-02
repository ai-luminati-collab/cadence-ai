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

export interface PlatformPublishInput {
  platform: string
  text: string
  imageUrls: string[]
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
  if (key === 'instagram' && images.length === 0) {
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
      for (const url of images) {
        const init = await prepare(
          'https://api.linkedin.com/rest/images?action=initializeUpload',
          post({ initializeUploadRequest: { owner: author } }, headers)
        )
        const value = (init.value || {}) as { uploadUrl?: string; image?: string }
        if (!value.uploadUrl || !value.image) throw new PrepareError('LinkedIn did not accept the image.')
        const bytes = await downloadImage(url, fetchFn, left(T.step), input.allowedMediaHosts)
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
      const graph = input.aiMade ? 'https://graph.facebook.com/v27.0' : GRAPH
      const disclosure = input.aiMade ? { is_ai_generated: true } : {}
      const container = async (body: Json) => {
        const json = await prepare(`${graph}/${ig}/media`, post({ ...body, access_token: token }))
        const created = id(json)
        if (!created) throw new PrepareError('Instagram did not accept the image.')
        return created
      }
      const ready = async (containerId: string) => {
        for (;;) {
          const json = await prepare(`${graph}/${containerId}?fields=status_code&access_token=${encodeURIComponent(token)}`)
          const status = json.status_code
          if (status === undefined || status === 'FINISHED' || status === 'PUBLISHED') return
          if (status === 'ERROR' || status === 'EXPIRED') throw new PrepareError('Instagram could not process the image.')
          await wait(1500)
        }
      }
      let creationId: string
      if (images.length === 1) {
        creationId = await container({ image_url: images[0], caption: input.text, ...disclosure })
      } else {
        const children = await Promise.all(images.map((image_url) => container({ image_url, is_carousel_item: true })))
        creationId = await container({ media_type: 'CAROUSEL', children: children.join(','), caption: input.text, ...disclosure })
      }
      await ready(creationId)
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
    let path = 'feed'
    let body: Json = { message: input.text, access_token: pageToken }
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
async function downloadImage(url: string, fetchFn: typeof fetch, signal: AbortSignal, hosts = defaultMediaHosts()): Promise<ArrayBuffer> {
  const host = new URL(url).hostname
  if (!hosts.some((h) => host === h || host.endsWith(`.${h}`))) throw new PrepareError('This image is stored outside BLANC. Upload it to the post first.')
  let res: Response
  try {
    res = await fetchFn(url, { signal, redirect: 'error' })
  } catch {
    throw new PrepareError('Could not read the image.')
  }
  if (!res.ok || !/^image\//i.test(res.headers.get('content-type') || '')) throw new PrepareError('Could not read the image.')
  const bytes = await res.arrayBuffer()
  if (bytes.byteLength > MAX_IMAGE_BYTES) throw new PrepareError('The image is larger than 8 MB.')
  return bytes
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
