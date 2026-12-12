import { z } from 'zod'
import type { BrandPlan, PlanPlatform, Platform, PostFormat } from '@/lib/v1/contract'
import type { CompetitorHandle } from '@/stores/brand'
import type {} from '@/lib/competitors/data'

export const networks = ['instagram', 'facebook', 'linkedin', 'x'] as const
export const names = { instagram: 'Instagram', facebook: 'Facebook', linkedin: 'LinkedIn', x: 'X' }
export const formats = ['static', 'carousel', 'reel', 'text'] as const
export const goals = {
  more_orders: 'More orders',
  launch: 'Launch something',
  look_premium: 'Look more premium',
  stay_consistent: 'Stay consistent',
  more_followers: 'More followers',
  other: 'Something else',
}
export const involvement = {
  every_post: 'Show me every post',
  weekly: 'Show me the week on Sunday',
  post_and_tell: 'Just post and tell me after',
}
export type Limits = { name: string; channels: number; reelsPerMonth: number; email: boolean }
const count = z.number().int().min(0).max(100)
const label = z.string().trim().min(1).max(500)
export const schema = z.object({
  brandId: label,
  goal: z.enum(Object.keys(goals) as [BrandPlan['goal'], ...BrandPlan['goal'][]]),
  goalNote: label.optional(),
  pushProducts: z.array(label).max(30),
  platforms: z
    .array(
      z.object({
        platform: z.enum(networks),
        postsPerWeek: count.positive(),
        split: z.object({ static: count, carousel: count, reel: count, text: count }),
      }),
    )
    .min(1)
    .max(4),
  topicMix: z
    .array(z.object({ topic: label, share: count }))
    .min(1)
    .max(12),
  reelSource: z.enum(['own_clips', 'photos', 'mixed']),
  clipsPerWeek: count,
  involvement: z.enum(['every_post', 'weekly', 'post_and_tell']),
  updatedAt: z.string().datetime(),
})
export function totals(rows: PlanPlatform[]) {
  const result = { static: 0, carousel: 0, reel: 0, text: 0, posts: 0 }
  for (const row of rows)
    for (const f of formats) {
      result[f] += 4 * row.split[f]
      result.posts += 4 * row.split[f]
    }
  return result
}
export function issue(p: BrandPlan, limit: Limits) {
  if (!p.platforms.length) return 'Pick at least one place to post.'
  if (
    p.platforms.length > limit.channels ||
    new Set(p.platforms.map((r) => r.platform)).size !== p.platforms.length
  )
    return 'Choose fewer channels.'
  if (
    p.platforms.some(
      (r) =>
        r.postsPerWeek !== formats.reduce((n, f) => n + r.split[f], 0) ||
        (r.platform !== 'linkedin' && r.split.text),
    )
  )
    return 'Check the split for each channel.'
  if (totals(p.platforms).reel > limit.reelsPerMonth) return 'Take out a reel to fit your plan.'
  if (p.clipsPerWeek > totals(p.platforms).reel / 4 || (p.reelSource === 'photos' && p.clipsPerWeek))
    return 'Check how many clips you need each week.'
  if (p.topicMix.reduce((n, t) => n + t.share, 0) !== 100) return 'Your topics need to add up to 100%.'
  if (!schema.safeParse(p).success) return 'Check your topics and numbers.'
  return ''
}
export function pace(peers: CompetitorHandle[]) {
  const rates = peers
    .flatMap((c) => {
      const dates = (c.posts || []).map((p) => Date.parse(p.date)).filter(Number.isFinite)
      const weeks = (Math.max(...dates) - Math.min(...dates)) / 604800000
      return dates.length >= 4 && weeks >= 1 ? [Math.round((dates.length - 1) / weeks)] : []
    })
    .sort((a, b) => a - b)
  return rates.length ? rates[Math.floor(rates.length / 2)] : null
}
export type Seed = {
  neverId?: string
  involvementId?: string
  brandId: string
  goal: BrandPlan['goal']
  goalNote?: string
  pushProducts: string[]
  industry: string
  linked: Platform[]
  peers: CompetitorHandle[]
  involvement: BrandPlan['involvement']
  direction?: string
}
export function recommend(s: Seed, platform: Platform, room: number) {
  const peer = pace(s.peers)
  const local = /bakery|baker|café|restaurant|food|fashion|shoe|sneaker|footwear/i.test(s.industry)
  const growth = s.goal === 'more_followers' || s.goal === 'launch'
  const n = Math.min(
    7,
    Math.max(2, (peer ?? (local ? 4 : 3)) + (growth ? 1 : 0) - (platform === 'linkedin' ? 1 : 0)),
  )
  const reel = Math.min(
    Math.max(0, Math.floor(room / 4)),
    platform === 'linkedin' || platform === 'x' ? 0 : growth ? 2 : 1,
  )
  const text = platform === 'linkedin' ? Math.ceil(n / 3) : 0
  const carousel = Math.min(n - text - reel, s.goal === 'more_orders' ? 1 : Math.ceil(n / 3))
  const row: PlanPlatform = {
    platform,
    postsPerWeek: n,
    split: { static: n - reel - text - carousel, carousel, reel, text },
  }
  return {
    row,
    reason: [
      peer != null
        ? 'Similar accounts post about ' + peer + ' times a week.'
        : local
          ? 'Regular product photos give people a reason to come back.'
          : 'A few posts a week keep you in view.',
      platform === 'linkedin'
        ? 'I’d leave room for longer reads.'
        : growth
          ? 'I’d post more often to reach new people.'
          : s.goal === 'more_orders'
            ? local
              ? 'I’d lead with individual products.'
              : 'I’d lead with what people get from you.'
            : 'I’d mix quick updates with stories.',
    ].join(' '),
  }
}
export function suggest(s: Seed, l: Limits): BrandPlan {
  const platforms: PlanPlatform[] = []
  for (const key of (s.linked.length ? s.linked : (['instagram'] as Platform[])).slice(0, l.channels)) {
    platforms.push(recommend(s, key, l.reelsPerMonth - totals(platforms).reel).row)
  }
  const teach = /teach|inform|education|how to|tips/i.test(s.direction || '')
    ? 50
    : s.goal === 'more_orders'
      ? 20
      : 40
  return {
    brandId: s.brandId,
    goal: s.goal,
    goalNote: s.goalNote,
    pushProducts: s.pushProducts,
    platforms,
    topicMix: [
      { topic: 'Teach', share: teach },
      { topic: s.pushProducts.join(', ').slice(0, 150) || 'Products', share: 80 - teach },
      { topic: 'Behind the scenes', share: 20 },
    ],
    reelSource: 'photos',
    clipsPerWeek: 0,
    involvement: s.involvement,
    updatedAt: new Date().toISOString(),
  }
}
export const notes: Record<Platform, Record<PostFormat, string>> = {
  instagram: {
    static: 'Show one product or a piece of news.',
    carousel: 'Tell a story people can swipe through and save.',
    reel: 'Reach people who don’t follow you yet.',
    text: '',
  },
  facebook: {
    static: 'Share a local update people can pass on.',
    carousel: 'Walk people through a before and after.',
    reel: 'Give someone a short clip to share with friends.',
    text: '',
  },
  linkedin: {
    static: 'Put one result in the feed.',
    carousel: 'Turn a case study into a document worth saving.',
    reel: 'Give a quick demo. I’d use these sparingly here.',
    text: 'Start a conversation with a lesson from work.',
  },
  x: {
    static: 'Make one point with a photo.',
    carousel: 'Show the steps together in a set of photos.',
    reel: 'Show how it works in a quick video.',
    text: '',
  },
}
