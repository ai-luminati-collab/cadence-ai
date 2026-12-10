import type { BrandData, CalendarPost } from '@/stores/brand'
import type { BeliefKind } from '@/lib/v1/contract'
import type { Polarity } from '@/actions/beliefs'
import { emoji, hashtags, ruleStatement, wordCount, type EditPattern, type OwnerDraftEdit } from '@/lib/learning/owner-edits'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { stripLongDashes } from '@/lib/text-hygiene'
import { cleanBlancText } from '@/lib/ideas/voice'
import type { AgentItem, MetricBaseline } from './state'

const metrics = ['likes', 'comments', 'saves', 'shares', 'views'] as const
type Metric = (typeof metrics)[number]
const weekMs = 7 * 86_400_000

export function median(values: number[]) {
  const sorted = values.filter((value) => Number.isFinite(value) && value >= 0).sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  if (!sorted.length) return null
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function getDate(post: CalendarPost) {
  return post.publishedAt || post.date
}

function metricValue(post: CalendarPost, metric: Metric) {
  const counts = post.performanceMetrics
  if (!counts) return undefined
  const available = counts.availableMetrics
  // Older Facebook records used zero as a placeholder for these unavailable fields.
  if (
    available
      ? !available.includes(metric)
      : normalizePublishPlatformKey(post.platform) === 'facebook' && (metric === 'saves' || metric === 'views')
  )
    return undefined
  return counts[metric]
}

export function learningReview(brand: Pick<BrandData, 'calendar' | 'editEvents'>, now: Date) {
  const published = (brand.calendar || [])
    .filter(
      (post) =>
        post.publishStatus === 'published' ||
        post.publishedAt ||
        Object.values(post.publishResults || {}).some((r) => r.status === 'published'),
    )
    .sort((a, b) => getDate(b).localeCompare(getDate(a)))
  if (published.length < 5)
    return { summary: 'Not enough posts yet. BLANC needs five published posts.', items: [] as AgentItem[] }

  const baselineGroups = new Map<string, CalendarPost[]>()
  for (const post of published) {
    const key = JSON.stringify([normalizePublishPlatformKey(post.platform), post.format])
    const group = baselineGroups.get(key) || []
    if (group.length < 10) group.push(post)
    baselineGroups.set(key, group)
  }
  const baselines: MetricBaseline[] = [...baselineGroups.values()].map((group) => ({
    platform: group[0].platform,
    format: group[0].format,
    metrics: Object.fromEntries(
      metrics.flatMap((metric) => {
        const values = group.flatMap((p) => {
          const count = metricValue(p, metric)
          return typeof count === 'number' && Number.isFinite(count) && count >= 0 ? [count] : []
        })
        const typical = median(values)
        return typical === null ? [] : [[metric, { median: typical, count: values.length }]]
      }),
    ),
  }))

  const cutoff = now.getTime() - weekMs
  const createdAt = now.toISOString()
  const items: AgentItem[] = []
  for (const post of published) {
    if (Date.parse(getDate(post)) < cutoff || !post.performanceMetrics) continue
    const baseline = published
      .filter(
        (other) =>
          other.id !== post.id &&
          other.format === post.format &&
          normalizePublishPlatformKey(other.platform) === normalizePublishPlatformKey(post.platform) &&
          getDate(other) < getDate(post),
      )
      .slice(0, 10)
    if (post.experiment && typeof metricValue(post, 'likes') === 'number') {
      const likes = metricValue(post, 'likes')!
      const { median: prior, sample, variant } = post.experiment
      items.push({
        id: 'experiment:' + post.id,
        agent: 'learning',
        createdAt,
        postId: post.id,
        summary:
          'The ' +
          variant +
          ' experiment earned ' +
          likes +
          ' likes. The earlier median was ' +
          prior +
          ' across ' +
          sample +
          ' posts in this format. Treat it as one observation.',
        source: post.publishedUrl,
      })
    }
    for (const metric of metrics) {
      const value = metricValue(post, metric)
      const values = baseline.flatMap((p) => {
        const count = metricValue(p, metric)
        return typeof count === 'number' && Number.isFinite(count) && count >= 0 ? [count] : []
      })
      const typical = median(values)
      if (value === undefined || !Number.isFinite(value) || value < 0 || typical === null || typical <= 0 || values.length < 3)
        continue
      const result = value >= 2.5 * typical ? 'winner' : value <= 0.4 * typical ? 'loser' : null
      if (!result) continue
      items.push({
        id: 'learning:' + post.id + ':' + metric,
        agent: 'learning',
        createdAt,
        postId: post.id,
        summary: stripLongDashes(
          `${post.format} on ${post.platform} had ${value} ${metric}. The median was ${typical} across ${values.length} earlier posts in this format.`,
        ),
        source: post.publishedUrl,
        evidence: { metric, value, median: typical, sample: values.length, result },
      })
    }
  }
  for (const edit of brand.editEvents || []) {
    if (Date.parse(edit.timestamp) < cutoff || edit.originalText === edit.editedText) continue
    items.push({
      id: 'edit:' + edit.id,
      agent: 'learning',
      createdAt,
      postId: edit.postId,
      summary: 'The owner edited the ' + stripLongDashes(edit.fieldName) + ' on a ' + stripLongDashes(edit.format) + ' post.',
      edit: { before: edit.originalText, after: edit.editedText },
    })
  }
  return {
    summary: items.length ? 'Found ' + items.length + ' observations from posts and owner edits.' : 'No clear change this week.',
    items,
    change: (live: BrandData) => ({ ...live, metricBaselines: baselines }),
  }
}

export interface DerivedEditSignal {
  prompt: string
  statement: string
  kind: BeliefKind
  polarity: Polarity
  originKey: string
  editCount: number
}

function inferPatternFromPair(before: string, after: string): EditPattern | null {
  if (emoji.test(before) && !emoji.test(after)) return { kind: 'emoji', operation: 'remove' }
  if (hashtags.test(before) && !hashtags.test(after)) return { kind: 'hashtags', operation: 'remove' }
  const beforeWords = wordCount(before)
  const afterWords = wordCount(after)
  if (beforeWords >= 25 && afterWords > 0 && afterWords <= Math.floor(beforeWords * 0.65)) {
    const rounded = Math.max(15, Math.ceil(afterWords / 10) * 10)
    return { kind: 'length', maxWords: rounded }
  }
  return null
}

function describePatternForNote(pattern: EditPattern, editCount: number): DerivedEditSignal {
  switch (pattern.kind) {
    case 'emoji':
      return {
        prompt: 'You cut every emoji this week, so I stopped using them. Undo?',
        statement: ruleStatement(pattern),
        kind: 'rule',
        polarity: 'avoid',
        originKey: 'weekly-edit:emoji:remove',
        editCount,
      }
    case 'hashtags':
      return {
        prompt: 'You took out the hashtags this week, so I stopped adding them. Undo?',
        statement: ruleStatement(pattern),
        kind: 'rule',
        polarity: 'avoid',
        originKey: 'weekly-edit:hashtags:remove',
        editCount,
      }
    case 'call to action':
      return {
        prompt: "You cut the call to action on your posts this week, so I'll leave it out. Undo?",
        statement: ruleStatement(pattern),
        kind: 'rule',
        polarity: 'avoid',
        originKey: 'weekly-edit:cta:remove',
        editCount,
      }
    case 'length':
      return {
        prompt: `You shortened your captions this week, so I'll keep them under ${pattern.maxWords} words. Undo?`,
        statement: ruleStatement(pattern),
        kind: 'rule',
        polarity: 'do',
        originKey: `weekly-edit:length:${pattern.maxWords}`,
        editCount,
      }
    case 'word':
      if (pattern.replacement) {
        const orig = cleanBlancText(pattern.original)
        const repl = cleanBlancText(pattern.replacement)
        return {
          prompt: `You swapped "${orig}" for "${repl}" this week, so I'll use "${repl}" from now on. Undo?`,
          statement: ruleStatement(pattern),
          kind: 'rule',
          polarity: 'do',
          originKey: `weekly-edit:word:${orig.toLowerCase()}:${repl.toLowerCase()}`,
          editCount,
        }
      }
      return {
        prompt: `You cut "${cleanBlancText(pattern.original)}" from your drafts this week, so I stopped using it. Undo?`,
        statement: ruleStatement(pattern),
        kind: 'rule',
        polarity: 'avoid',
        originKey: `weekly-edit:word:${cleanBlancText(pattern.original).toLowerCase()}:none`,
        editCount,
      }
    case 'tone':
      return {
        prompt: `You made your posts ${pattern.direction} this week, so I shifted my tone to match. Undo?`,
        statement: ruleStatement(pattern),
        kind: 'rule',
        polarity: 'do',
        originKey: `weekly-edit:tone:${pattern.direction}`,
        editCount,
      }
    case 'format':
      return {
        prompt: `You switched drafts to ${pattern.format.toLowerCase()} this week, so I'll lean toward ${pattern.format.toLowerCase()} posts. Undo?`,
        statement: ruleStatement(pattern),
        kind: 'lesson',
        polarity: 'do',
        originKey: `weekly-edit:format:${pattern.format.toLowerCase()}`,
        editCount,
      }
  }
}

export function summarizeWeeklyEditSignal(
  brand: Pick<BrandData, 'ownerDraftEdits' | 'editEvents'>,
  now: Date,
): DerivedEditSignal | null {
  const cutoff = now.getTime() - weekMs
  const recentDraftEdits: OwnerDraftEdit[] = (brand.ownerDraftEdits || []).filter(
    (edit) => Date.parse(edit.at) >= cutoff && (edit.before !== edit.after || Boolean(edit.reason)),
  )

  const recentEvents = (brand.editEvents || []).filter(
    (ev) => Date.parse(ev.timestamp) >= cutoff && ev.originalText !== ev.editedText,
  )

  if (!recentDraftEdits.length && !recentEvents.length) return null

  const patternCounts = new Map<string, { pattern: EditPattern; count: number }>()
  for (const edit of recentDraftEdits) {
    const pat = edit.pattern ?? inferPatternFromPair(edit.before, edit.after)
    if (pat) {
      const key = JSON.stringify(pat)
      const entry = patternCounts.get(key) || { pattern: pat, count: 0 }
      entry.count += 1
      patternCounts.set(key, entry)
    }
  }
  for (const ev of recentEvents) {
    const pat = inferPatternFromPair(ev.originalText, ev.editedText)
    if (pat) {
      const key = JSON.stringify(pat)
      const entry = patternCounts.get(key) || { pattern: pat, count: 0 }
      entry.count += 1
      patternCounts.set(key, entry)
    }
  }

  if (patternCounts.size > 0) {
    const top = [...patternCounts.values()].sort((a, b) => b.count - a.count)[0]
    return describePatternForNote(top.pattern, top.count)
  }

  // Fact correction fallback
  const factEdit = recentDraftEdits.find((e) => e.fact)
  if (factEdit?.fact) {
    const before = cleanBlancText(factEdit.fact.before)
    const after = cleanBlancText(factEdit.fact.after)
    return {
      prompt: `You changed "${before}" to "${after}" this week, so I saved "${after}". Undo?`,
      statement: `Use "${after}" instead of "${before}" for ${factEdit.fact.field}.`,
      kind: 'fact',
      polarity: 'do',
      originKey: `weekly-edit:fact:${factEdit.fact.field}:${after.toLowerCase().slice(0, 40)}`,
      editCount: recentDraftEdits.length + recentEvents.length,
    }
  }

  // General edit fallback so any week with real owner edits produces one visible learning note
  const totalEdits = recentDraftEdits.length + recentEvents.length
  return {
    prompt: "You tightened your captions this week, so I'll keep future drafts closer to your wording. Undo?",
    statement: 'Keep post wording tight and direct, matching recent owner edits.',
    kind: 'lesson',
    polarity: 'do',
    originKey: `weekly-edit:general:${now.toISOString().slice(0, 10)}`,
    editCount: totalEdits,
  }
}
