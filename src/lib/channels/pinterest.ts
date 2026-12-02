import { selectedPrice } from '@/lib/offers/catalog'
import { tagLink, targetFor } from '@/lib/sales/links'
import { visibilityNotice } from './catalog'
import { channelFetch, ChannelError, getVideoBytes, jsonRequest } from './http'
import type { ChannelContent, ChannelSubmission, DeliveryCheck, ExpectedDelivery } from './types'

const api = 'https://api.pinterest.com/v5/'
const pinId = /^\d{1,32}$/
const mediaId = /^[\w:-]{1,120}$/

async function pinterest(path: string, token: string, transport: typeof fetch, body?: unknown, createsPin = false) {
  const response = await channelFetch(api + path, jsonRequest(token, body, body === undefined ? 'GET' : 'POST'), transport).catch(() => null)
  if (!response) throw new ChannelError('Pinterest did not confirm this request.', '', createsPin)
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    if (response.status === 401) throw new ChannelError('Pinterest access was revoked or expired. Reconnect in Studio.', 'revoked')
    throw new ChannelError(response.status === 403 || response.status === 404 ?
      'Pinterest could not access the selected board or Pin.' : 'Pinterest could not process the media or Pin.', '',
      createsPin && (response.status >= 500 || response.ok))
  }
  return data
}

export async function pinterestTargets(token: string, transport: typeof fetch = fetch) {
  const targets: { id: string; label: string }[] = []
  let bookmark = ''
  for (let page = 0; page < 5; page++) {
    const query = new URLSearchParams({ page_size: '100' })
    if (bookmark) query.set('bookmark', bookmark)
    const data = await pinterest('boards?' + query, token, transport)
    for (const item of data.items || []) {
      if (typeof item?.id !== 'string' || !pinId.test(item.id) || typeof item.name !== 'string') continue
      targets.push({ id: item.id, label: item.name })
    }
    bookmark = typeof data.bookmark === 'string' ? data.bookmark : ''
    if (!bookmark) break
  }
  return targets
}

export function pinDetails(content: ChannelContent) {
  const target = targetFor(content.offer, 'listing')
  if (!target) throw new ChannelError('A Pinterest Pin needs a confirmed Offer page.')
  if (content.settings.kind === 'product' && (content.offer?.type !== 'product' || !selectedPrice(content.offer, content.variantId))) {
    throw new ChannelError('Confirm the product price on the Offer card before creating a Product Pin.')
  }
  if (!pinId.test(content.target)) throw new ChannelError('Choose a connected Pinterest board.')
  if (!content.title || [...content.title].length > 100 || [...content.text].length > 500) {
    throw new ChannelError('Pinterest needs a title of up to 100 characters and a description of up to 500 characters.')
  }
  return { board_id: content.target, title: content.title, description: content.text,
    link: tagLink(target, 'pinterest', content.postId, 'social', content.offer?.noTracking) }
}

function uploadHost(value: string) {
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && /^pinterest-media-upload\.s3(?:-accelerate|[.-][a-z\d-]+)?\.amazonaws\.com$/.test(url.hostname)
      && !url.username && !url.password && !url.port) return url
  } catch { /* invalid URL */ }
  throw new ChannelError('Pinterest did not provide a safe media upload location.')
}

async function pinterestVideo(url: string, token: string, transport: typeof fetch, load: typeof getVideoBytes, wait: (ms: number) => Promise<void>) {
  const bytes = await load(url, transport)
  const registration = await pinterest('media', token, transport, { media_type: 'video' })
  if (typeof registration.media_id !== 'string' || !mediaId.test(registration.media_id) || !registration.upload_parameters) {
    throw new ChannelError('Pinterest did not provide a video upload session.')
  }
  const form = new FormData()
  for (const [key, value] of Object.entries(registration.upload_parameters)) {
    if (typeof value === 'string' && key !== 'file') form.set(key, value)
  }
  form.set('file', new Blob([bytes], { type: 'video/mp4' }), 'pin.mp4')
  const uploaded = await channelFetch(uploadHost(registration.upload_url), { method: 'POST', body: form }, transport, 16_000)
  if (!uploaded.ok) throw new ChannelError('Pinterest rejected the checked video file.')
  for (let attempt = 0; attempt < 9; attempt++) {
    if (attempt) await wait(3000)
    const data = await pinterest('media/' + encodeURIComponent(registration.media_id), token, transport)
    if (data.status === 'succeeded') return registration.media_id
    if (data.status === 'failed') throw new ChannelError('Pinterest could not process the checked video file.')
  }
  throw new ChannelError('Pinterest did not finish processing the video in time. You can retry this Pin.')
}

export async function submitPinterest(content: ChannelContent, token: string, transport: typeof fetch = fetch, load = getVideoBytes,
  wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))): Promise<ChannelSubmission> {
  if (visibilityNotice('pinterest')) throw new ChannelError('Pinterest publishing through Studio requires Standard access.')
  const details = pinDetails(content)
  if (!content.video && content.images.length !== 1) throw new ChannelError('Choose one checked vertical photo for the Pinterest Pin.')
  const source = content.video ? { source_type: 'video_id', cover_image_url: content.video.coverUrl,
    media_id: await pinterestVideo(content.video.url, token, transport, load, wait) }
    : { source_type: 'image_url', url: content.images[0], is_standard: true }
  const result = await pinterest('pins', token, transport, { ...details, media_source: source }, true)
  if (typeof result.id !== 'string' || !pinId.test(result.id)) throw new ChannelError('Pinterest did not provide a Pin reference.', '', true)
  return { id: result.id, expected: { text: details.description, title: details.title, link: details.link,
    target: details.board_id, video: !!content.video }, notice: visibilityNotice('pinterest') || undefined }
}

export async function checkPinterest(id: string, token: string, expected: ExpectedDelivery, transport: typeof fetch = fetch): Promise<DeliveryCheck> {
  if (!pinId.test(id)) throw new ChannelError('The Pinterest Pin reference is invalid.')
  const data = await pinterest('pins/' + id, token, transport)
  const matching = data.title === expected.title && data.description === expected.text &&
    data.link === expected.link && data.board_id === expected.target &&
    (expected.video ? data.media?.media_type === 'video' : data.media?.media_type === 'image')
  const notice = visibilityNotice('pinterest')
  const url = !notice ? 'https://www.pinterest.com/pin/' + id + '/' : null
  return { status: 'published', externalId: id, url, message: notice || 'Created the Pin on Pinterest.', comparison: matching ? 'confirmed' : 'different' }
}
