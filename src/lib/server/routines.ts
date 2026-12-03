import { automationPaused } from '@/lib/monitoring/automation'
import { monitorEvent } from '@/lib/monitoring/telemetry'
import { brandMayRun } from '@/lib/billing/entitlements'
import { withOwnerAi, workspaceAiFor } from '@/lib/billing/ai-usage'
import type { SupabaseClient } from '@supabase/supabase-js'
import { curateNetDiffBatchAction, generateFullMonthCalendarAction } from '@/actions/agencySuite'
import { runAsSystem } from '@/lib/auth/system-context'
import { addPlannedPosts } from '@/lib/brand-merge'
import { isRoutineDue, RUNNABLE_ROUTINES } from '@/lib/schedule-contract'
import { runGrowthIntelligenceSpecialist } from '@/lib/specialist-agents'
import { reconcilePostTasks } from '@/lib/task-lifecycle'
import type { BrandData } from '@/stores/brand'
import { updateBrandDocument } from './brand-document'

type Change = (doc: BrandData) => BrandData
export interface RoutineOutput {
  change: Change
  summary: string
}

async function scan(brand: BrandData, rules: string[], focus: string): Promise<RoutineOutput> {
  const res = await runGrowthIntelligenceSpecialist({
    brandInfo: brand.brandInfo!, strategy: brand.strategy, deck: brand.strategyDeck, pastPosts: brand.calendar || [],
    activeRules: rules.map((statement) => ({ statement })), savedReelReferences: brand.savedReelReferences || [], focusPrompt: focus,
  })
  if (!res.ok) throw new Error(res.error)
  const signals = res.data.signals
  return {
    summary: signals.length ? `Found ${signals.length} ${signals.length === 1 ? 'signal' : 'signals'}.` : 'Nothing new worth your time.',
    change: (doc) => ({
      ...doc,
      growthIntelDigest: res.data,
      trendRadar: [
        ...signals.slice(0, 4).map((s) => ({
          id: s.id,
          source: s.verifiedUrl ? `${s.category.replace('_', ' ')} (Verified URL)` : s.category.replace('_', ' '),
          tag: s.urgency === 'immediate' ? 'Urgent Moment' : 'Market Signal',
          headline: s.headline,
          brandAngle: `${s.howRelevantToBrand} Next move: ${s.suggestedAction}`,
        })),
        ...(doc.trendRadar || []),
      ].slice(0, 12),
    }),
  }
}

export async function runRoutine(id: string, brandId: string, brand: BrandData, rules: string[], today: string): Promise<RoutineOutput> {
  if (id === 'sch_trend_3d') return scan(brand, rules, 'industry news and social trends from the last few days')
  if (id === 'sch_comp_3d') return scan(brand, rules, `what these competitors launched or posted recently: ${brand.brandInfo?.competitors || 'the main competitors'}`)
  if (id === 'sch_monthly_cal') {
    const deck = brand.strategyDeck
    const res = await generateFullMonthCalendarAction(
      brandId, { ...brand.brandInfo!, uploadedDocs: undefined },
      brand.strategy || { oneLineStrategy: deck?.northStar || '', targetAudience: '', persona: '', coreNarratives: deck?.narrativeAngle || '' }, deck
    )
    if (!res.success || !res.data) throw new Error(res.error || 'Could not plan the month.')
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
    const res = await curateNetDiffBatchAction({ brandId, brandName: brand.brandInfo?.name || 'Brand', diffs, rejectedRules: brand.rejectedBrainRules || [] })
    if (!res.success) throw new Error(res.error || 'Could not review edits.')
    const reviewed = new Set(diffs.map((d) => `${d.key}|${d.updatedAt}`))
    return {
      summary: res.data?.proposedRule ? `Proposed one rule in your Brand Brain: "${res.data.proposedRule.statement}"` : 'Reviewed your edits. No clear pattern yet.',
      change: (doc) => ({ ...doc, netDiffBuffer: (doc.netDiffBuffer || []).filter((d) => !reviewed.has(`${d.key}|${d.updatedAt}`)) }),
    }
  }
  throw new Error('Unknown routine.')
}

/** Run every routine that is switched on and due, and record what happened on the brand. */
export async function runDueRoutines(admin: SupabaseClient, now: Date, budgetMs: number): Promise<Record<string, string>> {
  const started = Date.now()
  const out: Record<string, string> = {}
  const { data: rows } = await admin.from('brand_documents').select('brand_id, data, brands!inner ( archived_at, created_by )').is('brands.archived_at', null)
  for (const row of rows || []) {
    const brand = row.data as BrandData
    const owner = (row.brands as unknown as { created_by: string | null }).created_by
    const due = (brand.schedules || []).filter((s) => RUNNABLE_ROUTINES.has(s.id) && isRoutineDue(s, now))
    if (!due.length || !brand.brandInfo || !owner) continue
    if (await automationPaused(admin, row.brand_id) || !(await brandMayRun(admin, row.brand_id)).ok || (await workspaceAiFor(admin, row.brand_id).catch(() => ({ blocked: true })))?.blocked) continue
    const { data: beliefs } = await admin.from('beliefs').select('statement').eq('brand_id', row.brand_id).eq('status', 'active').limit(40)
    for (const routine of due) {
      if (Date.now() - started > budgetMs) return out
      let result: RoutineOutput | null = null
      let summary: string
      try {
        const attempt = await runAsSystem(admin, owner, () => withOwnerAi(row.brand_id, () =>
          runRoutine(routine.id, row.brand_id, brand, (beliefs || []).map((b) => b.statement as string), now.toISOString().slice(0, 10))
        ))
        if ('error' in attempt) throw new Error(attempt.error)
        result = attempt
        summary = result.summary
      } catch {
        await monitorEvent('worker_error', 'routine', row.brand_id, admin)
        summary = 'Could not finish this time. BLANC will try again at the next run.'
      }
      await updateBrandDocument(row.brand_id, (doc) => ({
        ...(result ? result.change(doc) : doc),
        schedules: (doc.schedules || []).map((s) => (s.id === routine.id ? { ...s, lastRunAt: now.toISOString(), lastOutput: summary } : s)),
      }))
      out[`${row.brand_id}:${routine.id}`] = summary
    }
  }
  return out
}
