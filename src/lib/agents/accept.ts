import type { BrandData, CalendarPost } from '@/stores/brand'
import { mergeAgentCalendar } from '@/lib/agent-calendar-merge'
import { normalizePlatformFormat } from '@/lib/qc-gate'
import { reconcilePostTasks } from '@/lib/task-lifecycle'
import { occupiedDays } from './plan'

export function acceptAgentItem(doc: BrandData, id: string, now: Date): { doc: BrandData; postId: string } | null {
  const item = doc.agentItems?.find(entry => entry.id === id && !entry.undoneAt)
  if (!item || (!item.moment && !item.competitor && !item.planSuggestion)) return null
  if (item.acceptedAt && item.postId) return { doc, postId: item.postId }
  const calendar = doc.calendar || []
  const platform = doc.brandInfo?.platforms?.[0]
  if (!platform) return null
  const normalized = normalizePlatformFormat(platform, 'Static')
  const taken = new Set(calendar.flatMap(occupiedDays))
  const today = now.toISOString().slice(0, 10)
  const start = item.moment && item.moment.from > today ? item.moment.from : today
  const end = item.moment?.until || new Date(now.getTime() + 13 * 86_400_000).toISOString().slice(0, 10)
  for (let date = Date.parse(start); Number.isFinite(date); date += 86_400_000) {
    const day = new Date(date).toISOString().slice(0, 10)
    if (day > end) return null
    const post: CalendarPost = {
      id: item.id + ':post', date: day, platform: normalized.platform, format: normalized.format,
      topic: item.moment?.angle || item.competitor?.angle || item.planSuggestion!.topic, pillar: item.moment ? 'Moments' : item.competitor ? 'Competitors' : 'Plan', productionStatus: 'queued',
      ...(item.moment && item.source ? { momentContext: { name: item.moment.name, date: item.moment.date, source: item.source, restrictedNames: item.moment.restrictedNames } } : {}),
    }
    if (occupiedDays(post).some(key => taken.has(key))) continue
    const merged = mergeAgentCalendar({ base: calendar, agent: [...calendar, post], live: calendar })
    const added = merged.calendar.find(p => p.id === post.id)
    if (!added) return null
    return { postId: post.id, doc: { ...doc, calendar: merged.calendar,
      agencyTasks: reconcilePostTasks(doc.id, doc.agencyTasks || [], merged.calendar, []),
      agentItems: doc.agentItems?.map(entry => entry.id === id ? {
        ...entry, acceptedAt: now.toISOString(), postId: post.id, calendarChange: { before: null, after: added },
      } : entry),
    } }
  }
  return null
}

declare module '@/stores/brand' {
  interface CalendarPost {
    momentContext?: { name: string; date: string; source: string; restrictedNames: string[] }
  }
}
