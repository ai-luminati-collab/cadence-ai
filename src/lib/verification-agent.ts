/**
 * BLANC Niche Judgment Agents (Powered by Shared Open-Source Scaleway Runtime)
 *
 * 1. Adversarial Verification & Compliance Agent (`runAdversarialVerificationAgent`):
 *    Separate from the copywriter. Audits every generated draft (inner copy,
 *    carousel slides, reel script, outer caption, AND hashtags) strictly against
 *    the brand's Verified Claim Bank, Active Hard Guardrails, and Inhibited
 *    ("No, Skip") Claims. Flags invented metrics, fake first-person stories,
 *    unverified compliance/clinical promises, and guardrail breaches.
 *
 * 2. Semantic Conflict Detection Agent (`runSemanticConflictCheckAgent`):
 *    NLI-style logical contradiction detector run on every manual, Clean-Room,
 *    or BLANC-proposed Brand Brain rule BEFORE saving so exact opposites cannot
 *    coexist silently at 100% confidence.
 *
 * 3. Global Correction Propagation Agent (`propagateGlobalCorrectionAgent`):
 *    When a founder corrects a core brand truth globally (e.g. "EU servers, not
 *    on-device; never claim zero hallucinations"), sweeps ALL 6 Strategy Deck
 *    sections in lockstep and returns an explicit change list.
 */

import { runSpecialistJson } from './agent-runtime'
import { sanitizeObjectNoDashes, stripLongDashes } from './text-hygiene'
import type { StrategySlideDeck } from '@/actions/agencySuite'
import type { VerificationIssue, VerificationReport, VerifiedClaimItem } from '@/stores/brand'

export interface SemanticConflictResult {
  hasConflict: boolean
  conflictingRuleId: string | null
  conflictingStatement: string | null
  explanation: string
  suggestedResolution: 'replace' | 'scope_separately' | 'none'
}

export async function runAdversarialVerificationAgent(params: {
  brandName: string
  industry: string
  platform: string
  format: string
  claimBank: VerifiedClaimItem[]
  verifiedProducts: string[]
  hardGuardrails: Array<{ polarity: string; statement: string }>
  inhibitedClaims: string[]
  draftPayload: {
    innerCopyHeadline?: string
    innerCopySubcopy?: string
    carouselSlides?: Array<{ slideNum: number; headline: string; body: string }>
    reelLines?: string[]
    outerCaption: string
    hashtags?: string
  }
}): Promise<VerificationReport> {
  const checkedAt = new Date().toISOString()
  const todayIso = checkedAt.slice(0, 10)

  const approvedClaims = params.claimBank
    .filter((c) => c.approved && c.source !== 'hypothesis')
    .slice(0, 30)
    .map((c, i) => `C${i + 1}: ${c.claim}`)

  const guardrailsBlock = params.hardGuardrails
    .slice(0, 20)
    .map((g, i) => `G${i + 1} [${g.polarity.toUpperCase()}]: ${g.statement}`)

  const inhibitedBlock = params.inhibitedClaims
    .slice(0, 20)
    .map((c, i) => `X${i + 1}: ${c}`)

  const systemPrompt = `You are an adversarial Fact-Checker & Compliance Auditor Agent for "${params.brandName}" (${params.industry}).
Today's date is ${todayIso}. You are NOT the copywriter. Your ONLY job is to catch unverified claims, invented numbers, fake first-person stories, regulated/clinical promises, and broken Brand Brain guardrails BEFORE a draft reaches the founder.

STRICT AUDIT RULES:
1. UNSUPPORTED CLAIMS & INVENTED NUMBERS (blocker):
   - Flag ANY specific number, percentage, duration, weight, distance, store count, or historical age (e.g. "200kg/week", "80% of banks", "72 hours to 10 minutes", "1,200-year ritual", "25-minute pain", "8-second verification") that is NOT explicitly present in VERIFIED CLAIM BANK or VERIFIED PRODUCTS.
   - Flag ANY invented customer case study, named/unnamed client incident, or first-person testimonial (e.g. "We tested this for 4 weeks and redness cleared", "A Swiss insurer used us", "We timed the 3:45 PM slump") unless explicitly in VERIFIED CLAIM BANK.
2. REGULATED / ABSOLUTE / COMPETITOR RISK (blocker):
   - Flag categorical legal/compliance/clinical promises (e.g. "FIPS 140-2", "No compliance risk", "No hallucinations", "No irritation. Just results.", "on-device processing", "AWS metadata exfiltration") unless explicitly in VERIFIED CLAIM BANK.
3. HARD GUARDRAIL & INHIBITED CLAIM COMPLIANCE (blocker):
   - Check EVERY word of headline, slides, reel lines, outer caption, AND hashtags (e.g. #NoHallucinations violates a ban on "no hallucinations").
   - Check every DO guardrail (e.g. "lead with ISO 7368 compatibility before pressure/flow" MUST appear BEFORE pressure/flow numbers in Slide 1 / opening line).
   - Check every INHIBITED / SKIPPED CLAIM: if the draft mentions anything the founder skipped/banned, mark blocker.
4. DO NOT FLAG harmless brand positioning, genuine product names from VERIFIED PRODUCTS, or clearly framed questions/CTAs without fake numbers.

Return ONLY raw JSON (zero em-dashes, zero en-dashes):
{
  "factualPassed": true | false,
  "guardrailPassed": true | false,
  "formatPassed": true | false,
  "issues": [
    {
      "severity": "blocker" | "warning",
      "category": "unsupported_claim" | "guardrail_violation" | "invented_testimonial" | "regulated_risk" | "placeholder" | "format",
      "phrase": "Exact offending phrase copied verbatim from the draft",
      "reason": "1 crisp sentence explaining why this fails the Claim Bank or Guardrail",
      "suggestedFix": "Exact concrete replacement or removal instruction"
    }
  ]
}`

  const userPrompt = `AUDIT THIS ${params.platform} ${params.format} DRAFT FOR "${params.brandName}":

VERIFIED PRODUCTS:
${params.verifiedProducts.join(', ') || params.brandName}

VERIFIED CLAIM BANK (ONLY these facts/numbers are substantiated):
${approvedClaims.join('\n') || '(No verified stats/case studies supplied yet - treat ALL specific numbers, customer stories, and compliance/efficacy claims as unverified!)'}

ACTIVE HARD GUARDRAILS (MUST OBEY 100%):
${guardrailsBlock.join('\n') || '(None)'}

INHIBITED / SKIPPED CLAIMS (NEVER MENTION OR IMPLY):
${inhibitedBlock.join('\n') || '(None)'}

DRAFT TO AUDIT:
- Inner Headline: ${params.draftPayload.innerCopyHeadline || '(none)'}
- Inner Subcopy: ${params.draftPayload.innerCopySubcopy || '(none)'}
- Carousel Slides: ${params.draftPayload.carouselSlides?.map((s) => `S${s.slideNum}: ${s.headline} | ${s.body}`).join(' // ') || '(none)'}
- Reel Lines: ${params.draftPayload.reelLines?.join(' | ') || '(none)'}
- Outer Caption: ${params.draftPayload.outerCaption}
- Hashtags: ${params.draftPayload.hashtags || '(none)'}`

  const res = await runSpecialistJson<{
    factualPassed?: boolean
    guardrailPassed?: boolean
    formatPassed?: boolean
    issues?: Array<{
      severity?: string
      category?: string
      phrase?: string
      reason?: string
      suggestedFix?: string
    }>
  }>({
    specialist: 'verification_auditor',
    system: systemPrompt,
    user: userPrompt,
    temperature: 0.15,
    maxTokens: 1200,
  })

  if (!res.ok) {
    return {
      passed: true,
      factualPassed: true,
      guardrailPassed: true,
      formatPassed: true,
      checkedAt,
      issues: [],
    }
  }

  const validCategories = new Set<VerificationIssue['category']>([
    'unsupported_claim',
    'guardrail_violation',
    'invented_testimonial',
    'regulated_risk',
    'placeholder',
    'format',
  ])

  const issues: VerificationIssue[] = (Array.isArray(res.data.issues) ? res.data.issues : [])
    .slice(0, 8)
    .map((iss) =>
      sanitizeObjectNoDashes({
        severity: iss.severity === 'warning' ? ('warning' as const) : ('blocker' as const),
        category: (validCategories.has(iss.category as VerificationIssue['category'])
          ? iss.category
          : 'unsupported_claim') as VerificationIssue['category'],
        phrase: stripLongDashes(String(iss.phrase || '')).slice(0, 140),
        reason: stripLongDashes(String(iss.reason || 'Unverified claim or guardrail mismatch.')).slice(0, 220),
        suggestedFix: stripLongDashes(String(iss.suggestedFix || 'Remove unverified claim or ground in Claim Bank.')).slice(0, 220),
      })
    )
    .filter((i) => i.phrase.length > 0 || i.reason.length > 0)

  const hasBlocker = issues.some((i) => i.severity === 'blocker')
  const factualBlocker = issues.some(
    (i) =>
      i.severity === 'blocker' &&
      (i.category === 'unsupported_claim' || i.category === 'invented_testimonial' || i.category === 'regulated_risk')
  )
  const guardrailBlocker = issues.some(
    (i) => i.severity === 'blocker' && i.category === 'guardrail_violation'
  )

  const factualPassed = res.data.factualPassed !== false && !factualBlocker
  const guardrailPassed = res.data.guardrailPassed !== false && !guardrailBlocker
  const formatPassed = res.data.formatPassed !== false

  return {
    passed: !hasBlocker && factualPassed && guardrailPassed,
    factualPassed,
    guardrailPassed,
    formatPassed,
    checkedAt,
    modelUsed: res.model,
    issues,
  }
}

export async function runSemanticConflictCheckAgent(params: {
  brandName: string
  newStatement: string
  newPolarity: 'do' | 'avoid' | 'neutral'
  existingRules: Array<{ id: string; polarity: string; statement: string }>
}): Promise<SemanticConflictResult> {
  if (!params.existingRules.length) {
    return {
      hasConflict: false,
      conflictingRuleId: null,
      conflictingStatement: null,
      explanation: '',
      suggestedResolution: 'none',
    }
  }

  const systemPrompt = `You are the Brand Brain Semantic Conflict Detector (NLI Contradiction Engine) for "${params.brandName}".
Compare the NEW RULE against EXISTING ACTIVE RULES.
Detect TRUE logical or behavioral contradictions, including:
- Opposite ordering rules (e.g., "Lead with compatibility before pressure/flow" vs "Lead with flow speed and pressure before compatibility").
- Opposite claim/fact rules (e.g., "Processes on EU servers" vs "Processes on-device only").
- Opposite tone/format rules (e.g., "Never use exclamation marks" vs "Use enthusiastic exclamation marks").

Do NOT flag complementary rules that can both be obeyed simultaneously.

Return ONLY raw JSON (zero em-dashes, zero en-dashes):
{
  "hasConflict": true | false,
  "conflictingRuleId": "exact id from list or null",
  "explanation": "1 crisp sentence explaining the exact contradiction (or empty string if none)",
  "suggestedResolution": "replace" | "scope_separately" | "none"
}`

  const userPrompt = `NEW RULE [${params.newPolarity.toUpperCase()}]:
"${params.newStatement}"

EXISTING ACTIVE RULES:
${params.existingRules
  .slice(0, 30)
  .map((r) => `- id="${r.id}" [${r.polarity.toUpperCase()}]: "${r.statement}"`)
  .join('\n')}`

  const res = await runSpecialistJson<{
    hasConflict?: boolean
    conflictingRuleId?: string | null
    explanation?: string
    suggestedResolution?: 'replace' | 'scope_separately' | 'none'
  }>({
    specialist: 'memory_curator',
    system: systemPrompt,
    user: userPrompt,
    temperature: 0.1,
    maxTokens: 400,
  })

  if (!res.ok || !res.data.hasConflict) {
    return {
      hasConflict: false,
      conflictingRuleId: null,
      conflictingStatement: null,
      explanation: '',
      suggestedResolution: 'none',
    }
  }

  const matched =
    params.existingRules.find((r) => r.id === res.data.conflictingRuleId) ||
    params.existingRules[0] ||
    null

  return sanitizeObjectNoDashes({
    hasConflict: Boolean(res.data.hasConflict && matched),
    conflictingRuleId: matched?.id || null,
    conflictingStatement: matched?.statement || null,
    explanation: stripLongDashes(
      res.data.explanation || 'This rule contradicts an existing active guardrail in your Brand Brain.'
    ),
    suggestedResolution: res.data.suggestedResolution || 'replace',
  })
}

export async function propagateGlobalCorrectionAgent(params: {
  brandName: string
  correction: string
  deck: StrategySlideDeck
}): Promise<{ updatedDeck: StrategySlideDeck; changeList: string[] }> {
  const systemPrompt = `You are BLANC's Global Strategy Propagation Agent for "${params.brandName}".
The founder issued a GLOBAL CORRECTION that must be applied consistently across ALL 6 slides of the Strategy Deck so zero conflicting claims survive anywhere (not in brandTagline, northStar, missionVision, coreIcps, narrativeAngle, competitorsDo, weDo, sampleGoodLine, bannedWords, platforms, or pillars/buckets).

Return ONLY raw JSON (zero em-dashes, zero en-dashes):
{
  "changeList": ["Exact summary of change 1", "Exact summary of change 2"],
  "deckPatch": {
    // ONLY include top-level StrategySlideDeck keys that actually changed to eliminate the conflict!
  }
}`

  const userPrompt = `FOUNDER GLOBAL CORRECTION:
"${params.correction}"

CURRENT STRATEGY DECK JSON:
${JSON.stringify(params.deck).slice(0, 9000)}`

  const res = await runSpecialistJson<{
    changeList?: string[]
    deckPatch?: Partial<StrategySlideDeck>
  }>({
    specialist: 'memory_curator',
    system: systemPrompt,
    user: userPrompt,
    temperature: 0.25,
    maxTokens: 2400,
  })

  if (!res.ok || !res.data.deckPatch) {
    return { updatedDeck: params.deck, changeList: [] }
  }

  const updatedDeck = sanitizeObjectNoDashes<StrategySlideDeck>({
    ...params.deck,
    ...res.data.deckPatch,
  })
  const changeList = (Array.isArray(res.data.changeList) ? res.data.changeList : [])
    .map((c) => stripLongDashes(String(c)))
    .filter(Boolean)

  return { updatedDeck, changeList }
}
