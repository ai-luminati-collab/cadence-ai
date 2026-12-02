import type { BrandData, CalendarPost } from '@/stores/brand'

export type MetricName = 'likes' | 'comments' | 'saves' | 'shares' | 'views'
export interface MetricBaseline {
  format: string
  platform: string
  metrics: Partial<Record<MetricName, { median: number; count: number }>>
}
export type AgentName = 'learning' | 'plan' | 'report' | 'moments' | 'competitors' | 'safety'
export interface AgentItem {
  id: string
  agent: AgentName
  summary: string
  createdAt: string
  postId?: string
  source?: string
  undoneAt?: string
  evidence?: { metric: string; value: number; median: number; sample: number; result: 'winner' | 'loser' }
  edit?: { before: string; after: string }
  calendarChange?: { before: CalendarPost | null; after: CalendarPost | null }
}

declare module '@/stores/brand' {
  interface BrandData {
    agentItems?: AgentItem[]
    metricBaselines?: MetricBaseline[]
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

export function undoAgentItem(doc: BrandData, id: string, now: string): BrandData | null {
  const item = doc.agentItems?.find(i => i.id === id)
  if (!item || item.undoneAt || item.calendarChange) return null
  return { ...doc, agentItems: doc.agentItems?.map(i => i.id === id ? { ...i, undoneAt: now } : i) }
}
