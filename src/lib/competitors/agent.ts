import type { BrandData, CompetitorHandle } from '@/stores/brand'
import { getConnection } from '@/lib/server/connections'
import { median } from '@/lib/agents/learning'
import type { AgentItem } from '@/lib/agents/state'
import { stripLongDashes } from '@/lib/text-hygiene'
import { approvedCompetitors, postLink, profileLink, type CompetitorPlatform, type CompetitorPost } from './data'
import { readInstagramBusiness } from './sources'
import { readApifyPosts } from './apify'

/** A second source of posts for any platform (Apify). Never throws; null means "no data, move on". */
export type MorePosts = (platform: CompetitorPlatform, profile: string) => Promise<{ posts: CompetitorPost[] } | null>
const providerCallsPerRun = 12

const dayMs = 86_400_000
const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * dayMs).toISOString().slice(0, 10)
const count = (post: CompetitorPost) =>
  post.likes !== undefined && post.comments !== undefined ? post.likes + post.comments : post.views

export function combinePosts(previous: CompetitorPost[], fresh: CompetitorPost[]) {
  return [...new Map([...previous, ...fresh].map(post => [post.link, post])).values()]
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 200)
}

export async function gatherApproved(
  accounts: CompetitorHandle[],
  read: (profile: string) => ReturnType<typeof readInstagramBusiness>,
  readMore?: MorePosts,
) {
  const result: CompetitorHandle[] = []
  let pause = false
  let fetched = 0
  let provider = 0
  for (const account of approvedCompetitors(accounts)) {
    const profile = account.handles.instagram
    const remote = profile && !pause && fetched++ < 8 ? await read(profile) : null
    if (remote?.pause) pause = true
    let fresh = remote?.posts || []
    if (readMore) {
      // One pull at a time and a fixed budget per run, so a long competitor list cannot run up a bill.
      for (const platform of ['instagram', 'linkedin', 'facebook'] as const) {
        const address = account.handles[platform]
        if (!address || !profileLink(platform, address)) continue
        if (platform === 'instagram' && remote?.posts.length) continue // Meta's official feed already answered
        if (provider++ >= providerCallsPerRun) break
        fresh = [...fresh, ...(await readMore(platform, address))?.posts ?? []]
      }
    }
    result.push({
      ...account, posts: combinePosts(account.posts || [], fresh),
      followers: remote?.followers ?? account.followers,
    })
  }
  return result
}

export function reviewCompetitor(account: CompetitorHandle, now: Date) {
  const mayUse = stripLongDashes(account.name)
  const medians: CompetitorHandle['medians'] = {}
  const items: AgentItem[] = []
  const today = now.toISOString().slice(0, 10)
  const recent = daysAgo(now, 21)
  for (const platform of ['instagram','linkedin','facebook'] as const) {
    const posts = combinePosts([], account.posts || []).filter(p => p.date <= today && postLink(p.link)?.platform === platform)
    for (const metric of ['interactions', 'views'] as const) {
      const measured = posts.flatMap(p => {
        const value = metric === 'views' ? p.views : p.likes !== undefined && p.comments !== undefined ? count(p) : undefined
        return typeof value === 'number' ? [{ post: p, value }] : []
      })
      const lastTwenty = new Set(posts.slice(0, 20))
      const currentMedian = median(measured.filter(p => lastTwenty.has(p.post)).map(p => p.value))
      if (medians[platform] === undefined && currentMedian !== null) medians[platform] = currentMedian
      const baseline = measured.filter(p => p.post.date < recent).slice(0, 20)
      const typical = median(baseline.map(p => p.value))
      if (typical === null || typical <= 0 || baseline.length < 3) continue
      const winners = measured.filter(p => p.post.date >= recent && p.value >= 2.5 * typical)
      if (winners.length < 3) continue
      const latest = winners[0].post
      items.push({
        id: ['competitors', account.id, platform, metric, latest.link].join(':'),
        agent: 'competitors', createdAt: now.toISOString(), source: latest.link,
        summary: mayUse + ' had ' + winners.length + ' posts reach at least 2.5 times its usual ' + metric + ' in three weeks. Its earlier median was ' + typical + '.',
        competitor: {
          accountId: account.id, idea: 'A series of posts earned more interaction than a one-off post typically did.',
          angle: 'Try a short series answering related questions about one of your own products.',
          evidence: winners.map(p => p.post.link),
        },
      })
    }
    for (const post of posts.filter(p => p.date >= recent)) {
      const cutoff = new Date(Date.parse(post.date) - 90 * dayMs).toISOString().slice(0, 10)
      const earlier = posts.filter(p => p.date < post.date)
      if (!earlier.some(p => p.date <= cutoff) || earlier.some(p => p.date > cutoff && p.format === post.format)) continue
      items.push({
        id: ['competitors', account.id, 'format', post.link].join(':'),
        agent: 'competitors', createdAt: now.toISOString(), source: post.link,
        summary: mayUse + ' posted in the ' + post.format.toLowerCase() + ' format. Its saved posts show no use of this format in the prior 90 days.',
        competitor: { accountId: account.id, idea: 'It used a different format to present its content.',
          angle: 'Use the format to answer a question from your own customers in your own words.', evidence: [post.link] },
      })
    }
  }
  return { items, medians }
}

export async function runCompetitors(brand: BrandData, now: Date) {
  const accounts = approvedCompetitors(brand.brandInfo?.competitorHandles)
  if (!accounts.length) return { summary: 'No competitors approved.' }
  const connection = accounts.some(account => account.handles.instagram) ? await getConnection(brand.id, 'meta') : null
  // BLANC's other Apify code reads APIFY_API_TOKEN; accept that name first so one variable serves every use.
  const token = (process.env.APIFY_API_TOKEN || process.env.APIFY_TOKEN)?.trim()
  const observed = await gatherApproved(accounts, profile => connection?.igUserId ?
    readInstagramBusiness({ igUserId: connection.igUserId, accessToken: connection.accessToken }, profile) : Promise.resolve(null),
    token ? (platform, address) => readApifyPosts(token, platform, address) : undefined)
  const results = new Map(observed.map(account => [account.id, { account, ...reviewCompetitor(account, now) }]))
  const known = new Set(brand.agentItems?.map(item => item.id))
  const items = [...results.values()].flatMap(result => result.items).filter(item => !known.has(item.id))
  return {
    summary: items.length ? 'Found ' + items.length + ' changes on approved competitor accounts.' : 'No clear competitor change this week.',
    change: (live: BrandData) => {
      if (!live.brandInfo) return live
      const profiles = live.brandInfo.competitorHandles || []
      const unchanged = new Set(profiles.filter(account => {
        const previous = accounts.find(old => old.id === account.id)
        return previous && account.approvedAt === previous.approvedAt && JSON.stringify(account.handles) === JSON.stringify(previous.handles)
      }).map(account => account.id))
      const next = profiles.map(account => {
        const result = results.get(account.id)
        return !unchanged.has(account.id) || !result ? account : {
          ...account, followers: result.account.followers, medians: result.medians,
          posts: combinePosts(result.account.posts || [], (account.posts || []).filter(post => {
            const original = accounts.find(previous => previous.id === account.id)?.posts?.find(existing => existing.link === post.link)
            return JSON.stringify(original) !== JSON.stringify(post)
          })),
        }
      })
      const saved = items.filter(item => item.competitor && unchanged.has(item.competitor.accountId))
      return { ...live, brandInfo: { ...live.brandInfo, competitorHandles: next },
        agentItems: [...(live.agentItems || []), ...saved.filter(item => !live.agentItems?.some(previous => previous.id === item.id))] }
    },
  }
}
