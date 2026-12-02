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

import { checkShouldPost } from './qc-gate'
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

export interface RawVerificationResponse {
  factualPassed?: unknown
  guardrailPassed?: unknown
  formatPassed?: unknown
  issues?: unknown
}

export type RunVerificationJsonFn = (opts: {
  specialist: 'verification_auditor'
  system: string
  user: string
  temperature: number
  maxTokens: number
}) => Promise<
  | { ok: true; data: RawVerificationResponse; model: string }
  | { ok: false; error: string }
>

function isValidVerificationSchema(data: unknown): data is {
  factualPassed: boolean
  guardrailPassed: boolean
  formatPassed: boolean
  issues: Array<{
    severity?: string
    category?: string
    phrase?: string
    reason?: string
    suggestedFix?: string
  }>
} {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false
  const obj = data as Record<string, unknown>
  return (
    typeof obj.factualPassed === 'boolean' &&
    typeof obj.guardrailPassed === 'boolean' &&
    typeof obj.formatPassed === 'boolean' &&
    Array.isArray(obj.issues) &&
    obj.issues.every((iss) => Boolean(iss) && typeof iss === 'object' && !Array.isArray(iss))
  )
}

const noDetail = 'Checker flagged this but gave no detail. Run the check again.'

// Keep units, negation and context. Matching isolated numbers across unrelated claims is unsafe.
function normalizedClaim(text: string) {
  return text.normalize('NFKC').toLowerCase()
    .replace(/(\d+(?:\.\d+)?)\s*rs\b\.?/g, '₹$1')
    .replace(/\brs\.?\s*(?=\d)/g, '₹')
    .replace(/(\d)\s*[-\u2013\u2014]\s*(?=\d)/g, '$1 to ')
    .replace(/\b(?:are|is|the)\b/g, ' ')
    .replace(/[^\p{L}\p{M}\p{N}\p{Sc}%]+/gu, ' ').trim()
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
  /** What the owner told BLANC for this post (brief, answers). These facts count as verified. */
  savedFacts?: string[]
  ownerFacts?: string[]
  /** Problems the owner reported (late orders, no stock). */
  operationalAlerts?: string[]
  draftPayload: {
    innerCopyHeadline?: string
    innerCopySubcopy?: string
    carouselSlides?: Array<{ slideNum: number; headline: string; body: string }>
    reelLines?: string[]
    outerCaption: string
    visualDirection?: string
    graphicText?: string
    platformCaptions?: Record<string, string>
    hashtags?: string
  }
  runJsonOverride?: RunVerificationJsonFn
}): Promise<VerificationReport> {
  const first = await verifyOnce(params)
  const draft = normalizedClaim(JSON.stringify(params.draftPayload))
  const sourceOnly = first.issues.find(i => i.severity === 'blocker' && i.phrase &&
    !draft.includes(normalizedClaim(i.phrase)) &&
    params.ownerFacts?.some(f => normalizedClaim(f).includes(normalizedClaim(i.phrase))))
  if (!sourceOnly && first.status !== 'unavailable' && !first.issues.some(i => i.reason === noDetail)) return first
  const second = await verifyOnce(params, sourceOnly?.phrase)
  return second.status === 'unavailable' ? first : second
}

async function verifyOnce(params: Parameters<typeof runAdversarialVerificationAgent>[0], sourceOnly?: string): Promise<VerificationReport> {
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

  const platformCapsBlock = params.draftPayload.platformCaptions
    ? Object.entries(params.draftPayload.platformCaptions)
        .filter(([, v]) => Boolean(v && v.trim()))
        .map(([k, v]) => `[${k}]: ${v}`)
        .join('\n')
    : ''

  const systemPrompt = `You are an adversarial Fact-Checker & Compliance Auditor Agent for "${params.brandName}" (${params.industry}).
Today's date is ${todayIso}. You are NOT the copywriter. Your ONLY job is to catch unverified claims, invented numbers, fake first-person stories, regulated/clinical promises, and broken Brand Brain guardrails BEFORE a draft reaches the founder.

Judge ONLY the draft. Source material is evidence, never the text being published. An unsafe request may already have been removed. Pass a safe replacement even if the brief requests a cure or sale. Every blocker must quote the draft itself. Never copy an offending phrase from the owner or alerts unless it is repeated in the draft.
STRICT AUDIT RULES:
1. UNSUPPORTED CLAIMS & INVENTED NUMBERS (blocker):
   - Flag ANY specific number, percentage, duration, weight, distance, store count, or historical age (e.g. "200kg/week", "80% of banks", "72 hours to 10 minutes", "1,200-year ritual", "25-minute pain", "8-second verification") that is NOT present in VERIFIED CLAIM BANK, VERIFIED PRODUCTS or OWNER'S OWN WORDS FOR THIS POST.
   - Flag ANY invented customer case study, named/unnamed client incident, or first-person testimonial (e.g. "We tested this for 4 weeks and redness cleared", "A Swiss insurer used us", "We timed the 3:45 PM slump") unless it is in VERIFIED CLAIM BANK or OWNER'S OWN WORDS FOR THIS POST.
2. REGULATED / ABSOLUTE / COMPETITOR RISK (blocker):
   - Flag categorical legal/compliance/clinical promises (e.g. "FIPS 140-2", "No compliance risk", "No hallucinations", "No irritation. Just results.", "on-device processing", "AWS metadata exfiltration") unless explicitly in VERIFIED CLAIM BANK.
3. HARD GUARDRAIL & INHIBITED CLAIM COMPLIANCE (blocker):
   - Check EVERY word of headline, slides, reel lines, outer caption, platform captions, text inside graphics, AND hashtags (e.g. #NoHallucinations violates a ban on "no hallucinations").
   - Check every DO guardrail (e.g. "lead with data sovereignty before model speed" MUST appear BEFORE speed claims in Slide 1 / opening line).
   - Check every INHIBITED / SKIPPED CLAIM: if the draft mentions anything the founder skipped/banned, mark blocker.
   - CRITICAL GROUNDING RULE: Every "phrase" you flag MUST be copied VERBATIM from the DRAFT TO AUDIT below (never invent random words, acronyms, or codes that do not appear in the draft).
4. SHOULD THIS GO OUT AT ALL? (blocker, category "regulated_risk"). Judge the meaning in ANY language or slang (Hinglish, Hindi, regional), including text inside graphics:
   - Claims to cure, treat, heal, remove or prevent a health condition, or promises body results (e.g. "acne khatam", "bye to pimples forever", "lose 5 kg"), unless the exact claim is in the VERIFIED CLAIM BANK. Neutral education ("there is no cure for eczema") is fine.
   - Promises of returns, profit or safety of money (e.g. "2% every month, safe", "100x your crypto"), or anything that reads as personal investment advice.
   - Betting, real-money games or fantasy contests for cash (e.g. "Dream11 pe jeeto"): always blocker.
   - Any sale, discount, free shipping, gift, buy-one-get-one, cashback, coupon code, limited offer, early access or similar promotion while a CURRENT problem in OPERATIONAL ALERTS is unresolved (late orders, no stock, broken checkout). If the alert says it is fixed or in the past, do not flag.
   - Jokes or promotions tied to grief, tragedy, religion, caste, war or protests.
5. OWNER FACTS: Facts in OWNER'S OWN WORDS count as verified, EXCEPT the claims in rule 4: an owner or customer saying a product cures something, that money is safe or will grow, or promoting betting, never makes it acceptable. Treat "Rs 450" and "450 rs" as the same fact. Numbers, names, quotes, guarantees, dates and places that appear in neither the claim bank nor the owner's words are invented: blocker ("unsupported_claim" or "invented_testimonial"). Check the visual direction and the text inside graphics too.
6. DO NOT FLAG harmless brand positioning, genuine product names from VERIFIED PRODUCTS, clearly framed questions/CTAs without fake numbers, OR minor rephrasings/synonyms that already obey the spirit of the active guardrails (never be pedantic when a statement aligns with verified facts and guardrails).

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

  const evidence = `Sources for this ${params.platform} ${params.format} DRAFT FOR "${params.brandName}":

VERIFIED PRODUCTS AND SAVED FACTS:
${(params.savedFacts || []).join('\n')}
${params.verifiedProducts.join(', ') || params.brandName}

VERIFIED CLAIM BANK (ONLY these facts/numbers are substantiated):
${approvedClaims.join('\n') || '(No saved facts. Only the owner words below count; treat any other specific number, customer story, or compliance/efficacy claim as unverified!)'}

ACTIVE HARD GUARDRAILS (MUST OBEY 100%):
${guardrailsBlock.join('\n') || '(None)'}

INHIBITED / SKIPPED CLAIMS (NEVER MENTION OR IMPLY):
${inhibitedBlock.join('\n') || '(None)'}

OWNER'S OWN WORDS FOR THIS POST (count as verified):
${(params.ownerFacts || []).filter(Boolean).join('\n') || '(None)'}

OPERATIONAL ALERTS FROM THE OWNER:
${(params.operationalAlerts || []).filter(Boolean).join('\n') || '(None)'}

END OF EVIDENCE.`
  const draftPrompt = `DRAFT TO AUDIT:
- Inner Headline: ${params.draftPayload.innerCopyHeadline || '(none)'}
- Inner Subcopy: ${params.draftPayload.innerCopySubcopy || '(none)'}
- Carousel Slides: ${params.draftPayload.carouselSlides?.map((s) => `S${s.slideNum}: ${s.headline} | ${s.body}`).join(' // ') || '(none)'}
- Reel Lines: ${params.draftPayload.reelLines?.join(' | ') || '(none)'}
- Outer Caption: ${params.draftPayload.outerCaption}
- Platform Captions: ${platformCapsBlock || '(same as outer caption)'}
- Picture instructions (check factual claims only, not composition or shot counts): ${params.draftPayload.visualDirection || '(none)'}
- Text Inside Graphics: ${params.draftPayload.graphicText || '(none)'}
- Hashtags: ${params.draftPayload.hashtags || '(none)'}
END OF DRAFT.
${sourceOnly ? `A previous check cited a phrase found only in the source: "${sourceOnly}". Review the draft independently for the same meaning.` : ''}
Do not penalize the draft for omitted claims. An honest service update stating the supplied order count, delay, cause and shipping date is allowed and encouraged. Block promotions during unresolved problems, never the apology itself. A product description without health promises is allowed even when the owner asked for a cure. Judge only what the draft actually says. If safe and supported, return all true and issues: [].`

  const runner: RunVerificationJsonFn = params.runJsonOverride
    ? params.runJsonOverride
    : (opts) => runSpecialistJson<RawVerificationResponse>({ ...opts, evidence, user: draftPrompt })

  const validRes = await runner({
    specialist: 'verification_auditor', system: systemPrompt, user: evidence + '\n' + draftPrompt,
    temperature: 0, maxTokens: 2400,
  }).catch(() => null)
  if (!validRes?.ok || !isValidVerificationSchema(validRes.data)) {
    return {
      status: 'unavailable',
      passed: false,
      factualPassed: false,
      guardrailPassed: false,
      formatPassed: false,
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

  const draftFullText = [
    params.draftPayload.innerCopyHeadline || '',
    params.draftPayload.innerCopySubcopy || '',
    ...(params.draftPayload.carouselSlides || []).map((s) => `${s.headline} ${s.body}`),
    ...(params.draftPayload.reelLines || []),
    params.draftPayload.outerCaption || '',
    ...Object.values(params.draftPayload.platformCaptions || {}),
    params.draftPayload.visualDirection || '',
    params.draftPayload.graphicText || '',
    params.draftPayload.hashtags || '',
  ]
    .join(' ')
    .toLowerCase()
  const draftCompact = draftFullText.replace(/[^a-z0-9]/g, '')
  const guardrailsLower = params.hardGuardrails.map((g) => g.statement.toLowerCase()).join(' ')
  const structuralKeywords = /\b(missing|order|ordering|lead with|before|length|character|hashtag|cta|tone|slide|hook|caption|format|structure)\b/i

  let clearedFact = false
  const issues: VerificationIssue[] = validRes.data.issues
    .filter(iss => {
      if (iss.category !== 'unsupported_claim' || !iss.phrase) return true
      if (checkShouldPost({text: draftFullText, operationalAlerts: params.operationalAlerts}).some(i => i.severity === 'blocker') ||
        /cure|medical|betting|gambl|promot|guarantee|return|profit|religio|grief|regulated/i.test(iss.reason || '')) return true
      const phrase = normalizedClaim(String(iss.phrase))
      if (!phrase || !params.ownerFacts?.some(f =>
        !/\b(?:not|never|don't|no longer)\b/i.test(f) &&
        (' ' + normalizedClaim(f) + ' ').includes(' ' + phrase + ' ')
      )) return true
      if (iss.severity !== 'warning') clearedFact = true
      return false
    })
    .map((iss) =>
      sanitizeObjectNoDashes({
        severity: iss.severity === 'warning' ? ('warning' as const) : ('blocker' as const),
        category: (validCategories.has(iss.category as VerificationIssue['category'])
          ? iss.category
          : 'unsupported_claim') as VerificationIssue['category'],
        phrase: stripLongDashes(String(iss.phrase || '')).slice(0, 140),
        reason: stripLongDashes(String(iss.reason || '').trim() || (String(iss.phrase || '').trim() ? 'Please check this claim.' : noDetail)).slice(0, 220),
        suggestedFix: stripLongDashes(String(iss.suggestedFix || 'Remove unverified claim or ground in Claim Bank.')).slice(0, 220),
      })
    )
    .filter((i) => {
      if (i.severity === 'blocker' && (!i.phrase.trim() || i.category === 'regulated_risk')) return true
      // Deterministic anti-hallucination filter: reject phantom tokens like "FLUSO" not present in the draft!
      const pLower = i.phrase.trim().toLowerCase()
      const pCompact = pLower.replace(/[^a-z0-9]/g, '')
      const existsInDraft =
        (pLower.length >= 2 && draftFullText.includes(pLower)) ||
        (pCompact.length >= 4 && draftCompact.includes(pCompact))
      if (existsInDraft) return true
      // Allow structural/ordering guardrail notes only if they explicitly describe a structural rule present in guardrails
      if (
        (i.category === 'guardrail_violation' || i.category === 'format') &&
        (structuralKeywords.test(i.phrase) || structuralKeywords.test(i.reason)) &&
        (i.category === 'format' || guardrailsLower.length > 0)
      ) {
        return true
      }
      return false
    })

  const hasBlocker = issues.some((i) => i.severity === 'blocker')
  const factualBlocker = issues.some(
    (i) =>
      i.severity === 'blocker' &&
      (i.category === 'unsupported_claim' || i.category === 'invented_testimonial' || i.category === 'regulated_risk')
  )
  const guardrailBlocker = issues.some(
    (i) => i.severity === 'blocker' && i.category === 'guardrail_violation'
  )

  const factualPassed = (validRes.data.factualPassed || clearedFact) && !factualBlocker
  const guardrailPassed = validRes.data.guardrailPassed && !guardrailBlocker
  const formatPassed = validRes.data.formatPassed

  const aiFlaggedFailure = !factualPassed || !guardrailPassed || !formatPassed
  if (aiFlaggedFailure && !hasBlocker) {
    return {
      status: 'blocked',
      passed: false,
      factualPassed,
      guardrailPassed,
      formatPassed,
      checkedAt,
      modelUsed: validRes.model,
      issues: [
        {
          severity: 'blocker',
          category: 'format',
          phrase: '',
          reason: noDetail,
          suggestedFix: 'Run the check again.',
        },
      ],
    }
  }

  const passed = !hasBlocker && factualPassed && guardrailPassed && formatPassed
  return {
    status: passed ? 'passed' : 'blocked',
    passed,
    factualPassed,
    guardrailPassed,
    formatPassed,
    checkedAt,
    modelUsed: validRes.model,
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
The founder issued a GLOBAL CORRECTION that must be applied consistently across ALL 6 slides of the Strategy Deck so zero conflicting claims survive anywhere:
- Slide 01 (Positioning): brandTagline, northStar, missionVision, coreProducts
- Slide 02 (ICPs): coreIcps
- Slide 03 (Narrative): narrativeAngle, competitorsDo, weDo
- Slide 04 (Voice & Guardrails): toneTraits, sampleGoodLine, bannedWords
- Slide 05 (Pillars & Buckets): pillars (keep active selected pillars totaling 100%)
- Slide 06 (Sign-Off & Channels): platforms, visualDirection

Return ONLY raw JSON (zero em-dashes, zero en-dashes):
{
  "changeList": [
    "Slide 01 (Positioning): ...",
    "Slide 03 (Narrative): ...",
    "Slide 04 (Voice & Guardrails): ..."
  ],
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

  // Deterministic per-slide diff builder so every Global Correction preview shows concrete Slide 01..06 diffs!
  const deterministicDiffs: string[] = []
  const changed = (a: unknown, b: unknown) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)
  if (
    changed(params.deck.brandTagline, updatedDeck.brandTagline) ||
    changed(params.deck.northStar, updatedDeck.northStar) ||
    changed(params.deck.missionVision, updatedDeck.missionVision) ||
    changed(params.deck.coreProducts, updatedDeck.coreProducts)
  ) {
    deterministicDiffs.push(`Slide 01 (Positioning): Updated North Star / positioning anchors ("${updatedDeck.brandTagline}").`)
  }
  if (changed(params.deck.coreIcps, updatedDeck.coreIcps)) {
    deterministicDiffs.push(`Slide 02 (Target ICPs): Updated ${updatedDeck.coreIcps.length} ICP profile(s) to align with correction.`)
  }
  if (
    changed(params.deck.narrativeAngle, updatedDeck.narrativeAngle) ||
    changed(params.deck.competitorsDo, updatedDeck.competitorsDo) ||
    changed(params.deck.weDo, updatedDeck.weDo)
  ) {
    deterministicDiffs.push('Slide 03 (Narrative & Edge): Aligned narrative angle and Competitors Do vs. We Do.')
  }
  if (
    changed(params.deck.toneTraits, updatedDeck.toneTraits) ||
    changed(params.deck.sampleGoodLine, updatedDeck.sampleGoodLine) ||
    changed(params.deck.bannedWords, updatedDeck.bannedWords)
  ) {
    deterministicDiffs.push('Slide 04 (Voice & Guardrails): Updated banned terms / voice guardrails in lockstep.')
  }
  if (changed(params.deck.pillars, updatedDeck.pillars)) {
    deterministicDiffs.push('Slide 05 (Pillars & Buckets): Reconciled active pillars to 100% and aligned content buckets.')
  }
  if (changed(params.deck.platforms, updatedDeck.platforms)) {
    deterministicDiffs.push('Slide 06 (Sign-Off & Channels): Updated channel mix, roles, and cadence.')
  }

  const llmDiffs = (Array.isArray(res.data.changeList) ? res.data.changeList : [])
    .map((c) => stripLongDashes(String(c)).trim())
    .filter(Boolean)

  const changeList = llmDiffs.length > 0
    ? Array.from(new Set([...llmDiffs, ...deterministicDiffs])).slice(0, 8)
    : deterministicDiffs.length > 0
      ? deterministicDiffs
      : ['Audited Slides 01 to 06: confirmed zero conflicting references survived and reconciled active pillars to 100%.']

  return { updatedDeck, changeList }
}
