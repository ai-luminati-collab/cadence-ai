import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData } from '@/stores/brand'
import { getTaskPostId } from '@/lib/task-lifecycle'
import { getVerificationStatus } from '@/lib/verification-status'
import { stripLongDashes } from '@/lib/text-hygiene'
import { sendBrandSlackFyi } from '@/lib/server/morning-ping'
import { isPostLiveOrPossiblyLive } from '@/lib/agent-calendar-merge'
import { inboxEnabled } from '@/lib/inbox/types'
import { inboxLeadLines } from '@/lib/inbox/signals'
import type { AgentItem, ReportLine } from './state'

export function buildMorningReport(doc: BrandData, now: Date, inboxLines: ReportLine[] = []): AgentItem | null {
  const items = doc.agentItems || []
  const previous = items.filter(i => i.agent === 'report' && i.reportLines).at(-1)
  const cutoff = previous ? Date.parse(previous.createdAt) : now.getTime() - 86_400_000
  const lines: ReportLine[] = [...inboxLines]
  for (const item of items) {
    if (item.agent === 'report' || item.momentMenu || item.undoneAt || Date.parse(item.createdAt) < cutoff || Date.parse(item.createdAt) >= now.getTime()) continue
    lines.push({
      id: item.id, group: item.agent === 'plan' ? 'What I did' : (item.agent === 'safety' || item.agent === 'owner-feedback') ? 'Needs you' : 'What I found',
      text: item.summary, postId: item.postId, source: item.source, undoId: item.id,
    })
  }
  const approvals = new Set((doc.agencyTasks || []).filter(t => t.status === 'approved').map(getTaskPostId))
  const priorStates = new Set(items.filter(i => i.agent === 'report').flatMap(i => i.reportLines || []).map(line => line.id))
  for (const post of doc.calendar || []) {
    if (isPostLiveOrPossiblyLive(post) || approvals.has(post.id)) continue
    const status = getVerificationStatus(post)
    const state = post.pendingQuestions?.length || post.needsDetails ? 'details' : status === 'blocked' ? 'blocked'
      : post.stage2Ready && status === 'passed' ? 'review' : null
    if (!state) continue
    const id = 'post:' + post.id + ':' + state + ':' + (post.verificationReport?.checkedTextHash || '') + ':' + (post.automaticMissingFacts || []).join(',')
    if (priorStates.has(id)) continue
    const action = state === 'details' ? ' needs more details.' : state === 'blocked' ? ' has a blocker to resolve.' : ' is ready to approve.'
    lines.push({ id, group: state === 'review' ? 'Ready to approve' : 'Needs you',
      text: stripLongDashes(post.topic) + (post.automaticMissingFacts?.length ? ' · missing: ' + post.automaticMissingFacts.join(', ') : action), postId: post.id })
  }
  if (!lines.length) return null
  return {
    id: 'report:' + now.toISOString().slice(0, 10), agent: 'report', summary: 'Your morning FYI',
    createdAt: now.toISOString(), reportLines: lines,
  }
}

export function studioPostLink(brandId: string, postId?: string, item?: string) {
  const query = new URLSearchParams({ brandId, tab: postId ? 'chat' : 'today' })
  if (postId) query.set('postId', postId)
  if (item) query.set('fyiItem', item)
  return '/studio?' + query.toString()
}

export async function runReport(brand: BrandData, now: Date, admin: SupabaseClient) {
  const report = buildMorningReport(brand, now, inboxEnabled() ? await inboxLeadLines(admin, brand, now) : [])
  if (!report?.reportLines) return { summary: 'Nothing new for the morning FYI.' }
  const app = (process.env.NEXT_PUBLIC_APP_URL || 'https://cadence-ai-one.vercel.app').replace(/\/+$/, '')
  const text = [brand.brandInfo?.name || 'BLANC', ...report.reportLines.slice(0, 12).map(line =>
    line.group + ' · ' + line.text + ' ' + app + studioPostLink(brand.id, line.postId, line.undoId))].join('\n')
  return { summary: report.summary, items: [report], afterSave: () => sendBrandSlackFyi(admin, brand.id, text) }
}
