/**
 * Living Brand Brain Compiler (Closes Loop 1)
 *
 * Single adapter that converts active Reasons Graph beliefs into a compact,
 * priority-ordered Ground Truth prompt block injected into EVERY specialist
 * (BLANC, Planner, Copywriter, Art Director, QC Gate).
 *
 * Also converts a human-verified Research Dossier into idempotent seed beliefs
 * so verified research flows directly into the Reasons Graph.
 */

import type { Belief, BeliefInput, BeliefKind } from '@/actions/beliefs'
import type { BrandResearch } from '@/actions/research'

const KIND_ORDER: Record<BeliefKind, number> = {
  constitution: 0,
  rule: 1,
  fact: 2,
  audience_trait: 3,
  plan_rationale: 4,
  lesson: 5,
  user_preference: 6,
}

const KIND_LABELS: Record<BeliefKind, string> = {
  constitution: 'BRAND CONSTITUTION (NON-NEGOTIABLE)',
  rule: 'ENFORCED RULES & BANS',
  fact: 'VERIFIED BRAND & PRODUCT FACTS',
  audience_trait: 'TARGET AUDIENCE & PSYCHOGRAPHICS',
  plan_rationale: 'STRATEGIC DIRECTION',
  lesson: 'LEARNED FROM EDITS & PERFORMANCE',
  user_preference: 'FOUNDER PREFERENCES',
}

export interface CompileBeliefsOptions {
  /** Filter by platform scope if provided (global beliefs always included) */
  platform?: string
  /** Filter by format scope if provided (global beliefs always included) */
  format?: string
  /** Minimum confidence threshold (defaults to 0.35) */
  minConfidence?: number
  /** Cap total injected beliefs to prevent context bloat (defaults to 40) */
  maxBeliefs?: number
  /** Reference timestamp for valid_to expiry checks */
  now?: Date
}

function matchesScope(belief: Belief, platform?: string, format?: string): boolean {
  const scope = belief.scope || {}
  const scopePlatform = typeof scope.platform === 'string' ? scope.platform.toLowerCase() : ''
  const scopeFormat = typeof scope.format === 'string' ? scope.format.toLowerCase() : ''

  if (scopePlatform && platform && !platform.toLowerCase().includes(scopePlatform) && !scopePlatform.includes(platform.toLowerCase())) {
    return false
  }
  if (scopeFormat && format && !format.toLowerCase().includes(scopeFormat) && !scopeFormat.includes(format.toLowerCase())) {
    return false
  }
  return true
}

/**
 * Filter, deduplicate, prioritize, and render active Reasons Graph beliefs
 * into a prompt-ready Ground Truth section.
 */
export function compileActiveBeliefsPrompt(
  beliefs: Belief[],
  options: CompileBeliefsOptions = {}
): string {
  if (!Array.isArray(beliefs) || beliefs.length === 0) return ''

  const nowMs = (options.now ?? new Date()).getTime()
  const minConf = options.minConfidence ?? 0.35
  const maxBeliefs = options.maxBeliefs ?? 40

  // 1. Keep only active, non-expired, in-scope beliefs above confidence floor
  const seen = new Set<string>()
  const eligible = beliefs
    .filter((b) => {
      if (!b || b.status !== 'active') return false
      if (b.validTo) {
        const exp = Date.parse(b.validTo)
        if (!Number.isNaN(exp) && exp <= nowMs) return false
      }
      if (typeof b.confidence === 'number' && b.confidence < minConf) return false
      if (!matchesScope(b, options.platform, options.format)) return false
      const norm = b.statement.trim().toLowerCase()
      if (!norm || seen.has(norm)) return false
      seen.add(norm)
      return true
    })
    .sort((a, b) => {
      const kDiff = (KIND_ORDER[a.kind] ?? 99) - (KIND_ORDER[b.kind] ?? 99)
      if (kDiff !== 0) return kDiff
      // Avoid rules first inside the same kind so guardrails stand out
      if (a.polarity !== b.polarity) {
        if (a.polarity === 'avoid') return -1
        if (b.polarity === 'avoid') return 1
      }
      return (b.confidence ?? 0.5) - (a.confidence ?? 0.5)
    })
    .slice(0, maxBeliefs)

  if (eligible.length === 0) return ''

  // 2. Group by kind
  const grouped = new Map<BeliefKind, Belief[]>()
  for (const b of eligible) {
    const arr = grouped.get(b.kind) ?? []
    arr.push(b)
    grouped.set(b.kind, arr)
  }

  const sections: string[] = [
    '=== LIVING BRAND BRAIN (REASONS GRAPH: SINGLE SOURCE OF TRUTH) ===',
    'Every specialist and QC check MUST obey these active verified beliefs:',
  ]

  for (const [kind, items] of grouped.entries()) {
    sections.push(`\n[${KIND_LABELS[kind]}]`)
    for (const item of items) {
      const tag = item.polarity === 'avoid' ? 'AVOID' : item.polarity === 'do' ? 'DO' : 'FACT'
      const pct = Math.round((item.confidence ?? 0.5) * 100)
      const flag = item.needsReview ? ' [NEEDS REVIEW]' : ''
      sections.push(`- (${tag} · ${pct}% · ${item.origin}${flag}) ${item.statement.trim()}`)
    }
  }

  sections.push('=== END LIVING BRAND BRAIN ===')
  return sections.join('\n')
}

function stableKey(prefix: string, text: string): string {
  let h = 2166136261
  const clean = text.trim().toLowerCase()
  for (let i = 0; i < clean.length; i++) {
    h ^= clean.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return `${prefix}:${(h >>> 0).toString(36)}`
}

/**
 * Convert a human-verified Research Dossier into idempotent seed Beliefs
 * ready for `createBelief` / Reasons Graph persistence.
 */
export function buildResearchSeedBeliefs(research: BrandResearch): BeliefInput[] {
  const out: BeliefInput[] = []
  const push = (
    kind: BeliefKind,
    statement: string | undefined,
    keyPrefix: string,
    polarity: 'do' | 'avoid' | 'neutral' = 'neutral',
    confidence = 0.9
  ) => {
    const s = statement?.trim()
    if (!s || s.length < 4) return
    out.push({
      kind,
      statement: s,
      polarity,
      confidence,
      status: 'active',
      origin: 'research',
      originKey: stableKey(keyPrefix, s),
      evidence: [{ sourceType: 'research', note: 'Verified by user during Research Review' }],
    })
  }

  if (research.summary) {
    push('fact', `Brand Position: ${research.summary}`, 'res:summary', 'neutral', 0.92)
  }
  if (research.uspHypothesis) {
    push('constitution', `Core Differentiator: ${research.uspHypothesis}`, 'res:usp', 'do', 0.92)
  }
  if (research.coreProducts?.length) {
    push(
      'fact',
      `Verified Product/Service Catalog (NEVER invent others): ${research.coreProducts.join(', ')}`,
      'res:products',
      'do',
      0.98
    )
  }
  if (research.audienceInsight) {
    push('audience_trait', research.audienceInsight, 'res:audience', 'neutral', 0.9)
  }
  if (research.psychographicTriggers) {
    push('audience_trait', `Psychographic Triggers: ${research.psychographicTriggers}`, 'res:psycho', 'do', 0.88)
  }
  if (research.competitorAnalysis) {
    push('fact', `Competitive Context: ${research.competitorAnalysis}`, 'res:comp', 'neutral', 0.85)
  }
  if (research.suggestedTone?.length) {
    push('rule', `Target Brand Tonality: ${research.suggestedTone.join(', ')}`, 'res:tone', 'do', 0.88)
  }
  if (research.visualDirective) {
    push('rule', `Visual Art Direction: ${research.visualDirective}`, 'res:visual', 'do', 0.88)
  }

  return out
}
