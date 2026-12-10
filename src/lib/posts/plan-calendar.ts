import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandPlan, Platform, PostFormat } from '@/lib/v1/contract'
import { getAdmin, isMissingTable } from '@/lib/server/admin'
import type { BrandInfo } from '@/stores/brand'
import { displayFormat, displayPlatform, normalizePlatform } from './types'

export interface PlannedCalendarSlot {
  id: string
  date: string            // YYYY-MM-DD
  scheduledFor: string    // ISO timestamp
  platform: Platform
  platformLabel: string
  format: PostFormat
  formatLabel: string
  topic: string
  planSlot: string        // e.g. '2026-W51:instagram:2'
  weekIndex: number
  reelSource?: BrandPlan['reelSource']
  productHint?: string
}

/** ISO week identifier like '2026-W51'. */
export function isoWeekKey(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const dayNum = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`
}

function addDaysUtc(base: Date, days: number): Date {
  const d = new Date(base.getTime())
  d.setUTCDate(d.getUTCDate() + days)
  return d
}

function toYmdUtc(d: Date): string {
  return d.toISOString().slice(0, 10)
}

/** Pick evenly spaced day offsets inside a 7-day week (0..6) for `count` posts. */
function dayOffsetsInWeek(count: number, platformOffset: number): number[] {
  if (count <= 0) return []
  const offsets: number[] = []
  for (let i = 0; i < count; i++) {
    const raw = Math.floor((i * 7) / count) + platformOffset
    offsets.push(raw % 7)
  }
  return offsets.sort((a, b) => a - b)
}

/** Expand a platform's weekly split into an interleaved sequence of formats. */
function expandWeeklyFormats(split: BrandPlan['platforms'][number]['split'], targetCount: number): PostFormat[] {
  const counts: Record<PostFormat, number> = {
    static: Math.max(0, Math.round(split.static || 0)),
    carousel: Math.max(0, Math.round(split.carousel || 0)),
    reel: Math.max(0, Math.round(split.reel || 0)),
    text: Math.max(0, Math.round(split.text || 0)),
  }
  const order: PostFormat[] = ['static', 'carousel', 'reel', 'text']
  const out: PostFormat[] = []
  let guard = 0
  while (out.length < targetCount && guard < 100) {
    guard++
    let added = false
    for (const fmt of order) {
      if (counts[fmt] > 0 && out.length < targetCount) {
        out.push(fmt)
        counts[fmt]--
        added = true
      }
    }
    if (!added) break
  }
  while (out.length < targetCount) {
    out.push('static')
  }
  return out
}

/** Build a weighted topic cycle from `plan.topicMix` (shares summing to 100). */
function buildTopicPicker(topicMix: BrandPlan['topicMix']): (index: number) => string {
  const clean = (topicMix || []).filter((t) => t.topic?.trim() && t.share > 0)
  if (clean.length === 0) return () => 'Brand story'
  const totalShare = clean.reduce((sum, t) => sum + t.share, 0) || 100
  // Build a deterministic 20-slot weighted sequence using largest-remainder allocation.
  const buckets = 20
  const exact = clean.map((t) => ({ topic: t.topic.trim(), exact: (t.share / totalShare) * buckets }))
  const counts = exact.map((e) => Math.floor(e.exact))
  const rem = buckets - counts.reduce((a, b) => a + b, 0)
  const remainders = exact
    .map((e, i) => ({ i, frac: e.exact - counts[i] }))
    .sort((a, b) => b.frac - a.frac)
  for (let k = 0; k < rem && k < remainders.length; k++) {
    counts[remainders[k].i]++
  }
  // Interleave topics so the same topic doesn't repeat back-to-back.
  const seq: string[] = []
  const left = [...counts]
  while (seq.length < buckets) {
    let added = false
    for (let i = 0; i < clean.length; i++) {
      if (left[i] > 0) {
        seq.push(clean[i].topic.trim())
        left[i]--
        added = true
      }
    }
    if (!added) break
  }
  return (index: number) => seq[index % seq.length] || clean[0].topic.trim()
}

/**
 * Phase 1, Item I:
 * Deterministically lay out a month (default 4 weeks) directly from a `BrandPlan`:
 * platforms, posts per week, format split, and topic mix.
 */
export function buildCalendarSlotsFromPlan(
  plan: BrandPlan,
  options: { startDate: string; weeks?: number },
): PlannedCalendarSlot[] {
  const weeks = Math.max(1, Math.min(8, options.weeks ?? 4))
  const parsedStart = Date.parse(`${options.startDate.slice(0, 10)}T10:00:00.000Z`)
  const baseDate = Number.isFinite(parsedStart) ? new Date(parsedStart) : new Date()
  const pickTopic = buildTopicPicker(plan.topicMix)
  const products = (plan.pushProducts || []).filter(Boolean)

  const slots: PlannedCalendarSlot[] = []
  let topicCursor = 0

  for (let weekIdx = 0; weekIdx < weeks; weekIdx++) {
    const weekStart = addDaysUtc(baseDate, weekIdx * 7)
    const weekCode = isoWeekKey(weekStart)

    plan.platforms.forEach((platformPlan, pIdx) => {
      const count = Math.max(0, Math.round(platformPlan.postsPerWeek || 0))
      if (count === 0) return

      const formats = expandWeeklyFormats(platformPlan.split, count)
      const offsets = dayOffsetsInWeek(count, pIdx % 3)

      for (let i = 0; i < count; i++) {
        const slotDate = addDaysUtc(weekStart, offsets[i])
        const ymd = toYmdUtc(slotDate)
        const format = formats[i]
        const planSlot = `${weekCode}:${platformPlan.platform}:${i + 1}`
        const topic = pickTopic(topicCursor)
        const productHint = products.length > 0 ? products[topicCursor % products.length] : undefined
        topicCursor++

        slots.push({
          id: `plan_${weekCode}_${platformPlan.platform}_${i + 1}`,
          date: ymd,
          scheduledFor: `${ymd}T10:00:00.000Z`,
          platform: platformPlan.platform,
          platformLabel: displayPlatform(platformPlan.platform),
          format,
          formatLabel: displayFormat(format),
          topic,
          planSlot,
          weekIndex: weekIdx,
          ...(format === 'reel' ? { reelSource: plan.reelSource } : {}),
          ...(productHint ? { productHint } : {}),
        })
      }
    })
  }

  return slots.sort((a, b) => a.date.localeCompare(b.date) || a.planSlot.localeCompare(b.planSlot))
}

/**
 * Fallback fake `BrandPlan` matching the contract (Phase 1, Item I) for testing or
 * previewing plan-based calendars before Astra's `brand_plans` table lands.
 */
export function buildDefaultFakePlan(brandId: string, brandInfo?: Partial<BrandInfo>): BrandPlan {
  const rawPlatforms = (brandInfo?.platforms || ['Instagram', 'LinkedIn'])
    .map((p) => normalizePlatform(p))
    .filter((p, idx, arr) => arr.indexOf(p) === idx)
    .slice(0, 3)

  const chosen: Platform[] = rawPlatforms.length > 0 ? rawPlatforms : ['instagram', 'linkedin']
  const platforms: BrandPlan['platforms'] = chosen.map((platform) => {
    if (platform === 'linkedin') {
      return { platform, postsPerWeek: 2, split: { static: 0, carousel: 1, reel: 0, text: 1 } }
    }
    if (platform === 'x') {
      return { platform, postsPerWeek: 2, split: { static: 1, carousel: 0, reel: 0, text: 1 } }
    }
    return { platform, postsPerWeek: 3, split: { static: 1, carousel: 1, reel: 1, text: 0 } }
  })

  return {
    brandId,
    goal: 'stay_consistent',
    pushProducts: (brandInfo?.coreProducts || []).slice(0, 4),
    platforms,
    topicMix: [
      { topic: 'Product spotlight', share: 40 },
      { topic: 'How it works', share: 35 },
      { topic: 'Behind the scenes', share: 25 },
    ],
    reelSource: 'photos',
    clipsPerWeek: 0,
    involvement: 'weekly',
    updatedAt: new Date().toISOString(),
  }
}

/**
 * Read a brand's saved `BrandPlan` from `public.brand_plans` (Phase 2 table).
 * Returns `null` cleanly if the table does not exist yet or the brand has no plan
 * (old brands keep today's builder per Item I).
 */
export async function readBrandPlan(
  brandId: string,
  client?: SupabaseClient | null,
): Promise<BrandPlan | null> {
  const db = client || getAdmin()
  if (!db) return null
  const { data, error } = await db
    .from('brand_plans')
    .select('plan')
    .eq('brand_id', brandId)
    .maybeSingle()

  if (error) {
    if (isMissingTable(error)) return null
    return null
  }
  const plan = data?.plan as BrandPlan | undefined
  if (!plan || !Array.isArray(plan.platforms) || plan.platforms.length === 0) return null
  return { ...plan, brandId }
}
