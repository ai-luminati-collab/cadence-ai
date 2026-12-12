import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import type { BrandData, CompetitorHandle } from '@/stores/brand'
import type { AgentItem } from '@/lib/agents/state'
import { combinePosts, explainTopCompetitorPosts } from '@/lib/competitors/agent'
import { profileLink } from '@/lib/competitors/data'
import { brandMarkets } from '@/lib/moments/agent'
import { marketCalendar, momentKey } from '@/lib/moments/sources'
import { updateBrandDocumentVersioned } from '@/lib/server/brand-document'
import { kitForAgent } from './brand-kit-document'
import { kitJson } from './kit-check'
import { chatWeek } from './delivery'
import { chatProviders } from './providers'
import { chatRpc, connectedBaseline, reserveBrandChatWorkspace } from './production'
import { summarizeAccount, type Baseline, type ChatSetup } from './workflow'
import { localSlot } from './month'

type WeeklyJob = 'competitors' | 'moments' | 'refresh-metrics'
type TeamRun = {
  date: string; startedAt: string; finishedAt?: string;
  failures?: WeeklyJob[]; current?: Baseline; channels?: ChatSetup['channelBaselines']; items?: AgentItem[];
}
declare module '@/stores/brand' {
  interface BrandData {
    chatTeam?: { enabled?: Partial<Record<WeeklyJob, boolean>>; weekly?: TeamRun; competitorAccounts?: CompetitorHandle[] }
  }
}
const scout = z.object({
  index: z.number().int().nonnegative().nullable(),
  caption: z.string().max(800), action: z.string().max(360),
  fit: z.number().int().min(1).max(5), timing: z.number().int().min(1).max(5), risk: z.number().int().min(1).max(5),
  crowding: z.number().int().min(1).max(5), cost: z.number().int().min(1).max(5), reason: z.string().max(300),
}).strict()
const reply = z.object({ caption: z.string().trim().min(1).max(800) }).strict()
const compact = (text: string) => text.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '')

async function readCompetitors(brand: BrandData, now: Date, provider: ReturnType<typeof chatProviders>, kit: string) {
  const choices = brand.chatOnboarding?.postingScope?.competitors || []
  const accounts: CompetitorHandle[] = []
  const saved = [...brand.chatTeam?.competitorAccounts ?? [], ...brand.brandInfo?.competitorHandles ?? []]
  for (const choice of choices.slice(0, 3)) {
    const account = saved.find(account => account.name.toLowerCase() === choice.toLowerCase() && account.approvedAt)
    if (account) { accounts.push(account); continue }
    const directly = profileLink('instagram', choice)
    const candidates = directly ? [] : await provider.search([`"${choice}" social profile`])
    const handles = Object.fromEntries((['instagram', 'facebook', 'linkedin'] as const).flatMap(platform => {
      const profile = platform === 'instagram' && directly || candidates.find(item => compact(item.title).includes(compact(choice)) && profileLink(platform, item.url))?.url
      const verified = profile && profileLink(platform, profile)
      return verified ? [[platform, verified]] : []
    }))
    if (Object.keys(handles).length) accounts.push({ id: choice, name: directly ? new URL(directly).pathname.replaceAll('/', '') : choice,
      handles, addedAt: now.toISOString(), approvedAt: now.toISOString() })
  }
  const observed = await Promise.all(accounts.map(async account => {
    const instagram = account.handles.instagram && new URL(account.handles.instagram).pathname.replaceAll('/', '')
    const [ig, fb, li] = await Promise.all([
      instagram ? provider.instagram(instagram) : null,
      account.handles.facebook ? provider.publicPosts('facebook', account.handles.facebook) : [],
      account.handles.linkedin ? provider.publicPosts('linkedin', account.handles.linkedin) : [],
    ])
    return { ...account, posts: combinePosts(account.posts || [], [...ig?.posts || [], ...fb, ...li]), followers: ig?.followers ?? account.followers }
  }))
  const findings = explainTopCompetitorPosts(observed, now).top
  const items: AgentItem[] = []
  for (const finding of findings.slice(0, 1)) {
    const suggestion = reply.parse(kitJson(await provider.claude(
      'Draft a distinct response for this business, using only its Brand Kit facts. Never name the competitor or repeat their copy or claims. Return one finished caption in the brand’s language.',
      JSON.stringify({ format: finding.post.format, idea: finding.ideaCandidate.angle, why: finding.whyItWorked }),
      kit, 650, zodOutputFormat(reply),
    )))
    items.push({
      id: 'chat-comp:' + finding.accountId + ':' + finding.post.link, agent: 'competitors', summary: finding.summary,
      source: finding.post.link, createdAt: now.toISOString(),
      competitor: { accountId: finding.accountId, idea: finding.whyItWorked, angle: suggestion.caption,
        evidence: [finding.post.link], format: finding.post.format, ratio: finding.ratio },
    })
  }
  return { accounts: observed, items }
}

async function readMoments(brand: BrandData, now: Date, provider: ReturnType<typeof chatProviders>, kit: string) {
  const from = chatWeek(now, brand.chatOnboarding!.timeZone).date
  const to = new Date(Date.parse(from) + 21 * 86_400_000).toISOString().slice(0, 10)
  const dates = marketCalendar(brandMarkets(brand)).filter(item => item.date && item.date >= from && item.date <= to && item.source)
  if (!dates.length) return []
  const choice = scout.parse(kitJson(await provider.claude(
    'Score 1 to 5 with 5 the strongest fit, best timing, lowest risk, lowest crowding and lowest cost. Choose one confirmed date customers would care about in the next three weeks. If none fit, return null index. Give one short practical plan and a finished caption. Only use Brand Kit facts. Do not claim the business celebrates, discounts or changes hours without evidence.',
    JSON.stringify(dates.map((moment, index) => ({ ...moment, index }))), kit, 900, zodOutputFormat(scout),
  )))
  const moment = choice.index === null ? undefined : dates[choice.index]
  if (!moment?.date || !choice.action || !choice.caption) return []
  const item: AgentItem = {
    id: 'chat-moment:' + momentKey(moment.name) + ':' + moment.date, agent: 'moments', source: moment.source,
    summary: choice.action, createdAt: now.toISOString(),
    momentMenu: { month: moment.date.slice(0, 7), cards: [{
      key: momentKey(moment.name), date: moment.date, moment,
      score: { angle: choice.action + '\n\n' + choice.caption, production: 'Write and design one post',
        risk: choice.risk, fit: choice.fit, timing: choice.timing, crowding: choice.crowding, cost: choice.cost, reason: choice.reason },
    }] },
  }
  return [item]
}

async function refreshChannelNumbers(brandId: string, setup: ChatSetup, now: Date, provider: ReturnType<typeof chatProviders>) {
  const channels: NonNullable<ChatSetup['channelBaselines']> = {}
  const readings = await Promise.allSettled([
    (async () => {
      if (!setup.instagram) return
      const profile = 'https://www.instagram.com/' + setup.instagram + '/'
      if (setup.goalSignal?.sourceType === 'connected' || setup.baseline?.type === 'connected') {
        const connected = await connectedBaseline(brandId, profile, now)
        if (!connected) throw new Error('Instagram connection is unavailable.')
        channels.instagram = connected
        return
      }
      const account = await provider.instagram(setup.instagram)
      channels.instagram = summarizeAccount(profile, 'public', now, account.posts, account.followers)
    })(),
    ...(['facebook', 'linkedin'] as const).map(async platform => {
      if (!setup.postingScope?.channels.some(plan => plan.channel === platform)) return
      const fact = setup.facts?.find(item => item.type === 'Account' && item.platform === platform)
      const profile = profileLink(platform, fact?.value || setup.channelBaselines?.[platform]?.source || '')
      if (!profile) return
      const posts = await provider.publicPosts(platform, profile)
      if (posts.length) channels[platform] = summarizeAccount(profile, 'public', now, posts, null, platform)
    }),
  ])
  return { channels, incomplete: readings.some(result => result.status === 'rejected') }
}

export async function runChatTeam(db: SupabaseClient, brandId: string, now: Date, force = false) {
  let claimed = false
  const startedAt = now.toISOString()
  const snapshot = await updateBrandDocumentVersioned(brandId, doc => {
    claimed = false
    const setup = doc.chatOnboarding
    if (!setup?.firstMonthApprovedAt || !setup.brandKit?.readyAt || setup.pause) return null
    const date = chatWeek(now, setup.timeZone).monday
    const previous = doc.chatTeam?.weekly
    if (!force && (previous?.date === date && (previous.finishedAt || now.getTime() - Date.parse(previous.startedAt) < 5 * 60_000)
      || now.getTime() < Date.parse(localSlot(date, setup.timeZone, 8)))) return null
    if (previous && !previous.finishedAt && now.getTime() - Date.parse(previous.startedAt) < 5 * 60_000) return null
    claimed = true
    return { ...doc, chatTeam: { ...doc.chatTeam, weekly: { date, startedAt } } }
  }, db)
  if (!snapshot.ok || !claimed || !snapshot.data?.chatOnboarding?.brandKit) return false
  const doc = snapshot.data
  const setup = doc.chatOnboarding!
  const enabled = doc.chatTeam?.enabled || {}
  const provider = chatProviders(chatRpc(db), { brandId, id: null }, amount => reserveBrandChatWorkspace(db, brandId, amount))
  const kit = kitForAgent(setup.brandKit!)
  const [competitors, moments, metrics] = await Promise.allSettled([
    enabled.competitors === false ? null : readCompetitors(doc, now, provider, kit),
    enabled.moments === false ? [] : readMoments(doc, now, provider, kit),
    enabled['refresh-metrics'] === false ? null : refreshChannelNumbers(brandId, setup, now, provider),
  ])
  const failures: WeeklyJob[] = []
  if (competitors.status === 'rejected') failures.push('competitors')
  if (moments.status === 'rejected') failures.push('moments')
  const measured = metrics.status === 'fulfilled' ? metrics.value : null
  if (metrics.status === 'rejected' || measured?.incomplete) failures.push('refresh-metrics')
  const rival = competitors.status === 'fulfilled' ? competitors.value : null
  const opportunities = [...rival?.items || [], ...(moments.status === 'fulfilled' ? moments.value : [])]
  const instagram = measured?.channels.instagram
  const current = instagram?.type === setup.goalSignal?.sourceType ? instagram : undefined
  const updated = await updateBrandDocumentVersioned(brandId, live => {
    if (live.chatTeam?.weekly?.startedAt !== startedAt) return null
    const earlier = new Map((live.agentItems || []).map(item => [item.id, item]))
    for (const item of opportunities) {
      const previous = earlier.get(item.id)
      if (!previous) earlier.set(item.id, item)
    }
    const items = [...earlier.values()].slice(-80)
    return { ...live, agentItems: items, chatTeam: { ...live.chatTeam,
      competitorAccounts: rival?.accounts ?? live.chatTeam.competitorAccounts,
      weekly: { ...live.chatTeam.weekly, finishedAt: new Date().toISOString(), failures, current, channels: measured?.channels, items: opportunities },
    } }
  }, db)
  return updated.ok
}
