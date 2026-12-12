import { manualChatDelivery } from '@/lib/brand-chat/manual-delivery'
import type { BrandData, CalendarPost } from '@/stores/brand'
import type { AgentItem } from '@/lib/agents/state'
import type { ChatReference, ChatRpc, ChatSetup } from './workflow'
import { metricNames } from './goal-signal'
import { chatJobs } from './workflow'
import { chatWeek } from './delivery'
import { localSlot } from './month'
import { channelLabels } from './posting-scope'

const day = 86_400_000
const dateZone = (value: Date, zone: string) => chatWeek(value, zone).date
const href = (brandId: string, tab: string, more = {}) =>
  '/brand-chat?' + new URLSearchParams({ brandId, tab, ...more })

export type DayPost = { post: CalendarPost; version: number; slot: string | null; ready: boolean; approvedAt: string | null; publishedAt?: string | null }

export async function sendOwnerLoops(service: ChatRpc, input: {
  brand: BrandData; now: Date; posts: DayPost[]; items: AgentItem[]; weeklyOnly?: boolean;
}) {
  const { brand, now, posts, items, weeklyOnly = false } = input
  const setup = brand.chatOnboarding
  if (!setup) return []
  const { timeZone: zone, monthSession: month } = setup
  const local = dateZone(now, zone)
  if (!weeklyOnly && now.getTime() < Date.parse(localSlot(local, zone))) return []
  const week = chatWeek(now, zone)
  const result: string[] = []
  const emit = async (category: 'daily' | 'extra' | 'urgent' | 'week' | 'reminder', key: string, body: string,
    references: ChatReference[], role: keyof typeof chatJobs, email = false) => {
    result.push(await service<string>('deliver_chat_owner_loop', {
      p_brand: brand.id, p_date: local, p_category: category, p_key: key, p_body: body,
      p_payload: { role, job: chatJobs[role], references, ...(email ? { emailPreview: { subject: body.split('\n')[0], body } } : {}) },
    }))
  }
  const monthRef = { label: 'Open the month', href: href(brand.id, 'month'), role: 'Strategist' as const }
  if (!weeklyOnly && month?.status === 'review' && month.readyAt) {
    const elapsed = (Date.parse(local) - Date.parse(dateZone(new Date(month.readyAt), zone))) / day
    if (!month.renewalMonth) for (const delay of [1, 3]) {
      if (elapsed < delay || delay === 1 && elapsed >= 3) continue
      await emit('reminder', month.id + ':' + delay,
        'Your first month is ready to review. Nothing goes out until you approve it. It takes about 2 minutes.',
        [monthRef], 'Strategist', true)
    } else {
      const daysToReview = (Date.parse(month.renewalMonth) - Date.parse(local)) / day
      const dueLabel = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })
        .format(new Date(month.renewalMonth + 'T09:00Z'))
      const text = `Nothing from the new month goes out from ${dueLabel} until you approve. It takes about 2 minutes.`
      if (elapsed <= 1) await emit('reminder', month.id + ':opened', text, [monthRef], 'Strategist', true)
      if (daysToReview === 2) await emit('reminder', month.id + ':before', text, [monthRef], 'Strategist', true)
      if (daysToReview === 0) await emit('reminder', month.id + ':day', text, [monthRef], 'Strategist', true)
    }
  }
  if (!setup.firstMonthApprovedAt || setup.pause) return result
  const due = posts.filter(row => row.slot && dateZone(new Date(row.slot), zone) === local && row.ready && !row.publishedAt)
  const finished = due[0] || posts.find(row => row.ready && row.slot && dateZone(new Date(row.slot), zone) > local && !row.publishedAt)
  const latest = items.filter(item => !item.undoneAt && !item.acceptedAt && Date.parse(item.createdAt) <= now.getTime()
    && dateZone(new Date(item.createdAt), zone) === local)
  const competitor = latest.find(item => item.agent === 'competitors' && item.competitor?.angle && (item.competitor?.ratio ?? 0) >= 2)
  const trend = latest.flatMap(item => (item.momentMenu?.cards || []).map(card => ({ item, card })))
    .find(({ card }) => card.date && card.date >= local && card.score.angle)
  if (!weeklyOnly && (finished || trend || competitor?.competitor)) {
    const lines: string[] = []
    const references: ChatReference[] = []
    if (finished) {
      lines.push(finished === due[0]
        ? `Today’s ${finished.post.platform} post is ready: “${finished.post.topic}”.`
        : `I’ve finished your next ${finished.post.platform} post: “${finished.post.topic}”.`)
      if (!finished.approvedAt) lines.push('It’ll stay in Month until you approve it.')
      references.push({ label: 'Open the finished post', href: href(brand.id, 'month', { postId: finished.post.id }), role: 'Designer', revision: finished.version })
    }
    if (trend) {
      lines.push(`${trend.card.moment.name} is coming up. Here’s what I’d do: ${trend.card.score.angle}`)
      references.push({ label: 'Open the festival plan', href: '/studio?' + new URLSearchParams({ brandId: brand.id, tab: 'today', fyiItem: trend.item.id }), role: 'Trend scout' })
    }
    if (competitor) {
      lines.push(competitor.competitor?.angle ? competitor.summary + '\n\nI’ve drafted a response: ' + competitor.competitor.angle : competitor.summary)
      references.push({ label: 'See the competitor finding', href: '/studio?' + new URLSearchParams({ brandId: brand.id, tab: 'today', fyiItem: competitor.id }), role: 'Competitor watch' })
    }
    await emit('daily', local, lines.join('\n\n'), references, finished ? 'Designer' : trend ? 'Trend scout' : 'Competitor watch')
  }
  const weekDate = new Date(week.monday + 'T00:00Z')
  if (brand.chatTeam?.weekly?.date === week.monday && brand.chatTeam.weekly.finishedAt) {
    const prior = dateZone(new Date(weekDate.getTime() - 7 * day + 12 * 3_600_000), 'UTC')
    const published = posts.filter(row => row.publishedAt && dateZone(new Date(row.publishedAt), zone) >= prior
      && dateZone(new Date(row.publishedAt), zone) < week.monday)
    const unshared = posts.filter(row => row.slot && dateZone(new Date(row.slot), zone) >= prior
      && dateZone(new Date(row.slot), zone) < week.monday && row.post.chatMonth?.shareState === 'not_shared')
    const shared = posts.filter(row => row.post.chatMonth?.sharedAt
      && dateZone(new Date(row.post.chatMonth.sharedAt), zone) >= prior
      && dateZone(new Date(row.post.chatMonth.sharedAt), zone) < week.monday)
    const lines = [published.length ? `${published.length} ${published.length === 1 ? 'post went' : 'posts went'} out last week.`
      : 'No posts went out through BLANC last week.']
    if (shared.length) lines.push(`You shared ${shared.length} ${shared.length === 1 ? 'post' : 'posts'} yourself.`)
    if (unshared.length) lines.push(`${unshared.length} ${unshared.length === 1 ? 'post was' : 'posts were'} ready to share and didn’t go out.`)
    const signal = setup.goalSignal
    const reading = brand.chatTeam?.weekly?.current
    const amount = signal && reading?.[signal.metric]
    if (signal && typeof amount === 'number') {
      const start = signal.startingValue
      lines.push(`I’m seeing ${amount.toLocaleString('en-IN')} for ${metricNames[signal.metric]}${start !== null ? `, from ${start.toLocaleString('en-IN')} when we started` : ''}.`)
    } else if (signal) lines.push('I don’t have a fresh reading for your goal yet.')
    const checked = brand.chatTeam.weekly
    if (checked.failures?.length) lines.push('Some checks didn’t finish. You can retry the team run from Week.')
    const references: ChatReference[] = [{ label: 'Open this week', href: href(brand.id, 'week'), role: 'Analyst' }]
    const opportunities = checked.items?.filter(item => {
      const saved = items.find(candidate => candidate.id === item.id)
      return saved && !saved.undoneAt && !saved.acceptedAt && dateZone(new Date(saved.createdAt), zone) >= week.monday
    }) || []
    const lessons = setup.brandKit?.edits.filter(edit => edit.lesson === 'candidate') || []
    const nextIdea = opportunities.find(item => item.competitor?.angle || item.momentMenu?.cards.some(card => card.date && card.date >= local))
    if (lessons.length) {
      lines.push(`I’ve saved ${lessons.length} ${lessons.length === 1 ? 'edit' : 'edits'} for you to review together. Choose which ones I should carry into future posts.`)
    } else if (nextIdea) {
      const role = nextIdea.competitor ? 'Competitor watch' : 'Trend scout'
      const date = nextIdea.momentMenu?.cards.find(card => card.date && card.date >= local)?.date
      const deadline = date || new Date(Date.parse(week.monday) + 6 * day).toISOString().slice(0, 10)
      const by = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(deadline))
      lines.push(nextIdea.summary, `Tell me by ${by} if you want me to make a post for this. I’ll keep your approved plan in place otherwise.`)
      references.push({ label: 'Open the idea', href: '/studio?' + new URLSearchParams({ brandId: brand.id, tab: 'today', fyiItem: nextIdea.id }), role })
    } else if (!checked.failures?.length) {
      lines.push('I’ll keep your approved plan in place this week.')
    }
    if (typeof amount === 'number' && reading?.source.startsWith('https://www.instagram.com/')) references.push({
      label: 'Open the public profile', href: reading.source, role: 'Analyst',
    })
    await emit('week', week.monday, lines.join(' '), references, 'Analyst', true)
  }
  if (weeklyOnly) return result
  for (const row of posts) {
    if (!row.publishedAt || !row.post.chatMonth?.continuityUsedAt) continue
    await emit('reminder', 'continuity:' + row.post.id,
      `I sent “${row.post.topic}” as an evergreen backup while the new month waits for approval.`,
      [{ label: 'See the post', href: href(brand.id, 'week', { postId: row.post.id }), role: 'Strategist' }], 'Strategist')
  }
  for (const row of posts) {
    if (!row.approvedAt || !row.ready || row.publishedAt || !row.slot || row.post.chatMonth?.shareState === 'shared') continue
    const date = dateZone(new Date(row.slot), zone)
    if (row.post.chatMonth?.shareState === 'shelved' || row.post.chatMonth?.shareState === 'not_shared') continue
    if (date === local && (manualChatDelivery(brand.id, Boolean(row.post.chatMonth)) || row.post.platform === 'Instagram' || setup.sharePreference === 'share')) {
      await emit('reminder', 'share:' + row.post.id, `Your ${row.post.platform} post is ready to share today.`,
        [{ label: 'Open the post to share', href: href(brand.id, 'week', { postId: row.post.id }), role: 'Designer' }], 'Designer', true)
    }
  }
  return result
}

export type RecoveryRow = DayPost & { id: string }
export type RecoveryAction = { id: string; version: number; next: string | null; state: 'move' | 'review' | 'shelve' }

export function recoverPausedPosts(setup: ChatSetup, rows: RecoveryRow[], now: Date) {
  const started = setup.pause?.at
  const cutoff = setup.monthSession?.cutoff
  if (!started || !cutoff) return { actions: [], message: 'You’re back on. Your scheduled posts are still in place.' }
  const from = dateZone(new Date(started), setup.timeZone)
  const today = dateZone(now, setup.timeZone)
  const actions: RecoveryAction[] = []
  const terminalShare = (post: CalendarPost) => ['shelved', 'not_shared', 'shared'].includes(post.chatMonth?.shareState || '')
  const occupied = new Set(rows.flatMap(row => {
    const delivered = row.publishedAt || row.post.chatMonth?.sharedAt
    const time = delivered || (row.approvedAt && !terminalShare(row.post) && row.slot && Date.parse(row.slot) > now.getTime() ? row.slot : null)
    return time ? [[row.post.platform, dateZone(new Date(time), setup.timeZone)].join(':')] : []
  }))
  const thisWeek = (value: string) => chatWeek(new Date(localSlot(value, setup.timeZone)), setup.timeZone).monday
  for (const row of rows.filter(row => row.approvedAt && !row.publishedAt && !terminalShare(row.post) && row.slot && Date.parse(row.slot) <= now.getTime()
    && dateZone(new Date(row.slot), setup.timeZone) >= from).sort((a, b) =>
    (a.post.chatMonth?.timelyUntil ?? cutoff).localeCompare(b.post.chatMonth?.timelyUntil ?? cutoff))) {
    const timely = row.post.chatMonth?.timelyUntil
    const price = row.post.chatMonth?.reviewFlags.includes('price')
    if (timely && timely < today) {
      actions.push({ id: row.id, version: row.version, state: 'shelve', next: null }); continue
    }
    if (price || row.post.offerAvailableAt) {
      actions.push({ id: row.id, version: row.version, state: 'review', next: null }); continue
    }
    const max = setup.postingScope?.channels.find(item => channelLabels[item.channel] === row.post.platform)?.postsPerWeek ?? 0
    let next: string | null = null
    for (let ms = Date.parse(today); ms <= Date.parse(timely && timely < cutoff ? timely : cutoff); ms += day) {
      const date = new Date(ms).toISOString().slice(0, 10)
      const time = localSlot(date, setup.timeZone)
      const key = row.post.platform + ':' + date
      const weekCount = [...occupied].filter(value => value.startsWith(row.post.platform + ':') && thisWeek(value.split(':').at(-1)!) === thisWeek(date)).length
      if (Date.parse(time) > now.getTime() && !occupied.has(key) && weekCount < max) {
        occupied.add(key); next = time; break
      }
    }
    actions.push({ id: row.id, version: row.version, state: next ? 'move' : 'shelve', next })
  }
  const moved = actions.filter(item => item.state === 'move').length
  const shelved = actions.filter(item => item.state === 'shelve').length
  const review = actions.filter(item => item.state === 'review').length
  return { actions, message: actions.length
    ? `While you were paused, ${actions.length} ${actions.length === 1 ? 'post didn’t' : 'posts didn’t'} go out. ${[
      moved ? `I moved ${moved} to open slots` : '', shelved ? `I shelved ${shelved}` : '', review ? `I’m holding ${review} for a price or offer check` : '',
    ].filter(Boolean).join('. ')}.`
    : 'You’re back on. Your scheduled posts are still in place.' }
}
