import type { SupabaseClient } from '@supabase/supabase-js'
import { automationPaused } from '@/lib/monitoring/automation'
import { monitorEvent, withWorkerTelemetry } from '@/lib/monitoring/telemetry'
import { monthlyBudgetMessage, reserveJobAi, workspaceAiFor } from '@/lib/billing/ai-usage'
import { agentBudget } from '@/lib/agents/ai-budget'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { decodeInboxContent, openInboxText, sealInboxText } from './intake'
import { replyPostId } from '@/lib/sales/redirects'
import { readOffers } from '@/lib/offers/catalog'
import { draftInboxReply } from './replies'
import { isInboxLead, understandInbox } from './understanding'
import { verifyInboxReach, updateInboxComplaintAlert } from './signals'
import { inboxContext, readInboxBrand, readInboxMessage, storedInboxDraft, submitInboxReply } from './service'
import { inboxEditPattern, recordInboxEdit } from './feedback'
import { GOOGLE_REVIEW_THANKS, GOOGLE_REVIEW_TYPE, pollGoogleReviews, safeGoogleReview } from './google-reviews'
import { channelEnabled } from '@/lib/channels/catalog'
import { pollInboxComments } from './poll'
import { inboxEnabled, inboxRetention, type InboxMessage } from './types'

export const processInboxMessage = withWorkerTelemetry('inbox', async (admin: SupabaseClient, id: string, deadline: number = Date.now() + 160_000) => {
  if (!inboxEnabled() || Date.now() >= deadline) return
  const started = new Date().toISOString()
  const claim = await admin.from('inbox_messages').update({ status: 'processing', processing_at: started })
    .eq('id', id).eq('status', 'queued').select('brand_id').maybeSingle()
  if (!claim.data) return
  const brandId = claim.data.brand_id as string
  const update = (change: Record<string, unknown>) => admin.from('inbox_messages').update(change)
    .eq('id', id).eq('brand_id', brandId).eq('status', 'processing').eq('processing_at', started).select('id').maybeSingle()
  const finish = (owner_note: string) => update({ status: 'review', processing_at: null, draft_enc: null, owner_note })
  let runId: string | undefined
  try {
    if (await automationPaused(admin, brandId)) {
      await finish('Automation is paused for this brand. Review this message manually.')
      return
    }
    const monthly = await workspaceAiFor(admin, brandId)
    if (monthly?.blocked) {
      await finish(monthly.blocked)
      return
    }
    const row = await readInboxMessage(admin, brandId, id)
    const content = row && decodeInboxContent(row)
    const evidence = await readInboxBrand(admin, brandId)
    if (!row || !content || !evidence) {
      await finish('The message or saved brand facts could not be read.')
      return
    }
    const run = await admin.from('agent_runs').insert({ brand_id: brandId, agent: 'inbox',
      window_key: id + ':' + started, status: 'running' }).select('id').single()
    if (!run.data) {
      await finish('Inbox drafting is unavailable. Review or try drafting again.')
      return
    }
    runId = run.data.id as string
    const budget = { exhausted: false, deadline,
      reserve: (cost: number) => reserveJobAi(admin, brandId, run.data.id, cost),
    }
    await agentBudget.run(budget, async () => {
      const now = new Date()
      const google = row.thread.platform === 'google_business_profile'
      if (google && !channelEnabled('google_business_profile')) {
        await finish('Google Business Profile is turned off.')
        return
      }
      const label = await understandInbox(content.text, evidence.brand)
      if (google) {
        label.personal ||= !safeGoogleReview(content.stars, content.text, GOOGLE_REVIEW_THANKS)
        label.type = GOOGLE_REVIEW_TYPE
      }
      const postId = await replyPostId(admin, brandId, row.thread.platform, content.parentId, content.adId).catch(() => null)
      const post = postId && evidence.brand.calendar?.find(item => item.id === postId)
      const referralOffer = post && readOffers(evidence.brand.brandInfo).find(offer =>
        offer.id === post.offerSelection?.offerId && offer.confirmedAt && !offer.removedAt)
      if (!label.offerId && referralOffer) {
        label.offerId = referralOffer.id
        label.variantId = post ? post.offerSelection?.variantId || null : null
      }
      if (label.human) await admin.from('inbox_threads').update({ human_requested_at: started })
        .eq('id', row.thread_id).eq('brand_id', brandId).is('human_requested_at', null)
      const recorded = await update({
        type: label.type, language: label.language, urgency: label.urgency, offer_id: label.offerId, variant_id: label.variantId,
        personal: label.personal || Boolean(content.nonText), lead: isInboxLead(label), complaint: label.complaint,
        high_reach: label.complaint && row.thread.surface === 'comment' && await verifyInboxReach(admin, evidence.brand, row.thread.platform, row.thread.account_id, content.parentId),
      })
      if (!recorded.data) return
      if (postId && referralOffer && referralOffer.id === label.offerId && !referralOffer.noTracking) {
        await update({ sales_post_id: postId })
      }
      if (label.complaint) await updateInboxComplaintAlert(admin, evidence.brand, now)
      const draft = await draftInboxReply(evidence.brand, label, row.thread.platform,
        google ? (content.text || 'Rating only.') + ' (' + content.stars + ' stars)' : content.text, +now, {
          ...evidence, safeReviewThanks: google && safeGoogleReview(content.stars, content.text, GOOGLE_REVIEW_THANKS),
        })
      const saved = await update({ status: 'review', processing_at: null,
        draft_enc: draft.draft ? sealInboxText(row, JSON.stringify(draft.draft), 'draft') : null,
        personal: label.personal || Boolean(content.nonText || draft.draft?.personal),
        owner_note: budget.exhausted ? 'The daily drafting budget has been reached. Review or try drafting again.' : draft.note || null })
      if (saved.data && draft.draft && !label.human && !label.personal && !label.complaint && !content.nonText) {
        const fresh = await readInboxMessage(admin, brandId, id)
        if (fresh) await submitInboxReply(admin, fresh, { action: 'reply' })
      }
    })
    await admin.from('agent_runs').update({ status: budget.exhausted ? 'blocked' : 'completed', finished_at: new Date().toISOString(),
      summary: budget.exhausted ? 'The daily inbox drafting budget has been reached.' : 'Inbox review prepared.' }).eq('id', runId)
  } catch (error) {
    if (!(error instanceof Error && error.message === monthlyBudgetMessage)) await monitorEvent('worker_error', 'inbox', brandId, admin)
    await finish(error instanceof Error && error.message === monthlyBudgetMessage ? monthlyBudgetMessage : 'The draft could not be prepared. Review or try drafting again.')
    if (runId) await admin.from('agent_runs').update({ status: 'failed', finished_at: new Date().toISOString(),
      summary: 'Inbox review could not be prepared.' }).eq('id', runId)
  }
})

export async function learnInboxReply(admin: SupabaseClient, brand: string, id: string) {
  const row = await readInboxMessage(admin, brand, id)
  if (!row?.learning_pending || row.status !== 'sent') return
  const before = storedInboxDraft(row)?.text
  const after = openInboxText(row, 'sent')
  if (!before || !after || before === after) return
  if (await automationPaused(admin, brand) || (await workspaceAiFor(admin, brand))?.blocked) return
  const pattern = await inboxEditPattern(before, after)
  const saved = await updateBrandDocument(brand, latest => recordInboxEdit(latest, id, new Date(), pattern))
  if (saved) await admin.from('inbox_messages').update({ learning_pending: false }).eq('brand_id', brand).eq('id', id)
}

export async function runInboxMaintenance(admin: SupabaseClient, now: Date, deadline = Date.now() + 175_000) {
  // Retention still runs after access to Inbox has been switched off.
  const expired = await admin.rpc('inbox_expire_content')
  if (!inboxEnabled() || expired.error) return
  const stale = new Date(+now - 6 * 60_000).toISOString()
  await Promise.all([
    admin.from('inbox_messages').update({ status: 'queued', processing_at: null }).eq('status', 'processing').lt('processing_at', stale),
    admin.from('inbox_messages').update({ status: 'uncertain', processing_at: null,
      owner_note: 'The platform did not confirm this action. Check the original inbox.' }).eq('status', 'sending').lt('processing_at', stale),
  ])
  const learning = async () => {
    const edited = await admin.from('inbox_messages').select('id,brand_id').eq('learning_pending', true).limit(15)
    for (const row of edited.data || []) {
      if (Date.now() >= deadline - 12_000) break
      await learnInboxReply(admin, row.brand_id, row.id).catch(() => undefined)
    }
  }
  const poll = async () => {
    for (let offset = 0; Date.now() < deadline - 20_000; offset += 30) {
      const connected = await admin.from('brand_connections').select('brand_id,brands!inner(archived_at)')
        .eq('provider', 'meta').is('brands.archived_at', null).order('brand_id').range(offset, offset + 29)
      for (const { brand_id } of connected.data || []) {
        if (Date.now() >= deadline - 15_000) break
        await pollInboxComments(admin, brand_id, now, Math.min(deadline - 12_000, Date.now() + 30_000)).catch(() => undefined)
      }
      if (!connected.data || connected.data.length < 30) break
    }
  }
  const processPending = async () => {
    for (let batch = 0; batch < 6 && Date.now() < deadline - 15_000; batch++) {
      const queued = await admin.from('inbox_messages').select('id').eq('status', 'queued')
        .gte('received_at', new Date(+now - inboxRetention).toISOString()).order('received_at').limit(4)
      if (!queued.data?.length) break
      await Promise.allSettled(queued.data.map(row => processInboxMessage(admin, row.id, deadline)))
    }
  }
  await Promise.allSettled([poll(), pollGoogleReviews(admin, now, deadline - 20_000), learning(), processPending()])
  if (Date.now() < deadline - 15_000) await processPending()
  if (Date.now() >= deadline - 10_000) return
  const recent = await admin.from('inbox_messages').select('brand_id').eq('complaint', true)
    .gte('received_at', new Date(+now - 86_400_000).toISOString()).order('received_at', { ascending: false }).limit(300)
  for (const brandId of new Set((recent.data || []).map(row => row.brand_id as string))) {
    if (Date.now() >= deadline - 5000) break
    const evidence = await readInboxBrand(admin, brandId)
    if (evidence) await updateInboxComplaintAlert(admin, evidence.brand, new Date())
  }
}

export function inboxOwnerView(row: InboxMessage) {
  const inbound = decodeInboxContent(row)
  const draft = storedInboxDraft(row)
  return { id: row.id, threadId: row.thread_id, platform: row.thread.platform, surface: row.thread.surface,
    receivedAt: row.received_at, lastInboundAt: row.thread.last_inbound_at, status: row.status, ...inboxContext(row),
    urgency: row.urgency, human: Boolean(row.thread.human_requested_at), note: row.owner_note,
    message: inbound?.text || '', attachment: Boolean(inbound?.nonText), draft: draft?.text, sources: draft?.sources || [],
    stars: inbound?.stars, attribution: inbound?.attribution, sent: openInboxText(row, 'sent'), deliveryMode: row.delivery_mode }
}
