import { manualChatDelivery } from '@/lib/brand-chat/manual-delivery'
import { httpStatusForPublishResult, normalizePublishPlatformKey, unknownConfirmationMessage, displayPlatformName, type PublishResult } from './publish-contract'
import { isChannel } from './channels/catalog'
import { publishToPlatform, type PlatformCredentials, type PlatformVideo } from './publish-platforms'

export interface PublishRequestPayload {
  brandId?: string
  platform?: string
  caption?: string
  imageUrl?: string
  imageUrls?: string[]
  postId?: string
  /** The founder checked the account and pressed "It is not live, try again". */
  confirmedNotLive?: boolean
}

export interface PublishServiceResponse {
  httpStatus: number
  body: PublishResult | { error: string }
}

export type PublishClaim =
  | { kind: 'claimed'; id: string | null }
  | { kind: 'published'; externalId: string | null; url: string | null }
  | { kind: 'in_progress' }
  | { kind: 'unknown' }
  | { kind: 'error' }

export interface PublishServiceDeps {
  authenticate: (brandId: string) => Promise<{ userId: string | null } | { errorStatus: number; errorMessage: string }>
  readBrandCookie: (
    provider: 'meta' | 'linkedin',
    brandId: string
  ) => Partial<PlatformCredentials> | null | Promise<Partial<PlatformCredentials> | null>
  claim?: (p: { brandId: string; postId: string; platform: string; userId: string | null; confirmedNotLive: boolean }) => Promise<PublishClaim>
  finish?: (id: string | null, r: { status: 'published' | 'unknown' | 'failed'; externalId?: string | null; url?: string | null }) => Promise<void>
  guardContent?: (input: { brandId: string; postId: string; platform: string; text: string; imageUrls: string[] }) => Promise<string | null>
  fetchImpl?: typeof fetch
  linkedinApiVersion?: string
  allowedMediaHosts?: string[]
  aiMade?: () => boolean
  video?: () => PlatformVideo | undefined
  prepareText?: (text: string, platform: string) => Promise<{ text: string; link?: string }>
  onSentText?: (text: string) => void
  sendChannel?: (id: string | null, text: string) => Promise<PublishResult>
  prepareMedia?: (urls: string[]) => Promise<string[]>
  wait?: (ms: number) => Promise<void>
}

const respond = (result: PublishResult): PublishServiceResponse => ({ httpStatus: httpStatusForPublishResult(result.status), body: result })
const error = (httpStatus: number, message: string): PublishServiceResponse => ({ httpStatus, body: { error: message } })

export async function executePublishRequest(rawBody: unknown, deps: PublishServiceDeps): Promise<PublishServiceResponse> {
  const body = (rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {}) as PublishRequestPayload
  const brandId = typeof body.brandId === 'string' ? body.brandId.trim() : ''

  const auth = await deps.authenticate(brandId)
  if ('errorStatus' in auth) return error(auth.errorStatus, auth.errorMessage)
  if (manualChatDelivery(brandId)) return error(409, 'Download the finished post and share it yourself.')

  const platform = typeof body.platform === 'string' ? body.platform.trim() : ''
  // Sent exactly as verified. Long dashes cannot reach here: they block verification.
  const text = typeof body.caption === 'string' ? body.caption.trim() : ''
  if (!platform || !text) return error(400, 'Missing platform or post copy.')

  const rawImages = Array.isArray(body.imageUrls) ? body.imageUrls : body.imageUrl ? [body.imageUrl] : []
  const imageUrls = rawImages.filter((u): u is string => typeof u === 'string' && u.length > 0)
  const postId = typeof body.postId === 'string' ? body.postId.trim() : ''
  const guard = await deps.guardContent?.({ brandId, postId, platform, text, imageUrls })
  if (guard) return error(409, guard)
  const key = normalizePublishPlatformKey(platform)
  const name = displayPlatformName(platform)
  const newChannel = isChannel(key)
  if (newChannel && (!deps.guardContent || !deps.sendChannel || !deps.claim || !deps.finish)) {
    return error(409, 'This channel needs a saved and checked publishing approval.')
  }
  const credentials = newChannel ? null : await credentialsFor(key, brandId, deps)

  // Anything that stops before a platform is contacted needs no claim
  const video = deps.video?.()
  const dryStop = !newChannel && await stopBeforeSending({ platform, text, imageUrls, credentials, video })
  if (dryStop) return respond(dryStop)

  let preparedMedia = imageUrls
  try {
    if (deps.prepareMedia) preparedMedia = await deps.prepareMedia(imageUrls)
  } catch {
    return error(409, 'Could not prepare the Offer photo. Open the post, choose an available photo, and try again.')
  }

  const claim: PublishClaim = deps.claim
    ? await deps.claim({ brandId, postId, platform, userId: auth.userId, confirmedNotLive: body.confirmedNotLive === true })
    : { kind: 'claimed', id: null }
  if (claim.kind === 'published') {
    return respond({ status: 'published', platform: name, externalId: claim.externalId, url: claim.url, message: `This post was already published to ${name}. Nothing new was sent.` })
  }
  if (claim.kind === 'in_progress') {
    return respond({ status: 'unknown', platform: name, message: `This post is being published to ${name} from another screen. Check ${name} in a few minutes.` })
  }
  if (claim.kind === 'unknown') return respond({ status: 'unknown', platform: name, message: unknownConfirmationMessage(name) })
  if (claim.kind === 'error') {
    return respond({ status: 'failed', platform: name, message: 'Could not record this publish, so nothing was sent. Please retry.' })
  }

  let result: PublishResult
  try {
    const prepared = deps.prepareText ? await deps.prepareText(text, key) : { text }
    deps.onSentText?.(prepared.text)
    result = newChannel ? await deps.sendChannel!(claim.id, prepared.text) : await publishToPlatform({
      platform, text: prepared.text, link: prepared.link, imageUrls: preparedMedia, video, credentials, aiMade: deps.aiMade?.(),
      fetchImpl: deps.fetchImpl, linkedinApiVersion: deps.linkedinApiVersion, allowedMediaHosts: deps.allowedMediaHosts, wait: deps.wait,
    })
  } catch {
    result = { status: 'unknown', platform: name, message: unknownConfirmationMessage(name) }
  }
  await deps
    .finish?.(claim.id, {
      status: result.status === 'published' ? 'published' : result.status === 'unknown' || result.status === 'processing' ? 'unknown' : 'failed',
      externalId: result.status === 'published' ? result.externalId : null,
      url: result.status === 'published' ? result.url : null,
    })
    .catch(() => {})
  return respond(result)
}

async function credentialsFor(key: string, brandId: string, deps: PublishServiceDeps): Promise<PlatformCredentials | null> {
  const provider = key === 'linkedin' ? 'linkedin' : key === 'instagram' || key === 'facebook' ? 'meta' : null
  const saved = provider ? await deps.readBrandCookie(provider, brandId) : null
  return saved?.accessToken ? { ...saved, accessToken: String(saved.accessToken) } : null
}

/** Runs the same checks with a fetch that must not be reached; any other outcome means "go ahead". */
async function stopBeforeSending(input: { platform: string; text: string; imageUrls: string[]; video?: PlatformVideo; credentials: PlatformCredentials | null }): Promise<PublishResult | null> {
  const result = await publishToPlatform({
    ...input,
    fetchImpl: (() => Promise.reject(new Error('not sent'))) as typeof fetch,
  })
  return result.status === 'not_connected' || result.status === 'needs_media' ? result : null
}
