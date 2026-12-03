import type { BrandData, CalendarPost } from '@/stores/brand'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { getPublishText } from '@/lib/post-copy'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { computePostTextFingerprint, getVerificationStatus } from '@/lib/verification-status'
import { offerOnPost, offerCopyIssues } from '@/lib/offers/checks'
import { readOffers } from '@/lib/offers/catalog'
import { checkShouldPost } from '@/lib/qc-gate'
import { targetFor } from '@/lib/sales/links'
import { checkedArtwork } from '@/lib/post-artwork'
import { channelArtworkUrls } from '@/lib/post-design'
import { sha256 } from '@/lib/server/secret-box'
import { CHANNEL_NAMES, channelEnabled, visibilityNotice, type Channel } from './catalog'
import { readChannelConnection, reconnectMessage, type ChannelConnection } from './connections'
import { ChannelError } from './http'
import { businessPostPayload } from './google-business'
import { pinDetails } from './pinterest'
import type { ChannelContent, ChannelSettings } from './types'

const target = z.string().min(1).max(160)
const settingsSchema = {
  tiktok: z.object({ privacy: z.enum(['SELF_ONLY','PUBLIC_TO_EVERYONE','MUTUAL_FOLLOW_FRIENDS','FOLLOWER_OF_CREATOR']),
    comments: z.boolean(), duet: z.boolean(), stitch: z.boolean(), commercial: z.boolean() }),
  youtube: z.object({ target, privacy: z.enum(['private','unlisted','public']), madeForKids: z.boolean(),
    category: z.enum(['1','2','10','15','17','19','20','22','23','24','25','26','27','28','29']),
    title: z.string().trim().min(1).max(100) }),
  google_business_profile: z.object({ target, kind: z.enum(['standard','offer','event']) }),
  pinterest: z.object({ target, kind: z.enum(['standard','product']), title: z.string().trim().min(1).max(100) }),
}

export function savedChannelImages(post: CalendarPost, brand?: BrandData, channel?: Channel) {
  if (post.format === 'Reel') return []
  if (post.finishedPictures && brand) {
    const artifact = checkedArtwork(brand, post)
    return artifact ? channelArtworkUrls(artifact.urls, channel) : []
  }
  const image = post.generatedImageUrl || post.uploadedPhotoUrl
  return image?.startsWith('https://') ? [image] : []
}

export function checkedTitleChoices(post: CalendarPost, channel: Channel) {
  const texts = [post.innerCopyHeadline, ...getPublishText(post, channel).split(/\r?\n/)]
  return [...new Set(texts.map(text => text?.trim()).filter((text): text is string =>
    !!text && text.length <= 100 && !/[<>#]|https?:\/\/|www\./i.test(text)))]
}

export function channelFingerprint(brand: BrandData, post: CalendarPost, channel: Channel) {
  const offer = offerOnPost(readOffers(brand.brandInfo), post)
  return sha256(JSON.stringify([computePostTextFingerprint(post), getPublishText(post, channel), savedChannelImages(post, brand, channel),
    post.reel?.id, offer?.id, offer?.name, offer?.price, offer?.priceConfirmedAt, offer?.confirmedAt,
    targetFor(offer, 'listing'), targetFor(offer, 'booking'), offer?.claimsAllowed, offer?.window, offer?.noTracking]))
}

type ApprovalRow = { settings: ChannelSettings; grant_id: string; fingerprint: string }

export function checkChannelSettings(brand: BrandData, post: CalendarPost, row: ChannelConnection, candidate: unknown) {
  const { channel } = row
  if (!(post.platforms?.length ? [...post.platforms, post.platform] : [post.platform]).some(platform =>
    normalizePublishPlatformKey(platform) === channel)) throw new ChannelError('Choose this channel on the draft before publishing.')
  const result = settingsSchema[channel].safeParse(candidate)
  if (!result.success) throw new ChannelError('Review and complete the publishing options for ' + CHANNEL_NAMES[channel] + '.')
  const settings: ChannelSettings = result.data
  const picked = settings.target ?? row.chosen[0]
  if (!picked || !row.chosen.includes(picked)) throw new ChannelError('Choose a destination in Studio → Connectors & MCP.')
  if (settings.title && !checkedTitleChoices(post, channel).includes(settings.title)) {
    throw new ChannelError('Use a title from the checked headline or caption. Check any new wording before publishing.')
  }
  const privateNotice = visibilityNotice(channel)
  if (privateNotice && ['tiktok', 'youtube'].includes(channel) && !['SELF_ONLY','private'].includes(settings.privacy || '')) {
    throw new ChannelError(privateNotice + ' Approve the private setting before publishing.')
  }
  if (post.format === 'Reel' && channel === 'google_business_profile' || channel === 'youtube' && post.format !== 'Reel' ||
      post.format !== 'Reel' && !savedChannelImages(post, brand, channel).length) {
    throw new ChannelError(channel === 'youtube' ? 'Use a checked vertical reel for YouTube Shorts.' : 'Choose a checked photo or supported reel before publishing.')
  }
  const offer = offerOnPost(readOffers(brand.brandInfo), post)
  if (offer && settings.title) {
    const issue = offerCopyIssues(offer, post.offerSelection, settings.title)[0]
    if (issue) throw new ChannelError(issue)
  }
  const content: ChannelContent = { channel, target: picked, postId: post.id, text: getPublishText(post, channel),
    title: settings.title || '', images: savedChannelImages(post, brand, channel), video: post.reel, aiMade: false, offer, variantId: post.offerSelection?.variantId, settings }
  if (channel === 'google_business_profile') {
    const payload = businessPostPayload(content)
    if ('offer' in payload && payload.offer && offer) {
      const terms = payload.offer.termsConditions
      const issue = offerCopyIssues(offer, post.offerSelection, terms)[0] ||
        checkShouldPost({ text: terms, operationalAlerts: post.operationalAlerts }).find(issue => issue.severity === 'blocker')?.message
      if (issue) throw new ChannelError(issue)
    }
  }
  if (channel === 'pinterest') pinDetails(content)
  return { settings, content }
}

export async function approveChannelPost(admin: SupabaseClient, brand: BrandData, post: CalendarPost, row: ChannelConnection, candidate: unknown, preview: string, actor: string) {
  if (getVerificationStatus(post) !== 'passed') throw new ChannelError('Save and check this exact draft before approving the channel settings.')
  const fingerprint = channelFingerprint(brand, post, row.channel)
  if (preview !== fingerprint) throw new ChannelError('The draft or Offer changed. Refresh the preview and approve it again.')
  const { settings } = checkChannelSettings(brand, post, row, candidate)
  const saved = await admin.from('channel_post_settings').upsert({ brand_id: row.brand_id, post_id: post.id, channel: row.channel,
    grant_id: row.grant_id, fingerprint, settings, approved_by: actor, approved_at: new Date().toISOString() },
  { onConflict: 'brand_id,post_id,channel' })
  if (saved.error) throw new ChannelError('Could not save the publishing approval.')
}

export async function channelPostSettings(admin: SupabaseClient, brand: BrandData, post: CalendarPost, channel: Channel) {
  if (!channelEnabled(channel)) throw new ChannelError(CHANNEL_NAMES[channel] + ' is turned off.')
  const row = await readChannelConnection(admin, brand.id, channel)
  if (!row?.vault) throw new ChannelError(reconnectMessage(channel), 'revoked')
  const result = await admin.from('channel_post_settings').select('settings,grant_id,fingerprint')
    .match({ brand_id: brand.id, post_id: post.id, channel }).maybeSingle()
  if (result.error) throw new ChannelError('Channel publishing approval could not be read.')
  const approval = result.data as ApprovalRow | null
  if (!approval || approval.grant_id !== row.grant_id || approval.fingerprint !== channelFingerprint(brand, post, channel)) {
    throw new ChannelError('Review and approve the current post in its channel publishing settings.')
  }
  const checked = checkChannelSettings(brand, post, row, approval.settings)
  const key = sha256(JSON.stringify([approval.grant_id, approval.fingerprint, checked.content.target, checked.settings]))
  return { ...checked, key, grantId: row.grant_id }
}
