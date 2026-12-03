import { readOffers } from '@/lib/offers/catalog'
import { outgoingCaption } from '@/lib/sales/redirects'
import { workspaceAiFor } from '@/lib/billing/ai-usage'
import { automationPaused } from '@/lib/monitoring/automation'
import { brandPlanGate } from '@/lib/billing/limits'
import { brandMayRun } from '@/lib/billing/entitlements'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData } from '@/stores/brand'
import { inboxAccount, graphInbox, type WhatsAppTemplate } from './graph'
import { decodeInboxContent, openInboxText, sealInboxText } from './intake'
import { inboxDeliveryMode, sendInboxDelivery, type InboxAction } from './delivery'
import { checkInboxReply, type InboxDraft, type InboxGuardrail } from './replies'
import { canAutoReply, canAutoReplyType } from './trust'
import { approvedTemplateText } from './whatsapp'
import { inboxEnabled, inboxRetention, inboxSelect, type InboxMessage } from './types'
import { deliverGoogleReview, googleReviewRetention, safeGoogleReview } from './google-reviews'
import { graphId } from './webhook'

export type InboxTrustRow = { type: string; approvals: number; enabled_by: string | null }
export const inboxProblem = (error: string, status = 409) => ({ error, status })

export function storedInboxDraft(row: InboxMessage): InboxDraft | null {
  const raw = openInboxText(row, 'draft')
  if (!raw) return null
  return JSON.parse(raw) as InboxDraft
}

export async function readInboxBrand(admin: SupabaseClient, brand: string) {
  const [doc, rules, facts] = await Promise.all([
    admin.from('brand_documents').select('data,version,brands!inner(archived_at)').eq('brand_id', brand).is('brands.archived_at', null).maybeSingle(),
    admin.from('beliefs').select('polarity,statement').eq('brand_id', brand).eq('status', 'active')
      .in('kind', ['constitution', 'rule']).order('updated_at', { ascending: false }).limit(20),
    admin.from('beliefs').select('statement').eq('brand_id', brand).eq('status', 'active')
      .eq('kind', 'fact').eq('origin', 'user').eq('needs_review', false).order('updated_at', { ascending: false }).limit(30),
  ])
  if (doc.error || rules.error || facts.error || !doc.data?.data) return null
  const data = { ...(doc.data.data as BrandData), id: brand }
  if (!data.brandInfo) return null
  const confirmedOwnerFacts = [...new Set([...(data.brandInfo.confirmedOwnerFacts || []), ...facts.data.map(fact => String(fact.statement))])]
  return { brand: { ...data, brandInfo: { ...data.brandInfo, confirmedOwnerFacts } },
    version: Number(doc.data.version), guardrails: (rules.data || []) as InboxGuardrail[] }
}

export async function readInboxMessage(admin: SupabaseClient, brand: string, id: string) {
  const result = await admin.from('inbox_messages').select(inboxSelect).eq('brand_id', brand).eq('id', id)
    .gte('received_at', new Date(Date.now() - inboxRetention).toISOString()).maybeSingle()
  return (result.data as unknown as InboxMessage | null) || null
}

export function inboxContext(row: InboxMessage) {
  return { type: row.type || 'other', language: row.language || 'und', offerId: row.offer_id, variantId: row.variant_id }
}

export async function submitInboxReply(admin: SupabaseClient, row: InboxMessage, input: {
  action: InboxAction; actor?: string; text?: string; template?: WhatsAppTemplate; templateText?: string; consent?: boolean
}) {
  if (!inboxEnabled() || row.status !== 'review') return inboxProblem('This item is no longer awaiting review.')
  const { thread } = row
  const inbound = decodeInboxContent(row)
  const draft = storedInboxDraft(row)
  const google = thread.platform === 'google_business_profile'
  if (google && (input.action !== 'reply' || Date.now() - Date.parse(row.received_at) >= googleReviewRetention)) {
    return inboxProblem('Google reviews support public replies within the Inbox retention window.')
  }
  if (!inbound) return inboxProblem('This message is no longer available.')
  const automatic = !input.actor
  const chooseMode = (templates?: WhatsAppTemplate[], receivedAt = row.received_at) => inboxDeliveryMode({
    platform: thread.platform, surface: thread.surface, action: input.action, approved: !automatic,
    now: Date.now(), inboundAt: thread.last_inbound_at, receivedAt, template: input.template, templates,
  })
  let text = (input.text ?? draft?.text ?? '').trim()
  const billing = await brandMayRun(admin, row.brand_id)
  if (!billing.ok) return inboxProblem(billing.reason)
  if (automatic) {
    if (await automationPaused(admin, row.brand_id)) return inboxProblem('Automation is paused for this brand.')
    const budget = await workspaceAiFor(admin, row.brand_id).catch(() => ({ blocked: 'The AI budget could not be checked.' }))
    if (budget?.blocked) return inboxProblem(budget.blocked)
    const limit = await brandPlanGate(admin, row.brand_id, 'inboxAutoSend')
    if (limit) return inboxProblem(limit)
    if (input.action !== 'reply' || !draft || !canAutoReplyType(row.type) ||
        (google && !safeGoogleReview(inbound.stars, inbound.text, text))) return inboxProblem('This reply needs approval.')
    const trust = await admin.from('inbox_reply_trust').select('approvals,enabled_by').eq('brand_id', row.brand_id).eq('type', row.type).maybeSingle()
    if (!canAutoReply({ type: row.type, approvals: trust.data?.approvals || 0, enabled: Boolean(trust.data?.enabled_by),
      consecutive: thread.consecutive_auto, elapsed: Date.now() - Date.parse(thread.surface === 'comment' ? row.received_at : thread.last_inbound_at),
      human: Boolean(thread.human_requested_at), incoming: inbound.text, reply: text,
      personal: row.personal || draft.personal, complaint: row.complaint, checked: true })) return inboxProblem('This reply needs approval.')
  }
  if (input.action !== 'template') {
    const early = chooseMode()
    if ('error' in early) return inboxProblem(early.error)
  }
  const account = google ? null : await inboxAccount(admin, row.brand_id, thread.platform)
  if (!google && (!account || account.id !== thread.account_id)) return inboxProblem('Connect the inbox account that received this message.')
  let receivedAt = row.received_at
  if (input.action === 'private') {
    if (!graphId(inbound.eventId)) return inboxProblem('This comment could not be verified.')
    const result = await graphInbox<{ timestamp?: string }>(account!.token, inbound.eventId + '?fields=timestamp')
    if (!result.ok || !result.data.timestamp) return inboxProblem('The comment’s original timestamp could not be verified.')
    receivedAt = result.data.timestamp
  }
  if (input.action === 'template') {
    if (!input.template || !input.consent || !input.templateText) return inboxProblem('Review the approved template and confirm permission to contact this customer.')
    const approved = await approvedTemplateText(account!, input.template)
    if (!approved || approved !== input.templateText) return inboxProblem('This template changed or is no longer approved. Review it again.')
    text = approved
  }
  const isModeration = input.action === 'hide' || input.action === 'delete'
  let checkedVersion: number | null = null
  let offer: ReturnType<typeof readOffers>[number] | undefined
  if (!isModeration) {
    if (!text) return inboxProblem('Enter a reply before approving.')
    const evidence = await readInboxBrand(admin, row.brand_id)
    if (!evidence || !await checkInboxReply(evidence.brand, inboxContext(row), thread.platform, text, Date.now(), { ...evidence, ownerWroteIt: !automatic && input.text !== undefined && input.text.trim() !== draft?.text }))
      return inboxProblem('This reply did not pass the saved fact and safety checks.')
    checkedVersion = evidence.version
    offer = readOffers(evidence.brand.brandInfo).find(item => item.id === row.offer_id)
  }
  const selected = chooseMode(account?.templates, receivedAt)
  if ('error' in selected) return inboxProblem(selected.error)
  const { mode } = selected
  const claimed = await admin.rpc('inbox_claim_send', { p_brand: row.brand_id, p_id: row.id, p_mode: mode, p_auto: automatic,
    p_actor: input.actor || null, p_draft: row.draft_enc, p_version: checkedVersion })
  if (claimed.error || claimed.data !== true) return inboxProblem('The reply window, saved facts, permissions, or review status changed. Refresh the inbox.')
  const finish = async (status: 'review' | 'sent' | 'moderated' | 'uncertain', note: string | null) => admin.rpc('inbox_finish_send', {
    p_brand: row.brand_id, p_id: row.id, p_status: status,
    p_content: status === 'sent' ? sealInboxText(row, text, 'sent') : null, p_note: note, p_auto: automatic,
    p_approval: !automatic && Boolean(draft && text === draft.text && mode !== 'template'),
    p_learn: !google && !automatic && Boolean(draft && text !== draft.text && mode !== 'template'),
  })
  if (automatic) {
    const fresh = await readInboxMessage(admin, row.brand_id, row.id)
    const setting = await admin.from('inbox_reply_trust').select('enabled_by').eq('brand_id', row.brand_id).eq('type', row.type).maybeSingle()
    if (!fresh || !setting.data?.enabled_by || fresh.thread.human_requested_at || fresh.thread.last_inbound_id !== row.id) {
      await finish('review', null)
      return inboxProblem('This reply needs approval.')
    }
  }
  const outgoing = offer && mode !== 'template'
    ? await outgoingCaption(admin, row.brand_id, offer, row.sales_post_id || null, thread.platform, text, true).catch(() => text) : text
  const result = google ? await deliverGoogleReview(admin, row.brand_id, thread.account_id, inbound.parentId || '', row.received_at, outgoing)
    : await sendInboxDelivery(account!, thread.platform, mode, inbound, outgoing, input.template)
  const status = result.ok ? isModeration ? 'moderated' : 'sent' : result.ambiguous ? 'uncertain' : 'review'
  const note = status === 'uncertain' ? 'The platform did not confirm this action. Check the original inbox before taking another action.'
    : status === 'review' ? ('note' in result && typeof result.note === 'string' ? result.note : 'The platform refused this action. Check the channel connection and permissions.') : null
  const saved = await finish(status, note)
  if (saved.error || saved.data !== true || status === 'uncertain') return inboxProblem('The action could not be confirmed. Check the original inbox before retrying.')
  return result.ok ? { ok: true as const } : inboxProblem(note!)
}
