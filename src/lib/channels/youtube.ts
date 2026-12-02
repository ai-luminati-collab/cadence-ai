import { visibilityNotice } from './catalog'
import { channelFetch, ChannelError, getVideoBytes, jsonRequest } from './http'
import type { ChannelContent, ChannelSubmission, DeliveryCheck, ExpectedDelivery } from './types'

const uploadApi = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status'
const readApi = 'https://www.googleapis.com/youtube/v3/'
const pacific = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' })

export const youtubeQuotaDay = (date: Date) => pacific.format(date)
export function nextYouTubeQuotaWindow(now: Date) {
  const day = youtubeQuotaDay(now)
  const next = new Date(now)
  next.setUTCMinutes(0, 0, 0)
  do { next.setUTCHours(next.getUTCHours() + 1) } while (youtubeQuotaDay(next) === day)
  next.setUTCMinutes(2)
  return next.toISOString()
}

export function youtubeLimit() {
  const configured = Number(process.env.YOUTUBE_DAILY_UPLOAD_LIMIT || 100)
  return Number.isSafeInteger(configured) && configured > 0 ? configured : 100
}

function youtubeFailure(status: number, reason?: string, uncertain = false): ChannelError {
  if (status === 401 || reason === 'insufficientPermissions') {
    return new ChannelError('YouTube access expired, was revoked, or lacks permission. Reconnect in Studio.', 'revoked')
  }
  if (['quotaExceeded', 'dailyLimitExceeded', 'dailyLimitExceededUnreg', 'uploadLimitExceeded'].includes(reason || '')) {
    return new ChannelError('The YouTube upload limit has been reached. BLANC will try after the next quota reset.', 'quota')
  }
  return new ChannelError(reason === 'invalidCategoryId' ? 'YouTube rejected the selected category.' :
    'YouTube could not complete the upload. Check the channel and the checked reel.', '', uncertain)
}

async function youtubeJson(response: Response, uncertain = false) {
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw youtubeFailure(response.status, data?.error?.errors?.[0]?.reason,
    uncertain && (response.status >= 500 || response.ok))
  return data
}

export async function youtubeTargets(token: string, transport: typeof fetch = fetch) {
  const response = await channelFetch(readApi + 'channels?mine=true&part=snippet', jsonRequest(token, undefined, 'GET'), transport)
  const data = await youtubeJson(response)
  const items = (Array.isArray(data.items) ? data.items : []) as Array<{ id?: string; snippet?: { title?: string } }>
  return items.filter(row => typeof row?.id === 'string' && typeof row.snippet?.title === 'string')
    .map(row => ({ id: String(row.id), label: String(row.snippet?.title) }))
}

function uploadSession(value: string | null) {
  try {
    const url = new URL(value || '')
    if (url.protocol === 'https:' && ['www.googleapis.com', 'youtube.googleapis.com', 'upload.youtube.com'].includes(url.hostname) &&
      !url.username && !url.password && !url.port && /^\/(upload\/)?youtube\/v3\/videos$/.test(url.pathname)) return url.href
  } catch { /* missing or invalid provider URL */ }
  throw new ChannelError('YouTube did not provide a safe upload session.')
}

function rangeOffset(value: string | null, size: number) {
  if (!value) return 0
  const match = /^bytes=0-(\d+)$/.exec(value)
  const offset = match ? Number(match[1]) + 1 : -1
  if (offset < 0 || offset >= size) throw new ChannelError('YouTube did not confirm the upload offset.', '', true)
  return offset
}

async function finishUpload(session: string, bytes: Uint8Array<ArrayBuffer>, token: string, transport: typeof fetch) {
  let start = 0
  for (let attempt = 0; attempt < 3; attempt++) {
    const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'video/mp4' }
    const sent = await channelFetch(session, { method: 'PUT', headers: { ...headers,
      'Content-Range': `bytes ${start}-${bytes.length - 1}/${bytes.length}` }, body: bytes.slice(start) }, transport, 18_000).catch(() => null)
    let response = sent
    if (!sent || sent.status >= 500) {
      await sent?.body?.cancel().catch(() => {})
      response = await channelFetch(session, { method: 'PUT', headers: { ...headers, 'Content-Range': 'bytes */' + bytes.length } },
        transport, 6_000).catch(() => null)
      if (!response || response.status === 404 || response.status >= 500) {
        throw new ChannelError('YouTube has not confirmed the upload. Check YouTube Studio before trying again.', '', true)
      }
    }
    if (response?.status !== 308) return youtubeJson(response!, true)
    start = rangeOffset(response.headers.get('Range'), bytes.length)
  }
  throw new ChannelError('YouTube has not confirmed the upload. Check YouTube Studio before trying again.', '', true)
}

export async function submitYouTube(content: ChannelContent, token: string, reserve: () => Promise<boolean>, transport: typeof fetch = fetch,
  loadVideo = getVideoBytes, privateNotice = visibilityNotice('youtube')): Promise<ChannelSubmission> {
  const { video, text, settings, title, aiMade } = content
  if (!video || !Number.isFinite(video.duration) || video.duration <= 0 || video.duration > 180) {
    throw new ChannelError('YouTube Shorts needs a checked vertical reel no longer than three minutes.')
  }
  if (!title || [...title].length > 100 || Buffer.byteLength(text) > 5000 || /[<>]/.test(title + text)) {
    throw new ChannelError('The checked YouTube title or description exceeds YouTube’s limits.')
  }
  const privacy = privateNotice ? 'private' : settings.privacy
  if (!privacy || !['private', 'public', 'unlisted'].includes(privacy)) throw new ChannelError('Choose a YouTube visibility before publishing.')
  const tags = [...new Set([...text.matchAll(/(?:^|\s)#([\p{L}\p{N}_]{1,50})(?=\s|$)/gu)].map(match => match[1]))].slice(0, 8)
  const bytes = await loadVideo(video.url, transport)
  if (!await reserve()) throw youtubeFailure(403, 'quotaExceeded')
  const response = await channelFetch(uploadApi, {
    ...jsonRequest(token, { snippet: { title, description: text, tags, categoryId: settings.category || '22' },
      status: { privacyStatus: privacy, selfDeclaredMadeForKids: settings.madeForKids === true, containsSyntheticMedia: aiMade } }),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
      'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': String(bytes.length) },
  }, transport)
  if (!response.ok) await youtubeJson(response)
  const result = await finishUpload(uploadSession(response.headers.get('Location')), bytes, token, transport)
  if (typeof result?.id !== 'string' || !/^[\w-]{11}$/.test(result.id)) {
    throw new ChannelError('YouTube did not confirm the uploaded video. Check YouTube Studio.', '', true)
  }
  return { id: result.id, expected: { text, title, privacy, aiMade, target: content.target }, notice: privateNotice || undefined }
}

export async function checkYouTube(id: string, token: string, expected: ExpectedDelivery, transport: typeof fetch = fetch): Promise<DeliveryCheck> {
  const response = await channelFetch(readApi + 'videos?' + new URLSearchParams({ id, part: 'snippet,status' }),
    jsonRequest(token, undefined, 'GET'), transport)
  const data = (await youtubeJson(response)).items?.[0]
  const status = data?.status?.uploadStatus
  if (['failed', 'rejected', 'deleted'].includes(status)) {
    const reasons: Record<string, string> = { codec: 'video encoding', conversion: 'video processing', duplicate: 'duplicate upload', copyright: 'copyright', length: 'video length' }
    const reason = reasons[data.status.failureReason || data.status.rejectionReason]
    return { status: 'failed', message: 'YouTube rejected or removed the upload' + (reason ? ' because of ' + reason : '') + '. Check YouTube Studio.' }
  }
  if (status !== 'processed') return { status: 'pending', message: 'YouTube is processing the Short.' }
  const privacy = data.status.privacyStatus
  const comparison = data.snippet?.description === expected.text && data.snippet?.title === expected.title &&
    data.snippet?.channelId === expected.target && privacy === expected.privacy &&
    (!expected.aiMade || data.status.containsSyntheticMedia === true) ? 'confirmed' : 'different'
  return { status: 'published', externalId: id, url: privacy === 'private' ? null : 'https://www.youtube.com/shorts/' + id,
    message: privacy === 'private' ? 'Uploaded privately to YouTube.' : privacy === 'unlisted' ? 'Uploaded to YouTube as unlisted.' : 'Published on YouTube Shorts.', comparison }
}
