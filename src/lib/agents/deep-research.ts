import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData } from '@/stores/brand'
import { researchBrand, type BrandResearch } from '@/actions/research'
import { runAsSystem } from '@/lib/auth/system-context'
import { isOnboardingComplete } from '@/lib/brand-kit'
import { upsertBrainBelief } from '@/lib/ideas/engine'
import { cleanBlancText } from '@/lib/ideas/voice'
import { feedGrowthDigestIntoWeek } from '@/lib/server/routines'

/**
 * Contract & Phase 3 Brief H:
 * Deep Research runs ONLY for brands that stayed past onboarding, never at signup.
 */
export function hasStayedPastOnboarding(brand: BrandData, hasSavedPlanRow = false): boolean {
  if (!brand.brandInfo) return false
  if (hasSavedPlanRow) return true
  if (brand.onboardingStage === 'live') return true
  if (brand.brandInfo.onboarding?.finishedAt) return true
  return isOnboardingComplete(brand)
}

export async function syncDeepResearchIntoBrain(
  admin: SupabaseClient,
  brandId: string,
  ownerId: string | null,
  research: BrandResearch,
): Promise<{ savedBeliefs: number }> {
  let savedBeliefs = 0

  // 1. Reason behind the plan (`plan_rationale`)
  const rationaleParts = [research.summary, research.uspHypothesis]
    .map((x) => cleanBlancText(x || ''))
    .filter(Boolean)
  if (rationaleParts.length) {
    const rationale = rationaleParts.join(' ').slice(0, 460)
    const saved = await upsertBrainBelief(admin, brandId, ownerId, {
      kind: 'plan_rationale',
      polarity: 'do',
      statement: rationale,
      status: 'proposed',
      origin: 'research',
      originKey: `deep-research:rationale:${brandId}`,
      confidence: 0.78,
      evidence: [{ sourceType: 'research', note: 'Deep Research brand positioning summary' }],
    })
    if (saved) savedBeliefs++
  }

  // 2. Industry & competitive lessons (`lesson`)
  for (const [key, raw] of [
    ['industry', research.industryContext],
    ['competitors', research.competitorAnalysis],
  ] as const) {
    const clean = cleanBlancText(raw || '').slice(0, 440)
    if (!clean) continue
    const saved = await upsertBrainBelief(admin, brandId, ownerId, {
      kind: 'lesson',
      polarity: 'do',
      statement: clean,
      status: 'proposed',
      origin: 'research',
      originKey: `deep-research:lesson:${key}:${brandId}`,
      confidence: 0.74,
      evidence: [{ sourceType: 'research', note: `Deep Research ${key} analysis` }],
    })
    if (saved) savedBeliefs++
  }

  // 3. Audience traits (`audience_trait`)
  const audienceLine = cleanBlancText(research.audienceInsight || research.discoveredAudiences?.[0] || '').slice(0, 440)
  if (audienceLine) {
    const saved = await upsertBrainBelief(admin, brandId, ownerId, {
      kind: 'audience_trait',
      polarity: 'neutral',
      statement: audienceLine,
      status: 'proposed',
      origin: 'research',
      originKey: `deep-research:audience:${brandId}`,
      confidence: 0.75,
      evidence: [{ sourceType: 'research', note: 'Deep Research audience insight' }],
    })
    if (saved) savedBeliefs++
  }

  // 4. Proposed facts / products (`fact`, `status: 'proposed'`, so Week 1 questions confirm them on a real post)
  for (const product of (research.coreProducts || []).slice(0, 3)) {
    const cleanProduct = cleanBlancText(product).slice(0, 180)
    if (!cleanProduct) continue
    const saved = await upsertBrainBelief(admin, brandId, ownerId, {
      kind: 'fact',
      polarity: 'neutral',
      statement: `Featured offering: ${cleanProduct}`,
      status: 'proposed',
      origin: 'research',
      originKey: `deep-research:product:${cleanProduct.toLowerCase().slice(0, 60)}`,
      confidence: 0.7,
      evidence: [{ sourceType: 'research', note: 'Deep Research offering extraction' }],
    })
    if (saved) savedBeliefs++
  }

  return { savedBeliefs }
}

/**
 * Ensures outputs from Ask BLANC, Growth Intelligence, and Deep Research all reach the weekly brain
 * as ideas, lessons, or the reason behind the plan — while strictly refusing to run Deep Research at signup.
 */
export async function runWeeklyAgentBridges(
  brand: BrandData,
  now: Date,
  admin: SupabaseClient,
  deps: {
    runResearch?: typeof researchBrand
  } = {},
): Promise<{
  summary: string
  skippedAtSignup?: boolean
  ranDeepResearch?: boolean
  savedBeliefs: number
  ideasSaved: number
  askBlancLinked: number
  change?: (live: BrandData) => BrandData
}> {
  const planCheck = await admin.from('brand_plans').select('brand_id').eq('brand_id', brand.id).maybeSingle()
  const hasPlanRow = !planCheck.error && Boolean(planCheck.data?.brand_id)

  if (!hasStayedPastOnboarding(brand, hasPlanRow)) {
    return {
      summary: 'Skipped deep research because onboarding is not finished yet.',
      skippedAtSignup: true,
      ranDeepResearch: false,
      savedBeliefs: 0,
      ideasSaved: 0,
      askBlancLinked: 0,
    }
  }

  const brandRow = await admin.from('brands').select('created_by').eq('id', brand.id).maybeSingle()
  const ownerId = (brandRow.data?.created_by as string | undefined) ?? null

  let research = brand.researchData ?? null
  let ranDeepResearch = false
  let freshResearch: BrandResearch | null = null

  if (!research && brand.brandInfo?.name) {
    const runner = deps.runResearch ?? researchBrand
    const runCall = () =>
      runner(
        brand.brandInfo!.name,
        brand.brandInfo!.industry || '',
        brand.brandInfo!.website,
        brand.brandInfo!.usp,
      )
    const outcome = ownerId ? await runAsSystem(admin, ownerId, runCall) : await runCall()
    if (outcome.success && outcome.data) {
      research = outcome.data
      freshResearch = outcome.data
      ranDeepResearch = true
    }
  }

  let savedBeliefs = 0
  if (research) {
    const synced = await syncDeepResearchIntoBrain(admin, brand.id, ownerId, research)
    savedBeliefs += synced.savedBeliefs
  }

  // Feed Growth Intelligence digest (if already run via routine, Studio, or Ask BLANC) into weekly ideas & lessons
  let ideasSaved = 0
  if (brand.growthIntelDigest) {
    const fed = await feedGrowthDigestIntoWeek(admin, brand, brand.growthIntelDigest, now)
    ideasSaved += fed.ideasSaved
    savedBeliefs += fed.lessonsSaved
  }

  // Check Ask BLANC outputs (`beliefs` with origin='blanc', or recent chat insights)
  let askBlancLinked = 0
  const askBlancBeliefs = await admin
    .from('beliefs')
    .select('id, kind, statement, status')
    .eq('brand_id', brand.id)
    .eq('origin', 'blanc')
    .limit(25)

  if (!askBlancBeliefs.error && askBlancBeliefs.data?.length) {
    askBlancLinked = askBlancBeliefs.data.length
  } else {
    const chatMessages = [
      ...(brand.niksMessages || []),
      ...(brand.chatThreads || []).flatMap((t) => t.messages || []),
    ]
    const lastAssistant = [...chatMessages]
      .reverse()
      .find((msg) => msg.role === 'niks' && msg.content?.trim())
    if (lastAssistant?.content) {
      const firstLine = cleanBlancText(lastAssistant.content.split('\n')[0] || '').slice(0, 260)
      if (firstLine.length >= 16) {
        const saved = await upsertBrainBelief(admin, brand.id, ownerId, {
          kind: 'plan_rationale',
          polarity: 'do',
          statement: firstLine,
          status: 'proposed',
          origin: 'research',
          originKey: `ask-blanc-chat:${lastAssistant.id}`,
          confidence: 0.72,
          evidence: [{ sourceType: 'conversation', sourceRef: lastAssistant.id, note: 'Ask BLANC conversation note' }],
        })
        if (saved) {
          savedBeliefs++
          askBlancLinked++
        }
      }
    }
  }

  const parts: string[] = []
  if (ranDeepResearch) parts.push('ran deep research')
  if (savedBeliefs > 0) parts.push(`fed ${savedBeliefs} ${savedBeliefs === 1 ? 'lesson' : 'lessons'} into the brain`)
  if (ideasSaved > 0) parts.push(`queued ${ideasSaved} ${ideasSaved === 1 ? 'idea' : 'ideas'}`)
  if (askBlancLinked > 0) parts.push(`linked ${askBlancLinked} Ask BLANC ${askBlancLinked === 1 ? 'note' : 'notes'}`)

  return {
    summary: parts.length ? `Synced weekly intelligence: ${parts.join(', ')}.` : 'Weekly intelligence is up to date.',
    ranDeepResearch,
    savedBeliefs,
    ideasSaved,
    askBlancLinked,
    ...(freshResearch
      ? {
          change: (live: BrandData) => ({
            ...live,
            researchData: freshResearch,
          }),
        }
      : {}),
  }
}
