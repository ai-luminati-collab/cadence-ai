import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData, CompetitorHandle } from '@/stores/brand'
import type { Platform, PostFormat } from '@/lib/v1/contract'
import { getConnection } from '@/lib/server/connections'
import { median } from '@/lib/agents/learning'
import type { AgentItem } from '@/lib/agents/state'
import { stripLongDashes } from '@/lib/text-hygiene'
import {
  saveWeeklyIdeas,
  upsertBrainBelief,
  type IdeaCandidate,
} from '@/lib/ideas/engine'
import { cleanBlancText } from '@/lib/ideas/voice'
import {
  approvedCompetitors,
  postLink,
  profileLink,
  type CompetitorPlatform,
  type CompetitorPost,
} from './data'
import { readInstagramBusiness } from './sources'
import { apifyToken, readApifyPosts } from './apify'

/** A second source of posts for any platform (Apify). Never throws; null means "no data, move on". */
export type MorePosts = (platform: CompetitorPlatform, profile: string) => Promise<{ posts: CompetitorPost[] } | null>
const providerCallsPerRun = 12

const dayMs = 86_400_000
const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * dayMs).toISOString().slice(0, 10)
const count = (post: CompetitorPost) =>
  post.likes !== undefined && post.comments !== undefined ? post.likes + post.comments : post.views
const GIVEAWAY_RE = /\b(giveaway|give away|contest|sweepstakes?|enter to win|win an?|chance to win|raffle)\b/i

export interface CompetitorTopPostInsight {
  accountId: string
  accountName: string
  platform: CompetitorPlatform
  post: CompetitorPost
  engagement: number
  typical: number
  ratio: number
  format: string
  hook: string
  topic: string
  whyItWorked: string
  summary: string
  lessonStatement: string
  ideaCandidate: IdeaCandidate
}

export function combinePosts(previous: CompetitorPost[], fresh: CompetitorPost[]) {
  return [...new Map([...previous, ...fresh].map((post) => [post.link, post])).values()]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 200)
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
        fresh = [...fresh, ...((await readMore(platform, address))?.posts ?? [])]
      }
    }
    result.push({
      ...account,
      posts: combinePosts(account.posts || [], fresh),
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
  for (const platform of ['instagram', 'linkedin', 'facebook'] as const) {
    const posts = combinePosts([], account.posts || []).filter(
      (p) => p.date <= today && postLink(p.link)?.platform === platform,
    )
    for (const metric of ['interactions', 'views'] as const) {
      const measured = posts.flatMap((p) => {
        const value =
          metric === 'views'
            ? p.views
            : p.likes !== undefined && p.comments !== undefined
              ? count(p)
              : undefined
        return typeof value === 'number' ? [{ post: p, value }] : []
      })
      const lastTwenty = new Set(posts.slice(0, 20))
      const currentMedian = median(measured.filter((p) => lastTwenty.has(p.post)).map((p) => p.value))
      if (medians[platform] === undefined && currentMedian !== null) medians[platform] = currentMedian
      const baseline = measured.filter((p) => p.post.date < recent).slice(0, 20)
      const typical = median(baseline.map((p) => p.value))
      if (typical === null || typical <= 0 || baseline.length < 3) continue
      const winners = measured.filter((p) => p.post.date >= recent && p.value >= 2.5 * typical)
      if (winners.length < 3) continue
      const latest = winners[0].post
      items.push({
        id: ['competitors', account.id, platform, metric, latest.link].join(':'),
        agent: 'competitors',
        createdAt: now.toISOString(),
        source: latest.link,
        summary:
          mayUse +
          ' had ' +
          winners.length +
          ' posts reach at least 2.5 times its usual ' +
          metric +
          ' in three weeks. Its earlier median was ' +
          typical +
          '.',
        competitor: {
          accountId: account.id,
          idea: 'A series of posts earned more interaction than a one-off post typically did.',
          angle: 'Try a short series answering related questions about one of your own products.',
          evidence: winners.map((p) => p.post.link),
        },
      })
    }
    for (const post of posts.filter((p) => p.date >= recent)) {
      const cutoff = new Date(Date.parse(post.date) - 90 * dayMs).toISOString().slice(0, 10)
      const earlier = posts.filter((p) => p.date < post.date)
      if (!earlier.some((p) => p.date <= cutoff) || earlier.some((p) => p.date > cutoff && p.format === post.format))
        continue
      items.push({
        id: ['competitors', account.id, 'format', post.link].join(':'),
        agent: 'competitors',
        createdAt: now.toISOString(),
        source: post.link,
        summary:
          mayUse +
          ' posted in the ' +
          post.format.toLowerCase() +
          ' format. Its saved posts show no use of this format in the prior 90 days.',
        competitor: {
          accountId: account.id,
          idea: 'It used a different format to present its content.',
          angle: 'Use the format to answer a question from your own customers in your own words.',
          evidence: [post.link],
        },
      })
    }
  }
  return { items, medians }
}

function toContractFormat(rawFormat: string): PostFormat {
  const lower = rawFormat.toLowerCase().trim()
  if (lower === 'reel' || lower === 'video') return 'reel'
  if (lower === 'carousel') return 'carousel'
  if (lower === 'text' || lower === 'thread') return 'text'
  return 'static'
}

function describeHookAndTopic(firstLine?: string, format = 'Static'): {
  hook: string
  hookReason: string
  topic: string
  shortTopic: string
} {
  const cleaned = cleanBlancText((firstLine || '').replace(/#[\p{L}\p{N}_]+/gu, '').trim())
  if (!cleaned) {
    const fallbackTopic = format.toLowerCase() === 'reel' ? 'behind-the-scenes clip' : 'product spotlight'
    return {
      hook: 'Led straight with the visual',
      hookReason: 'getting straight to the visual without filler',
      topic: fallbackTopic,
      shortTopic: fallbackTopic,
    }
  }

  const snippet = cleaned.length > 72 ? `${cleaned.slice(0, 69).trim()}...` : cleaned
  const lower = cleaned.toLowerCase()

  let shortTopic = 'recent post'
  if (/\b(how we make|how it's made|how its made|behind the scenes|from scratch|in the kitchen|in the studio|process|making)\b/i.test(lower)) {
    shortTopic = "how it's made"
  } else if (/\b(before and after|transformation|makeover|result|case study)\b/i.test(lower)) {
    shortTopic = 'before and after'
  } else if (/\b(mistake|avoid|stop doing|myth|truth about)\b/i.test(lower)) {
    shortTopic = 'common mistake to avoid'
  } else if (/\b(why|how to|3 ways|tips|guide|steps)\b/i.test(lower)) {
    shortTopic = 'quick how-to'
  } else {
    const words = cleaned
      .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 5)
      .join(' ')
      .toLowerCase()
    shortTopic = words || 'featured story'
  }

  if (cleaned.includes('?')) {
    return {
      hook: `Opened with a direct question ("${snippet}")`,
      hookReason: 'opening with a direct question people wanted to answer',
      topic: snippet,
      shortTopic,
    }
  }
  if (/\b\d+\b/.test(cleaned)) {
    return {
      hook: `Led with a specific number ("${snippet}")`,
      hookReason: 'putting a concrete number in the first line',
      topic: snippet,
      shortTopic,
    }
  }
  if (cleaned.length <= 55) {
    return {
      hook: `Opened with a short punchy line ("${snippet}")`,
      hookReason: 'keeping the opening line short and clear',
      topic: snippet,
      shortTopic,
    }
  }
  return {
    hook: `Opened with a clear story hook ("${snippet}")`,
    hookReason: 'leading with one specific detail instead of a broad pitch',
    topic: snippet,
    shortTopic,
  }
}

/**
 * Ranks recent posts across approved competitors against each account's own typical numbers,
 * explains the top 1 to 3 in plain words (format, hook, topic, why it probably worked),
 * or returns a plain "nothing new" reason explaining why.
 */
export function explainTopCompetitorPosts(
  accounts: CompetitorHandle[],
  now: Date,
): { top: CompetitorTopPostInsight[]; nothingNewReason?: string } {
  const approved = approvedCompetitors(accounts)
  if (!approved.length) {
    return {
      top: [],
      nothingNewReason: 'Nothing new from competitors this week: no competitors are approved in your plan yet.',
    }
  }

  const today = now.toISOString().slice(0, 10)
  const recentCutoff = daysAgo(now, 21)
  const allPostsCount = approved.reduce((sum, acc) => sum + (acc.posts?.length || 0), 0)
  if (allPostsCount === 0) {
    return {
      top: [],
      nothingNewReason: "Nothing new from competitors this week: I couldn't read any public posts from their pages.",
    }
  }

  let hasEnoughBaseline = false
  let hasRecentPosts = false
  const candidates: CompetitorTopPostInsight[] = []

  for (const account of approved) {
    const cleanName = cleanBlancText(account.name) || 'Your competitor'
    for (const platform of ['instagram', 'linkedin', 'facebook'] as const) {
      const posts = combinePosts([], account.posts || []).filter(
        (p) =>
          p.date <= today &&
          postLink(p.link)?.platform === platform &&
          !GIVEAWAY_RE.test(p.firstLine || ''),
      )
      const measured = posts.flatMap((p) => {
        const val = count(p)
        return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? [{ post: p, value: val }] : []
      })
      if (measured.length < 3) continue

      const baselinePool = measured.filter((m) => m.post.date < recentCutoff).slice(0, 20)
      const typicalSource = baselinePool.length >= 3 ? baselinePool : measured.slice(0, 20)
      const typical = median(typicalSource.map((m) => m.value))
      if (typical === null || typical <= 0) continue
      hasEnoughBaseline = true

      const recentMeasured = measured.filter((m) => m.post.date >= recentCutoff)
      if (recentMeasured.length > 0) hasRecentPosts = true

      for (const { post, value } of recentMeasured) {
        const ratio = Number((value / typical).toFixed(1))
        if (value <= typical || ratio < 1.2) continue

        const formatLabel = post.format.toLowerCase()
        const contractFormat = toContractFormat(post.format)
        const { hook, hookReason, topic, shortTopic } = describeHookAndTopic(post.firstLine, post.format)
        const metricLabel =
          post.likes !== undefined && post.comments !== undefined ? 'likes and comments' : 'views'
        const platformLabel =
          platform === 'instagram' ? 'Instagram' : platform === 'linkedin' ? 'LinkedIn' : 'Facebook'

        const whyItWorked = cleanBlancText(
          `It got ${value} ${metricLabel} (${ratio}x ${cleanName}'s usual ${Math.round(typical)}). Format: ${formatLabel}. Hook: ${hook}. Topic: ${topic}. It likely worked by ${hookReason}.`,
        )

        const summary = cleanBlancText(
          `${cleanName}'s ${platformLabel} ${formatLabel} on "${shortTopic}" got ${ratio}x their usual engagement (${value} vs ${Math.round(typical)}). ${hook}.`,
        )

        const lessonStatement = cleanBlancText(
          `On ${platformLabel}, ${cleanName}'s ${formatLabel} about ${shortTopic} beat their usual numbers (${ratio}x) by ${hookReason}.`,
        )

        const prompt = cleanBlancText(
          `${cleanName}'s '${shortTopic}' ${formatLabel} did well this week. Want one like it, in your style?`,
        )

        candidates.push({
          accountId: account.id,
          accountName: cleanName,
          platform,
          post,
          engagement: value,
          typical,
          ratio,
          format: formatLabel,
          hook,
          topic,
          whyItWorked,
          summary,
          lessonStatement,
          ideaCandidate: {
            source: 'competitor',
            prompt,
            why: whyItWorked,
            sourceUrl: post.link,
            topic: `${shortTopic} in our own style`,
            angle: `Use a ${formatLabel} format and try ${hookReason}, grounded in our own products and voice.`,
            preferredFormat: contractFormat,
            preferredPlatform: platform as Platform,
            dedupeKey: `competitor:${account.id}:${post.link}`,
          },
        })
      }
    }
  }

  candidates.sort((a, b) => b.ratio - a.ratio || b.engagement - a.engagement)

  // Pick top 1 to 3 distinct posts
  const seenLinks = new Set<string>()
  const top: CompetitorTopPostInsight[] = []
  for (const item of candidates) {
    if (seenLinks.has(item.post.link)) continue
    seenLinks.add(item.post.link)
    top.push(item)
    if (top.length >= 3) break
  }

  if (top.length > 0) {
    return { top }
  }

  if (!hasEnoughBaseline) {
    return {
      top: [],
      nothingNewReason:
        "Nothing new from competitors this week: their pages have too few posts with engagement counts to tell what's typical yet.",
    }
  }
  if (!hasRecentPosts) {
    return {
      top: [],
      nothingNewReason:
        'Nothing new from competitors this week: none of your approved competitors posted in the last three weeks.',
    }
  }
  return {
    top: [],
    nothingNewReason:
      'Nothing new from competitors this week: none of their recent posts beat their usual engagement.',
  }
}

export async function runCompetitors(brand: BrandData, now: Date, admin?: SupabaseClient) {
  const accounts = approvedCompetitors(brand.brandInfo?.competitorHandles)
  if (!accounts.length) {
    return { summary: 'Nothing new from competitors this week: no competitors are approved in your plan yet.' }
  }
  const connection = accounts.some((account) => account.handles.instagram)
    ? await getConnection(brand.id, 'meta')
    : null
  const token = apifyToken()
  const observed = await gatherApproved(
    accounts,
    (profile) =>
      connection?.igUserId
        ? readInstagramBusiness({ igUserId: connection.igUserId, accessToken: connection.accessToken }, profile)
        : Promise.resolve(null),
    token ? (platform, address) => readApifyPosts(token, platform, address) : undefined,
  )

  const results = new Map(observed.map((account) => [account.id, { account, ...reviewCompetitor(account, now) }]))
  const { top, nothingNewReason } = explainTopCompetitorPosts(observed, now)

  const topAgentItems: AgentItem[] = top.map((insight) => ({
    id: ['competitors', 'top', insight.accountId, insight.post.link].join(':'),
    agent: 'competitors',
    createdAt: now.toISOString(),
    source: insight.post.link,
    summary: insight.summary,
    competitor: {
      accountId: insight.accountId,
      idea: insight.whyItWorked,
      angle: insight.ideaCandidate.angle || 'Share your own version in your voice.',
      evidence: [insight.post.link],
      format: insight.format,
      hook: insight.hook,
      topic: insight.topic,
      whyItWorked: insight.whyItWorked,
      ratio: insight.ratio,
    },
  }))

  const known = new Set(brand.agentItems?.map((item) => item.id))
  const reviewItems = [...results.values()].flatMap((result) => result.items)
  const combinedItems = [...topAgentItems, ...reviewItems].filter((item) => !known.has(item.id))

  if (admin && top.length > 0) {
    const brandRow = await admin.from('brands').select('created_by').eq('id', brand.id).maybeSingle()
    const ownerId = (brandRow.data?.created_by as string | undefined) ?? null

    for (const insight of top) {
      await upsertBrainBelief(admin, brand.id, ownerId, {
        kind: 'lesson',
        polarity: 'do',
        statement: insight.lessonStatement,
        status: 'proposed',
        origin: 'research',
        originKey: `competitor-top:${insight.accountId}:${insight.post.link}`,
        confidence: 0.72,
        evidence: [
          {
            sourceType: 'research',
            sourceRef: insight.post.link,
            note: insight.whyItWorked,
          },
        ],
      })
    }

    await saveWeeklyIdeas(
      admin,
      brand,
      top.map((insight) => insight.ideaCandidate),
      now,
    )
  }

  const summary = top.length
    ? `Explained ${top.length} standout competitor ${top.length === 1 ? 'post' : 'posts'} from this week.`
    : nothingNewReason || 'Nothing new from competitors this week: no clear shift in their recent posts.'

  return {
    summary,
    change: (live: BrandData) => {
      if (!live.brandInfo) return live
      const profiles = live.brandInfo.competitorHandles || []
      const unchanged = new Set(
        profiles
          .filter((account) => {
            const previous = accounts.find((old) => old.id === account.id)
            return (
              previous &&
              account.approvedAt === previous.approvedAt &&
              JSON.stringify(account.handles) === JSON.stringify(previous.handles)
            )
          })
          .map((account) => account.id),
      )
      const next = profiles.map((account) => {
        const result = results.get(account.id)
        return !unchanged.has(account.id) || !result
          ? account
          : {
              ...account,
              followers: result.account.followers,
              medians: result.medians,
              posts: combinePosts(
                result.account.posts || [],
                (account.posts || []).filter((post) => {
                  const original = accounts
                    .find((previous) => previous.id === account.id)
                    ?.posts?.find((existing) => existing.link === post.link)
                  return JSON.stringify(original) !== JSON.stringify(post)
                }),
              ),
            }
      })
      const saved = combinedItems.filter((item) => item.competitor && unchanged.has(item.competitor.accountId))
      return {
        ...live,
        brandInfo: { ...live.brandInfo, competitorHandles: next },
        agentItems: [
          ...(live.agentItems || []),
          ...saved.filter((item) => !live.agentItems?.some((previous) => previous.id === item.id)),
        ],
      }
    },
  }
}
