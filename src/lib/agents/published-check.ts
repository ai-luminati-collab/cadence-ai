import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData, CalendarPost } from '@/stores/brand'
import { getPublishText } from '@/lib/post-copy'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { getConnection, type Connection } from '@/lib/server/connections'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { sendBrandSlackFyi } from '@/lib/server/morning-ping'
import { addAgentItems } from './state'

const normalize = (text: string) => text
  .replace(/\{hashtag\|\\?#\|([^}]+)\}/g, '#$1')
  .replace(/\\([{}\[\]()<>@#|\\])/g, '$1')
  .normalize('NFC').replace(/\r\n/g, '\n').trim()

export async function checkLivePost(
  platform: string, externalId: string | null, expected: string, expectedMedia: number,
  connection: Pick<Connection, 'accessToken'> | null, transport: typeof fetch = fetch, expectedVideo = false,
): Promise<'confirmed' | 'different' | 'unavailable'> {
  if (!externalId || !connection) return 'unavailable'
  const key = normalizePublishPlatformKey(platform)
  const linkedIn = key === 'linkedin'
  if (!linkedIn && key !== 'facebook' && key !== 'instagram') return 'unavailable'
  const fields = expectedVideo && key === 'facebook' ? 'description,permalink_url,status' : key === 'instagram' ? 'caption,permalink,media_type,children{id}' : 'message,permalink_url,attachments{media_type,subattachments}'
  const url = linkedIn ? 'https://api.linkedin.com/rest/posts/' + encodeURIComponent(externalId)
    : 'https://graph.facebook.com/v22.0/' + encodeURIComponent(externalId) + '?' + new URLSearchParams({ fields })
  const headers = { Authorization: 'Bearer ' + connection.accessToken,
    ...(linkedIn ? { 'LinkedIn-Version': process.env.LINKEDIN_API_VERSION || '202611', 'X-Restli-Protocol-Version': '2.0.0' } : {}) }
  const response = await transport(url, { headers, signal: AbortSignal.timeout(4000) }).catch(() => null)
  if (!response?.ok) return 'unavailable'
  const data = await response.json().catch(() => null)
  const text = linkedIn ? data?.commentary : key === 'instagram' ? data?.caption : expectedVideo ? data?.description : data?.message
  if (typeof text !== 'string' || (linkedIn && data.lifecycleState !== 'PUBLISHED')) return 'unavailable'
  if (normalize(text) !== normalize(expected)) return 'different'
  if (expectedVideo) {
    const video = linkedIn ? data.content?.media?.id?.startsWith('urn:li:video:') :
      key === 'instagram' ? data.media_type === 'VIDEO' : data.status?.publishing_phase?.publish_status === 'published'
    if (!video) return 'different'
  } else if (expectedMedia > 0) {
    const count = linkedIn ? data.content?.multiImage?.images?.length ?? (data.content?.media ? 1 : 0) :
      key === 'instagram' ? data.children?.data?.length ?? (data.media_type ? 1 : 0) :
      data.attachments?.data?.[0]?.subattachments?.data?.length ?? data.attachments?.data?.length ?? 0
    if (count !== expectedMedia) return 'different'
  }
  return 'confirmed'
}

export async function notePublishedCheck(
  admin: SupabaseClient, brandId: string, post: CalendarPost, platform: string,
  externalId: string | null, mediaCount: number, url?: string | null, sentText?: string,
) {
  const provider = normalizePublishPlatformKey(platform) === 'linkedin' ? 'linkedin' : 'meta'
  const result = await checkLivePost(platform, externalId, sentText ?? getPublishText(post, platform), mediaCount, await getConnection(brandId, provider), fetch, !!post.reel)
  if (result === 'confirmed') return null
  const summary = result === 'different'
    ? 'The live caption or number of media items differs from the checked draft. Please open the post to review it.'
    : 'The platform accepted the post, but BLANC could not confirm the live version. Please check it on the platform.'
  const id = 'publish-review:' + post.id + ':' + normalizePublishPlatformKey(platform) + ':' + (externalId || 'unknown')
  let created = false
  await updateBrandDocument(brandId, (doc: BrandData) => {
    created = !(doc.agentItems || []).some(item => item.id === id)
    return created ? addAgentItems(doc, [{ id, agent: 'safety', createdAt: new Date().toISOString(), postId: post.id,
      summary, source: url || undefined }]) : null
  })
  if (created) {
    const app = (process.env.NEXT_PUBLIC_APP_URL || 'https://cadence-ai-one.vercel.app').replace(/\/+$/, '')
    const link = app + '/studio?' + new URLSearchParams({ brandId, tab: 'chat', postId: post.id })
    await sendBrandSlackFyi(admin, brandId, summary + ' ' + link).catch(() => false)
  }
  return summary
}
