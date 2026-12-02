import type { BrandData, CalendarPost } from '@/stores/brand'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { stripLongDashes } from '@/lib/text-hygiene'
import type { AgentItem, MetricBaseline } from './state'

const metrics = ['likes', 'comments', 'saves', 'shares', 'views'] as const
type Metric = typeof metrics[number]
const weekMs = 7 * 86_400_000

export function median(values: number[]) {
  const sorted = values.filter(value => Number.isFinite(value) && value >= 0).sort((a, b) => a - b)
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
  if (available ? !available.includes(metric) :
    (normalizePublishPlatformKey(post.platform) === 'facebook' && (metric === 'saves' || metric === 'views'))) return undefined
  return counts[metric]
}

export function learningReview(brand: Pick<BrandData, 'calendar' | 'editEvents'>, now: Date) {
  const published = (brand.calendar || []).filter(post =>
    post.publishStatus === 'published' || post.publishedAt || Object.values(post.publishResults || {}).some(r => r.status === 'published')
  ).sort((a, b) => getDate(b).localeCompare(getDate(a)))
  if (published.length < 5) return { summary: 'Not enough posts yet. BLANC needs five published posts.', items: [] as AgentItem[] }

  const baselineGroups = new Map<string, CalendarPost[]>()
  for (const post of published) {
    const key = JSON.stringify([normalizePublishPlatformKey(post.platform), post.format])
    const group = baselineGroups.get(key) || []
    if (group.length < 10) group.push(post)
    baselineGroups.set(key, group)
  }
  const baselines: MetricBaseline[] = [...baselineGroups.values()].map(group => ({
    platform: group[0].platform, format: group[0].format,
    metrics: Object.fromEntries(metrics.flatMap(metric => {
      const values = group.flatMap(p => {
        const count = metricValue(p, metric)
        return typeof count === 'number' && Number.isFinite(count) && count >= 0 ? [count] : []
      })
      const typical = median(values)
      return typical === null ? [] : [[metric, { median: typical, count: values.length }]]
    })),
  }))

  const cutoff = now.getTime() - weekMs
  const createdAt = now.toISOString()
  const items: AgentItem[] = []
  for (const post of published) {
    if (Date.parse(getDate(post)) < cutoff || !post.performanceMetrics) continue
    const baseline = published.filter(other => other.id !== post.id && other.format === post.format &&
      normalizePublishPlatformKey(other.platform) === normalizePublishPlatformKey(post.platform) &&
      getDate(other) < getDate(post)).slice(0, 10)
    if (post.experiment && typeof metricValue(post, 'likes') === 'number') {
      const likes = metricValue(post, 'likes')!
      const { median: prior, sample, variant } = post.experiment
      items.push({
        id: 'experiment:' + post.id, agent: 'learning', createdAt, postId: post.id,
        summary: 'The ' + variant + ' experiment earned ' + likes + ' likes. The earlier median was ' + prior +
          ' across ' + sample + ' posts in this format. Treat it as one observation.',
        source: post.publishedUrl,
      })
    }
    for (const metric of metrics) {
      const value = metricValue(post, metric)
      const values = baseline.flatMap(p => {
        const count = metricValue(p, metric)
        return typeof count === 'number' && Number.isFinite(count) && count >= 0 ? [count] : []
      })
      const typical = median(values)
      if (value === undefined || !Number.isFinite(value) || value < 0 || typical === null || typical <= 0 || values.length < 3) continue
      const result = value >= 2.5 * typical ? 'winner' : value <= 0.4 * typical ? 'loser' : null
      if (!result) continue
      items.push({
        id: 'learning:' + post.id + ':' + metric, agent: 'learning', createdAt, postId: post.id,
        summary: stripLongDashes(`${post.format} on ${post.platform} had ${value} ${metric}. The median was ${typical} across ${values.length} earlier posts in this format.`),
        source: post.publishedUrl,
        evidence: { metric, value, median: typical, sample: values.length, result },
      })
    }
  }
  for (const edit of brand.editEvents || []) {
    if (Date.parse(edit.timestamp) < cutoff || edit.originalText === edit.editedText) continue
    items.push({
      id: 'edit:' + edit.id, agent: 'learning', createdAt, postId: edit.postId,
      summary: 'The owner edited the ' + stripLongDashes(edit.fieldName) + ' on a ' + stripLongDashes(edit.format) + ' post.',
      edit: { before: edit.originalText, after: edit.editedText },
    })
  }
  return { summary: items.length ? 'Found ' + items.length + ' observations from posts and owner edits.' : 'No clear change this week.', items, change: (live: BrandData) => ({ ...live, metricBaselines: baselines }) }
}
