'use server'

/**
 * Unified NIKS Agency Suite Server Actions
 *
 * Single-point-of-contact Creative Director (NIKS) + Integrated Blanc Mode +
 * Sector-Tuned Specialists + Automated QC Gate + Closed-Loop Reasons Graph.
 */

import { z } from 'zod'
import { guardAI } from '@/lib/auth/session'
import { askExpertAgentPremium } from '@/lib/openai-agent'
import { withRetry, requireParseJSON } from '@/lib/ai-resilience'
import { listBeliefs, createBelief } from '@/actions/beliefs'
import { compileActiveBeliefsPrompt, buildResearchSeedBeliefs } from '@/lib/belief-compiler'
import { detectSectorCartridge, buildSectorContextPrompt } from '@/lib/sector-cartridges'
import { runFullQCGate, shouldAutoRetryQC, type QCReport } from '@/lib/qc-gate'
import { analyzeInlineEdit, type AgencyTask, type SpecialistRole } from '@/lib/task-lifecycle'
import { getVisualArtDirectionPlaybook, getIndiaCulturalPlaybook } from '@/lib/knowledge-loader'
import { buildBrandOSContext } from '@/lib/brand-os-context'
import type { BrandInfo, Strategy } from '@/stores/brand'
import type { BrandResearch } from '@/actions/research'

function sanitizeError(err: unknown): string {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  if (/credit|billing|insufficient/i.test(msg)) return 'AI service temporarily unavailable.'
  if (/rate.?limit|overloaded|too many/i.test(msg)) return 'AI engine is busy. Please try again in a moment.'
  if (/api.?key|auth|permission/i.test(msg)) return 'AI service configuration error.'
  if (/timeout|ETIMEDOUT/i.test(msg)) return 'Request timed out. Please try again.'
  if (!msg || msg.length > 200 || msg.startsWith('{')) return 'Something went wrong. Please try again.'
  return msg
}

const NiksChatInputSchema = z.object({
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

const NiksResponseSchema = z.object({
  reply: z.string().min(1),
  deskLabel: z.string().default('NIKS · Creative Director'),
  delegatedTo: z.enum(['niks', 'planner', 'copywriter', 'art_director', 'qc_gate']).default('niks'),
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

/**
 * Commit human-verified (and optionally edited) Research Dossier facts into
 * the Reasons Graph so Loop 1 is closed from Day 1.
 */
export async function commitVerifiedResearch(
  brandId: string,
  research: BrandResearch
): Promise<{ success: boolean; createdCount: number; error?: string }> {
  await guardAI()
  try {
    const seeds = buildResearchSeedBeliefs(research)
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

/**
 * Single-point-of-contact NIKS Creative Director action.
 * Handles normal delegation (research edit, strategy debate, copy/visual feedback)
 * AND Blanc Mode (deep Brand Brain diagnosis & surgery) in one unified thread.
 */
export async function chatWithNiks(
  rawInput: z.input<typeof NiksChatInputSchema>,
  brandInfo: BrandInfo,
  strategy?: Strategy | null
): Promise<NiksActionResult> {
  await guardAI()

  const parsedInput = NiksChatInputSchema.safeParse(rawInput)
  if (!parsedInput.success) {
    return { success: false, error: 'Invalid chat input.' }
  }
  const input = parsedInput.data

  try {
    // 1. Pull active Reasons Graph beliefs (Loop 1 Ground Truth)
    const beliefRes = await listBeliefs(input.brandId, { status: 'active' }).catch(() => ({ ok: false as const, error: '' }))
    const activeBeliefs = beliefRes.ok ? beliefRes.data : []
    const brainPrompt = compileActiveBeliefsPrompt(activeBeliefs)

    // 2. Load Sector Cartridge + Visual/Cultural Playbooks
    const cartridge = detectSectorCartridge(brandInfo.industry, strategy?.oneLineStrategy || brandInfo.usp)
    const sectorPrompt = buildSectorContextPrompt(cartridge)
    const compiledOS = buildBrandOSContext(strategy?.compiledBrandOS)
    const visualPlaybook = input.activeTaskStage === 'visual' || input.activeTaskStage === 'copy'
      ? getVisualArtDirectionPlaybook().slice(0, 2200)
      : ''
    const indiaPlaybook = getIndiaCulturalPlaybook().slice(0, 1800)

    const historyBlock = input.recentHistory
      .slice(-8)
      .map((m) => `${m.role === 'user' ? 'FOUNDER' : m.role === 'niks' ? 'NIKS' : 'SYSTEM'}: ${m.content}`)
      .join('\n')

    const modeInstruction =
      input.mode === 'blanc'
        ? `MODE: BLANC MODE (DIAGNOSTIC & BRAIN SURGERY).
Production is paused. You are diagnosing why recent outputs or positioning feel off.
Ask sharp, direct questions, identify the broken root belief in the Brand Brain, and propose a crisp, permanent "proposedBelief" to fix the machine.`
        : `MODE: NORMAL AGENCY LEAD.
You are the founder's single point of contact. You coordinate Planner, Copywriter, Art Director, and QC behind the scenes.
- If the founder's current content/deck/research is already sharp, SAY SO explicitly and keep it untouched — never force edits just to look busy.
- If the founder asks to edit the active task (research, strategy slide, calendar, hook, caption, or visual brief), apply the exact change inside "updatedPayload" while keeping all unchanged fields intact.
- Zero AI slop, zero corporate fluff, zero "Great question!" or "I'd be happy to help!". Sound like a real 25-year Creative Director speaking peer-to-peer.`

    const prompt = `You are NIKS (${cartridge.specialistTitles.niks}), a 25-year veteran Creative Director who has built iconic consumer and B2B brands from zero.

${modeInstruction}

BRAND SNAPSHOT:
- Name: ${brandInfo.name}
- Industry: ${brandInfo.industry}
- Products/Services: ${(brandInfo.coreProducts || []).join(', ') || 'See research/strategy'}
- Tone: ${(brandInfo.tone || []).join(', ') || 'Calibrating'}
- One-line Strategy: ${strategy?.oneLineStrategy || 'In progress'}

${brainPrompt}

${sectorPrompt}

${compiledOS}

${indiaPlaybook ? `=== CULTURAL NUANCE ===\n${indiaPlaybook}` : ''}
${visualPlaybook ? `=== ART DIRECTION STANDARDS ===\n${visualPlaybook}` : ''}

ACTIVE REVIEW ITEM ON SCREEN:
- Stage: ${input.activeTaskStage || 'general'}
- Title: ${input.activeTaskTitle || 'None selected'}
- Current Payload JSON:
${input.activeTaskPayload ? JSON.stringify(input.activeTaskPayload, null, 2).slice(0, 6000) : 'null'}

RECENT CONVERSATION:
${historyBlock || '(New conversation)'}

FOUNDER JUST SAID:
"${input.userMessage}"

Return STRICTLY raw JSON (no markdown fences):
{
  "reply": "2-4 crisp, human sentences directly answering the founder. If you rewrote a hook/line, show the sharper line.",
  "deskLabel": "e.g. 'NIKS · Creative Director' or 'Copywriter · via NIKS' or 'Blanc Mode · Brain Diagnosis'",
  "delegatedTo": "niks" | "planner" | "copywriter" | "art_director" | "qc_gate",
  "updatedPayload": { ...full updated payload object if active task should update, otherwise null },
  "changeSummary": "1-line summary of what changed, or null",
  "proposedBelief": { "kind": "rule"|"fact"|"audience_trait"|"lesson"|"constitution"|"user_preference"|"plan_rationale", "polarity": "do"|"avoid"|"neutral", "statement": "Specific permanent rule/fact" } or null
}`

    const callModel = async (p: string) => {
      const res = await withRetry(() => askExpertAgentPremium(p, ''))
      if (!res.success || !res.data) throw new Error('NIKS is temporarily unavailable.')
      const cleaned = res.data.replace(/```json|```/g, '').trim()
      const rawJson = requireParseJSON(cleaned)
      const validated = NiksResponseSchema.safeParse(rawJson)
      if (!validated.success) {
        return {
          reply: typeof rawJson?.reply === 'string' ? rawJson.reply : cleaned.slice(0, 1200),
          deskLabel: input.mode === 'blanc' ? 'Blanc Mode · NIKS' : cartridge.specialistTitles.niks,
          delegatedTo: 'niks' as SpecialistRole,
          updatedPayload: null,
          changeSummary: null,
          proposedBelief: null,
        }
      }
      return validated.data
    }

    let output = await callModel(prompt)
    let qcReport: QCReport | null = null

    // 3. Automated Pre-Delivery QC Gate (with strict max-1-retry cap!)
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
        const retryPrompt = `${prompt}

QC GATE BLOCKED YOUR PREVIOUS DRAFT. Fix these exact issues right now (Retry 1 of 1):
${qcReport.issues.map((i) => `- [${i.severity}] ${i.message} → ${i.suggestedFix || ''}`).join('\n')}`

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

    // 4. Persist proposed belief directly as a 'proposed' node in Reasons Graph if present
    if (output.proposedBelief) {
      await createBelief(input.brandId, {
        kind: output.proposedBelief.kind,
        polarity: output.proposedBelief.polarity,
        statement: output.proposedBelief.statement,
        status: 'proposed',
        origin: input.mode === 'blanc' ? 'blanc' : 'ai',
        confidence: input.mode === 'blanc' ? 0.85 : 0.72,
        evidence: [{ sourceType: 'conversation', note: `Proposed during ${input.mode} NIKS session` }],
      }).catch(() => {})
    }

    return {
      success: true,
      data: {
        reply: output.reply,
        deskLabel: output.deskLabel,
        delegatedTo: output.delegatedTo,
        updatedPayload: output.updatedPayload ?? null,
        changeSummary: output.changeSummary ?? null,
        qcReport,
        proposedBelief: output.proposedBelief ?? null,
      },
    }
  } catch (err) {
    return { success: false, error: sanitizeError(err) }
  }
}

/**
 * Record a direct inline edit from a Review Panel card and close Loop 2
 * by proposing a belief when a substantial edit pattern is detected.
 */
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
  const signal = analyzeInlineEdit(params.field, params.before, params.after)

  if (signal.isSubstantialEdit && signal.candidateRuleHint) {
    await createBelief(params.brandId, {
      kind: 'lesson',
      polarity: 'do',
      statement: signal.candidateRuleHint,
      status: 'proposed',
      origin: 'edit_pattern',
      confidence: 0.65,
      evidence: [{ sourceType: 'edit', sourceRef: params.taskId, note: signal.summary }],
    }).catch(() => {})
  }

  return {
    success: true,
    retentionScore: signal.retentionScore,
    isSubstantialEdit: signal.isSubstantialEdit,
    candidateRuleHint: signal.candidateRuleHint,
  }
}

/**
 * Run fast deterministic + optional Vision QC on any task on demand.
 */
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
