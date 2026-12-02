import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData, CalendarPost } from '@/stores/brand'
import { getConnection } from '@/lib/server/connections'
import { mergeAgentCalendar } from '@/lib/agent-calendar-merge'
import { normalizePlatformFormat } from '@/lib/qc-gate'
import { produceStage2PostSpecialist } from '@/lib/specialist-agents'
import { reconcilePostTasks } from '@/lib/task-lifecycle'
import { occupiedDays } from './plan'
import { inboxEnabled } from '@/lib/inbox/types'
import { addAgentItems } from './state'
import { activeAlertTexts, type OperationalAlert, type OperationalIssue } from './autonomy-rules'

const complaintPatterns: ReadonlyArray<[OperationalIssue, RegExp, string]> = [
  ['shipping', /(?:\b(?:order|parcel|delivery|shipment)\b.{0,45}\b(?:late|delayed|missing|not arrived|not shipped|still waiting)\b|\b(?:still waiting|not received|where is)\b.{0,30}\b(?:order|parcel|delivery)\b)/iu, 'Customers reported delayed or missing orders.'],
  ['inventory', /\b(?:out of stock|sold out|never in stock|can.t find.{0,30}in stock)\b/iu, 'Customers reported a stock problem.'],
  ['refunds', /\b(?:refund|money back)\b.{0,40}\b(?:pending|delayed|not received|still waiting|not issued)\b|\b(?:where is|waiting for|no)\b.{0,20}\brefund\b/iu, 'Customers reported a refund problem.'],
  ['checkout', /\b(?:checkout|payment)\b.{0,35}\b(?:broken|down|failed|fails|not working|won.t load)\b|\b(?:can.t|cannot|unable to)\s+(?:pay|check out|checkout)\b/iu, 'Customers reported trouble at checkout.'],
]

export function detectComplaint(text: string) {
  const rule = complaintPatterns.find(([, pattern]) => pattern.test(text))
  return rule ? { kind: rule[0], title: rule[2] } : null
}

type CommentRecord = { id?: string; text?: string; message?: string; timestamp?: string; created_time?: string }

async function readComments(platform: string, media: string, token: string, transport: typeof fetch): Promise<CommentRecord[]> {
  if (!/^[\d_]+$/.test(media)) return []
  const fields = platform === 'instagram' ? 'id,text,timestamp' : 'id,message,created_time'
  const response = await transport('https://graph.facebook.com/v22.0/' + media + '/comments?' +
    new URLSearchParams({ fields, limit: '20' }), {
    headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(6000),
  }).catch(() => null)
  if (!response?.ok) return []
  const payload = await response.json().catch(() => null)
  return Array.isArray(payload?.data) ? payload.data : []
}

export function newOperationalSignals(existing: OperationalAlert[], replies: Array<{ comment: CommentRecord; source?: string }>, now: Date) {
  const known = new Set(existing.map(alert => alert.id))
  const open = new Set(existing.filter(alert => !alert.clearedAt).map(alert => alert.kind))
  const cleared = new Map<OperationalIssue, number>()
  for (const issue of existing) {
    if (issue.clearedAt) cleared.set(issue.kind, Math.max(cleared.get(issue.kind) || 0, Date.parse(issue.clearedAt)))
  }
  return replies.flatMap(({ comment, source }) => {
    if (!comment?.id || !/^[\w-]{1,100}$/.test(comment.id) || known.has(comment.id)) return []
    const time = Date.parse(comment.timestamp || comment.created_time || '')
    if (!Number.isFinite(time) || time > now.getTime() || time < now.getTime() - 7 * 86_400_000) return []
    const detected = detectComplaint(comment.text || comment.message || '')
    if (!detected || open.has(detected.kind) || time <= (cleared.get(detected.kind) || 0)) return []
    known.add(comment.id)
    open.add(detected.kind)
    return [{ ...detected, id: comment.id, source, observedAt: new Date(time).toISOString(), recordedAt: now.toISOString() } satisfies OperationalAlert]
  })
}

export function clearOperationalSignal(brand: BrandData, id: string, at: string) {
  if (!brand.operationalSignals?.some(signal => signal.id === id && !signal.clearedAt)) return null
  return { ...brand, operationalSignals: brand.operationalSignals.map(signal => signal.id === id ? { ...signal, clearedAt: at } : signal) }
}

export async function runSafety(brand: BrandData, now: Date, admin: SupabaseClient, transport: typeof fetch = fetch) {
  if (inboxEnabled()) return { summary: 'Complaint signals are handled by Inbox.' }
  if (!brand.brandInfo) return { summary: 'No brand profile.' }
  const connection = await getConnection(brand.id, 'meta')
  if (!connection) return { summary: 'No connected Meta account.' }
  const ledger = await admin.from('publish_ledger').select('external_id, platform, url').eq('brand_id', brand.id)
    .eq('status', 'published').in('platform', ['instagram','facebook'])
    .gt('finished_at', new Date(now.getTime() - 30 * 86_400_000).toISOString()).order('finished_at', { ascending: false }).limit(6)
  if (ledger.error) return { summary: 'Comments are unavailable.' }
  const replies: Array<{ comment: CommentRecord; source?: string }> = []
  for (const post of ledger.data || []) {
    if (!post.external_id) continue
    const comments = await readComments(post.platform, post.external_id, connection.accessToken, transport)
    replies.push(...comments.map(comment => ({ comment, source: typeof post.url === 'string' && post.url.startsWith('https://') ? post.url : undefined })))
  }
  const alerts = newOperationalSignals(brand.operationalSignals || [], replies, now)
  if (!alerts.length) return { summary: 'No new operational complaints.' }
  // Pause via the brand alert before attempting to draft, including when the model is over budget.
  const { updateBrandDocument } = await import('@/lib/server/brand-document')
  const created = now.toISOString()
  const saved = await updateBrandDocument(brand.id, live => {
    const additions = newOperationalSignals(live.operationalSignals || [], replies, now)
    if (!additions.length) return null
    return addAgentItems({ ...live, operationalSignals: [...(live.operationalSignals || []), ...additions] },
      additions.map(alert => ({ id: 'alert:' + alert.id, agent: 'safety', summary: alert.title + ' Sales and offers are paused.',
        createdAt: created, source: alert.source, alertId: alert.id })))
  })
  if (!saved) throw new Error('The operational alerts could not be saved.')
  const platform = brand.brandInfo.platforms?.[0]
  if (!platform) return { summary: 'Sales and offers are paused.' }
  const format = normalizePlatformFormat(platform, 'Static')
  const draft: CalendarPost = {
    id: 'service-update:' + alerts[0].id, date: now.toISOString().slice(0, 10), platform: format.platform, format: format.format,
    pillar: 'Customer update', topic: 'An honest update on reported service problems', operationalAlerts: [
      ...activeAlertTexts(brand), ...alerts.map(alert => alert.title),
    ],
    serviceFacts: alerts.map(alert => alert.title), productionStatus: 'queued',
  }
  const result = await produceStage2PostSpecialist({
    brandInfo: brand.brandInfo, claimBank: brand.claimBank, inhibitedClaims: brand.inhibitedClaims,
    post: draft, interactive: false,
    revisionInstruction: 'Acknowledge only the verified reports and thank customers for telling you. Do not promise a response, resolution date, refund or action unless supplied. Omit discounts and promotion.',
  })
  if (!result.ok) return { summary: 'Sales and offers are paused. The service draft needs attention.' }
  if (result.ok) {
    const asset = result.data
    Object.assign(draft, {
      outerCaption: asset.outerCaption, innerCopyHeadline: asset.innerCopyHeadline, innerCopySubcopy: asset.innerCopySubcopy,
      platformCaptions: asset.platformCaptions, assetBrief: asset.assetBrief, visualLayout: asset.visualLayout,
      deliverableMode: asset.deliverableMode, stage2Ready: true, needsDetails: true, automaticMissingFacts: asset.automaticMissingFacts, productionStatus: 'ready',
    })
  }
  return { summary: 'Paused sales and offers after new complaints.', change: (live: BrandData) => {
    if (!live.operationalSignals?.some(alert => alert.id === alerts[0].id && !alert.clearedAt)) return live
    const calendar = live.calendar || []
    if (calendar.some(post => post.id === draft.id)) return live
    const taken = new Set(calendar.flatMap(occupiedDays))
    const scheduledDraft = { ...draft }
    for (let day = 0; day < 14 && occupiedDays(scheduledDraft).some(key => taken.has(key)); day++) {
      scheduledDraft.date = new Date(Date.parse(scheduledDraft.date) + 86_400_000).toISOString().slice(0, 10)
    }
    if (occupiedDays(scheduledDraft).some(key => taken.has(key))) return live
    const merged = mergeAgentCalendar({ base: calendar, agent: [...calendar, scheduledDraft], live: calendar })
    const posts = merged.calendar.map(post => post.id === draft.id && result.ok ? {
      ...post, verificationReport: result.data.verificationReport, qcPassed: result.data.qcReport.passed, qcScore: result.data.qcReport.score,
    } : post)
    const added = posts.find(post => post.id === draft.id)
    if (!added) return live
    return addAgentItems({ ...live, calendar: posts, agencyTasks: reconcilePostTasks(live.id, live.agencyTasks || [], posts, []) }, [{
      id: 'draft:' + draft.id, agent: 'safety', createdAt: created, postId: draft.id,
      summary: 'Prepared an honest service update for review.', calendarChange: { before: null, after: added },
    }])
  } }
}

declare module '@/stores/brand' {
  interface CalendarPost {
    serviceFacts?: string[]
  }
}
