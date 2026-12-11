import { createHash } from 'node:crypto'
import type { AgentItem } from '@/lib/agents/state'
import { chatJobs, type ChatReference, type ChatRpc } from './workflow'

const day = 86_400_000
const iso = (date: Date) => date.toISOString().slice(0, 10)

export function chatWeek(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(now)
  const get = (part: string) => Number(parts.find(value => value.type === part)?.value)
  const date = new Date(Date.UTC(get('year'), get('month') - 1, get('day')))
  const weekday = (date.getUTCDay() + 6) % 7
  return {
    date: iso(date),
    monday: iso(new Date(date.getTime() - weekday * day)),
    weeklyDue: weekday > 4 || (weekday === 4 && get('hour') >= 9),
  }
}

type PostResult = {
  id: string; platform: string; publishedAt: string; revision: number; views?: number;
}
type DeliveryInput = {
  brandId: string; timeZone: string; now: Date; posts: PostResult[]; items: AgentItem[]
}

export async function deliverBrandChat(service: ChatRpc, input: DeliveryInput) {
  const { brandId, now, timeZone, posts, items } = input
  const week = chatWeek(now, timeZone)
  const dateOf = (value: string) => chatWeek(new Date(value), timeZone).date
  const studio = (parameters: Record<string, string>) => '/studio?' + new URLSearchParams({ brandId, ...parameters })
  const deliver = (category: string, key: string, body: string, references: ChatReference[]) => service<string>('deliver_chat_note', {
    p_brand_id: brandId, p_week: week.monday, p_key: key, p_category: category, p_body: body,
    p_payload: { role: category === 'weekly' ? 'Analyst' : references[0].role, references,
      job: chatJobs[category === 'weekly' ? 'Analyst' : references[0].role] },
  })
  const sent: string[] = []
  const published = posts.filter(post => Date.parse(post.publishedAt) <= now.getTime() && dateOf(post.publishedAt) >= week.monday)
  if (week.weeklyDue) {
    const results = new Map<string, { posts: number; measured: number; views: number }>()
    for (const post of published) {
      const counts = results.get(post.platform) ?? { posts: 0, measured: 0, views: 0 }
      counts.posts++
      if (typeof post.views === 'number' && Number.isFinite(post.views) && post.views >= 0) {
        counts.measured++
        counts.views += post.views
      }
      results.set(post.platform, counts)
    }
    const lines = [...results].sort(([a], [b]) => a.localeCompare(b)).map(([platform, count]) =>
      `${platform}: ${count.posts} published. ${count.measured ? `${count.views} views across ${count.measured} with data.` : 'View data is unavailable.'}`)
    const body = lines.length ? lines.join('\n') + '\n\nI’ll keep the approved plan in place while I collect more results.'
      : 'Nothing was published through Blanc this week.\nThere’s nothing you need to decide today.'
    sent.push(await deliver('weekly', week.monday, body, published.slice(0, 6).map(post => ({
      label: `Open ${post.platform} post`, href: studio({ tab: 'chat', postId: post.id }), role: 'Analyst', revision: post.revision,
    }))))
  }

  for (const item of items) {
    if (item.undoneAt || item.acceptedAt || !Number.isFinite(Date.parse(item.createdAt))
      || Date.parse(item.createdAt) > now.getTime() || dateOf(item.createdAt) < week.monday) continue
    const href = studio({ tab: 'today', fyiItem: item.id })
    const key = createHash('sha256').update(item.id).digest('hex')
    if (item.agent === 'competitors' && (item.competitor?.ratio ?? 0) >= 2 && item.competitor?.angle) {
      sent.push(await deliver('ordinary', key, `${item.summary}\n\nA response to consider: ${item.competitor.angle}\n\nI’ll keep the current plan in place unless you ask me to make room for this.`,
        [{ label: 'Open competitor finding', href, role: 'Competitor watch' }]))
    }
    if (item.agent === 'moments') {
      const card = item.momentMenu?.cards.find(candidate => candidate.date && candidate.date >= week.date && candidate.score.angle)
      if (!card) continue
      sent.push(await deliver('ordinary', key, `${card.moment.name} is on ${card.date}. Here’s a plan for your calendar: ${card.score.angle}\n\nI’ll leave this as a draft alongside your approved plan.`,
        [{ label: 'Open festival plan', href, role: 'Trend scout' }]))
    }
  }
  return sent
}
