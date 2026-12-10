'use server'

import { withOwnerAi } from '@/lib/billing/ai-usage'

/**
 * Unified BLANC Agency Suite Server Actions
 *
 * Single point of contact Creative Director (BLANC) + Sector-Tuned
 * Specialists (Planner, Copywriter, Art Director) + Automated QC Gate +
 * Closed-Loop Reasons Graph + Strict Zero-Long-Dash Guarantee.
 */

import { z } from 'zod'
import { guardAI } from '@/lib/auth/session'
import { askFastStructuredAgent } from '@/lib/openai-agent'
import { withRetry, requireParseJSON } from '@/lib/ai-resilience'
import { listBeliefs, createBelief } from '@/actions/beliefs'
import { patchBrandDocumentFields } from '@/actions/workspace'
import { compileActiveBeliefsPrompt, buildResearchSeedBeliefs } from '@/lib/belief-compiler'
import { detectSectorCartridge, buildSectorContextPrompt } from '@/lib/sector-cartridges'
import {
  classifyDeliverableMode,
  normalizePlatformFormat,
  reconcilePillarWeights,
  runFullQCGate,
  selectChannelNativePlatforms,
  shouldAutoRetryQC,
  type QCReport,
} from '@/lib/qc-gate'
import {
  propagateGlobalCorrectionAgent,
  runSemanticConflictCheckAgent,
  type SemanticConflictResult,
} from '@/lib/verification-agent'
import { runPostVerificationAudit } from '@/lib/post-audit'
import {
  generateBespokeCodeArtboard,
  type ArtboardAspect,
  type BespokeCodeVisualResult,
} from '@/lib/code-visual-engine'
import {
  generateFalVisual,
  pollFalVisualJob,
  signFalVisualJob,
  startFalVisualJob,
  verifyFalVisualJob,
  type FalEngineId,
  type FalVisualGenerationResult,
} from '@/lib/fal-visual-router'
import { imageProfile, profileStyleHints, type ImageProfile } from '@/lib/image-profile'
import { resolveBrandPlatforms } from '@/lib/brand-kit'
import { readStylePatterns } from '@/lib/style-patterns'
import { writeCaptionOptions } from '@/lib/caption-options'
import { DESIGN_JUDGEMENT, designSkill, directScene, type ScenePost } from '@/lib/art-director'
import { findConflictingRule } from '@/lib/brain-curator'
import { analyzeInlineEdit, type AgencyTask, type SpecialistRole } from '@/lib/task-lifecycle'
import { getVisualArtDirectionPlaybook, getIndiaCulturalPlaybook } from '@/lib/knowledge-loader'
import { buildBrandOSContext } from '@/lib/brand-os-context'
import { ANTI_SLOP_CONSTITUTION, AUDIENCE_REACH_RULE, NO_DASH_SYSTEM_RULE, sanitizeObjectNoDashes, stripLongDashes } from '@/lib/text-hygiene'
import { runBlancAgent, type AgentProposedRule, type AgentToolStep } from '@/lib/blanc-agent'
import { buildCalendarSlotsFromPlan, readBrandPlan } from '@/lib/posts/plan-calendar'
import {
  draftCommunityReplySpecialist,
  extractImportedBrandMemory,
  produceStage2PostSpecialist,
  runGrowthIntelligenceSpecialist,
  type CommunityReplyDraft,
  type GrowthIntelDigest,
  type ImportedMemoryExtraction,
  type Stage2ProducedAsset,
} from '@/lib/specialist-agents'
import type { BrainMaintenanceItem, BrainRuleEntry, NetDiffRecord } from '@/lib/brain-curator'
import type { BrandInfo, CalendarPost, Strategy, VerifiedClaimItem } from '@/stores/brand'
import type { BrandResearch } from '@/actions/research'

function sanitizeError(err: unknown): string {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  if (/Scaleway returned 403|GenerativeApisModelAccess|Open-Source Models Only/i.test(msg)) {
    return stripLongDashes(msg).replace(/!+/g, '.')
  }
  if (/credit|billing/i.test(msg)) return "I couldn't reach the writing service right now. Try again in a minute."
  if (/rate.?limit|overloaded|too many/i.test(msg)) return 'Things are busy right now. Try again in a minute.'
  if (/api.?key|auth|permission|insufficient/i.test(msg)) return 'The writing service needs to be reconnected.'
  if (/timeout|ETIMEDOUT/i.test(msg)) return 'That took too long. Try again.'
  if (!msg || msg.length > 260 || msg.startsWith('{')) return "I couldn't finish that just now. Try again."
  return stripLongDashes(msg).replace(/!+/g, '.')
}

function extractJsonBlock(raw: string): string {
  const clean = raw.replace(/```json/gi, '').replace(/```/g, '').trim()
  const firstObj = clean.indexOf('{')
  const firstArr = clean.indexOf('[')
  const start =
    firstObj !== -1 && (firstArr === -1 || firstObj < firstArr) ? firstObj : firstArr
  if (start === -1) return clean
  const end = clean[start] === '{' ? clean.lastIndexOf('}') : clean.lastIndexOf(']')
  return end > start ? clean.slice(start, end + 1) : clean
}

const BlancChatInputSchema = z.object({
  brandId: z.string().min(1),
  mode: z.enum(['normal', 'blanc']).default('normal'),
  userMessage: z.string().min(1).max(6000),
  activeTaskId: z.string().optional().nullable(),
  activeTaskTitle: z.string().optional().nullable(),
  activeTaskStage: z.enum(['research', 'strategy', 'calendar', 'copy', 'visual']).optional().nullable(),
  activeTaskPayload: z.record(z.string(), z.unknown()).optional().nullable(),
  recentHistory: z
    .array(z.object({ role: z.enum(['user', 'niks', 'system']), content: z.string() }))
    .max(12)
    .default([]),
})

const BlancResponseSchema = z.object({
  reply: z.string().min(1),
  deskLabel: z.string().default('BLANC'),
  delegatedTo: z.enum(['niks', 'planner', 'copywriter', 'art_director', 'qc_gate']).default('niks'),
  needsClarification: z.boolean().optional().default(false),
  updatedPayload: z.record(z.string(), z.unknown()).nullable().optional(),
  changeSummary: z.string().nullable().optional(),
  proposedBelief: z
    .object({
      kind: z.enum(['fact', 'lesson', 'audience_trait', 'user_preference', 'plan_rationale', 'rule', 'constitution']),
      polarity: z.enum(['do', 'avoid', 'neutral']),
      statement: z.string().min(4),
    })
    .nullable()
    .optional(),
})

export type NiksActionResult = {
  success: boolean
  data?: {
    reply: string
    deskLabel: string
    delegatedTo: SpecialistRole
    needsClarification?: boolean
    updatedPayload?: Record<string, unknown> | null
    changeSummary?: string | null
    qcReport?: QCReport | null
    proposedBelief?: {
      kind: 'fact' | 'lesson' | 'audience_trait' | 'user_preference' | 'plan_rationale' | 'rule' | 'constitution'
      polarity: 'do' | 'avoid' | 'neutral'
      statement: string
    } | null
  }
  error?: string
}

export interface StrategyBucket {
  name: string
  cadence: string
  formats: string[]
  angle: string
  selected?: boolean
}

export interface StrategyPillarOption {
  title: string
  ratio: string
  summary: string
  selected?: boolean
  buckets?: StrategyBucket[]
}

export interface StrategySlideDeck {
  brandTagline: string
  northStar: string
  missionVision: string
  coreProducts: string[]
  coreIcps: Array<{ name: string; pain: string; trigger: string }>
  testIcp: { name: string; hypothesis: string }
  narrativeAngle: string
  competitorsDo: string[]
  weDo: string[]
  toneTraits: string[]
  sampleGoodLine: string
  sampleBadLine: string
  bannedWords: string[]
  platforms: Array<{ name: string; role: string; cadence: string; formats: string[] }>
  pillars: StrategyPillarOption[]
}

/**
 * Commit human-verified Research Dossier facts into the Reasons Graph (Loop 1).
 */
export async function commitVerifiedResearch(
  brandId: string,
  research: BrandResearch
): Promise<{ success: boolean; createdCount: number; error?: string }> {
  await guardAI()
  try {
    const cleanResearch = sanitizeObjectNoDashes(research)
    const seeds = buildResearchSeedBeliefs(cleanResearch)
    let createdCount = 0
    for (const seed of seeds) {
      const res = await createBelief(brandId, seed)
      if (res.ok) createdCount++
    }
    return { success: true, createdCount }
  } catch (err) {
    return { success: false, createdCount: 0, error: sanitizeError(err) }
  }
}

export interface LearnedInsightProposal {
  kind: 'fact' | 'lesson' | 'audience_trait' | 'user_preference' | 'plan_rationale' | 'rule' | 'constitution'
  polarity: 'do' | 'avoid' | 'neutral'
  statement: string
}

/**
 * Inline "Edit with AI" action for ANY section (Research cards, Strategic North Star,
 * Strategy slides, Calendar posts, Hooks, Captions, Art Direction).
 * Returns a preview + explanation + optional learnedInsight for Brand Brain confirmation.
 */
export async function editSectionWithAIAction(...args: Parameters<typeof editSectionWithAIActionImpl>) {
  return withOwnerAi(args[0].brandId, () => editSectionWithAIActionImpl(...args))
}

async function editSectionWithAIActionImpl(params: {
  brandId: string
  brandName: string
  industry: string
  sectionLabel: string
  currentContent: string
  userSuggestion: string
  contextSummary?: string
}): Promise<{
  success: boolean
  data?: {
    proposedContent: string
    explanation: string
    clarifyingQuestion: string | null
    learnedInsight: LearnedInsightProposal | null
  }
  error?: string
}> {
  await guardAI()
  try {
    const beliefRes = await listBeliefs(params.brandId, { status: 'active' }).catch(() => ({ ok: false as const, error: '' }))
    const brainPrompt = compileActiveBeliefsPrompt(beliefRes.ok ? beliefRes.data : [])

    const prompt = `You are BLANC, a senior Creative Director refining one specific section for "${params.brandName}" (${params.industry}).
${ANTI_SLOP_CONSTITUTION}

SECTION BEING EDITED: ${params.sectionLabel}
BRAND CONTEXT: ${params.contextSummary || params.industry}
${brainPrompt}

CURRENT CONTENT:
"""
${params.currentContent}
"""

FOUNDER'S SUGGESTION:
"""
${params.userSuggestion}
"""

INSTRUCTIONS:
1. Rewrite ONLY this section incorporating the founder's suggestion cleanly, plainly, and with ZERO AI slop cadence and ZERO long dashes.
2. NEVER invent unverified features, stats, or roadmap items that the founder did not mention.
3. Keep the length tight and appropriate for this exact section.
4. Set "clarifyingQuestion" to null in almost all cases. NEVER ask pedantic questions about omitted things (e.g. never ask whether to explicitly mention something the user left out) and NEVER question or second-guess claims you just wrote in "proposedContent". Only include a question if the user's request is genuinely contradictory.
5. SELF-LEARNING RULE: Extract ONE reusable brand taste, audience, or positioning preference implied by the owner's feedback (if any) into "learnedInsight" so BLANC can ask the owner to confirm and save it to what BLANC knows about them. If the feedback is purely a tiny typo fix with no lasting rule, set "learnedInsight" to null.

Return ONLY raw JSON:
{
  "proposedContent": "The improved text ready to preview and apply",
  "explanation": "1 crisp sentence explaining what changed",
  "clarifyingQuestion": null,
  "learnedInsight": { "kind": "user_preference" | "rule" | "audience_trait" | "fact" | "lesson", "polarity": "do" | "avoid" | "neutral", "statement": "1 plain reusable rule learned from this feedback" } or null
}`

    const res = await withRetry(() => askFastStructuredAgent(prompt))
    if (!res.success || !res.data) throw new Error('BLANC could not draft a revision right now.')

    const parsed = requireParseJSON(extractJsonBlock(res.data))
    const proposedContent = stripLongDashes(
      typeof parsed?.proposedContent === 'string' && parsed.proposedContent.trim()
        ? parsed.proposedContent.trim()
        : params.currentContent
    )
    const explanation = stripLongDashes(
      typeof parsed?.explanation === 'string' && parsed.explanation.trim()
        ? parsed.explanation.trim()
        : 'Refined based on your direction.'
    )
    const clarifyingQuestion =
      typeof parsed?.clarifyingQuestion === 'string' && parsed.clarifyingQuestion.trim()
        ? stripLongDashes(parsed.clarifyingQuestion.trim())
        : null

    const rawIns = parsed?.learnedInsight
    const learnedInsight: LearnedInsightProposal | null =
      rawIns && typeof rawIns === 'object' && typeof rawIns.statement === 'string' && rawIns.statement.trim().length > 6
        ? {
            kind: (['fact', 'lesson', 'audience_trait', 'user_preference', 'plan_rationale', 'rule', 'constitution'].includes(rawIns.kind)
              ? rawIns.kind
              : 'user_preference') as LearnedInsightProposal['kind'],
            polarity: (['do', 'avoid', 'neutral'].includes(rawIns.polarity) ? rawIns.polarity : 'do') as LearnedInsightProposal['polarity'],
            statement: stripLongDashes(rawIns.statement.trim()),
          }
        : null

    if (learnedInsight) {
      await createBelief(params.brandId, {
        kind: learnedInsight.kind,
        polarity: learnedInsight.polarity,
        statement: learnedInsight.statement,
        status: 'proposed',
        origin: 'blanc',
        confidence: 0.78,
        evidence: [{ sourceType: 'conversation', note: `Learned from founder edit on ${params.sectionLabel}` }],
      }).catch(() => {})
    }

    return {
      success: true,
      data: { proposedContent, explanation, clarifyingQuestion, learnedInsight },
    }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/**
 * Full structured slide-level AI editor for the Strategy Presentation.
 * Allows editing any part of a slide naturally (e.g. expanding from 2 to 3 ICPs
 * on Slide 02, or updating Core Narrative + What Competitors Do + How Brand Wins
 * in lockstep on Slide 03). Never invents unverified features and never emits
 * pedantic self-questioning prompts.
 */
export async function editStrategySlideWithAIAction(...args: Parameters<typeof editStrategySlideWithAIActionImpl>) {
  return withOwnerAi(args[0].brandId, () => editStrategySlideWithAIActionImpl(...args))
}

async function editStrategySlideWithAIActionImpl(params: {
  brandId: string
  brandName: string
  industry: string
  slideIdx: number
  deck: StrategySlideDeck
  userSuggestion: string
}): Promise<{
  success: boolean
  data?: {
    updatedDeck: StrategySlideDeck
    explanation: string
    previewHighlights: string[]
    learnedInsight: LearnedInsightProposal | null
  }
  error?: string
}> {
  await guardAI()
  try {
    const beliefRes = await listBeliefs(params.brandId, { status: 'active' }).catch(() => ({ ok: false as const, error: '' }))
    const brainPrompt = compileActiveBeliefsPrompt(beliefRes.ok ? beliefRes.data : [])

    const slideSpec: Record<number, { name: string; keys: string[]; rule: string }> = {
      0: {
        name: 'Slide 01: Positioning & North Star',
        keys: ['brandTagline', 'northStar', 'missionVision', 'coreProducts'],
        rule: 'Keep northStar to 1 crisp sentence and missionVision to 2 plain sentences. Only keep verified coreProducts.',
      },
      1: {
        name: 'Slide 02: Target ICPs & Buying Triggers',
        keys: ['coreIcps', 'testIcp'],
        rule: 'You have full freedom to add, remove, split, or rewrite items in coreIcps (e.g. if the founder asks for 3 ICPs, return 3 complete objects in coreIcps; if they ask for 4, return 4). Keep every pain and trigger concrete and specific.',
      },
      2: {
        name: 'Slide 03: Narrative & Market Edge',
        keys: ['narrativeAngle', 'competitorsDo', 'weDo'],
        rule: 'CRITICAL: Whenever narrativeAngle or category positioning changes, you MUST update BOTH competitorsDo (3 bullets) AND weDo (3 bullets) in lockstep so the entire slide stays 100% consistent. Keep narrativeAngle concise (max 2 to 3 crisp sentences, under 60 words). NEVER write a bloated wall of text.',
      },
      3: {
        name: 'Slide 04: Voice & Anti-Slop Guardrails',
        keys: ['toneTraits', 'sampleGoodLine', 'sampleBadLine', 'bannedWords'],
        rule: 'Make sampleGoodLine sound genuinely human and plainspoken with zero AI copywriting cadence tells.',
      },
      4: {
        name: 'Slide 05: Channels, Content Pillars & Content Buckets',
        keys: ['platforms', 'pillars'],
        rule: 'Return 5 to 6 curated pillar options (mark the recommended 3 to 4 with "selected": true and extras with "selected": false), each with 2 to 3 concrete content buckets including crisp format tags like "Screen Recording", "Carousel", "Text Post", "Thread", "Static Proof Card", "Short Video".',
      },
      5: {
        name: 'Slide 06: Executive Summary & Sign-Off',
        keys: ['brandTagline', 'northStar'],
        rule: 'Keep tagline and northStar razor-sharp and plainspoken.',
      },
    }

    const spec = slideSpec[params.slideIdx] || slideSpec[0]
    const currentSlideData: Record<string, unknown> = {}
    for (const k of spec.keys) {
      currentSlideData[k] = params.deck[k as keyof StrategySlideDeck]
    }

    const prompt = `You are BLANC editing "${spec.name}" for "${params.brandName}" (${params.industry}).
${ANTI_SLOP_CONSTITUTION}

VERIFIED PRODUCTS (never invent features outside this + what the founder explicitly states):
${(params.deck.coreProducts || []).join(', ') || params.brandName}

BRAND CONTEXT:
- North Star: ${params.deck.northStar}
${brainPrompt}

CURRENT SLIDE JSON:
${JSON.stringify(currentSlideData, null, 2)}

FOUNDER'S EXACT INSTRUCTION:
"""
${params.userSuggestion}
"""

SLIDE-SPECIFIC RULE:
${spec.rule}

SELF-LEARNING INSIGHT:
Also extract ONE reusable strategic preference, audience rule, or tone guardrail implied by the owner's instruction into "learnedInsight" so BLANC can ask to confirm it into what BLANC knows about them (or null if purely cosmetic).

Return ONLY raw JSON containing the complete updated slide fields inside "slidePatch", a 1-sentence "explanation", 2 to 4 short bullet strings in "previewHighlights", and "learnedInsight":
{
  "explanation": "1 plain sentence stating what you updated",
  "previewHighlights": ["Bullet 1", "Bullet 2"],
  "learnedInsight": { "kind": "user_preference" | "rule" | "audience_trait" | "fact" | "lesson", "polarity": "do" | "avoid" | "neutral", "statement": "1 plain reusable rule learned from this feedback" } or null,
  "slidePatch": { ${spec.keys.map((k) => `"${k}": ...`).join(', ')} }
}`

    const res = await withRetry(() => askFastStructuredAgent(prompt))
    if (!res.success || !res.data) throw new Error('BLANC could not update this slide right now.')

    const parsed = requireParseJSON(extractJsonBlock(res.data))
    const rawPatch = (parsed?.slidePatch && typeof parsed.slidePatch === 'object' ? parsed.slidePatch : {}) as Partial<StrategySlideDeck>

    // Merge ONLY the allowed keys for this slide so other slides are never corrupted
    const merged: StrategySlideDeck = { ...params.deck }
    for (const k of spec.keys) {
      const val = rawPatch[k as keyof StrategySlideDeck]
      if (val !== undefined && val !== null) {
        ;(merged as unknown as Record<string, unknown>)[k] = val
      }
    }

    const cleanDeck = sanitizeObjectNoDashes(merged)
    const explanation = stripLongDashes(
      typeof parsed?.explanation === 'string' && parsed.explanation.trim()
        ? parsed.explanation.trim()
        : `Updated ${spec.name} per your instruction.`
    )
    const previewHighlights = Array.isArray(parsed?.previewHighlights)
      ? parsed.previewHighlights
          .filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x: string) => stripLongDashes(x.trim()))
          .slice(0, 5)
      : [explanation]

    const rawIns = parsed?.learnedInsight
    const learnedInsight: LearnedInsightProposal | null =
      rawIns && typeof rawIns === 'object' && typeof rawIns.statement === 'string' && rawIns.statement.trim().length > 6
        ? {
            kind: (['fact', 'lesson', 'audience_trait', 'user_preference', 'plan_rationale', 'rule', 'constitution'].includes(rawIns.kind)
              ? rawIns.kind
              : 'user_preference') as LearnedInsightProposal['kind'],
            polarity: (['do', 'avoid', 'neutral'].includes(rawIns.polarity) ? rawIns.polarity : 'do') as LearnedInsightProposal['polarity'],
            statement: stripLongDashes(rawIns.statement.trim()),
          }
        : null

    if (learnedInsight) {
      await createBelief(params.brandId, {
        kind: learnedInsight.kind,
        polarity: learnedInsight.polarity,
        statement: learnedInsight.statement,
        status: 'proposed',
        origin: 'blanc',
        confidence: 0.8,
        evidence: [{ sourceType: 'conversation', note: `Learned from founder feedback on ${spec.name}` }],
      }).catch(() => {})
    }

    return {
      success: true,
      data: {
        updatedDeck: cleanDeck,
        explanation,
        previewHighlights,
        learnedInsight,
      },
    }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/**
 * Generate a designed, structured 6-Slide Social Content Strategy Presentation
 * in ONE reliable pass.
 */
export async function generatePresentationStrategyAction(...args: Parameters<typeof generatePresentationStrategyActionImpl>) {
  return withOwnerAi(args[0], () => generatePresentationStrategyActionImpl(...args))
}

async function generatePresentationStrategyActionImpl(
  brandId: string,
  brandInfo: BrandInfo,
  research?: BrandResearch | null
): Promise<{
  success: boolean
  data?: { deck: StrategySlideDeck; strategy: Strategy }
  error?: string
}> {
  await guardAI()
  try {
    const beliefRes = await listBeliefs(brandId, { status: 'active' }).catch(() => ({ ok: false as const, error: '' }))
    const brainPrompt = compileActiveBeliefsPrompt(beliefRes.ok ? beliefRes.data : [])
    const cartridge = detectSectorCartridge(brandInfo.industry, research?.summary || brandInfo.usp)
    const sectorPrompt = buildSectorContextPrompt(cartridge)

    const prompt = `You are BLANC, a senior Creative Director building a sharp, plainspoken 6-slide Social Content Strategy Presentation for "${brandInfo.name}" (${brandInfo.industry}).
${ANTI_SLOP_CONSTITUTION}

BRAND & VERIFIED RESEARCH:
- Name: ${brandInfo.name}
- Industry: ${brandInfo.industry}
- Website: ${brandInfo.website || 'N/A'}
- Verified Summary: ${research?.summary || brandInfo.usp || 'N/A'}
- Differentiator: ${research?.uspHypothesis || brandInfo.usp || 'N/A'}
- Verified Products: ${(brandInfo.coreProducts || research?.coreProducts || []).join(', ') || brandInfo.name}
- Audience Insight: ${research?.audienceInsight || brandInfo.primaryAudiences?.join(', ') || 'N/A'}
- Competitors: ${research?.competitorAnalysis || brandInfo.competitors || 'N/A'}
- Visual Direction: ${research?.visualDirective || brandInfo.visualDirective || 'Editorial, clean, high-trust'}
- Goals: ${(brandInfo.primaryGoals || research?.discoveredGoals || []).join(', ')}
- Platforms (USE EXACTLY THESE, DO NOT ADD OR DROP ANY): ${resolveBrandPlatforms(brandInfo, research?.suggestedPlatforms || ['LinkedIn', 'Instagram']).join(', ')}

${brainPrompt}
${sectorPrompt}

CONTENT PILLARS & BUCKETS RULES (INDUSTRY BEST PRACTICE):
- Ideal active count: 3 to 5 Content Pillars (strategic themes) and 4 to 8 Content Buckets (repeatable formats & angles).
- Give the founder CHOICE without making them write from scratch: return 6 distinct, plain-English Content Pillar options in "pillars" (mark the top 3 recommended pillars with "selected": true and the remaining 3 extra options with "selected": false so the founder can toggle them on/off!).
- Inside EACH pillar, include 3 concrete Content Bucket options (mark the top 2 with "selected": true and the 3rd with "selected": false).
- Use real practical format tags inside each bucket's "formats" array: "Screen Recording", "Carousel", "Text Post", "Thread", "Static Proof Card", "Short Video".
- Use plain, clear names for pillars and buckets (NO cheesy ad-agency names like "Caught in the act" or "Shift in the wild").

Return ONLY valid JSON:
{
  "brandTagline": "Clear 5-9 word subtitle (zero hype)",
  "northStar": "One plain, concrete positioning thesis sentence",
  "missionVision": "2 plain sentences on what ${brandInfo.name} does and why it matters",
  "coreProducts": ["Exact verified product 1", "Product 2"],
  "coreIcps": [
    { "name": "Specific Segment Name", "pain": "Concrete daily pain point", "trigger": "What makes them stop scrolling and try ${brandInfo.name}" },
    { "name": "Second Segment Name", "pain": "Concrete pain", "trigger": "Buying trigger" }
  ],
  "testIcp": { "name": "1 adjacent experimental segment", "hypothesis": "Why testing this segment in Week 2 makes sense" },
  "narrativeAngle": "2 to 3 plain, sharp sentences (under 55 words) explaining the real gap in the market and how ${brandInfo.name} solves it",
  "competitorsDo": ["3 specific habits competitors fall into"],
  "weDo": ["3 concrete, verifiable things ${brandInfo.name} does instead"],
  "toneTraits": ["3 to 4 crisp voice traits"],
  "sampleGoodLine": "One grounded, human opening hook that sounds like a smart founder",
  "sampleBadLine": "One example generic AI line we strictly reject",
  "bannedWords": ["6 to 8 cliche words banned for this brand"],
  "platforms": [
    { "name": "LinkedIn", "role": "Channel job in 1 short sentence", "cadence": "3x per week", "formats": ["Text Post", "Carousel", "Screen Recording"] },
    { "name": "Instagram", "role": "Channel job in 1 short sentence", "cadence": "3x per week", "formats": ["Carousel", "Static Proof Card", "Short Video"] }
  ],
  "pillars": [
    {
      "title": "Plain Pillar Option 1",
      "ratio": "35%",
      "summary": "1 plain sentence explaining what this theme covers",
      "selected": true,
      "buckets": [
        { "name": "Plain Bucket 1A", "cadence": "3x / month", "formats": ["Screen Recording", "Carousel"], "angle": "Concrete repeatable execution angle", "selected": true },
        { "name": "Plain Bucket 1B", "cadence": "2x / month", "formats": ["Static Proof Card", "Text Post"], "angle": "Concrete repeatable execution angle", "selected": true },
        { "name": "Plain Bucket 1C (Optional)", "cadence": "2x / month", "formats": ["Thread"], "angle": "Extra selectable angle", "selected": false }
      ]
    }
  ]
}`

    const res = await withRetry(() => askFastStructuredAgent(prompt))
    if (!res.success || !res.data) throw new Error('Could not generate Strategy Presentation.')

    const parsedRaw = requireParseJSON(extractJsonBlock(res.data))
    const ownerPlatforms = brandInfo.platforms?.length ? resolveBrandPlatforms(brandInfo) : []
    const parsedPlatforms: StrategySlideDeck['platforms'] = Array.isArray(parsedRaw.platforms) && parsedRaw.platforms.length
      ? parsedRaw.platforms.map((pl: { name?: string; role?: string; cadence?: string; formats?: string[] }) => {
          const normPlat = normalizePlatformFormat(pl.name || 'Instagram', 'Carousel').platform
          const normFmts = (Array.isArray(pl.formats) && pl.formats.length ? pl.formats : ['Carousel', 'Static'])
            .map((f) => normalizePlatformFormat(normPlat, f).format)
            .filter((v, i, a) => a.indexOf(v) === i)
          return {
            name: normPlat,
            role: pl.role || 'Build trust and conversion',
            cadence: pl.cadence || '3x per week',
            formats: normFmts,
          }
        })
      : []
    const resolvedDeckPlatforms = ownerPlatforms.length
      ? ownerPlatforms.map((rawName) => {
          const normPlat = normalizePlatformFormat(rawName, 'Static').platform
          const existing = parsedPlatforms.find((p) => p.name.toLowerCase() === normPlat.toLowerCase())
          return (
            existing || {
              name: normPlat,
              role: normPlat === 'LinkedIn' ? 'Operator POV and proof' : normPlat === 'X' ? 'Short sharp takes and updates' : 'Visual discovery and demand',
              cadence: '3x per week',
              formats: normPlat === 'LinkedIn' ? ['Carousel', 'Text'] : normPlat === 'X' ? ['Text', 'Static'] : ['Carousel', 'Static', 'Reel'],
            }
          )
        })
      : parsedPlatforms.length
        ? parsedPlatforms
        : selectChannelNativePlatforms(brandInfo.industry, (brandInfo.primaryGoals || []).join(' '), brandInfo.platforms).map((pName) => ({
            name: pName,
            role: pName === 'LinkedIn' ? 'Operator POV and proof' : 'Visual discovery and demand',
            cadence: '3x per week',
            formats: pName === 'LinkedIn' ? ['Carousel', 'Text'] : pName === 'YouTube' ? ['Reel'] : ['Reel', 'Carousel', 'Static'],
          }))

    const deck = sanitizeObjectNoDashes<StrategySlideDeck>({
      brandTagline: parsedRaw.brandTagline || `${brandInfo.name} Social Growth Playbook`,
      northStar: parsedRaw.northStar || research?.uspHypothesis || `Position ${brandInfo.name} as the sharpest choice in ${brandInfo.industry}.`,
      missionVision: parsedRaw.missionVision || research?.summary || '',
      coreProducts: Array.isArray(parsedRaw.coreProducts) && parsedRaw.coreProducts.length
        ? parsedRaw.coreProducts
        : brandInfo.coreProducts || research?.coreProducts || [brandInfo.name],
      coreIcps: Array.isArray(parsedRaw.coreIcps) && parsedRaw.coreIcps.length
        ? parsedRaw.coreIcps
        : [{ name: 'Primary Buyer', pain: research?.audienceInsight || 'Generic alternatives', trigger: 'Clear proof over hype' }],
      testIcp: parsedRaw.testIcp || { name: 'Adjacent Early Adopters', hypothesis: 'Test 2 posts in Week 2 for organic share signal.' },
      narrativeAngle: parsedRaw.narrativeAngle || research?.uspHypothesis || '',
      competitorsDo: Array.isArray(parsedRaw.competitorsDo) ? parsedRaw.competitorsDo : ['Generic feature claims', 'Stock visuals'],
      weDo: Array.isArray(parsedRaw.weDo) ? parsedRaw.weDo : ['Specific proof', 'Human operator voice'],
      toneTraits: Array.isArray(parsedRaw.toneTraits) ? parsedRaw.toneTraits : ['Direct', 'Credible', 'Observant'],
      sampleGoodLine: parsedRaw.sampleGoodLine || `Stop guessing. See exact proof inside ${brandInfo.name}.`,
      sampleBadLine: parsedRaw.sampleBadLine || 'Elevate your workflow with our seamless game-changing platform.',
      bannedWords: Array.isArray(parsedRaw.bannedWords) ? parsedRaw.bannedWords : cartridge.categoryClichesToBan,
      platforms: resolvedDeckPlatforms,
      pillars: reconcilePillarWeights(
        Array.isArray(parsedRaw.pillars) && parsedRaw.pillars.length
          ? parsedRaw.pillars.map((p: StrategyPillarOption, idx: number) => ({
              ...p,
              selected: typeof p.selected === 'boolean' ? p.selected : idx < 3,
            }))
          : [
              { title: 'Category Truth', ratio: '40%', summary: 'Call out broken habits in the market', selected: true },
              { title: 'Product Proof', ratio: '35%', summary: 'Show concrete outcomes with real examples', selected: true },
              { title: 'Founder Craft', ratio: '25%', summary: 'Behind the scenes decisions and honesty', selected: true },
            ]
      ),
    })

    const platformPlaybooks: Strategy['platformPlaybooks'] = {}
    for (const pl of deck.platforms) {
      platformPlaybooks[pl.name] = {
        role: pl.role,
        mechanics: `Focus on ${pl.formats.join(', ')}.`,
        toneModifier: deck.toneTraits.join(', '),
        cadence: pl.cadence,
      }
    }

    const strategy: Strategy = sanitizeObjectNoDashes({
      oneLineStrategy: deck.northStar,
      targetAudience: deck.coreIcps.map((i) => `${i.name}: ${i.pain} (Trigger: ${i.trigger})`).join(' | '),
      persona: `${deck.toneTraits.join(', ')}. Example: "${deck.sampleGoodLine}". Avoid: ${deck.bannedWords.join(', ')}.`,
      coreNarratives: `${deck.narrativeAngle} Pillars: ${deck.pillars.map((p) => `${p.title} (${p.ratio}): ${p.summary}`).join(' | ')}`,
      competitorAnalysis: `Competitors do: ${deck.competitorsDo.join('; ')}. We do: ${deck.weDo.join('; ')}.`,
      psychographicTriggers: deck.coreIcps.map((i) => i.trigger).join('; '),
      pillars: deck.pillars.map((p) => ({ title: p.title, val: p.ratio })),
      platformPlaybooks,
      lastRefreshed: new Date().toISOString(),
    })

    // Persist directly to `brandId` row on server so switching brands mid-compile NEVER loses or cross-writes the deck!
    await patchBrandDocumentFields(brandId, {
      strategyDeck: deck,
      strategy,
      strategyApproved: false,
      onboardingStage: 'strategy',
    }).catch(() => {})

    return { success: true, data: { deck, strategy } }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

function buildConciseDefaultCta(brandInfo: BrandInfo): string {
  const rawWebsite = (brandInfo.website || '').trim()
  if (rawWebsite) {
    try {
      const url = new URL(/^https?:\/\//i.test(rawWebsite) ? rawWebsite : `https://${rawWebsite}`)
      const host = url.hostname.replace(/^www\./i, '')
      if (host) return `Explore ${host}`
    } catch {
      const cleaned = rawWebsite.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0]
      if (cleaned) return `Explore ${cleaned}`
    }
  }
  return `Explore ${brandInfo.name || 'more'}`
}

function coerceFormatToDeckPlatform(
  platform: string,
  format: CalendarPost['format'],
  deck?: StrategySlideDeck | null
): CalendarPost['format'] {
  if (!deck?.platforms?.length) return format
  const platLower = platform.toLowerCase()
  const match = deck.platforms.find((p) => {
    const n = (p.name || '').toLowerCase()
    return n === platLower || n.includes(platLower) || platLower.includes(n)
  })
  if (!match || !Array.isArray(match.formats) || match.formats.length === 0) return format
  const allowedNormalized = match.formats.map((f) => normalizePlatformFormat(platform, f).format)
  if (allowedNormalized.includes(format)) return format
  return allowedNormalized[0] || format
}

/**
 * Generate a crisp, reliable 2-Week Social Calendar (8 posts) in ONE fast pass.
 */
export async function generateTwoWeekSprintCalendarAction(...args: Parameters<typeof generateTwoWeekSprintCalendarActionImpl>) {
  return withOwnerAi(args[0], () => generateTwoWeekSprintCalendarActionImpl(...args))
}

async function generateTwoWeekSprintCalendarActionImpl(
  brandId: string,
  brandInfo: BrandInfo,
  strategy: Strategy,
  deck?: StrategySlideDeck | null
): Promise<{ success: boolean; data?: CalendarPost[]; error?: string }> {
  await guardAI()
  try {
    const [beliefRes, brandPlan] = await Promise.all([
      listBeliefs(brandId, { status: 'active' }).catch(() => ({ ok: false as const, error: '' })),
      readBrandPlan(brandId).catch(() => null),
    ])
    const brainPrompt = compileActiveBeliefsPrompt(beliefRes.ok ? beliefRes.data : [])
    const cartridge = detectSectorCartridge(brandInfo.industry, strategy.oneLineStrategy || brandInfo.usp)

    const today = new Date()
    const todayYmd = today.toISOString().split('T')[0]

    // Phase 1, Item I: When a saved BrandPlan exists in `brand_plans`, lay out the month from the plan.
    // Old brands with no plan keep today's builder below.
    if (brandPlan?.platforms?.length) {
      const plannedSlots = buildCalendarSlotsFromPlan(brandPlan, { startDate: todayYmd, weeks: 4 })
      const conciseDefaultCta = buildConciseDefaultCta(brandInfo)
      const plannedPosts: CalendarPost[] = plannedSlots.map((slot) => {
        const format = slot.formatLabel as CalendarPost['format']
        const platform = slot.platformLabel
        return sanitizeObjectNoDashes({
          id: slot.id,
          date: slot.date,
          platform,
          platforms: [platform],
          format,
          deliverableMode: format === 'Text'
            ? 'text_only'
            : classifyDeliverableMode({ platform, format, industry: brandInfo.industry }),
          pillar: slot.topic,
          topic: slot.productHint ? `${slot.topic}: ${slot.productHint}` : slot.topic,
          conceptSummary: slot.productHint
            ? `Focused on ${slot.productHint} under ${slot.topic}.`
            : `Planned ${format.toLowerCase()} for ${platform} on ${slot.topic}.`,
          cta: conciseDefaultCta,
          stage1Reviewed: false,
          stage1Approved: false,
          stage2Ready: false,
        })
      })
      return { success: true, data: plannedPosts }
    }

    const offsets = [1, 3, 5, 6, 8, 10, 12, 13]
    const dates = offsets.map((d) => {
      const dt = new Date(today.getTime() + d * 86400000)
      return dt.toISOString().split('T')[0]
    })

    const platformNames = brandInfo.platforms?.length
      ? resolveBrandPlatforms(brandInfo).map((p) => normalizePlatformFormat(p, 'Static').platform)
      : selectChannelNativePlatforms(
          brandInfo.industry,
          (brandInfo.primaryGoals || []).join(' '),
          deck?.platforms?.length ? deck.platforms.map((p) => p.name) : brandInfo.platforms
        )

    const platformFormatGuide = (deck?.platforms || [])
      .filter((p) => platformNames.some((pn) => pn.toLowerCase() === (p.name || '').toLowerCase()))
      .map((p) => `${p.name}: ONLY ${(p.formats || []).join(', ')}`)
      .join(' | ')

    const selectedPillars = (deck?.pillars || []).filter((p) => p.selected !== false)
    const pillarsToUse = selectedPillars.length > 0 ? selectedPillars : deck?.pillars || []
    const bucketGuide = pillarsToUse
      .map((p) => {
        const activeBuckets = (p.buckets || []).filter((b) => b.selected !== false)
        const bText = activeBuckets.map((b) => `${b.name} [${b.formats.join('/')}] (${b.angle})`).join('; ')
        return `${p.title}: ${bText || p.summary}`
      })
      .join('\n')
    const icpGuide = (deck?.coreIcps || []).map((i) => `${i.name} (Pain: ${i.pain})`).join(' | ')

    const prompt = `You are the Planner inside BLANC's agency team building a deeply thought-through 2-Week Social Sprint (exactly 8 posts) for "${brandInfo.name}" (${brandInfo.industry}).
${ANTI_SLOP_CONSTITUTION}
${AUDIENCE_REACH_RULE}

STRATEGY NORTH STAR: ${strategy.oneLineStrategy || ''}
TARGET ICPS: ${icpGuide || strategy.targetAudience}
VOICE: ${strategy.persona}
SELECTED CONTENT PILLARS & BUCKETS (ONLY use these selected themes and formats):
${bucketGuide || strategy.coreNarratives}
PLATFORMS TO USE: ${platformNames.join(', ')}${platformFormatGuide ? `\nALLOWED FORMATS PER PLATFORM (STRICTLY OBEY): ${platformFormatGuide}` : ''}
VERIFIED PRODUCTS: ${(brandInfo.coreProducts || []).join(', ') || brandInfo.name}
EXACT DATES TO FILL (8 posts): ${dates.join(', ')}

${brainPrompt}

DEPTH RULES (NO SURFACE-LEVEL TITLES):
- Exactly 8 posts matching those 8 dates in chronological order, balanced across the selected Content Pillars & Buckets.
- Formats allowed ONLY: "Carousel", "Static", "Text", "Thread", "Reel" (and strictly inside each platform's allowed formats above).
- Every post MUST include:
  1. "bucketName": exact name of the selected Content Bucket it belongs to.
  2. "topic": sharp, plain-English concept title (specific scenario, zero generic advice).
  3. "psychTrigger": the problem the Target ICPs share and the concrete daily moment it bites. Internal planning note: which ICPs feel it goes last, and never into the post itself.
  4. "usageStory": a fleshed-out, step-by-step execution brief (opening hook line + what exact screen recording / visual proof / slide-by-slide flow Copywriter and Art Director should build so it feels genuinely deep and save-worthy).

Return ONLY raw JSON:
{
  "posts": [
    {
      "date": "${dates[0]}",
      "platform": "${platformNames[0]}",
      "format": "Carousel",
      "pillar": "Selected Pillar name",
      "bucketName": "Selected Content Bucket name",
      "topic": "Concrete post concept title",
      "psychTrigger": "Problem: [Shared problem] | Moment: [Specific daily situation] | Felt by: [ICPs]",
      "usageStory": "Hook: [Plain opening line] | Proof/Flow: [Exact slide-by-slide or 15s screen-recording sequence and artifact to show]"
    }
  ]
}`

    const res = await withRetry(() => askFastStructuredAgent(prompt))
    if (!res.success || !res.data) throw new Error('Planner could not generate the 2-week calendar.')

    const rawParsed = requireParseJSON(extractJsonBlock(res.data))
    const rawList = Array.isArray(rawParsed) ? rawParsed : Array.isArray(rawParsed?.posts) ? rawParsed.posts : []
    if (rawList.length === 0) throw new Error('Planner returned an empty calendar. Please retry.')

    const stages: Array<'awareness' | 'consideration' | 'conversion'> = ['awareness', 'consideration', 'conversion']
    const conciseDefaultCta = buildConciseDefaultCta(brandInfo)
    const posts: CalendarPost[] = rawList.slice(0, 8).map((item: Record<string, unknown>, idx: number) => {
      const rawPlat = typeof item.platform === 'string' && item.platform ? item.platform : platformNames[idx % platformNames.length]
      const rawFmt = typeof item.format === 'string' && item.format ? item.format : 'Carousel'
      const norm = normalizePlatformFormat(rawPlat, rawFmt)
      // Enforce channel-native list for visual consumer categories (never stray LinkedIn on Mumbai QSR unless in platformNames)
      const finalPlatform = platformNames.includes(norm.platform) ? norm.platform : platformNames[idx % platformNames.length]
      const finalNorm = normalizePlatformFormat(finalPlatform, norm.format)
      const deckBoundFormat = coerceFormatToDeckPlatform(finalNorm.platform, finalNorm.format, deck)
      const rawUsage = typeof item.usageStory === 'string' ? item.usageStory : ''
      const rawConcept = typeof item.conceptSummary === 'string' && item.conceptSummary.trim()
        ? item.conceptSummary.trim()
        : rawUsage.replace(/^Hook:\s*/i, '').split('|')[0]?.trim().slice(0, 180) || ''
      const buyerStage = (
        item.buyerStage === 'awareness' || item.buyerStage === 'consideration' || item.buyerStage === 'conversion'
          ? item.buyerStage
          : stages[idx % stages.length]
      ) as 'awareness' | 'consideration' | 'conversion'
      return sanitizeObjectNoDashes({
        id: `post_${Date.now()}_${idx + 1}`,
        date: typeof item.date === 'string' && item.date ? item.date : dates[idx] || dates[0],
        platform: finalNorm.platform,
        platforms: [finalNorm.platform],
        format: deckBoundFormat,
        deliverableMode: classifyDeliverableMode({
          platform: finalNorm.platform,
          format: deckBoundFormat,
          industry: brandInfo.industry,
        }),
        pillar: typeof item.pillar === 'string' && item.pillar ? item.pillar : cartridge.label,
        bucketName: typeof item.bucketName === 'string' && item.bucketName ? item.bucketName : undefined,
        topic: typeof item.topic === 'string' && item.topic ? item.topic : `Post Concept ${idx + 1}`,
        conceptSummary: rawConcept,
        rationale: typeof item.psychTrigger === 'string' ? item.psychTrigger : '',
        buyerStage,
        cta: typeof item.cta === 'string' && item.cta.trim() && item.cta.trim().length <= 65 ? item.cta.trim() : conciseDefaultCta,
        psychTrigger: typeof item.psychTrigger === 'string' ? item.psychTrigger : '',
        usageStory: rawUsage,
        stage1Reviewed: false,
        stage1Approved: false,
        stage2Ready: false,
        productionStatus: 'queued' as const,
      })
    })

    return { success: true, data: posts }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/**
 * Fast, reliable post copy + art direction generator with automatic QC Gate
 * (max 1 retry) for the Post Studio.
 */
export async function generateStudioPostDraftAction(...args: Parameters<typeof generateStudioPostDraftActionImpl>) {
  return withOwnerAi(args[0].brandId, () => generateStudioPostDraftActionImpl(...args))
}

async function generateStudioPostDraftActionImpl(params: {
  brandId: string
  brandInfo: BrandInfo
  strategy?: Strategy | null
  post: {
    platform: string
    format: string
    pillar: string
    topic: string
    psychTrigger?: string
    usageStory?: string
  }
}): Promise<{
  success: boolean
  data?: {
    hook: string
    caption: string
    hashtags: string
    visualDirective: string
    qcReport: QCReport
  }
  error?: string
}> {
  await guardAI()
  try {
    const beliefRes = await listBeliefs(params.brandId, { status: 'active' }).catch(() => ({ ok: false as const, error: '' }))
    const brainPrompt = compileActiveBeliefsPrompt(beliefRes.ok ? beliefRes.data : [], {
      platform: params.post.platform,
      format: params.post.format,
    })
    const cartridge = detectSectorCartridge(params.brandInfo.industry, params.strategy?.oneLineStrategy || params.brandInfo.usp)
    const sectorPrompt = buildSectorContextPrompt(cartridge)
    const visualPlaybook = `${getVisualArtDirectionPlaybook().slice(0, 1400)}\n\n${DESIGN_JUDGEMENT}\n\n${designSkill('01')}`

    const basePrompt = `You are the Copywriter and Art Director inside BLANC's team drafting a complete, publish-ready ${params.post.platform} ${params.post.format} post for "${params.brandInfo.name}" (${params.brandInfo.industry}).
${NO_DASH_SYSTEM_RULE}
${AUDIENCE_REACH_RULE}

POST BRIEF:
- Topic: ${params.post.topic}
- Pillar: ${params.post.pillar}
- Psychological Trigger: ${params.post.psychTrigger || 'Specific real-world tension'}
- Angle / Story: ${params.post.usageStory || 'Show concrete proof'}
- Verified Products: ${(params.brandInfo.coreProducts || []).join(', ') || params.brandInfo.name}
- Strategy Voice: ${params.strategy?.persona || 'Direct, human, specific'}

${brainPrompt}
${sectorPrompt}
${visualPlaybook ? `=== ART DIRECTION ===\n${visualPlaybook}` : ''}

Return ONLY raw JSON (zero long dashes, zero AI slop, max 6 hashtags):
{
  "hook": "Scroll-stopping opening line (1 crisp sentence)",
  "caption": "Full ready-to-publish body copy formatted with natural line breaks",
  "hashtags": "#TagOne #TagTwo #TagThree #TagFour",
  "visualDirective": "Concrete art direction brief describing composition, typography, lighting, and focal subject"
}`

    const runDraft = async (prompt: string) => {
      const res = await withRetry(() => askFastStructuredAgent(prompt))
      if (!res.success || !res.data) throw new Error('Copywriter could not draft this post right now.')
      const parsed = requireParseJSON(extractJsonBlock(res.data))
      return sanitizeObjectNoDashes({
        hook: typeof parsed?.hook === 'string' ? parsed.hook : params.post.topic,
        caption: typeof parsed?.caption === 'string' ? parsed.caption : '',
        hashtags: typeof parsed?.hashtags === 'string' ? parsed.hashtags : '',
        visualDirective: typeof parsed?.visualDirective === 'string' ? parsed.visualDirective : '',
      })
    }

    let draft = await runDraft(basePrompt)
    let qcReport = await runFullQCGate({
      platform: params.post.platform,
      format: params.post.format,
      hook: draft.hook,
      caption: draft.caption,
      hashtags: draft.hashtags,
      extraBannedPhrases: [
        ...cartridge.categoryClichesToBan,
        ...(params.strategy?.compiledBrandOS?.qualityRules?.bannedWords || []),
      ],
      coreProducts: params.brandInfo.coreProducts,
      autoRetryCount: 0,
    })

    if (shouldAutoRetryQC(qcReport)) {
      const retryPrompt = `${basePrompt}\n\nQC GATE BLOCKED YOUR DRAFT. Fix these issues now (Retry 1 of 1):\n${qcReport.issues.map((i) => `- [${i.severity}] ${i.message}`).join('\n')}`
      draft = await runDraft(retryPrompt)
      qcReport = await runFullQCGate({
        platform: params.post.platform,
        format: params.post.format,
        hook: draft.hook,
        caption: draft.caption,
        hashtags: draft.hashtags,
        extraBannedPhrases: [
          ...cartridge.categoryClichesToBan,
          ...(params.strategy?.compiledBrandOS?.qualityRules?.bannedWords || []),
        ],
        coreProducts: params.brandInfo.coreProducts,
        autoRetryCount: 1,
      })
    }

    return {
      success: true,
      data: { ...draft, qcReport },
    }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/**
 * Single point of contact BLANC Creative Director chat action.
 */
export async function chatWithNiks(...args: Parameters<typeof chatWithNiksImpl>) {
  return withOwnerAi(args[0].brandId, () => chatWithNiksImpl(...args))
}

async function chatWithNiksImpl(
  rawInput: z.input<typeof BlancChatInputSchema>,
  brandInfo: BrandInfo,
  strategy?: Strategy | null
): Promise<NiksActionResult> {
  await guardAI()

  const parsedInput = BlancChatInputSchema.safeParse(rawInput)
  if (!parsedInput.success) {
    return { success: false, error: 'Invalid chat input.' }
  }
  const input = parsedInput.data

  try {
    const beliefRes = await listBeliefs(input.brandId, { status: 'active' }).catch(() => ({ ok: false as const, error: '' }))
    const activeBeliefs = beliefRes.ok ? beliefRes.data : []
    const brainPrompt = compileActiveBeliefsPrompt(activeBeliefs)

    const cartridge = detectSectorCartridge(brandInfo.industry, strategy?.oneLineStrategy || brandInfo.usp)
    const sectorPrompt = buildSectorContextPrompt(cartridge)
    const compiledOS = buildBrandOSContext(strategy?.compiledBrandOS)
    const visualPlaybook = input.activeTaskStage === 'visual' || input.activeTaskStage === 'copy'
      ? `${getVisualArtDirectionPlaybook().slice(0, 2000)}\n\n${DESIGN_JUDGEMENT}\n\n${designSkill('01')}`
      : ''
    const indiaPlaybook = getIndiaCulturalPlaybook().slice(0, 1600)

    const historyBlock = input.recentHistory
      .slice(-8)
      .map((m) => `${m.role === 'user' ? 'FOUNDER' : m.role === 'niks' ? 'BLANC' : 'SYSTEM'}: ${m.content}`)
      .join('\n')

    const prompt = `You are BLANC (${cartridge.specialistTitles.niks}), a 25-year veteran Creative Director leading Planner, Copywriter, Art Director, and QC Gate.
${NO_DASH_SYSTEM_RULE}

RULES:
- Never use em-dashes or en-dashes anywhere.
- Zero AI slop, zero corporate fluff, zero "Great question!". Speak peer-to-peer like a sharp senior Creative Director.
- Read the active deliverable carefully. If the founder's request is ambiguous, set "needsClarification": true and ask 1 or 2 sharp clarifying questions BEFORE editing.
- If the founder's instruction is clear, apply the exact edit to "updatedPayload" (keeping all untouched keys intact), summarize what you changed, and pass it cleanly through the right specialist.
- If what the user already has is sharp, say so explicitly and keep it untouched.

BRAND SNAPSHOT:
- Name: ${brandInfo.name}
- Industry: ${brandInfo.industry}
- Products: ${(brandInfo.coreProducts || []).join(', ') || brandInfo.name}
- Strategy North Star: ${strategy?.oneLineStrategy || 'In progress'}

${brainPrompt}
${sectorPrompt}
${compiledOS}
${indiaPlaybook ? `=== CULTURAL NUANCE ===\n${indiaPlaybook}` : ''}
${visualPlaybook ? `=== ART DIRECTION STANDARDS ===\n${visualPlaybook}` : ''}

ACTIVE DELIVERABLE ON SCREEN:
- Stage: ${input.activeTaskStage || 'general'}
- Title: ${input.activeTaskTitle || 'Workspace'}
- Payload JSON:
${input.activeTaskPayload ? JSON.stringify(input.activeTaskPayload, null, 2).slice(0, 6000) : 'null'}

RECENT CONVERSATION:
${historyBlock || '(New session)'}

FOUNDER JUST SAID:
"${input.userMessage}"

Return STRICTLY raw JSON (no markdown fences, zero long dashes):
{
  "reply": "2-4 crisp human sentences directly answering the founder (or asking 1-2 sharp clarifying questions if needed).",
  "deskLabel": "BLANC",
  "delegatedTo": "niks" | "planner" | "copywriter" | "art_director" | "qc_gate",
  "needsClarification": false,
  "updatedPayload": { ...full updated payload object if active item should change, otherwise null },
  "changeSummary": "1-line summary of what changed, or null",
  "proposedBelief": { "kind": "rule"|"fact"|"audience_trait"|"lesson"|"constitution"|"user_preference"|"plan_rationale", "polarity": "do"|"avoid"|"neutral", "statement": "Specific permanent rule or fact" } or null
}`

    const callModel = async (p: string) => {
      const res = await withRetry(() => askFastStructuredAgent(p))
      if (!res.success || !res.data) throw new Error('BLANC is temporarily unavailable.')
      const rawJson = requireParseJSON(extractJsonBlock(res.data))
      const validated = BlancResponseSchema.safeParse(rawJson)
      if (!validated.success) {
        return sanitizeObjectNoDashes({
          reply: typeof rawJson?.reply === 'string' ? rawJson.reply : res.data.slice(0, 1200),
          deskLabel: 'BLANC',
          delegatedTo: 'niks' as SpecialistRole,
          needsClarification: false,
          updatedPayload: null,
          changeSummary: null,
          proposedBelief: null,
        })
      }
      return sanitizeObjectNoDashes(validated.data)
    }

    let output = await callModel(prompt)
    let qcReport: QCReport | null = null

    if (output.updatedPayload && (input.activeTaskStage === 'copy' || input.activeTaskStage === 'visual')) {
      const p = output.updatedPayload
      qcReport = await runFullQCGate({
        platform: typeof p.platform === 'string' ? p.platform : undefined,
        format: typeof p.format === 'string' ? p.format : undefined,
        hook: typeof p.hook === 'string' ? p.hook : undefined,
        caption: typeof p.caption === 'string' ? p.caption : undefined,
        hashtags: typeof p.hashtags === 'string' ? p.hashtags : undefined,
        extraBannedPhrases: [
          ...cartridge.categoryClichesToBan,
          ...(strategy?.compiledBrandOS?.qualityRules?.bannedWords || []),
        ],
        coreProducts: brandInfo.coreProducts,
        autoRetryCount: 0,
      })

      if (shouldAutoRetryQC(qcReport)) {
        const retryPrompt = `${prompt}\n\nQC GATE BLOCKED YOUR DRAFT. Fix these issues now (Retry 1 of 1):\n${qcReport.issues.map((i) => `- [${i.severity}] ${i.message}`).join('\n')}`
        output = await callModel(retryPrompt)
        if (output.updatedPayload) {
          const p2 = output.updatedPayload
          qcReport = await runFullQCGate({
            platform: typeof p2.platform === 'string' ? p2.platform : undefined,
            format: typeof p2.format === 'string' ? p2.format : undefined,
            hook: typeof p2.hook === 'string' ? p2.hook : undefined,
            caption: typeof p2.caption === 'string' ? p2.caption : undefined,
            hashtags: typeof p2.hashtags === 'string' ? p2.hashtags : undefined,
            extraBannedPhrases: [
              ...cartridge.categoryClichesToBan,
              ...(strategy?.compiledBrandOS?.qualityRules?.bannedWords || []),
            ],
            coreProducts: brandInfo.coreProducts,
            autoRetryCount: 1,
          })
        }
      }
    }

    if (output.proposedBelief) {
      await createBelief(input.brandId, {
        kind: output.proposedBelief.kind,
        polarity: output.proposedBelief.polarity,
        statement: stripLongDashes(output.proposedBelief.statement),
        status: 'proposed',
        origin: 'blanc',
        confidence: 0.82,
        evidence: [{ sourceType: 'conversation', note: 'Proposed during BLANC session' }],
      }).catch(() => {})
    }

    return {
      success: true,
      data: {
        reply: stripLongDashes(output.reply),
        deskLabel: stripLongDashes(output.deskLabel || 'BLANC'),
        delegatedTo: output.delegatedTo,
        needsClarification: output.needsClarification ?? false,
        updatedPayload: output.updatedPayload ? sanitizeObjectNoDashes(output.updatedPayload) : null,
        changeSummary: output.changeSummary ? stripLongDashes(output.changeSummary) : null,
        qcReport,
        proposedBelief: output.proposedBelief ?? null,
      },
    }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

export async function recordInlineTaskEdit(params: {
  brandId: string
  taskId: string
  field: string
  before: string
  after: string
}): Promise<{
  success: boolean
  retentionScore: number
  isSubstantialEdit: boolean
  candidateRuleHint: string | null
}> {
  await guardAI()
  const signal = analyzeInlineEdit(params.field, stripLongDashes(params.before), stripLongDashes(params.after))


  return {
    success: true,
    retentionScore: signal.retentionScore,
    isSubstantialEdit: signal.isSubstantialEdit,
    candidateRuleHint: signal.candidateRuleHint ? stripLongDashes(signal.candidateRuleHint) : null,
  }
}

export async function runTaskQCGate(
  task: Pick<AgencyTask, 'payload'>,
  brandInfo: BrandInfo,
  strategy?: Strategy | null
): Promise<QCReport> {
  await guardAI()
  const cartridge = detectSectorCartridge(brandInfo.industry, strategy?.oneLineStrategy || brandInfo.usp)
  const p = task.payload || {}
  const visuals = Array.isArray(p.generatedVisuals) ? p.generatedVisuals : []
  const latestImage = typeof visuals[0] === 'string' ? visuals[0] : undefined

  return runFullQCGate({
    platform: typeof p.platform === 'string' ? p.platform : undefined,
    format: typeof p.format === 'string' ? p.format : undefined,
    hook: typeof p.hook === 'string' ? p.hook : undefined,
    caption: typeof p.caption === 'string' ? p.caption : undefined,
    hashtags: typeof p.hashtags === 'string' ? p.hashtags : undefined,
    extraBannedPhrases: [
      ...cartridge.categoryClichesToBan,
      ...(strategy?.compiledBrandOS?.qualityRules?.bannedWords || []),
    ],
    coreProducts: brandInfo.coreProducts,
    imageDataUrl: latestImage,
    visualDirective: typeof p.visualDirective === 'string' ? p.visualDirective : undefined,
    brandName: brandInfo.name,
  })
}

/**
 * GATE 1 IDEA REPLACEMENT (BLA-110):
 * When the owner drops an idea on the calendar, ask BLANC for one fresh replacement idea
 * in the exact same date / platform / format slot.
 */
export async function replaceDroppedIdeaAction(params: {
  brandId: string
  brandInfo: BrandInfo
  droppedPost: CalendarPost
  existingTopics?: string[]
}): Promise<{ success: boolean; data?: CalendarPost; error?: string }> {
  return withOwnerAi(params.brandId, async () => {
    await guardAI()
    const newId = `post_rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    const baseSlot: CalendarPost = {
      id: newId,
      date: params.droppedPost.date,
      platform: params.droppedPost.platform,
      platforms: params.droppedPost.platforms?.length ? params.droppedPost.platforms : [params.droppedPost.platform],
      format: params.droppedPost.format,
      deliverableMode: classifyDeliverableMode({
        platform: params.droppedPost.platform,
        format: params.droppedPost.format,
        industry: params.brandInfo.industry,
      }),
      pillar: params.droppedPost.pillar || 'Core',
      topic: `Fresh angle on ${params.brandInfo.coreProducts?.[0] || params.brandInfo.name}`,
      conceptSummary: `A different angle for ${params.droppedPost.platform} (${params.droppedPost.format.toLowerCase()}).`,
      stage1Reviewed: false,
      stage1Approved: false,
      stage2Ready: false,
    }
    try {
      const avoidList = [params.droppedPost.topic, ...(params.existingTopics || []).slice(0, 12)].filter(Boolean).join('; ')
      const prompt = `Suggest ONE replacement social post idea for "${params.brandInfo.name}" (${params.brandInfo.industry}) on ${params.droppedPost.platform} (${params.droppedPost.format}) scheduled for ${params.droppedPost.date}.
${ANTI_SLOP_CONSTITUTION}
${NO_DASH_SYSTEM_RULE}
DO NOT repeat or resemble these topics: ${avoidList}
Verified products/facts: ${(params.brandInfo.coreProducts || []).join(', ') || params.brandInfo.name}

Return ONLY raw JSON:
{
  "pillar": "short pillar label",
  "topic": "specific plain-English post idea under 90 chars",
  "conceptSummary": "2 short sentences explaining what this post covers"
}`
      const res = await withRetry(() => askFastStructuredAgent(prompt))
      if (res.success && res.data) {
        const parsed = requireParseJSON(extractJsonBlock(res.data)) as { pillar?: string; topic?: string; conceptSummary?: string }
        if (parsed?.topic?.trim()) {
          return {
            success: true,
            data: sanitizeObjectNoDashes({
              ...baseSlot,
              pillar: parsed.pillar?.trim() || baseSlot.pillar,
              topic: parsed.topic.trim(),
              conceptSummary: parsed.conceptSummary?.trim() || baseSlot.conceptSummary,
            }),
          }
        }
      }
      return { success: true, data: sanitizeObjectNoDashes(baseSlot) }
    } catch {
      return { success: true, data: sanitizeObjectNoDashes(baseSlot) }
    }
  })
}

/**
 * Expand a 2-week calibration calendar into a full 30-day month (14 posts across
 * all Content Pillars & Content Buckets).
 */
export async function generateFullMonthCalendarAction(...args: Parameters<typeof generateFullMonthCalendarActionImpl>) {
  return withOwnerAi(args[0], () => generateFullMonthCalendarActionImpl(...args))
}

async function generateFullMonthCalendarActionImpl(
  brandId: string,
  brandInfo: BrandInfo,
  strategy: Strategy,
  deck?: StrategySlideDeck | null
): Promise<{ success: boolean; data?: CalendarPost[]; error?: string }> {
  await guardAI()
  try {
    const [beliefRes, brandPlan] = await Promise.all([
      listBeliefs(brandId, { status: 'active' }).catch(() => ({ ok: false as const, error: '' })),
      readBrandPlan(brandId).catch(() => null),
    ])
    const brainPrompt = compileActiveBeliefsPrompt(beliefRes.ok ? beliefRes.data : [])
    const today = new Date()
    const todayYmd = today.toISOString().split('T')[0]

    // Phase 1, Item I: When a saved BrandPlan exists in `brand_plans`, lay out the month
    // strictly from the plan (platforms, posts a week, split, topic mix).
    // Old brands with no plan keep today's builder below.
    if (brandPlan?.platforms?.length) {
      const plannedSlots = buildCalendarSlotsFromPlan(brandPlan, { startDate: todayYmd, weeks: 4 })
      const conciseDefaultCta = buildConciseDefaultCta(brandInfo)
      const plannedPosts: CalendarPost[] = plannedSlots.map((slot) => {
        const format = slot.formatLabel as CalendarPost['format']
        const platform = slot.platformLabel
        return sanitizeObjectNoDashes({
          id: slot.id,
          date: slot.date,
          platform,
          platforms: [platform],
          format,
          deliverableMode: format === 'Text'
            ? 'text_only'
            : classifyDeliverableMode({ platform, format, industry: brandInfo.industry }),
          pillar: slot.topic,
          topic: slot.productHint ? `${slot.topic}: ${slot.productHint}` : slot.topic,
          conceptSummary: slot.productHint
            ? `Focused on ${slot.productHint} under ${slot.topic}.`
            : `Planned ${format.toLowerCase()} for ${platform} on ${slot.topic}.`,
          cta: conciseDefaultCta,
          stage1Reviewed: false,
          stage1Approved: false,
          stage2Ready: false,
        })
      })
      return { success: true, data: plannedPosts }
    }

    const offsets = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 26, 28]
    const dates = offsets.map((d) => new Date(today.getTime() + d * 86400000).toISOString().split('T')[0])
    const platformNames = brandInfo.platforms?.length
      ? resolveBrandPlatforms(brandInfo).map((p) => normalizePlatformFormat(p, 'Static').platform)
      : deck?.platforms?.length
        ? deck.platforms.map((p) => p.name)
        : ['LinkedIn', 'Instagram', 'X']

    const activePillars = (deck?.pillars || []).filter((p) => p.selected !== false)
    const bucketList = (activePillars.length > 0 ? activePillars : deck?.pillars || [])
      .flatMap((p) =>
        (p.buckets || [])
          .filter((b) => b.selected !== false)
          .map((b) => `${p.title} > ${b.name} [${b.formats.join('/')}] (${b.cadence}): ${b.angle}`)
      )
      .join('\n')

    const prompt = `You are the Planner inside BLANC's team building a deeply thought-through FULL-MONTH Social Calendar (exactly 14 posts) for "${brandInfo.name}" (${brandInfo.industry}).
${ANTI_SLOP_CONSTITUTION}
${AUDIENCE_REACH_RULE}

NORTH STAR: ${strategy.oneLineStrategy || ''}
SELECTED CONTENT PILLARS & BUCKETS:
${bucketList || strategy.coreNarratives}
PLATFORMS: ${platformNames.join(', ')}
VERIFIED PRODUCTS: ${(brandInfo.coreProducts || []).join(', ') || brandInfo.name}
EXACT 14 DATES: ${dates.join(', ')}
${brainPrompt}

DEPTH RULES:
- Every slot must feel genuinely strategic, specific, and non-repetitive across the month.
- Map each post to a real selected Pillar, Content Bucket, the problem the Target ICPs share, and concrete step-by-step execution flow (Hook + exact proof/screen-recording/carousel breakdown).

Return ONLY raw JSON (zero long dashes, zero AI slop):
{
  "posts": [
    {
      "date": "${dates[0]}",
      "platform": "${platformNames[0]}",
      "format": "Carousel",
      "pillar": "Selected Pillar name",
      "bucketName": "Exact Selected Content Bucket name",
      "topic": "Specific, plain-English post concept",
      "psychTrigger": "Problem: [Shared problem] | Moment: [Real daily situation] | Felt by: [ICPs]",
      "usageStory": "Hook: [Plain opening line] | Flow: [Concrete slide-by-slide or screen-recording sequence]"
    }
  ]
}`

    const res = await withRetry(() => askFastStructuredAgent(prompt))
    if (!res.success || !res.data) throw new Error('Planner could not build the full-month calendar.')
    const parsed = requireParseJSON(extractJsonBlock(res.data))
    const rawList = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.posts) ? parsed.posts : []
    if (rawList.length === 0) throw new Error('Planner returned an empty month calendar.')

    const conciseDefaultCta = buildConciseDefaultCta(brandInfo)
    const posts: CalendarPost[] = rawList.slice(0, 14).map((item: Record<string, unknown>, idx: number) => {
      const rawPlat = typeof item.platform === 'string' && item.platform ? item.platform : platformNames[idx % platformNames.length]
      const rawFmt = typeof item.format === 'string' && item.format ? item.format : 'Carousel'
      const norm = normalizePlatformFormat(rawPlat, rawFmt)
      const deckBoundFormat = coerceFormatToDeckPlatform(norm.platform, norm.format, deck)
      return sanitizeObjectNoDashes({
        id: `post_m_${Date.now()}_${idx + 1}`,
        date: typeof item.date === 'string' && item.date ? item.date : dates[idx] || dates[0],
        platform: norm.platform,
        platforms: [norm.platform],
        format: deckBoundFormat,
        deliverableMode: classifyDeliverableMode({
          platform: norm.platform,
          format: deckBoundFormat,
          industry: brandInfo.industry,
        }),
        pillar: typeof item.pillar === 'string' && item.pillar ? item.pillar : 'Core Narrative',
        bucketName: typeof item.bucketName === 'string' && item.bucketName ? item.bucketName : undefined,
        topic: typeof item.topic === 'string' && item.topic ? item.topic : `Monthly Slot ${idx + 1}`,
        conceptSummary: typeof item.usageStory === 'string' ? item.usageStory.replace(/^Hook:\s*/i, '').split('|')[0]?.trim().slice(0, 180) : '',
        cta: typeof item.cta === 'string' && item.cta.trim() && item.cta.trim().length <= 65 ? item.cta.trim() : conciseDefaultCta,
        psychTrigger: typeof item.psychTrigger === 'string' ? item.psychTrigger : '',
        usageStory: typeof item.usageStory === 'string' ? item.usageStory : '',
        stage1Reviewed: false,
        stage1Approved: false,
        stage2Ready: false,
        productionStatus: 'queued' as const,
      })
    })
    return { success: true, data: posts }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/**
 * Run 3-Day Automated Industry, Trend & Competitor Study on demand.
 */
export async function runTrendAndCompetitorRadarAction(...args: Parameters<typeof runTrendAndCompetitorRadarActionImpl>) {
  return withOwnerAi(args[0], () => runTrendAndCompetitorRadarActionImpl(...args))
}

async function runTrendAndCompetitorRadarActionImpl(
  brandId: string,
  brandInfo: BrandInfo,
  strategy?: Strategy | null
): Promise<{
  success: boolean
  data?: Array<{ id: string; source: string; tag: string; headline: string; brandAngle: string }>
  error?: string
}> {
  await guardAI()
  try {
    const cartridge = detectSectorCartridge(brandInfo.industry, strategy?.oneLineStrategy || brandInfo.usp)
    const prompt = `You are BLANC's 3-Day Trend & Competitor Researcher scanning X, LinkedIn, Meta/Instagram, Reddit, and industry news for "${brandInfo.name}" (${brandInfo.industry}).
${NO_DASH_SYSTEM_RULE}

BRAND NORTH STAR: ${strategy?.oneLineStrategy || brandInfo.usp || brandInfo.industry}
COMPETITORS: ${brandInfo.competitors || cartridge.label}
VERIFIED PRODUCTS: ${(brandInfo.coreProducts || []).join(', ') || brandInfo.name}

Return ONLY raw JSON with 3 sharp, timely, non-generic angles (zero long dashes):
{
  "items": [
    {
      "id": "tr_1",
      "source": "X + Reddit",
      "tag": "Working Format",
      "headline": "Specific trend, industry launch, or competitor shift",
      "brandAngle": "Exact counter-move or post angle tailored to ${brandInfo.name}"
    }
  ]
}`

    const res = await withRetry(() => askFastStructuredAgent(prompt))
    if (!res.success || !res.data) throw new Error('Could not complete 3-day trend scan.')
    const parsed = requireParseJSON(extractJsonBlock(res.data))
    const rawItems = Array.isArray(parsed?.items) ? parsed.items : []
    const items = rawItems.slice(0, 3).map((it: Record<string, unknown>, idx: number) =>
      sanitizeObjectNoDashes({
        id: `tr_${Date.now()}_${idx + 1}`,
        source: typeof it.source === 'string' ? it.source : 'X + LinkedIn',
        tag: typeof it.tag === 'string' ? it.tag : '3-Day Signal',
        headline: typeof it.headline === 'string' ? it.headline : 'Sector trend detected',
        brandAngle: typeof it.brandAngle === 'string' ? it.brandAngle : `Leverage this moment for ${brandInfo.name}.`,
      })
    )
    return { success: true, data: items }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/**
 * Ingest a user's existing Content Strategy (Path A of Strategy Fork).
 * Either locks verbatim without altering their direction OR produces structured
 * feedback for a conversation with BLANC.
 */
export async function ingestExistingStrategyAction(...args: Parameters<typeof ingestExistingStrategyActionImpl>) {
  return withOwnerAi(args[0].brandId, () => ingestExistingStrategyActionImpl(...args))
}

async function ingestExistingStrategyActionImpl(params: {
  brandId: string
  brandInfo: BrandInfo
  rawStrategyText: string
  mode: 'exact' | 'discuss'
}): Promise<{
  success: boolean
  data?: { deck: StrategySlideDeck; strategy: Strategy; blancNote: string }
  error?: string
}> {
  await guardAI()
  try {
    const prompt = `You are BLANC structuring the founder's EXISTING content strategy for "${params.brandInfo.name}" (${params.brandInfo.industry}).
${NO_DASH_SYSTEM_RULE}

MODE: ${params.mode === 'exact' ? 'LOCK EXACTLY AS GIVEN (preserve their exact positioning, pillars, buckets, and tone without rewriting their vision)' : 'STRUCTURAL REVIEW & DISCUSSION (preserve what is sharp and give 2 surgical improvement notes in blancNote)'}

FOUNDER'S STRATEGY:
"""
${params.rawStrategyText.slice(0, 8000)}
"""

Return ONLY raw JSON:
{
  "blancNote": "2 crisp sentences acknowledging what is already sharp and (if discuss mode) 1-2 surgical suggestions",
  "deck": {
    "brandTagline": "Short tagline",
    "northStar": "Founder's core thesis",
    "missionVision": "2 crisp sentences",
    "coreProducts": ["Verified product"],
    "coreIcps": [{ "name": "ICP", "pain": "Pain", "trigger": "Trigger" }],
    "testIcp": { "name": "Test ICP", "hypothesis": "Hypothesis" },
    "narrativeAngle": "Core narrative",
    "competitorsDo": ["Competitor cliche 1"],
    "weDo": ["Our move 1"],
    "toneTraits": ["Trait 1", "Trait 2"],
    "sampleGoodLine": "On-brand hook",
    "sampleBadLine": "Generic AI slop line",
    "bannedWords": ["elevate", "seamless"],
    "platforms": [{ "name": "LinkedIn", "role": "Role", "cadence": "3x / week", "formats": ["Carousel", "Text"] }],
    "pillars": [
      {
        "title": "Pillar 1",
        "ratio": "50%",
        "summary": "Summary",
        "buckets": [{ "name": "Bucket 1", "cadence": "3x / month", "formats": ["Carousel"], "angle": "Angle" }]
      }
    ]
  }
}`

    const res = await withRetry(() => askFastStructuredAgent(prompt))
    if (!res.success || !res.data) throw new Error('Could not process your uploaded strategy.')
    const parsed = requireParseJSON(extractJsonBlock(res.data))
    const rawDeck = parsed?.deck || {}
    const deck = sanitizeObjectNoDashes<StrategySlideDeck>({
      brandTagline: rawDeck.brandTagline || `${params.brandInfo.name} Founder Strategy`,
      northStar: rawDeck.northStar || params.rawStrategyText.slice(0, 180),
      missionVision: rawDeck.missionVision || '',
      coreProducts: Array.isArray(rawDeck.coreProducts) && rawDeck.coreProducts.length ? rawDeck.coreProducts : params.brandInfo.coreProducts || [params.brandInfo.name],
      coreIcps: Array.isArray(rawDeck.coreIcps) && rawDeck.coreIcps.length ? rawDeck.coreIcps : [{ name: 'Core Audience', pain: 'Defined in uploaded strategy', trigger: 'Direct value' }],
      testIcp: rawDeck.testIcp || { name: 'Adjacent Segment', hypothesis: 'Test 2 posts in Week 2' },
      narrativeAngle: rawDeck.narrativeAngle || params.rawStrategyText.slice(0, 260),
      competitorsDo: Array.isArray(rawDeck.competitorsDo) ? rawDeck.competitorsDo : ['Generic claims'],
      weDo: Array.isArray(rawDeck.weDo) ? rawDeck.weDo : ['Founder-defined edge'],
      toneTraits: Array.isArray(rawDeck.toneTraits) ? rawDeck.toneTraits : ['Direct', 'Authentic'],
      sampleGoodLine: rawDeck.sampleGoodLine || `Built around ${params.brandInfo.name}'s verified positioning.`,
      sampleBadLine: rawDeck.sampleBadLine || 'Elevate your workflow with our seamless platform.',
      bannedWords: Array.isArray(rawDeck.bannedWords) ? rawDeck.bannedWords : ['elevate', 'seamless', 'game-changer'],
      platforms: Array.isArray(rawDeck.platforms) && rawDeck.platforms.length ? rawDeck.platforms : [{ name: 'LinkedIn', role: 'Primary demand', cadence: '3x / week', formats: ['Carousel', 'Text'] }],
      pillars: reconcilePillarWeights(
        Array.isArray(rawDeck.pillars) && rawDeck.pillars.length
          ? rawDeck.pillars
          : [{ title: 'Core Pillar', ratio: '100%', summary: 'Founder strategy', buckets: [{ name: 'Primary Series', cadence: '4x / month', formats: ['Carousel'], angle: 'Core value' }] }]
      ),
    })

    const strategy: Strategy = sanitizeObjectNoDashes({
      oneLineStrategy: deck.northStar,
      targetAudience: deck.coreIcps.map((i) => `${i.name}: ${i.pain}`).join(' | '),
      persona: deck.toneTraits.join(', '),
      coreNarratives: deck.narrativeAngle,
      pillars: deck.pillars.map((p) => ({ title: p.title, val: p.ratio })),
      lastRefreshed: new Date().toISOString(),
    })

    const blancNote = stripLongDashes(
      typeof parsed?.blancNote === 'string' && parsed.blancNote
        ? parsed.blancNote
        : params.mode === 'exact'
          ? 'Saved your exact strategy into what BLANC knows about you.'
          : 'I read your strategy and kept what is sharp intact. Tell me which angle you want to refine together.'
    )

    return { success: true, data: { deck, strategy, blancNote } }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/**
 * Real Multi-Step Tool-Calling BLANC Creative Director Agent Server Action.
 */
export async function runBlancAgentAction(...args: Parameters<typeof runBlancAgentActionImpl>) {
  return withOwnerAi(args[0].brandId, () => runBlancAgentActionImpl(...args))
}

async function runBlancAgentActionImpl(params: {
  brandId: string
  postId?: string
  brandAlerts?: string[]
  userMessage: string
  brandInfo: BrandInfo
  strategy?: Strategy | null
  deck?: StrategySlideDeck | null
  calendarPosts: CalendarPost[]
  claimBank?: VerifiedClaimItem[]
  inhibitedClaims?: string[]
  localFallbackRules?: string[]
  rejectedRules?: string[]
  recentHistory: Array<{ role: 'user' | 'niks' | 'system'; content: string }>
}): Promise<{
  success: boolean
  data?: {
    reply: string
    threadPostId?: string
    deskLabel: string
    modelUsed: string
    toolTrace: AgentToolStep[]
    updatedDeck?: StrategySlideDeck | null
    updatedCalendar?: CalendarPost[] | null
    draftedPost?: {
      asset: Stage2ProducedAsset
      postId: string
      hook: string
      caption: string
      hashtags: string
      visualDirective: string
      qcReport: QCReport
    } | null
    generatedPresentation?: import('@/lib/presentation-agent').CustomPresentationDeck | null
    growthIntelDigest?: GrowthIntelDigest | null
    proposedRules: AgentProposedRule[]
    maintenanceItems: BrainMaintenanceItem[]
  }
  error?: string
}> {
  await guardAI()
  try {
    const beliefRes = await listBeliefs(params.brandId, { status: 'active' }).catch(() => ({ ok: false as const, error: '' }))
    const dbRules: BrainRuleEntry[] = beliefRes.ok
      ? beliefRes.data.map((b) => ({
          id: b.id,
          kind: b.kind,
          polarity: b.polarity,
          statement: b.statement,
          createdAt: b.createdAt,
          status: b.status,
        }))
      : []

    const localRules: BrainRuleEntry[] = (params.localFallbackRules || []).map((stmt, idx) => ({
      id: `local_${idx}`,
      kind: 'rule',
      polarity: /\b(?:never|avoid|ban|forbid|don't|no exclamation)\b/i.test(stmt) ? 'avoid' : 'do',
      statement: stmt,
      status: 'active',
    }))

    // Always merge DB rules + non-duplicate local rules so newly added rules never wipe seeded rules
    const seenStmts = new Set(dbRules.map((r) => r.statement.trim().toLowerCase()))
    const mergedBrainRules: BrainRuleEntry[] = [
      ...dbRules,
      ...localRules.filter((r) => !seenStmts.has(r.statement.trim().toLowerCase())),
    ]

    const result = await runBlancAgent({
      brandId: params.brandId,
      postId: params.postId,
      brandAlerts: params.brandAlerts,
      userMessage: params.userMessage,
      brandInfo: params.brandInfo,
      strategy: params.strategy,
      deck: params.deck,
      calendarPosts: params.calendarPosts,
      claimBank: params.claimBank || [],
      inhibitedClaims: params.inhibitedClaims || [],
      activeBrainRules: mergedBrainRules,
      rejectedRules: params.rejectedRules || [],
      recentHistory: params.recentHistory,
    })

    for (const rule of result.proposedRules) {
      await createBelief(params.brandId, {
        kind: rule.kind,
        polarity: rule.polarity,
        statement: rule.statement,
        status: 'proposed',
        origin: 'blanc',
        confidence: 0.84,
        evidence: [{ sourceType: 'conversation', note: `Proposed by BLANC Agent (${rule.scope})` }],
      }).catch(() => {})
    }

    return { success: true, data: result }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/**
 * 5-Post Net-Diff Batch Curator Action (Zero per-save noise, suppresses last 10 rejected rules).
 */
export async function curateNetDiffBatchAction(...args: Parameters<typeof curateNetDiffBatchActionImpl>) {
  return withOwnerAi(args[0].brandId, () => curateNetDiffBatchActionImpl(...args))
}

async function curateNetDiffBatchActionImpl(params: {
  brandId: string
  brandName: string
  diffs: NetDiffRecord[]
  rejectedRules: string[]
}): Promise<{
  success: boolean
  data?: { proposedRule: LearnedInsightProposal | null }
  error?: string
}> {
  await guardAI()
  try {
    if (!params.diffs || params.diffs.length === 0) {
      return { success: true, data: { proposedRule: null } }
    }

    const prompt = `You are the Brand Brain Curator Agent for "${params.brandName}".
${ANTI_SLOP_CONSTITUTION}

Review these ${params.diffs.length} net before->after human edits across distinct posts:
${params.diffs
  .slice(0, 8)
  .map((d, i) => `Edit ${i + 1} (${d.platform} ${d.field}):\nBEFORE: ${d.originalText.slice(0, 260)}\nAFTER: ${d.finalText.slice(0, 260)}`)
  .join('\n\n')}

PREVIOUSLY REJECTED RULES (DO NOT propose anything identical or paraphrased from this list):
${params.rejectedRules.slice(-10).join('\n') || '(none)'}

TASK:
Find AT MOST ONE genuine, repeatable brand taste rule clearly proven across multiple edits above.
- Ignore typo fixes, one-off dates/promos, and random unrelated edits.
- If there is no clear recurring pattern, return {"proposedRule": null}.

Return ONLY raw JSON:
{
  "proposedRule": { "kind": "rule" | "user_preference" | "audience_trait", "polarity": "do" | "avoid", "statement": "1 crisp reusable rule" } | null
}`

    const res = await withRetry(() => askFastStructuredAgent(prompt))
    if (!res.success || !res.data) return { success: true, data: { proposedRule: null } }
    const parsed = requireParseJSON(extractJsonBlock(res.data))
    const raw = parsed?.proposedRule
    if (!raw || typeof raw.statement !== 'string' || raw.statement.trim().length < 8) {
      return { success: true, data: { proposedRule: null } }
    }

    const proposedRule: LearnedInsightProposal = {
      kind: (['rule', 'user_preference', 'audience_trait', 'lesson', 'fact'].includes(raw.kind)
        ? raw.kind
        : 'rule') as LearnedInsightProposal['kind'],
      polarity: raw.polarity === 'avoid' ? 'avoid' : 'do',
      statement: stripLongDashes(raw.statement.trim()),
    }

    await createBelief(params.brandId, {
      kind: proposedRule.kind,
      polarity: proposedRule.polarity,
      statement: proposedRule.statement,
      status: 'proposed',
      origin: 'edit_pattern',
      confidence: 0.8,
      evidence: [{ sourceType: 'edit', note: `Distilled from ${params.diffs.length}-post net diff batch` }],
    }).catch(() => {})

    return { success: true, data: { proposedRule } }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/**
 * SPECIALIST #1 ACTION: Run Growth & Social Intelligence Agent (Open-Source Scaleway).
 * Combines live web/competitor/Reel search + previous-month retrospective + immediate alerts.
 */
export async function runGrowthIntelligenceAction(...args: Parameters<typeof runGrowthIntelligenceActionImpl>) {
  return withOwnerAi(args[0].brandId, () => runGrowthIntelligenceActionImpl(...args))
}

async function runGrowthIntelligenceActionImpl(params: {
  brandId: string
  brandInfo: BrandInfo
  strategy?: Strategy | null
  deck?: StrategySlideDeck | null
  pastPosts: CalendarPost[]
  savedReelReferences?: Array<{ url: string; note: string }>
  localFallbackRules?: string[]
  focusPrompt?: string
}): Promise<{ success: boolean; data?: GrowthIntelDigest; error?: string }> {
  await guardAI()
  try {
    const beliefRes = await listBeliefs(params.brandId, { status: 'active' }).catch(() => ({ ok: false as const, error: '' }))
    const activeRules = beliefRes.ok
      ? beliefRes.data.map((b) => ({ kind: b.kind, polarity: b.polarity, statement: b.statement }))
      : (params.localFallbackRules || []).map((s) => ({ statement: s }))

    const res = await runGrowthIntelligenceSpecialist({
      brandInfo: params.brandInfo,
      strategy: params.strategy,
      deck: params.deck,
      activeRules,
      pastPosts: params.pastPosts,
      savedReelReferences: params.savedReelReferences,
      focusPrompt: params.focusPrompt,
    })
    if (!res.ok) return { success: false, error: sanitizeError(res.error) }
    return { success: true, data: res.data }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/**
 * STAGE 2 PRODUCTION ACTION (Specialists #3 & #4 + Deterministic QC Gate).
 * Generates clean Static inner copy, Carousel Slides 1-5, or 1-Page Reel Shoot Sheet
 * plus ONE clean Outer Caption in a single fast open-source call.
 */
export async function produceStage2PostAction(...args: Parameters<typeof produceStage2PostActionImpl>) {
  return withOwnerAi(args[0].brandId, () => produceStage2PostActionImpl(...args))
}

async function produceStage2PostActionImpl(params: {
  brandId: string
  brandInfo: BrandInfo
  strategy?: Strategy | null
  deck?: StrategySlideDeck | null
  visualKit?: import('@/stores/brand').BrandVisualKit | null
  post: CalendarPost
  claimBank?: VerifiedClaimItem[]
  inhibitedClaims?: string[]
  savedReelReferences?: Array<{ url: string; note: string }>
  growthDigest?: GrowthIntelDigest | null
  localFallbackRules?: string[]
  revisionInstruction?: string
  interactive?: boolean
}): Promise<{ success: boolean; questions?: string[]; missingFacts?: string[]; data?: Stage2ProducedAsset; error?: string }> {
  await guardAI()
  try {
    const beliefRes = await listBeliefs(params.brandId, { status: 'active' }).catch(() => ({ ok: false as const, error: '' }))
    const dbRules = beliefRes.ok
      ? beliefRes.data.map((b) => ({ kind: b.kind, polarity: b.polarity, statement: b.statement }))
      : []
    const fallbackRules = (params.localFallbackRules || []).map((s) => ({
      kind: 'rule',
      polarity: /\b(?:never|avoid|ban|forbid|don't|no exclamation)\b/i.test(s) ? 'avoid' : 'do',
      statement: s,
    }))
    // Merge DB + non-duplicate local rules so taught rules are NEVER dropped!
    const seen = new Set(dbRules.map((r) => r.statement.trim().toLowerCase()))
    const activeRules = [
      ...dbRules,
      ...fallbackRules.filter((r) => !seen.has(r.statement.trim().toLowerCase())),
    ]

    const res = await produceStage2PostSpecialist({
      interactive: params.interactive,
      brandInfo: params.brandInfo,
      strategy: params.strategy,
      deck: params.deck,
      visualKit: params.visualKit,
      activeRules,
      claimBank: params.claimBank,
      inhibitedClaims: params.inhibitedClaims,
      post: params.post,
      savedReelReferences: params.savedReelReferences,
      growthDigest: params.growthDigest,
      revisionInstruction: params.revisionInstruction,
    })
    if (!res.ok && res.questions) return { success: true, questions: res.questions, missingFacts: res.missingFacts }
    if (!res.ok) return { success: false, error: sanitizeError(res.error) }
    return { success: true, data: res.data }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/**
 * STANDALONE VERIFICATION ACTION (`verifyPostAction`)
 * Runs the shared two-layer deterministic + adversarial verification audit on the
 * EXACT current post text (inner copy, all slides, reel lines, all platform captions,
 * and hashtags). NEVER calls the copywriter and NEVER mutates a single byte of copy.
 */
export async function verifyPostAction(...args: Parameters<typeof verifyPostActionImpl>) {
  return withOwnerAi(args[0].brandId, () => verifyPostActionImpl(...args))
}

async function verifyPostActionImpl(params: {
  brandId: string
  brandInfo: BrandInfo
  visualKit?: import('@/stores/brand').BrandVisualKit | null
  post: CalendarPost
  hashtags?: string
  claimBank?: VerifiedClaimItem[]
  inhibitedClaims?: string[]
  localFallbackRules?: string[]
}): Promise<{
  success: boolean
  data?: {
    verificationReport: import('@/stores/brand').VerificationReport
    qcReport: QCReport
    checkedTextHash: string
    post: CalendarPost
  }
  error?: string
}> {
  await guardAI()
  try {
    const beliefRes = await listBeliefs(params.brandId, { status: 'active' }).catch(() => ({
      ok: false as const,
      error: '',
    }))
    const dbRules = beliefRes.ok
      ? beliefRes.data.map((b) => ({ kind: b.kind, polarity: b.polarity, statement: b.statement }))
      : []
    const fallbackRules = (params.localFallbackRules || []).map((s) => ({
      kind: 'rule',
      polarity: /\b(?:never|avoid|ban|forbid|don't|no exclamation)\b/i.test(s) ? 'avoid' : 'do',
      statement: s,
    }))
    const seen = new Set(dbRules.map((r) => r.statement.trim().toLowerCase()))
    const activeRules = [
      ...dbRules,
      ...fallbackRules.filter((r) => !seen.has(r.statement.trim().toLowerCase())),
    ]

    const audit = await runPostVerificationAudit({
      ownerFacts: params.post.ownerFacts?.map(f => f.text),
      extraSavedFacts: [...(params.post.momentContext ? [params.post.momentContext.name, params.post.momentContext.date] : []), ...(params.post.serviceFacts || [])],
      operationalAlerts: params.post.operationalAlerts,
      brandInfo: params.brandInfo,
      visualKit: params.visualKit,
      activeRules,
      claimBank: params.claimBank || [],
      inhibitedClaims: [...(params.inhibitedClaims || []), ...(params.post.momentContext?.restrictedNames || [])],
      content: {
        platform: params.post.platform,
        topic: params.post.topic, offerSelection: params.post.offerSelection, uploadedPhotoUrl: params.post.uploadedPhotoUrl,
        format: params.post.format,
        assetBrief: params.post.assetBrief,
        innerCopyHeadline: params.post.innerCopyHeadline,
        innerCopySubcopy: params.post.innerCopySubcopy,
        carouselSlides: params.post.carouselSlides,
        reelShootSheet: params.post.reelShootSheet,
        reel: params.post.reel,
        outerCaption: params.post.outerCaption || '',
        platformCaptions: params.post.platformCaptions,
        hashtags: params.hashtags,
        codeArtboardHtml: params.post.codeArtboardHtml,
        generatedImageUrl: params.post.generatedImageUrl,
      },
    })

    return {
      success: true,
      data: {
        verificationReport: audit.verificationReport,
        qcReport: audit.qcReport,
        checkedTextHash: audit.checkedTextHash,
        post: params.post,
      },
    }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/**
 * SEMANTIC CONFLICT CHECK ACTION (Memory & Taste Curator Agent)
 * Runs deterministic + NLI-style semantic contradiction detection BEFORE saving a new rule.
 */
export async function checkRuleConflictAction(params: {
  brandName: string
  newStatement: string
  newPolarity: 'do' | 'avoid' | 'neutral'
  existingRules: Array<{ id: string; polarity: string; statement: string }>
}): Promise<{ success: boolean; data?: SemanticConflictResult; error?: string }> {
  await guardAI()
  try {
    const fastConflict = findConflictingRule(
      params.newStatement,
      params.existingRules.map((r) => ({
        id: r.id,
        kind: 'rule',
        polarity: (r.polarity === 'avoid' ? 'avoid' : r.polarity === 'neutral' ? 'neutral' : 'do') as 'do' | 'avoid' | 'neutral',
        statement: r.statement,
        status: 'active' as const,
      }))
    )
    if (fastConflict) {
      return {
        success: true,
        data: {
          hasConflict: true,
          conflictingRuleId: fastConflict.id,
          conflictingStatement: fastConflict.statement,
          explanation: `Directly conflicts with existing active rule: "${fastConflict.statement}"`,
          suggestedResolution: 'replace',
        },
      }
    }
    const sem = await runSemanticConflictCheckAgent(params)
    return { success: true, data: sem }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/**
 * GLOBAL STRATEGY CORRECTION PROPAGATION ACTION
 * Applies a founder's global correction across ALL 6 slides of the Strategy Deck
 * and reconciles Pillar allocations to exact 100%.
 */
export async function propagateGlobalStrategyCorrectionAction(params: {
  brandName: string
  correction: string
  deck: StrategySlideDeck
}): Promise<{ success: boolean; data?: { updatedDeck: StrategySlideDeck; changeList: string[] }; error?: string }> {
  await guardAI()
  try {
    const res = await propagateGlobalCorrectionAgent(params)
    const reconciled: StrategySlideDeck = {
      ...res.updatedDeck,
      pillars: reconcilePillarWeights(res.updatedDeck.pillars || []),
    }
    return { success: true, data: { updatedDeck: reconciled, changeList: res.changeList } }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/**
 * SPECIALIST #5 ACTION: Community & Engagement Specialist reply + objection miner.
 */
export async function draftCommunityReplyAction(...args: Parameters<typeof draftCommunityReplyActionImpl>) {
  return withOwnerAi(args[0].brandId, () => draftCommunityReplyActionImpl(...args))
}

async function draftCommunityReplyActionImpl(params: {
  brandId: string
  brandInfo: BrandInfo
  strategy?: Strategy | null
  deck?: StrategySlideDeck | null
  platform: string
  commentText: string
  authorHandle?: string
  postTopic?: string
  localFallbackRules?: string[]
}): Promise<{ success: boolean; data?: CommunityReplyDraft; error?: string }> {
  await guardAI()
  try {
    const beliefRes = await listBeliefs(params.brandId, { status: 'active' }).catch(() => ({ ok: false as const, error: '' }))
    const activeRules = beliefRes.ok
      ? beliefRes.data.map((b) => ({ kind: b.kind, polarity: b.polarity, statement: b.statement }))
      : (params.localFallbackRules || []).map((s) => ({ statement: s }))

    const res = await draftCommunityReplySpecialist({
      brandInfo: params.brandInfo,
      strategy: params.strategy,
      deck: params.deck,
      activeRules,
      platform: params.platform,
      commentText: params.commentText,
      authorHandle: params.authorHandle,
      postTopic: params.postTopic,
    })
    if (!res.ok) return { success: false, error: sanitizeError(res.error) }
    return { success: true, data: res.data }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/**
 * CLEAN-ROOM BRAND BRAIN IMPORT ACTION
 * Extracts atomic Yes/No memory candidates + MCQ/Short/Long clarifying questions
 * from uploaded/pasted ChatGPT, Claude, or Markdown brand context.
 */
export async function extractImportedMemoryAction(params: Parameters<typeof extractImportedMemoryActionImpl>[0]) {
  return withOwnerAi(params.brandId ?? '', () => extractImportedMemoryActionImpl(params))
}

async function extractImportedMemoryActionImpl(params: {
  brandId?: string
  brandName: string
  industry: string
  rawMarkdown: string
}): Promise<{ success: boolean; data?: ImportedMemoryExtraction; error?: string }> {
  await guardAI()
  try {
    if (!params.rawMarkdown || params.rawMarkdown.trim().length < 25) {
      return { success: false, error: 'Paste at least a few lines of brand context or upload a .md file first.' }
    }
    const res = await extractImportedBrandMemory(params)
    if (!res.ok) return { success: false, error: sanitizeError(res.error) }
    return { success: true, data: res.data }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/**
 * PHASE 2 TIER 1: BESPOKE CODE-RENDERED VISUAL ARTBOARD ACTION
 * Generates or surgically edits pixel-exact HTML + inline CSS + inline SVG artboards
 * (1080x1350, 1080x1080, 1200x675, 1080x1920) on Scaleway open-source LLM ($0 fal.ai spend).
 */
export async function generateBespokeCodeVisualAction(params: Parameters<typeof generateBespokeCodeVisualActionImpl>[0]) {
  return withOwnerAi(params.brandId ?? '', () => generateBespokeCodeVisualActionImpl(params))
}

async function generateBespokeCodeVisualActionImpl(params: {
  brandId?: string
  brandName: string
  industry: string
  platform: string
  format: string
  pillar: string
  topic: string
  headline: string
  subcopy: string
  caption?: string
  aspect?: ArtboardAspect
  visualKit?: import('@/stores/brand').BrandVisualKit | null
  claimBank?: VerifiedClaimItem[]
  existingHtml?: string
  editInstruction?: string
}): Promise<{ success: boolean; data?: BespokeCodeVisualResult; error?: string }> {
  await guardAI()
  try {
    const res = await generateBespokeCodeArtboard(params)
    if (!res.ok) return { success: false, error: sanitizeError(res.error) }
    return { success: true, data: res.data }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

export async function generateFalVisualAction(params: Parameters<typeof generateFalVisualActionImpl>[0]) {
  return withOwnerAi(params.brandId ?? '', () => generateFalVisualActionImpl(params))
}

async function generateFalVisualActionImpl(params: {
  brandId?: string
  brandName: string
  industry: string
  subjectPrompt: string
  requestedEngine?: FalEngineId
  aspect?: ArtboardAspect
  visualKit?: import('@/stores/brand').BrandVisualKit | null
  referenceImageUrls?: string[]
  /** Style references: read for patterns, never sent to the image model. */
  styleReferenceUrls?: string[]
  /** The post, so the art director can plan one scene before the picture is made. */
  imageProfile?: ImageProfile
  post?: ScenePost
  hasProductPhotos?: boolean
  preferTextFree?: boolean
}): Promise<{ success: boolean; data?: FalVisualGenerationResult; error?: string; needsApiKey?: boolean }> {
  await guardAI()
  try {
    const { styleReferenceUrls, post, ...rest } = params
    const learned = styleReferenceUrls?.length ? await readStylePatterns(styleReferenceUrls) : ''
    const stylePatterns = learned || rest.imageProfile?.feel || ''
    const kitPalette = rest.visualKit?.colours?.length
      ? rest.visualKit.colours.map(c => c.hex).filter(Boolean)
      : rest.visualKit?.palette
    const scene = post ? await directScene({ brandName: rest.brandName, industry: rest.industry, post, aspect: rest.aspect,
      stylePatterns, imageProfile: rest.imageProfile, visualKit: rest.visualKit, palette: kitPalette, productPhoto: Boolean(rest.referenceImageUrls?.length) }) : null
    const combinedHints = [learned, profileStyleHints(rest.imageProfile)].filter(Boolean).join('; ')
    const res = await generateFalVisual({ ...rest, stylePatterns: combinedHints, scene })
    if (!res.ok) {
      return {
        success: false,
        error: res.error,
        needsApiKey: res.needsApiKey,
      }
    }
    return { success: true, data: res.data }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

export async function startFalVisualAction(params: Parameters<typeof generateFalVisualActionImpl>[0]) {
  return withOwnerAi(params.brandId ?? '', async (): Promise<
    | { success: true; status: 'done'; data: FalVisualGenerationResult }
    | { success: true; status: 'queued'; jobToken: string }
    | { success: false; error: string; needsApiKey?: boolean }
  > => {
    await guardAI()
    try {
      const { styleReferenceUrls, post, ...rest } = params
      const learned = styleReferenceUrls?.length ? await readStylePatterns(styleReferenceUrls) : ''
      const stylePatterns = learned || rest.imageProfile?.feel || ''
      const kitPalette = rest.visualKit?.colours?.length
        ? rest.visualKit.colours.map(c => c.hex).filter(Boolean)
        : rest.visualKit?.palette
      const scene = post ? await directScene({ brandName: rest.brandName, industry: rest.industry, post, aspect: rest.aspect,
        stylePatterns, imageProfile: rest.imageProfile, visualKit: rest.visualKit, palette: kitPalette, productPhoto: Boolean(rest.referenceImageUrls?.length) }) : null
      const combinedHints = [learned, profileStyleHints(rest.imageProfile)].filter(Boolean).join('; ')
      const started = await startFalVisualJob({ ...rest, stylePatterns: combinedHints, scene })
      if (!started.ok) return { success: false, error: started.error, needsApiKey: started.needsApiKey }
      if (started.status === 'done') return { success: true, status: 'done', data: started.data }
      return { success: true, status: 'queued', jobToken: signFalVisualJob(started.job, params.brandId ?? '') }
    } catch (err) {
      return { success: false, error: sanitizeError(err) }
    }
  })
}

export async function pollFalVisualAction(params: { brandId: string; jobToken: string }): Promise<
  | { success: true; status: 'pending' }
  | { success: true; status: 'done'; data: FalVisualGenerationResult }
  | { success: false; error: string }
> {
  await guardAI()
  try {
    const job = verifyFalVisualJob(params.jobToken, params.brandId)
    if (!job) return { success: false, error: 'The picture session expired. Please retry.' }
    const polled = await pollFalVisualJob(job)
    if (!polled.ok) return { success: false, error: polled.error }
    if (polled.status === 'done') return { success: true, status: 'done', data: polled.data }
    return { success: true, status: 'pending' }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/** Three other versions of a caption, same facts, different angle. One click in the post screen swaps them in. */
export async function generateCaptionOptionsAction(params: Parameters<typeof generateCaptionOptionsActionImpl>[0]) {
  return withOwnerAi(params.brandId, () => generateCaptionOptionsActionImpl(params))
}

async function generateCaptionOptionsActionImpl(params: {
  brandId: string
  brandName: string
  industry: string
  tone?: string[]
  platform: string
  format: string
  topic: string
  caption: string
}): Promise<{ success: boolean; options?: string[]; error?: string }> {
  await guardAI()
  try {
    const beliefs = await listBeliefs(params.brandId, { status: 'active' }).catch(() => ({ ok: false as const, error: '' }))
    const rules = beliefs.ok ? beliefs.data.map(belief => belief.statement) : []
    const { brandId: _brandId, ...input } = params
    void _brandId
    const options = await writeCaptionOptions({ ...input, rules })
    return { success: true, options }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

export async function buildImageProfileAction(brandId: string, info: Partial<BrandInfo>, kit: import('@/stores/brand').BrandVisualKit) {
  return withOwnerAi(brandId, async () => {
    await guardAI()
    const refs = kit.styleScreenshots.flatMap(shot => shot.dataUrl ? [shot.dataUrl] : [])
    return { success: true as const, profile: imageProfile(info, kit, await readStylePatterns(refs)) }
  })
}

/** Plans how each slide of a post is designed (lib/layout-director). Never writes new words. */
export async function planPostLayoutAction(params: { brandId: string; industry: string; post: CalendarPost; hasProductPhoto?: boolean }) {
  return withOwnerAi(params.brandId, async () => {
    await guardAI()
    const { post } = params
    const { directLayouts } = await import('@/lib/layout-director')
    const { designSlides } = await import('@/lib/post-design')
    const { isScreenProductBrand } = await import('@/lib/fal-visual-router')
    const result = await directLayouts(
      { platform: post.platform, format: post.format, topic: post.topic, caption: post.outerCaption, cta: post.cta, slides: designSlides(post) },
      { hasProductPhoto: params.hasProductPhoto, screenBrand: isScreenProductBrand(params.industry) },
    )
    return { success: true as const, ...result }
  })
}
