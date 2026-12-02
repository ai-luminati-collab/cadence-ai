import { TIKTOK_PRIVATE, visibilityNotice } from './catalog'
import { channelFetch, ChannelError, jsonRequest, mediaSite } from './http'
import type { ChannelContent, ChannelSubmission, DeliveryCheck, ExpectedDelivery } from './types'

const api = 'https://open.tiktokapis.com/v2/post/publish/'
const knownPrivacy = ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY']
const messages: Record<string, string> = {
  unaudited_client_can_only_post_to_private_accounts: TIKTOK_PRIVATE + ' The connected account must also be private.',
  unaudited_client_can_only_post_to_private: TIKTOK_PRIVATE,
  privacy_level_option_mismatch: 'TikTok’s available privacy options changed. Review them and approve the post again.',
  access_token_invalid: 'TikTok access was revoked or expired. Reconnect TikTok in Studio.',
  scope_not_authorized: 'TikTok publishing permission is missing. Reconnect TikTok in Studio.',
  url_ownership_unverified: 'TikTok has not verified the configured media URL prefix.',
  spam_risk_too_many_posts: 'TikTok reached the creator’s daily posting limit.',
  reached_active_user_cap: 'TikTok reached the app’s daily limit for active creators.',
  picture_size_check_failed: 'TikTok rejected the photo dimensions or file size.',
  video_size_check_failed: 'TikTok rejected the video dimensions or file size.',
  video_duration_check_failed: 'TikTok rejected the video length.',
  file_format_check_failed: 'TikTok rejected the media format.',
  pull_failed: 'TikTok could not download the checked media.',
  auth_removed: 'The creator removed TikTok access before publishing finished.',
  publish_cancelled: 'TikTok stopped publishing this post.',
}

async function tiktok(path: string, token: string, body: unknown, transport: typeof fetch, mutation = false) {
  let response: Response
  try { response = await channelFetch(api + path, jsonRequest(token, body), transport) }
  catch { throw new ChannelError('TikTok did not confirm its response.', '', mutation) }
  const raw = await response.text().catch(() => '')
  // TikTok sends int64 IDs as JSON numbers. Keep every digit before parsing.
  let json
  try {
    json = JSON.parse(raw.replace(/("publicaly_available_post_id"\s*:\s*\[)([\d,\s]+)(\])/g,
      (_, start: string, ids: string, end: string) => start + ids.replace(/\d+/g, id => '"' + id + '"') + end))
  } catch {
    throw new ChannelError('TikTok did not return a readable response.', '', mutation && (response.ok || response.status >= 500))
  }
  const code = json?.error?.code
  if (!response.ok || code !== 'ok') {
    if (response.status === 401 || code === 'access_token_invalid' || code === 'scope_not_authorized') {
      throw new ChannelError(messages[code] || messages.access_token_invalid, 'revoked')
    }
    throw new ChannelError(messages[code] || 'TikTok could not complete this request.',
      String(code || ''), mutation && response.status >= 500)
  }
  return json.data
}

export async function tiktokCreator(token: string, transport: typeof fetch = fetch, privateOnly = !!visibilityNotice('tiktok')) {
  const creator = await tiktok('creator_info/query/', token, {}, transport)
  const privacy: string[] = Array.isArray(creator?.privacy_level_options) ? creator.privacy_level_options.filter((option: string) =>
    knownPrivacy.includes(option) && (!privateOnly || option === 'SELF_ONLY')) : []
  return {
    label: typeof creator?.creator_nickname === 'string' ? creator.creator_nickname : '',
    username: typeof creator?.creator_username === 'string' && /^[\w.]+$/.test(creator.creator_username) ? creator.creator_username : '',
    privacy, comments: creator?.comment_disabled === false, duet: creator?.duet_disabled === false,
    stitch: creator?.stitch_disabled === false,
    maxSeconds: typeof creator?.max_video_post_duration_sec === 'number' ? creator.max_video_post_duration_sec : 0,
  }
}

export async function submitTikTok(content: ChannelContent, token: string, transport: typeof fetch = fetch,
  prefix = process.env.TIKTOK_VERIFIED_MEDIA_PREFIX, privateOnly = !!visibilityNotice('tiktok')): Promise<ChannelSubmission> {
  const creator = await tiktokCreator(token, transport, privateOnly)
  if (!creator.username || creator.username !== content.target) {
    throw new ChannelError('The connected TikTok creator changed. Reconnect the account and approve the post again.')
  }
  const { settings, video, images, text } = content
  const privacy = settings.privacy
  if (!privacy || !creator.privacy.includes(privacy)) {
    throw new ChannelError(privateOnly ? TIKTOK_PRIVATE + ' Select Only me before publishing.' : messages.privacy_level_option_mismatch)
  }
  if (video?.onScreenText.some(line => /https?:\/\/|www\./i.test(line))) {
    throw new ChannelError('Render this TikTok reel without on-screen links or a promotional end card.')
  }
  if (video && (!creator.maxSeconds || video.duration > creator.maxSeconds)) {
    throw new ChannelError('The checked reel exceeds this TikTok account’s current video length limit.')
  }
  if (settings.comments && !creator.comments || video && (settings.duet && !creator.duet || settings.stitch && !creator.stitch)) {
    throw new ChannelError('TikTok’s interaction options changed. Review them and approve the post again.')
  }
  if (text.length > (video ? 2200 : 4000)) throw new ChannelError('The checked caption is too long for this TikTok post.')
  const urls = video ? [video.url] : images
  if (!urls.length || urls.length > 35 || urls.some(url => !mediaSite(url, prefix))) {
    throw new ChannelError('TikTok needs checked media hosted under the app’s verified media URL prefix.')
  }
  const postInfo = { privacy_level: privacy, disable_comment: !settings.comments,
    brand_content_toggle: false, brand_organic_toggle: settings.commercial === true || Boolean(content.offer?.confirmedAt), is_aigc: content.aiMade }
  const payload = video ? { post_info: { ...postInfo, title: text, disable_duet: !settings.duet, disable_stitch: !settings.stitch },
    source_info: { source: 'PULL_FROM_URL', video_url: video.url } }
    : { post_info: { ...postInfo, description: text, auto_add_music: false },
      source_info: { source: 'PULL_FROM_URL', photo_images: images, photo_cover_index: 0 },
      post_mode: 'DIRECT_POST', media_type: 'PHOTO' }
  const result = await tiktok(video ? 'video/init/' : 'content/init/', token, payload, transport, true)
  if (typeof result?.publish_id !== 'string' || !result.publish_id) throw new ChannelError('TikTok did not provide a tracking reference.', '', true)
  return { id: result.publish_id, expected: { text, privacy, target: creator.username, video: !!video }, notice: privateOnly ? TIKTOK_PRIVATE : undefined }
}

export async function checkTikTok(id: string, token: string, expected: ExpectedDelivery, transport: typeof fetch = fetch): Promise<DeliveryCheck> {
  const data = await tiktok('status/fetch/', token, { publish_id: id }, transport)
  if (data?.status === 'FAILED') {
    return { status: 'failed', message: messages[data.fail_reason] || 'TikTok could not publish the post. Open TikTok to check the account and media.' }
  }
  if (data?.status !== 'PUBLISH_COMPLETE') return { status: 'pending', message: 'TikTok is processing the post.' }
  const rawId = data.publicaly_available_post_id?.[0]
  const externalId = typeof rawId === 'string' && /^\d+$/.test(rawId) ? rawId : null
  const url = expected.privacy === 'PUBLIC_TO_EVERYONE' && expected.target && externalId
    ? 'https://www.tiktok.com/@' + expected.target + (expected.video ? '/video/' : '/photo/') + externalId : null
  const message = expected.privacy === 'SELF_ONLY' ? 'Posted privately on TikTok (Only me).' :
    url ? 'Published on TikTok.' : 'TikTok confirmed the post at the selected visibility.'
  // Direct Post's status endpoint can confirm delivery, but does not return the caption or media.
  return { status: 'published', externalId, url, message, comparison: 'unavailable' }
}
