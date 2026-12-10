import { automationPaused } from '@/lib/monitoring/automation'
import { monitorEvent } from '@/lib/monitoring/telemetry'
import { brandMayRun } from '@/lib/billing/entitlements'
import { withOwnerAi, workspaceAiFor } from '@/lib/billing/ai-usage'
import type { SupabaseClient } from '@supabase/supabase-js'
import { curateNetDiffBatchAction, generateFullMonthCalendarAction } from '@/actions/agencySuite'
import { runAsSystem } from '@/lib/auth/system-context'
import { addPlannedPosts } from '@/lib/brand-merge'
import {
  isVerifiedHttpsUrl,
  saveWeeklyIdeas,
  upsertBrainBelief,
  type IdeaCandidate,
} from '@/lib/ideas/engine'
import { cleanBlancText } from '@/lib/ideas/voice'
import { isRoutineDue, RUNNABLE_ROUTINES } from '@/lib/schedule-contract'
import {
  runGrowthIntelligenceSpecialist,
  type GrowthIntelDigest,
  type GrowthSignalItem,
} from '@/lib/specialist-agents'
import { reconcilePostTasks } from '@/lib/task-lifecycle'
import type { BrandData } from '@/stores/brand'
import type { PostFormat } from '@/lib/v1/contract'
import { updateBrandDocument } from './brand-document'

type Change = (doc: BrandData) => BrandData
export interface RoutineOutput {
  change: Change
  summary: string
}

const MIN_SIGNAL_RELEVANCE = 6

function urgencyRank(urgency?: string): number {
  if (urgency === 'immediate') return 3
  if (urgency === 'this_week') return 2
  return 1
}

/**
 * Keeps only signals that matter to the brand AND carry a verified https:// source link.
 */
export function filterVerifiedBrandSignals(signals: GrowthSignalItem[] = []): GrowthSignalItem[] {
  const seenUrls = new Set<string>()
  return signals
    .filter((signal) => {
      if (!signal || !isVerifiedHttpsUrl(signal.verifiedUrl)) return false
      if (!signal.headline?.trim() || !signal.howRelevantToBrand?.trim()) return false
      if (typeof signal.relevanceScore === 'number' && signal.relevanceScore < MIN_SIGNAL_RELEVANCE) return false
      const key = signal.verifiedUrl.trim().toLowerCase()
      if (seenUrls.has(key)) return false
      seenUrls.add(key)
      return true
    })
    .sort((a, b) => urgencyRank(b.urgency) - urgencyRank(a.urgency) || (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0))
}

export function signalsToIdeaCandidates(signals: GrowthSignalItem[]): IdeaCandidate[] {
  return filterVerifiedBrandSignals(signals)
    .slice(0, 3)
    .map((signal) => {
      const headline = cleanBlancText(signal.headline).replace(/[.?!]+$/, '')
      const relevance = cleanBlancText(signal.howRelevantToBrand)
      const action = cleanBlancText(signal.suggestedAction || '')
      const preferredFormat: PostFormat =
        signal.category === 'reel_reference' || /\breel\b/i.test(action)
          ? 'reel'
          : /\bcarousel|guide|slide|step\b/i.test(action)
            ? 'carousel'
            : 'static'

      const sourceKind = signal.category === 'competitor' ? ('competitor' as const) : ('trend' as const)
      const prompt = cleanBlancText(
        sourceKind === 'competitor'
          ? `A competitor move caught my eye: "${headline}". Want a post responding in your style?`
          : `People in your space are talking about "${headline}". Want a post on this from your angle?`,
      )

      return {
        source: sourceKind,
        prompt,
        why: relevance,
        sourceUrl: signal.verifiedUrl!,
        topic: headline,
        angle: [relevance, action].filter(Boolean).join(' '),
        preferredFormat,
        dedupeKey: headline,
      }
    })
}

export async function feedGrowthDigestIntoWeek(
  admin: SupabaseClient,
  brand: BrandData,
  digest: GrowthIntelDigest,
  now = new Date(),
): Promise<{ ideasSaved: number; lessonsSaved: number }> {
  const brandMeta = await admin.from('brands').select('created_by').eq('id', brand.id).maybeSingle()
  const ownerId = (brandMeta.data?.created_by as string | undefined) ?? null

  const candidates = signalsToIdeaCandidates(digest.signals || [])
  const savedIdeas = await saveWeeklyIdeas(admin, { ...brand, id: brand.id }, candidates, now)

  let lessonsSaved = 0
  const adjustments = [
    ...(digest.retrospective?.whatWorked || []).slice(0, 2),
    ...(digest.retrospective?.nextMonthAdjustments || []).slice(0, 2),
  ]
  for (const line of adjustments) {
    const clean = cleanBlancText(line)
    if (!clean) continue
    const saved = await upsertBrainBelief(admin, brand.id, ownerId, {
      kind: 'lesson',
      polarity: 'do',
      statement: clean,
      status: 'proposed',
      origin: 'results',
      originKey: `growth-intel:${clean.toLowerCase().slice(0, 80)}`,
      confidence: 0.7,
      evidence: [{ sourceType: 'result', note: 'Growth Intelligence retrospective' }],
    })
    if (saved) lessonsSaved++
  }

  return { ideasSaved: savedIdeas.length, lessonsSaved }
}

async function scan(
  brandId: string,
  brand: BrandData,
  rules: string[],
  focus: string,
  admin?: SupabaseClient,
  now = new Date(),
): Promise<RoutineOutput> {
  const res = await runGrowthIntelligenceSpecialist({
    brandInfo: brand.brandInfo!,
    strategy: brand.strategy,
    deck: brand.strategyDeck,
    pastPosts: brand.calendar || [],
    activeRules: rules.map((statement) => ({ statement })),
    savedReelReferences: brand.savedReelReferences || [],
    focusPrompt: focus,
  })
  if (!res.ok) throw new Error(res.error)

  const verifiedSignals = filterVerifiedBrandSignals(res.data.signals)
  const filteredDigest: GrowthIntelDigest = {
    ...res.data,
    signals: verifiedSignals,
  }

  if (admin) {
    await feedGrowthDigestIntoWeek(admin, { ...brand, id: brandId }, filteredDigest, now)
  }

  return {
    summary: verifiedSignals.length
      ? `Found ${verifiedSignals.length} verified ${verifiedSignals.length === 1 ? 'signal' : 'signals'} for your brand.`
      : 'Nothing new with a verified source worth your time right now.',
    change: (doc) => ({
      ...doc,
      growthIntelDigest: filteredDigest,
      trendRadar: [
        ...verifiedSignals.slice(0, 3).map((s) => ({
          id: s.id,
          source: s.verifiedUrl!,
          tag: s.urgency === 'immediate' ? 'Timely' : 'Trend',
          headline: cleanBlancText(s.headline),
          brandAngle: cleanBlancText(`${s.howRelevantToBrand} ${s.suggestedAction || ''}`),
        })),
        ...(doc.trendRadar || []).filter((entry) => isVerifiedHttpsUrl(entry.source)),
      ].slice(0, 12),
    }),
  }
}

export async function runRoutine(
  id: string,
  brandId: string,
  brand: BrandData,
  rules: string[],
  today: string,
  admin?: SupabaseClient,
  now = new Date(),
): Promise<RoutineOutput> {
  if (id === 'sch_trend_3d') {
    return scan(brandId, brand, rules, 'industry news and social trends from the last few days', admin, now)
  }
  if (id === 'sch_comp_3d') {
    return scan(
      brandId,
      brand,
      rules,
      `what these competitors launched or posted recently: ${brand.brandInfo?.competitors || 'the main competitors'}`,
      admin,
      now,
    )
  }
  if (id === 'sch_monthly_cal') {
    const deck = brand.strategyDeck
    const res = await generateFullMonthCalendarAction(
      brandId,
      { ...brand.brandInfo!, uploadedDocs: undefined },
      brand.strategy || {
        oneLineStrategy: deck?.northStar || '',
        targetAudience: '',
        persona: '',
        coreNarratives: deck?.narrativeAngle || '',
      },
      deck,
    )
    if (!res.success || !res.data) throw new Error(res.error || "I couldn't plan the month. Try again in a minute.")
    const planned = res.data
    const count = addPlannedPosts(brand.calendar || [], planned, today).added.length
    return {
      summary: `Added ${count} new ${count === 1 ? 'post' : 'posts'} for you to review. Nothing was approved.`,
      change: (doc) => {
        const { calendar } = addPlannedPosts(doc.calendar || [], planned, today)
        return { ...doc, calendar, agencyTasks: reconcilePostTasks(brandId, doc.agencyTasks || [], calendar, []) }
      },
    }
  }
  if (id === 'sch_brain_weekly') {
    const diffs = brand.netDiffBuffer || []
    if (diffs.length < 3) return { summary: 'Not enough edits yet to learn from.', change: (doc) => doc }
    const res = await curateNetDiffBatchAction({
      brandId,
      brandName: brand.brandInfo?.name || 'Brand',
      diffs,
      rejectedRules: brand.rejectedBrainRules || [],
    })
    if (!res.success) throw new Error(res.error || "I couldn't review your edits right now. Try again shortly.")
    const reviewed = new Set(diffs.map((d) => `${d.key}|${d.updatedAt}`))
    return {
      summary: res.data?.proposedRule
        ? `Proposed one rule from your edits: "${cleanBlancText(res.data.proposedRule.statement)}"`
        : 'Reviewed your edits. No clear pattern yet.',
      change: (doc) => ({
        ...doc,
        netDiffBuffer: (doc.netDiffBuffer || []).filter((d) => !reviewed.has(`${d.key}|${d.updatedAt}`)),
      }),
    }
  }
  throw new Error("I don't recognise that routine.")
}

/** Run every routine that is switched on and due, and record what happened on the brand. */
export async function runDueRoutines(admin: SupabaseClient, now: Date, budgetMs: number): Promise<Record<string, string>> {
  const started = Date.now()
  const out: Record<string, string> = {}
  const { data: rows } = await admin
    .from('brand_documents')
    .select('brand_id, data, brands!inner ( archived_at, created_by )')
    .is('brands.archived_at', null)

  for (const row of rows || []) {
    const brand = { ...(row.data as BrandData), id: row.brand_id as string }
    const owner = (row.brands as unknown as { created_by: string | null }).created_by
    const due = (brand.schedules || []).filter((s) => RUNNABLE_ROUTINES.has(s.id) && isRoutineDue(s, now))
    if (!due.length || !brand.brandInfo || !owner) continue
    if (
      (await automationPaused(admin, row.brand_id)) ||
      !(await brandMayRun(admin, row.brand_id)).ok ||
      (await workspaceAiFor(admin, row.brand_id).catch(() => ({ blocked: true })))?.blocked
    )
      continue

    const { data: beliefs } = await admin
      .from('beliefs')
      .select('statement')
      .eq('brand_id', row.brand_id)
      .eq('status', 'active')
      .limit(40)

    for (const routine of due) {
      if (Date.now() - started > budgetMs) return out
      let result: RoutineOutput | null = null
      let summary: string
      try {
        const attempt = await runAsSystem(admin, owner, () =>
          withOwnerAi(row.brand_id, () =>
            runRoutine(
              routine.id,
              row.brand_id,
              brand,
              (beliefs || []).map((b) => b.statement as string),
              now.toISOString().slice(0, 10),
              admin,
              now,
            ),
          ),
        )
        if ('error' in attempt) throw new Error(attempt.error)
        result = attempt
        summary = result.summary
      } catch {
        await monitorEvent('worker_error', 'routine', row.brand_id, admin)
        summary = "I couldn't finish this run. I'll try again at the next scheduled time."
      }
      await updateBrandDocument(row.brand_id, (doc) => ({
        ...(result ? result.change(doc) : doc),
        schedules: (doc.schedules || []).map((s) =>
          s.id === routine.id ? { ...s, lastRunAt: now.toISOString(), lastOutput: summary } : s,
        ),
      }))
      out[`${row.brand_id}:${routine.id}`] = summary
    }
  }
  return out
}
