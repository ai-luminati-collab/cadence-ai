import { manualChatDelivery } from '@/lib/brand-chat/manual-delivery'
import type { SupabaseClient } from '@supabase/supabase-js'
import { continuityNote, permitsEvergreenContinuity } from '@/lib/brand-chat/evergreen'
import type { BrandData, CalendarPost } from '@/stores/brand'
import { getPublishText } from '@/lib/post-copy'
import { mergeCalendarPublishResult, normalizePublishPlatformKey, type CalendarPublishEntry, type PublishResult } from '@/lib/publish-contract'
import { executePublishRequest, type PublishServiceDeps } from '@/lib/publish-service'
import { MAX_LATE_MS } from '@/lib/schedule-contract'
import { approveTask, getTaskPostId } from '@/lib/task-lifecycle'
import { canUseAutopilot, needsServiceRecheck, pausePromotion, postType, activeAlertTexts, uninterruptedApprovals } from '@/lib/agents/autonomy-rules'
import { computePostTextFingerprint, getVerificationStatus } from '@/lib/verification-status'
import { isMomentSchedulePaused, pauseNote } from '@/lib/moments/safety'
import { hasAiOfferMedia, offerOnPost, recheckOffer } from '@/lib/offers/checks'
import { noteOfferHold } from '@/lib/offers/publish'
import type { ReelAsset } from '@/lib/reels/types'
import { readOffers, type Offer } from '@/lib/offers/catalog'
import { channelEnabled, CHANNEL_NAMES, isChannel, type Channel } from '@/lib/channels/catalog'
import { nextYouTubeQuotaWindow } from '@/lib/channels/youtube'
import { resolvePublishArtwork } from '@/lib/post-artwork'
import { sha256 } from './secret-box'

export interface DueRow {
  id: string
  brand_id: string
  post_id: string
  platform: string
  run_at: string
  text_hash: string
  image_urls: string[]
  created_by: string | null
  autopilot_type?: string | null
  autopilot_verified_hash?: string | null
  note?: string | null
  channel_approval?: string | null
}

export interface SchedulerDeps {
  readBrand: (brandId: string) => Promise<BrandData | null>
  updateBrand: (brandId: string, change: (doc: BrandData) => BrandData | null) => Promise<boolean>
  mayPublish: (row: DueRow) => Promise<boolean | string>
  autopilotAuthorized?: (row: DueRow) => Promise<boolean>
  publish: Pick<PublishServiceDeps, 'readBrandCookie' | 'claim' | 'finish' | 'fetchImpl'>
  sendChannel?: (row: DueRow, brand: BrandData, post: CalendarPost, channel: Channel, input: { ledgerId: string | null; text: string; aiMade: boolean }) => Promise<PublishResult>
  finishRow: (id: string, patch: { status: string; note: string | null; url: string | null; run_at?: string }) => Promise<void>
  checkedReel?: (brand: BrandData, post: CalendarPost) => Promise<ReelAsset | null>
  prepareOfferMedia?: (brandId: string, urls: string[]) => Promise<string[]>
  readOffer?: (brandId: string, offer: Offer) => Promise<Offer | null>
  now?: () => number
  prepareText?: (brandId: string, offer: Offer | undefined, postId: string, platform: string, text: string, catalog: Offer[]) => Promise<{ text: string; link?: string }>
  afterPublished?: (row: DueRow, post: CalendarPost, result: Extract<PublishResult, { status: 'published' }>, sentText?: string) => Promise<string | null>
  askReconnect?: (brandId: string, provider: 'meta' | 'linkedin', postId: string) => Promise<void>
}

export const scheduleHash = (post: CalendarPost, platform: string) => sha256(post.format === 'Reel' || isChannel(normalizePublishPlatformKey(platform)) ? JSON.stringify([getPublishText(post, platform), post.reel?.id, computePostTextFingerprint(post)]) : getPublishText(post, platform))

/** Publish one due post, but only if it is still exactly what was checked and scheduled. */
export async function runScheduledPost(row: DueRow, deps: SchedulerDeps): Promise<string> {
  const now = deps.now ? deps.now() : Date.now()
  const stop = async (note: string) => {
    await deps.finishRow(row.id, { status: 'needs_attention', note, url: null })
    return 'needs_attention'
  }
  if (now - Date.parse(row.run_at) > MAX_LATE_MS) return stop('The scheduled time was missed, so it was not sent late. Choose a new time.')
  const brand = await deps.readBrand(row.brand_id)
  const post = brand?.calendar?.find((p) => p.id === row.post_id)
  if (!brand || !post) return stop('This post is no longer in the calendar.')
  if (manualChatDelivery(row.brand_id, Boolean(post.chatMonth))) return stop('This post is ready for you to share yourself.')
  if (row.note === continuityNote && !permitsEvergreenContinuity({ ...brand, id: row.brand_id }, post))
    return stop('The evergreen backup is no longer in your approved delivery settings.')
  if (brand.chatOnboarding?.pause) return stop('Paused in BLANC. This post is held.')
  if (brand.chatOnboarding?.shareOnlyChannels?.includes(row.platform)) return stop('This channel is set to manual sharing.')
  if (isMomentSchedulePaused(brand, row.id)) return stop(pauseNote)
  if (pausePromotion(brand, post)) return stop('Sales and offers are paused while a service problem is open.')
  if (needsServiceRecheck(brand, post)) return stop('There is a new service alert. Check this draft again before scheduling.')
  if (row.autopilot_type) {
    const type = postType(post, brand)
    if (!canUseAutopilot(type) || type !== row.autopilot_type || brand.autonomy?.modes[type] !== 'autopilot' ||
      brand.autonomy.autopilotBy[type] !== row.created_by || uninterruptedApprovals(brand, type) < 10 ||
      activeAlertTexts(brand, post).length || computePostTextFingerprint(post) !== row.autopilot_verified_hash ||
      !await deps.autopilotAuthorized?.(row)) {
      return stop('Autopilot is paused for this draft. Review the draft and its settings.')
    }
  }
  if (scheduleHash(post, row.platform) !== row.text_hash) return stop('The text changed after it was scheduled. Check it and schedule again.')
  if (getVerificationStatus(post) !== 'passed') return stop('The post needs a fresh check before it can go out.')
  const permission = await deps.mayPublish(row)
  if (permission !== true) return stop(permission || 'The person who scheduled this may no longer publish for this brand.')

  const channel = normalizePublishPlatformKey(row.platform)
  const newChannel = isChannel(channel)
  if (newChannel && !channelEnabled(channel)) return stop(CHANNEL_NAMES[channel] + ' is turned off.')
  const reel = post.format === 'Reel' ? await deps.checkedReel?.({ ...brand, id: row.brand_id }, post) : undefined
  if (post.format === 'Reel' && (!reel || row.image_urls.length || (row.autopilot_type && !reel.approvedAt)))
    return stop('Render, verify and review the reel in Studio before scheduling.')
  const checked = reel ? { ...post, reel } : post
  const copy = getPublishText(checked, row.platform)
  const artwork = resolvePublishArtwork({ ...brand, id: row.brand_id }, checked, row.platform, row.image_urls)
  if (!artwork.ok) return stop(artwork.error)
  const hold = await recheckOffer(brand, { ...checked, offerAvailableAt: undefined }, copy, reel?.sourceUrls || artwork.sourceUrls, {
    now, autopilot: Boolean(row.autopilot_type), source: deps.readOffer ? offer => deps.readOffer!(row.brand_id, offer) : undefined,
  })
  if (hold) {
    await deps.updateBrand(row.brand_id, doc => noteOfferHold(doc, post, hold, now))
    return stop(hold)
  }

  const catalog = readOffers(brand.brandInfo)
  const offer = offerOnPost(catalog, post)
  let sentText: string | undefined
  if (newChannel && !row.channel_approval) return stop('Review this draft and approve its channel settings before scheduling.')
  const aiMade = () => Boolean(reel?.aiMade || hasAiOfferMedia(brand, post, artwork.sourceUrls) || newChannel && post.aiMadeVisual)
  const { body } = await executePublishRequest(
    { brandId: row.brand_id, postId: row.post_id, platform: row.platform, caption: getPublishText(post, row.platform), imageUrls: row.image_urls },
    { ...deps.publish, aiMade,
      guardContent: newChannel ? async () => null : undefined,
      sendChannel: newChannel && deps.sendChannel ? (ledgerId, text) =>
        deps.sendChannel!(row, { ...brand, id: row.brand_id }, checked, channel, { ledgerId, text, aiMade: aiMade() }) : undefined,
      video: () => reel || undefined,
      prepareText: deps.prepareText ? (text, platform) => deps.prepareText!(row.brand_id, offer, row.post_id, platform, text, catalog) : undefined,
      onSentText: text => { sentText = text },
      prepareMedia: !newChannel && !reel && deps.prepareOfferMedia && (channel === 'instagram' || offer && !artwork.artwork) ? urls => deps.prepareOfferMedia!(row.brand_id, urls) : undefined,
      authenticate: async () => ({ userId: row.created_by }) }
  )
  if ('error' in body) return stop(body.error)
  const result: PublishResult = body
  if (result.status === 'queued') {
    await deps.finishRow(row.id, { status: 'scheduled', run_at: nextYouTubeQuotaWindow(new Date(now)), note: result.message, url: null })
    return 'queued'
  }
  if (result.status === 'not_connected') {
    const provider = channel === 'linkedin' ? 'linkedin' : channel === 'instagram' || channel === 'facebook' ? 'meta' : null
    if (provider && deps.askReconnect) {
      await deps.askReconnect(row.brand_id, provider, row.post_id).catch(() => {})
      // Hold the post waiting (re-check in 30m) instead of failing when login expired.
      await deps.finishRow(row.id, {
        status: 'scheduled',
        run_at: new Date(now + 30 * 60_000).toISOString(),
        note: 'Waiting for you to reconnect your account.',
        url: null,
      })
      return 'waiting_reconnect'
    }
    return stop(result.message)
  }
  if (result.status === 'needs_media') return stop(result.message)

  const status = result.status === 'processing' ? 'unknown' : result.status
  const entry: CalendarPublishEntry =
    result.status === 'published'
      ? { status: 'published', at: new Date(now).toISOString(), externalId: result.externalId, url: result.url }
      : { status, at: new Date(now).toISOString() }
  await deps.updateBrand(row.brand_id, (doc) => ({
    ...doc,
    calendar: (doc.calendar || []).map((p) => (p.id === row.post_id ? { ...p, ...mergeCalendarPublishResult(p, row.platform, entry) } : p)),
    agencyTasks: (doc.agencyTasks || []).map((t) => (result.status === 'published' && getTaskPostId(t) === row.post_id ? approveTask(t) : t)),
  }))
  const notice = result.status === 'published' && sentText !== undefined ? await deps.afterPublished?.(row, checked, result, sentText).catch(() =>
    'The post was sent but its live version could not be checked.') : null
  await deps.finishRow(row.id, { status, note: notice || result.message, url: result.status === 'published' ? result.url : null })
  return result.status
}

/** Take due rows one at a time; the status change makes sure no two runs take the same one. */
export async function takeDueRow(admin: SupabaseClient, nowIso: string): Promise<DueRow | null> {
  const { data: due } = await admin.from('scheduled_posts').select('id').eq('status', 'scheduled').lte('run_at', nowIso).order('run_at').limit(5)
  const standard = 'id, brand_id, post_id, platform, run_at, text_hash, image_urls, created_by, note'
  const take = (id: string, columns: string) => admin.from('scheduled_posts')
    .update({ status: 'running', updated_at: nowIso }).eq('id', id).eq('status', 'scheduled').select(columns).maybeSingle()
  for (const { id } of due || []) {
    const optional = ', autopilot_type, autopilot_verified_hash'
    const broad = await take(id, standard + optional + ', channel_approval')
    if (broad.data) return broad.data as unknown as DueRow
    if (broad.error?.code !== '42703' && broad.error?.code !== 'PGRST204') continue
    const result = await take(id, standard + optional)
    if (result.data) return result.data as unknown as DueRow
    // Old databases continue to process only the manually scheduled shape.
    if (result.error?.code === '42703' || result.error?.code === 'PGRST204') {
      const legacy = await take(id, standard)
      if (legacy.data) return legacy.data as unknown as DueRow
    }
  }
  return null
}

export { normalizePublishPlatformKey }
