import { z } from 'zod'
import type { ChatSetup } from './workflow'
import type { Recommendation } from './recommendation'

export const channelLabels = {
  instagram: 'Instagram', facebook: 'Facebook', linkedin: 'LinkedIn', x: 'X',
  whatsapp_status: 'WhatsApp Status', google_business_profile: 'Google Business Profile',
  youtube: 'YouTube Shorts', tiktok: 'TikTok', pinterest: 'Pinterest',
} as const

export type RecommendationChannel = keyof typeof channelLabels
export const recommendationChannels = Object.keys(channelLabels) as RecommendationChannel[]
export const channelSchema = z.enum(recommendationChannels)

const formats = ['static', 'carousel', 'reel', 'text'] as const
type PostingFormat = typeof formats[number]
const count = z.number().int().min(0).max(100)
const postsPerWeek = count.positive()
const splitSchema = z.strictObject({ static: count, carousel: count, reel: count, text: count })

export const cadenceSchema = z.strictObject({ postsPerWeek, split: splitSchema })
type Cadence = z.infer<typeof cadenceSchema>
type ChannelCadence = Cadence & { channel: RecommendationChannel }

const options = z.array(z.string().trim().min(1).max(140)).max(12)
const autopilot = z.enum(['check_with_me', 'routine_changes'])
export const scopeChangesSchema = z.strictObject({
  channels: z.array(z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('remove'), channel: channelSchema }),
    z.strictObject({ action: z.literal('set'), channel: channelSchema,
      postsPerWeek: postsPerWeek.nullable(), split: splitSchema.nullable() }),
  ])).max(recommendationChannels.length),
  competitors: options.nullable(),
  promote: options.nullable(),
  avoid: options.nullable(),
  autopilot: autopilot.nullable(),
  evergreenContinuity: z.boolean().nullable(),
})
export type ScopeChanges = z.infer<typeof scopeChangesSchema>

export type PostingScope = {
  channels: ChannelCadence[]
  competitors: string[]
  promote: string[]
  avoid: string[]
  autopilot: z.infer<typeof autopilot>
  evergreenContinuity: boolean
}

export function availableFormats(channel: RecommendationChannel, reels: boolean): PostingFormat[] {
  if (channel === 'youtube' || channel === 'tiktok') return reels ? ['reel'] : []
  if (['whatsapp_status', 'google_business_profile', 'pinterest'].includes(channel)) return ['static']
  if (channel === 'linkedin') return ['static', 'carousel', 'text']
  if (channel === 'x') return ['static', 'carousel']
  return reels ? ['static', 'carousel', 'reel'] : ['static', 'carousel']
}

export function cadenceIssue(row: ChannelCadence, reels: boolean) {
  if (!cadenceSchema.safeParse({ postsPerWeek: row.postsPerWeek, split: row.split }).success ||
    formats.reduce((sum, key) => sum + row.split[key], 0) !== row.postsPerWeek) {
    return `The format counts on ${channelLabels[row.channel]} need to add up to the weekly total.`
  }
  if (formats.some(format => row.split[format] && !availableFormats(row.channel, reels).includes(format))) {
    return `I can’t prepare that format for ${channelLabels[row.channel]} right now.`
  }
  return null
}

export function startingCadence(channel: RecommendationChannel, reels: boolean, n: number): ChannelCadence {
  const supported = availableFormats(channel, reels)
  const reel = supported.includes('reel') ? (supported.length === 1 ? n : 1) : 0
  const carousel = supported.includes('carousel') && n - reel > 1 ? 1 : 0
  return { channel, postsPerWeek: n, split: { static: n - reel - carousel, carousel, reel, text: 0 } }
}

export function scopeFromProposal(setup: ChatSetup, proposal: Recommendation): PostingScope {
  const agreed = setup.postingScope
  return {
    channels: proposal.plans.map(plan => ({ channel: plan.channel, ...plan.cadence })),
    competitors: agreed?.competitors ?? setup.knownCompetitors ?? [],
    promote: agreed?.promote ?? [],
    avoid: agreed?.avoid ?? [],
    autopilot: agreed?.autopilot ?? 'check_with_me',
    evergreenContinuity: agreed?.evergreenContinuity ?? false,
  }
}

function resizeCadence(row: ChannelCadence, n: number): ChannelCadence {
  const weighted = formats.map(format => {
    const exact = row.split[format] * n / row.postsPerWeek
    return { format, count: Math.floor(exact), remainder: exact % 1 }
  })
  let remaining = n - weighted.reduce((sum, format) => sum + format.count, 0)
  for (const item of weighted.sort((a, b) => b.remainder - a.remainder)) {
    if (remaining <= 0) break
    item.count++
    remaining--
  }
  const split = { ...row.split }
  for (const item of weighted) split[item.format] = item.count
  return { ...row, postsPerWeek: n, split }
}

export function applyScopeChanges(
  current: PostingScope, changes: ScopeChanges, eligible: RecommendationChannel[], reels: boolean,
): { scope: PostingScope } | { error: string } {
  if (!changes.channels.length && changes.competitors === null && changes.promote === null
    && changes.avoid === null && changes.autopilot === null && changes.evergreenContinuity === null) {
    return { error: 'What would you like to change about that plan?' }
  }
  const byChannel = new Map(current.channels.map(row => [row.channel, row]))
  const edited = new Set<RecommendationChannel>()
  for (const edit of changes.channels) {
    const { channel } = edit
    if (edited.has(channel)) return { error: `What posting schedule would you like for ${channelLabels[channel]}?` }
    edited.add(channel)
    if (edit.action === 'remove') {
      byChannel.delete(channel)
      continue
    }
    if (!eligible.includes(channel)) return { error: `Share your ${channelLabels[channel]} profile so I can include it in the plan.` }
    const row = byChannel.get(channel)
    if (!row && !edit.postsPerWeek && !edit.split) {
      return { error: `How often would you like to post on ${channelLabels[channel]}?` }
    }
    const split = edit.split
    const n = edit.postsPerWeek ?? (split ? formats.reduce((sum, key) => sum + split[key], 0) : row!.postsPerWeek)
    const planned = split ? { channel, postsPerWeek: n, split }
      : row ? resizeCadence(row, n) : startingCadence(channel, reels, n)
    const error = cadenceIssue(planned, reels)
    if (error) return { error }
    byChannel.set(channel, planned)
  }
  if (!byChannel.size) return { error: 'Which channel would you like to keep for this month?' }
  return { scope: {
    channels: [...byChannel.values()],
    competitors: changes.competitors ?? current.competitors,
    promote: changes.promote ?? current.promote,
    avoid: changes.avoid ?? current.avoid,
    autopilot: changes.autopilot ?? current.autopilot,
    evergreenContinuity: changes.evergreenContinuity ?? current.evergreenContinuity,
  } }
}

const formatNouns: Record<PostingFormat, [string, string]> = {
  static: ['photo post', 'photo posts'], carousel: ['carousel', 'carousels'],
  reel: ['reel', 'reels'], text: ['text post', 'text posts'],
}

export function describeScope(scope: PostingScope) {
  const join = new Intl.ListFormat('en', { type: 'conjunction' })
  return scope.channels.map(({ channel, postsPerWeek: n, split }) => {
    const mix = formats.filter(format => split[format])
      .map(format => `${split[format]} ${formatNouns[format][split[format] === 1 ? 0 : 1]}`)
    return `${channelLabels[channel]} · ${n} ${n === 1 ? 'post' : 'posts'} a week (${join.format(mix)})`
  }).join('\n')
}

export function describeScopeSettings(scope: PostingScope) {
  const preferences = [
    scope.autopilot === 'check_with_me' ? 'I’ll check with you before changing the plan.'
      : 'I’ll handle routine changes within the plan.',
    scope.evergreenContinuity ? 'You’ve also chosen to keep eligible evergreen posts going if a later month is still unapproved.' : '',
    scope.competitors.length ? `I’ll watch ${scope.competitors.join(', ')}.` : 'Tell me if there’s a competitor you want me to watch.',
    scope.promote.length ? `I’ll focus on ${scope.promote.join(', ')}.` : 'I’ll start with what you already offer.',
    scope.avoid.length ? `I’ll leave out ${scope.avoid.join(', ')}.` : 'I’ll stick to details I can verify.',
  ]
  return preferences.filter(Boolean).join(' ')
}
