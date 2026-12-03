import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData, CalendarPost } from '@/stores/brand'
import { mergeCalendarPublishResult, type PublishResult } from '@/lib/publish-contract'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { deliveredArtwork } from '@/lib/post-artwork'
import { prepareOfferMedia } from '@/lib/offers/publish'
import { addAgentItems } from '@/lib/agents/state'
import { CHANNEL_NAMES, channelEnabled, visibilityNotice, type Channel } from './catalog'
import { channelAccess, channelProblem, reconnectMessage } from './connections'
import { ChannelError } from './http'
import { submitTikTok, checkTikTok } from './tiktok'
import { submitYouTube, checkYouTube, youtubeLimit } from './youtube'
import { submitBusinessPost, checkBusinessPost } from './google-business'
import { submitPinterest, checkPinterest } from './pinterest'
import { channelPostSettings } from './post'
import type { ChannelContent, ChannelSubmission, DeliveryCheck, ExpectedDelivery } from './types'

function submit(admin: SupabaseClient, content: ChannelContent, token: string): Promise<ChannelSubmission> {
  switch (content.channel) {
    case 'tiktok': return submitTikTok(content, token)
    case 'youtube': return submitYouTube(content, token, async () => {
      const reservation = await admin.rpc('reserve_youtube_upload', { p_limit: youtubeLimit() })
      if (reservation.error) throw new ChannelError('YouTube quota could not be checked. Try again shortly.')
      return reservation.data === true
    })
    case 'google_business_profile': return submitBusinessPost(content, token)
    case 'pinterest': return submitPinterest(content, token)
  }
}

const check = { tiktok: checkTikTok, youtube: checkYouTube, google_business_profile: checkBusinessPost, pinterest: checkPinterest }

export async function deliverChannel(admin: SupabaseClient, brand: BrandData, post: CalendarPost, channel: Channel, input: {
  ledgerId: string | null; text: string; aiMade: boolean; approval?: string; scheduleId?: string; queued: () => Promise<boolean>
}): Promise<PublishResult> {
  const platform = CHANNEL_NAMES[channel]
  if (!input.ledgerId) return { status: 'failed', platform, message: 'Publishing storage is unavailable. No post was sent.' }
  let access: Awaited<ReturnType<typeof channelAccess>> | undefined
  let savedSubmission = false
  try {
    const approval = await channelPostSettings(admin, brand, post, channel)
    if (input.approval && approval.key !== input.approval) throw new ChannelError('Publishing options changed. Review and schedule this post again.')
    const composed = deliveredArtwork(brand, post, channel, approval.content.images)
    const images = approval.content.images.length && (!composed || channel === 'tiktok')
      ? await prepareOfferMedia(brand.id, approval.content.images, channel === 'pinterest' ? 'pin' : undefined)
      : approval.content.images
    access = await channelAccess(admin, brand.id, channel)
    if (access.row.grant_id !== approval.grantId || !access.row.chosen.includes(approval.content.target)) {
      throw new ChannelError('The channel destination changed. Review and approve this post again.')
    }
    const content = { ...approval.content, text: input.text, images, aiMade: input.aiMade }
    const started = await admin.from('channel_deliveries').insert({ ledger_id: input.ledgerId, brand_id: brand.id, post_id: post.id,
      channel, grant_id: access.row.grant_id, ai_made: content.aiMade, schedule_id: input.scheduleId,
      expected: {}, next_check: new Date(Date.now() + 60_000).toISOString() })
    if (started.error) throw new ChannelError('Could not record this delivery. No post was sent.')
    const result = await submit(admin, content, access.tokens.access)
    savedSubmission = true
    const note = [result.notice, 'BLANC is waiting for ' + platform + ' to confirm delivery.'].filter(Boolean).join(' ')
    const recorded = await admin.from('channel_deliveries').update({ provider_id: result.id, expected: result.expected, note })
      .eq('ledger_id', input.ledgerId)
    if (recorded.error) throw new ChannelError('The provider accepted the post, but BLANC could not save its progress. Check the provider before retrying.', '', true)
    await channelProblem(admin, access.row, null)
    return { status: 'processing', platform, message: note }
  } catch (error) {
    const problem = error instanceof ChannelError ? error : new ChannelError('The channel request could not finish. Check the account and try again.')
    const revoked = problem.code === 'revoked'
    const uncertain = problem.uncertain || savedSubmission
    if (access) await channelProblem(admin, access.row, problem.message, revoked)
    await admin.from('channel_deliveries').update({ note: problem.message, ...(uncertain ? {} : { completed_at: new Date().toISOString() }) })
      .eq('ledger_id', input.ledgerId)
    if (channel === 'youtube' && problem.code === 'quota' && await input.queued()) {
      return { status: 'queued', platform, message: problem.message }
    }
    return { status: uncertain ? 'unknown' : revoked ? 'not_connected' : 'failed', platform, message: problem.message }
  }
}

type Pending = { ledger_id: string; brand_id: string; post_id: string; channel: Channel; provider_id: string;
  grant_id: string; expected: ExpectedDelivery; next_check: string; note: string | null }

export async function pollChannelDeliveries(admin: SupabaseClient, now: Date, deadline = Date.now() + 65_000) {
  const due = await admin.from('channel_deliveries').select('*,brands!inner(archived_at)').lte('next_check', now.toISOString())
    .is('completed_at', null).not('provider_id', 'is', null).is('brands.archived_at', null).order('next_check').limit(40)
  for (const row of (due.data || []) as Pending[]) {
    if (Date.now() > deadline - 13_000) break
    const platform = CHANNEL_NAMES[row.channel]
    const lease = new Date(Date.now() + 120_000).toISOString()
    const claim = await admin.from('channel_deliveries').update({ next_check: lease }).eq('ledger_id', row.ledger_id)
      .eq('next_check', row.next_check).is('completed_at', null).select('ledger_id').maybeSingle()
    if (claim.error || !claim.data) continue
    if (!channelEnabled(row.channel)) continue
    let result: DeliveryCheck
    let access: Awaited<ReturnType<typeof channelAccess>> | undefined
    try {
      access = await channelAccess(admin, row.brand_id, row.channel)
      if (access.row.grant_id !== row.grant_id) throw new ChannelError('The account changed while ' + platform + ' was processing the post.', 'changed')
      result = await check[row.channel](row.provider_id, access.tokens.access, row.expected)
    } catch (error) {
      const lost = error instanceof ChannelError && ['revoked','changed'].includes(error.code)
      const note = lost ? 'BLANC cannot check this post after the connection changed. Check ' + platform + ' directly.'
        : 'BLANC is still waiting to confirm delivery on ' + platform + '.'
      await admin.from('channel_deliveries').update({ note }).eq('ledger_id', row.ledger_id)
      if (lost && access && error instanceof ChannelError && error.code === 'revoked') {
        await channelProblem(admin, access.row, reconnectMessage(row.channel), true)
      }
      continue
    }
    if (result.status === 'pending') {
      const notice = visibilityNotice(row.channel)
      await admin.from('channel_deliveries').update({ note: [notice, result.message].filter(Boolean).join(' ') }).eq('ledger_id', row.ledger_id)
      continue
    }
    const published = result.status === 'published' ? result : null
    const mismatch = published && published.comparison === 'different'
    const note = mismatch ? result.message + ' The live details differ from the checked draft. Open the platform to review.' : result.message
    const settled = await admin.rpc('finish_channel_delivery', { p_id: row.ledger_id, p_status: result.status,
      p_external: published?.externalId ?? null, p_url: published?.url ?? null, p_note: note })
    if (settled.error || settled.data !== true) continue
    await channelProblem(admin, access.row, published ? null : note)
    await updateBrandDocument(row.brand_id, doc => {
      const post = doc.calendar?.find(item => item.id === row.post_id)
      if (!post) return null
      const entry = { status: published ? 'published' as const : 'failed' as const, at: new Date().toISOString(),
        ...(published ? { externalId: published.externalId, url: published.url } : {}) }
      const updated = { ...doc, calendar: (doc.calendar || []).map(item => item.id === row.post_id
        ? { ...item, ...mergeCalendarPublishResult(item, row.channel, entry) } : item) }
      return !published || mismatch ? addAgentItems(updated, [{ id: 'channel-delivery:' + row.ledger_id,
        agent: 'safety', createdAt: entry.at, postId: row.post_id, summary: note }]) : updated
    })
  }
}
