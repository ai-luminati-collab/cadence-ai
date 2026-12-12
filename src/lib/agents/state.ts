import type { EditPattern } from '@/lib/learning/owner-edits'
import { isPostLiveOrPossiblyLive, mergeAgentCalendar } from '@/lib/agent-calendar-merge'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { getTaskPostId, reconcilePostTasks } from '@/lib/task-lifecycle'
import type { BrandData, CalendarPost } from '@/stores/brand'

import type { MomentCard, MomentSuggestion } from '@/lib/moments/agent'
import type { Market } from '@/lib/moments/sources'

export type MetricName = 'likes' | 'comments' | 'saves' | 'shares' | 'views'
export interface MetricBaseline {
  format: string
  platform: string
  metrics: Partial<Record<MetricName, { median: number; count: number }>>
}
export type AgentName = 'learning' | 'plan' | 'report' | 'moments' | 'competitors' | 'safety' | 'autopilot' | 'owner-feedback'
export interface ReportLine {
  id: string
  group: 'What I did' | 'What I found' | 'Ready to approve' | 'Needs you'
  text: string
  postId?: string
  source?: string
  undoId?: string
}

export interface AgentItem {
  id: string
  agent: AgentName
  summary: string
  createdAt: string
  postId?: string
  source?: string
  acceptedAt?: string
  scheduleId?: string
  alertId?: string
  integrationReconnect?: string
  weeklyResult?: boolean
  boostPlatform?: import('@/lib/boosts/rules').BoostPlatform
  planSuggestion?: { topic: string }
  reportLines?: ReportLine[]
  moment?: MomentSuggestion
  momentMenu?: { month: string; cards: MomentCard[]; focusReview?: Array<{ id: string; text: string; stillSelling?: boolean }> }
  momentPause?: { scheduleIds: string[]; clearedAt?: string }
  competitor?: {
    accountId: string
    idea: string
    angle: string
    evidence: string[]
    format?: string
    hook?: string
    topic?: string
    whyItWorked?: string
    ratio?: number
  }
  undoneAt?: string
  evidence?: { metric: string; value: number; median: number; sample: number; result: 'winner' | 'loser' }
  learnedPattern?: EditPattern
  learnedFactEditId?: string
  edit?: { before: string; after: string }
  calendarChange?: { before: CalendarPost | null; after: CalendarPost | null; beforeIndex?: number }
}

declare module '@/stores/brand' {
  interface BrandData {
    agentItems?: AgentItem[]
    metricBaselines?: MetricBaseline[]
  }
  interface BrandInfo {
    market?: Market
  }
  interface PostPerformanceMetrics {
    availableMetrics?: MetricName[]
  }
}

export function addAgentItems(doc: BrandData, items: AgentItem[]): BrandData {
  const previous = doc.agentItems || []
  const known = new Set(previous.map(item => item.id))
  const additions = items.filter(item => !known.has(item.id))
  if (!additions.length) return doc
  return { ...doc, agentItems: [...previous, ...additions] }
}

export function undoAgentItem(doc: BrandData, id: string, now: string, scheduled: ReadonlySet<string> = new Set()): BrandData | null {
  const item = doc.agentItems?.find(i => i.id === id)
  if (!item || item.undoneAt) return null
  let next = doc
  if (item.calendarChange) {
    const { before, after, beforeIndex } = item.calendarChange
    const postId = before?.id || after?.id
    if (!postId || scheduled.has(postId)) return null
    const calendar = doc.calendar || []
    const current = calendar.find(post => post.id === postId) || null
    if (JSON.stringify(current) !== JSON.stringify(after) ||
      (current && (current.stage1Approved || isPostLiveOrPossiblyLive(current))) ||
      (doc.agencyTasks || []).some(task => task.status === 'approved' && getTaskPostId(task) === postId)) return null
    const platformSet = (post: CalendarPost) => new Set((post.platforms?.length ? post.platforms : [post.platform]).map(s => normalizePublishPlatformKey(s) || s.toLowerCase()))
    if (before && calendar.some(p => p.id !== postId && p.date === before.date && [...platformSet(p)].some(platform => platformSet(before).has(platform)))) return null
    const agent = calendar.filter(p => p.id !== postId)
    if (before) agent.push(before)
    const merged = mergeAgentCalendar({ base: calendar, agent, live: calendar })
    // The original snapshot is safe to restore because the current post was unchanged and unapproved.
    const restored = merged.calendar.map(p => p.id === postId && before ? before : p)
    if (before && !after && beforeIndex !== undefined && beforeIndex >= 0) {
      const appended = restored.findIndex(p => p.id === postId)
      if (appended >= 0) restored.splice(beforeIndex, 0, ...restored.splice(appended, 1))
    }
    next = { ...doc, calendar: restored, agencyTasks: reconcilePostTasks(doc.id, doc.agencyTasks || [], restored, merged.removedIds) }
  }
  return { ...next, agentItems: doc.agentItems?.map(i => i.id === id ? { ...i, undoneAt: now } : i) }
}
