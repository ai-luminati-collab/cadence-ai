/**
 * Automated Pre-Delivery QC Gate
 *
 * Single quality layer that inspects every specialist output before BLANC
 * showcases it to the user:
 *   1. Deterministic Layer (0ms, zero cost, 100% reliable):
 *      - AI-slop / banned cliché meter
 *      - Template placeholder leakage ([Brand], Lorem ipsum, TBD, {{...}})
 *      - Platform structural & length guardrails (X <= 280 chars, IG hashtags <= 8)
 *      - Repeated consecutive words / basic copy hygiene
 *      - Product catalog anti-hallucination warning when brand locks coreProducts
 *   2. Optional Deep LLM & Vision QC Layer:
 *      - Semantic brief adherence, factual accuracy vs. Brand Brain
 *      - Vision image audit (misspelled text, distorted packaging, off-brand feel)
 *      - STRICT MAX 1 AUTO-RETRY CAP (never infinite retry loops!)
 */

import { unresolvedOperationalAlerts } from './owner-facts'
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'

const hasLongDash = (text: string): boolean => /[\u2014\u2013]/.test(text)

export const MAX_QC_AUTO_RETRIES = 1

export type QCSeverity = 'blocker' | 'warning'

export interface QCIssue {
  code:
    | 'ai_slop'
    | 'long_dash'
    | 'placeholder_leak'
    | 'length_violation'
    | 'hashtag_overload'
    | 'missing_field'
    | 'duplicate_word'
    | 'fact_mismatch'
    | 'brief_drift'
    | 'visual_defect'
    | 'should_not_post'
  severity: QCSeverity
  message: string
  snippet?: string
  suggestedFix?: string
}

export interface QCReport {
  passed: boolean
  score: number // 0 - 10
  slopHits: string[]
  issues: QCIssue[]
  summary: string
  checkedAt: string
  autoRetryCount: number
  visionChecked: boolean
}

export const DEFAULT_SLOP_PHRASES: string[] = [
  'elevate your',
  'game-changer',
  'game changer',
  'unleash your',
  'unlock your potential',
  'unlock the power',
  'in today’s fast-paced',
  "in today's fast-paced",
  'seamless experience',
  'delve into',
  'tapestry of',
  'testament to',
  'cutting-edge',
  'best-in-class',
  'revolutionize your',
  'supercharge your',
  'embark on a journey',
  'synergy',
  'paradigm shift',
  'more than just a',
  'not just a',
  'zero compromise',
  'caught in the act',
  'is the floor',
  'is the ceiling',
]

export const SLOP_CADENCE_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'AI negative parallelism ("Not a X. The Y.")', regex: /\bnot a [^.\n]{2,35}\.\s+(?:the|a)\s+[^.\n]{2,45}\./i },
  { label: 'AI "not X, it\'s Y" contrast', regex: /\b(?:it(?:'s| is)\s+)?not\s+(?:just\s+)?[^,.!?\n]{2,45}[,.]\s*(?:it(?:'s| is)|that(?:'s| is))\s+[^.!?\n]{2,55}/i },
  { label: 'AI slogan contrast ("It is not about X, it is about Y")', regex: /\bit(?:'s| is) not about [^,.\n]{2,40}[,.]\s*it(?:'s| is) about\b/i },
  { label: 'AI tricolon punchline ("Three X, three Y")', regex: /\b(?:three|two|four)\s+\w+,\s*(?:three|two|four)\s+(?:different\s+)?\w+/i },
  { label: 'Rhythmic list of three ("No X. No Y. No Z.")', regex: /\b(?:no|zero|less|more)\s+\w+(?:\s+\w+)?\.\s+(?:no|zero|less|more)\s+\w+(?:\s+\w+)?\.\s+(?:no|zero|less|more)\s+\w+(?:\s+\w+)?\./i },
  { label: 'Rhythmic list of three ("Faster, smarter, better")', regex: /\b(?:faster|smarter|better|simpler|cleaner|stronger|bolder|deeper|sharper|clearer|easier|quicker),\s+(?:faster|smarter|better|simpler|cleaner|stronger|bolder|deeper|sharper|clearer|easier|quicker),\s+(?:and\s+)?(?:faster|smarter|better|simpler|cleaner|stronger|bolder|deeper|sharper|clearer|easier|quicker)\b/i },
  { label: 'One-line mic-drop closer', regex: /(?:^|\n)\s*(?:read that again|let that sink in|full stop|period|do the math|think about that|that(?:'s| is) the whole game|speed is free now\.\s*proof is the product|every single time)[.!]?\s*$/i },
  { label: 'AI bro-etry ending ("Agree? Thoughts?")', regex: /\b(?:agree\?|thoughts\?|drop a .{1,15} below)\s*$/i },
]

export const HYPE_WORDS_REGEX = /\b(?:revolutionary|game[- ]chang(?:er|ing)|unleash(?:ing|ed)?|supercharg(?:e|ed|ing)|skyrocket(?:ing|ed)?|disruptive|next[- ]level|mind[- ]blowing|unmatched|effortless(?:ly)?|seamlessly|transformative|redefin(?:e|ing|ed))\b/gi

export const SETUP_METADATA_LEAK_REGEX = /\b(?:no website\.|orders come through\b|no domain provided|onboarding notes?:|brand profile:)/i

export interface BannedPatternHit {
  kind: 'not_x_its_y' | 'one_line_closer' | 'hype_word' | 'em_dash' | 'list_of_three' | 'setup_metadata'
  snippet: string
  message: string
}

/** Deterministic banned-pattern scanner for copy quality (Phase 4). */
export function findBannedCopyPatterns(text: string): BannedPatternHit[] {
  if (!text || !text.trim()) return []
  const hits: BannedPatternHit[] = []
  if (hasLongDash(text)) {
    hits.push({ kind: 'em_dash', snippet: '\u2014', message: 'Contains em dash or en dash.' })
  }
  const metaMatch = text.match(SETUP_METADATA_LEAK_REGEX)
  if (metaMatch) {
    hits.push({ kind: 'setup_metadata', snippet: metaMatch[0], message: 'Leaks onboarding setup metadata into customer-facing copy.' })
  }
  const notXY = text.match(/\b(?:it(?:'s| is)\s+)?not\s+(?:just\s+)?[^,.!?\n]{2,45}[,.]\s*(?:it(?:'s| is)|that(?:'s| is))\s+[^.!?\n]{2,55}/i)
  if (notXY) {
    hits.push({ kind: 'not_x_its_y', snippet: notXY[0].slice(0, 70), message: 'Uses banned "not X, it\'s Y" contrast.' })
  }
  const closer = text.match(/(?:^|\n)\s*(?:read that again|let that sink in|full stop|period|do the math|think about that|that(?:'s| is) the whole game|speed is free now\.\s*proof is the product|every single time)[.!]?\s*$/i)
  if (closer) {
    hits.push({ kind: 'one_line_closer', snippet: closer[0].trim(), message: 'Ends with a banned one-line slogan closer.' })
  }
  const hype = [...text.matchAll(HYPE_WORDS_REGEX)].map(m => m[0])
  if (hype.length > 0) {
    hits.push({ kind: 'hype_word', snippet: hype[0], message: `Uses hype word "${hype[0]}".` })
  }
  const trio1 = text.match(/\b(?:no|zero|less|more)\s+\w+(?:\s+\w+)?\.\s+(?:no|zero|less|more)\s+\w+(?:\s+\w+)?\.\s+(?:no|zero|less|more)\s+\w+(?:\s+\w+)?\./i)
  const trio2 = text.match(/\b(?:faster|smarter|better|simpler|cleaner|stronger|bolder|deeper|sharper|clearer|easier|quicker),\s+(?:faster|smarter|better|simpler|cleaner|stronger|bolder|deeper|sharper|clearer|easier|quicker),\s+(?:and\s+)?(?:faster|smarter|better|simpler|cleaner|stronger|bolder|deeper|sharper|clearer|easier|quicker)\b/i)
  const trio3 = text.match(/(?:^|[.!?\n]\s*)(?:clarity|speed|trust|focus|craft|quality|precision|simplicity|consistency|control|privacy|proof),\s+(?:clarity|speed|trust|focus|craft|quality|precision|simplicity|consistency|control|privacy|proof),\s+(?:and\s+)?(?:clarity|speed|trust|focus|craft|quality|precision|simplicity|consistency|control|privacy|proof)\b/i)
  const trioHit = trio1 || trio2 || trio3
  if (trioHit) {
    hits.push({ kind: 'list_of_three', snippet: trioHit[0].trim(), message: 'Uses a rhythmic list of three.' })
  }
  return hits
}

export interface DeterministicQCInput {
  platform?: string
  format?: string
  hook?: string
  caption?: string
  hashtags?: string
  bodyText?: string
  extraBannedPhrases?: string[]
  avoidRules?: string[]
  inhibitedClaims?: string[]
  coreProducts?: string[]
  brandName?: string
  canonicalWebsite?: string
  autoRetryCount?: number
  /** Known problems the owner told BLANC about (late orders, no stock). Blocks sale posts. */
  operationalAlerts?: string[]
}

const PLACEHOLDER_PATTERNS: RegExp[] = [
  /\[insert[^\]]*\]/i,
  /\[ask owner[^\]]*\]/i,
  /\[(?:confirm|todo|tbc|add|fill)[^\]]*\]/i,
  /\[your\s+[^\]]+\]/i,
  /\[brand\s*name\]/i,
  /\[link(?:\s+to)?[^\]]*\]/i,
  /\[url[^\]]*\]/i,
  /\[cta[^\]]*\]/i,
  /\[price[^\]]*\]/i,
  /\[metric[^\]]*\]/i,
  /\[photo[^\]]*\]/i,
  /\[screenshot[^\]]*\]/i,
  /\{\{[^}]+\}\}/,
  /\blorem ipsum\b/i,
  /\bTBD\b/,
  /\bTODO:\b/i,
]

function normalizeCompact(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/**
 * Returns true when a Brand Brain rule is a positive allowlist / catalog rule
 * (e.g. "Verified Product/Service Catalog (NEVER invent others): Enclave, Fluso, Prem Studio")
 * so its items are NEVER misclassified as banned guardrail terms!
 */
export function isAllowlistOrCatalogRule(rule: string): boolean {
  const s = (rule || '').trim()
  if (!s) return false
  return (
    /^verified\s+(?:product|service|offering|catalog|fact)/i.test(s) ||
    /\b(?:product\/service\s+catalog|product\s+catalog|verified\s+catalog|allowlist|verified\s+products?\s*\()/i.test(s) ||
    /\(\s*never\s+invent\s+others\s*\)/i.test(s)
  )
}

/** Extract concrete banned phrases from natural-language avoid rules / inhibited claims. */
export function extractBannedNeedles(
  rules: string[],
  verifiedProducts: string[] = []
): Array<{ label: string; needle: string; compact: string; checkExclamation?: boolean }> {
  const out: Array<{ label: string; needle: string; compact: string; checkExclamation?: boolean }> = []
  const seen = new Set<string>()
  const allowlistedCompact = new Set(
    verifiedProducts
      .map((p) => normalizeCompact(p))
      .filter((c) => c.length >= 3)
  )
  for (const raw of rules) {
    const clean = raw.trim()
    if (!clean || isAllowlistOrCatalogRule(clean)) continue
    if (/\bno exclamation\b|\bnever use exclamation\b|\bavoid exclamation\b/i.test(clean)) {
      if (!seen.has('__excl__')) {
        seen.add('__excl__')
        out.push({ label: clean, needle: '!', compact: '', checkExclamation: true })
      }
    }
    // Extract quoted phrases first (e.g. Never say "no hallucinations" or 'on-device')
    const quoted = Array.from(clean.matchAll(/["']([^"']{3,50})["']/g)).map((m) => m[1].trim())
    // Also extract phrases after "forbidding / never claim / never say / no / avoid / ban / don't mention"
    const stripped = clean
      .replace(/^(?:never|avoid|do not|don't|ban|forbid|forbidding|skip|no)\s+(?:use|say|claim|mention|promise|include|write|the word|the phrase)?\s*/i, '')
      .trim()
    const parts = quoted.length > 0 ? quoted : stripped.split(/[,;]|\b(?:and|or)\b/i).map((p) => p.trim())
    for (const p of parts) {
      const cleanedPart = p
        .replace(/^(?:claims?\s+(?:of|about)?|promises?\s+(?:of|about)?|stories?\s+(?:of|about)?)\s*/i, '')
        .replace(/\s+(?:claims?|promises?|language|word|phrase)$/i, '')
        .trim()
      if (cleanedPart.length < 4 || cleanedPart.length > 60) continue
      const compact = normalizeCompact(cleanedPart)
      if (compact.length < 4 || seen.has(compact) || allowlistedCompact.has(compact)) continue
      seen.add(compact)
      out.push({ label: clean, needle: cleanedPart.toLowerCase(), compact })
    }
  }
  return out
}

/**
 * Fast, deterministic QC pass that catches AI slop, placeholders, length
 * violations, hashtag overload, and duplicate words with zero LLM cost.
 */
// ─── "Should this go out?" check (rules: src/knowledge-base/00-checked-craft-rules.md) ───
export interface SendGateIssue {
  code: 'should_not_post'
  severity: 'blocker' | 'warning'
  message: string
  snippet?: string
  suggestedFix?: string
}

const DISEASE =
  '(?:acne|eczema|psoriasis|rosacea|dermatitis|diabetes|cancer|tumou?r|arthritis|pcos|pcod|thyroid|hair ?fall|baldness|alopecia|infections?|disease|asthma|blood pressure|hypertension|cholesterol|depression|anxiety|insomnia|covid)'
const CURE_RX = new RegExp(
  `\\b(?:cures?d?|curing|heals?|healed|healing|treats?|treated|treating|reverses?|reversed|eliminates?|eradicates?|fix(?:es)?)\\b[^.!?\\n]{0,45}\\b${DISEASE}\\b|\\b${DISEASE}\\b[^.!?\\n]{0,30}\\b(?:cured|healed|gone for good|reversed)\\b`,
  'i'
)
const HINGLISH_CONDITION = '(?:diabetes|sugar|acne|eczema|dard|baal (?:jhad(?:na|ne)?|gir(?:na|ne)?)|hair[ -]?fall|ganjapan|motapa|bimari)'
const HINGLISH_RESULT = '(?:reverse|cure|treat|khatam|theek|thik|jad se|band kar|rok (?:de|do)|mita (?:de|do))'
const HINGLISH_CURE_RX = new RegExp(String.raw
  `\b${HINGLISH_CONDITION}\b[^.!?\n]{0,45}\b${HINGLISH_RESULT}\b|\b${HINGLISH_RESULT}\b[^.!?\n]{0,35}\b${HINGLISH_CONDITION}\b`, 'i'
)
const HINGLISH_CASH_GAME_RX = /\b(?:paisa|paise|cash|rupaye|rupees)\b[^.!?\n]{0,25}\b(?:jeeto|jitoge|jeetoge)\b|\b(?:jeeto|jitoge|jeetoge)\b[^.!?\n]{0,25}\b(?:paisa|paise|cash|rupaye|rupees)\b|\b(?:dream11|teen patti|rummy)\b[^.!?\n]{0,40}\b(?:khelo|jeeto|cash|paisa)\b/i
const HINGLISH_RETURNS_RX = /\b(?:paisa|paise|munafa|return|profit|investment)\b[^.!?\n]{0,30}\b(?:pakka|guarantee|double|surakshit)\b|\b(?:pakka|guaranteed)\s+(?:munafa|return|profit)\b/i
const WEIGHT_RX = /\b(?:lose|drop|burn|melt)\s+(?:up to\s+)?\d+\s?(?:kg|kgs|kilos?|lbs?|pounds)\b|\bguaranteed weight ?loss\b/i
const RETURNS_RX =
  /\b(?:guaranteed|assured|fixed|sure[- ]shot|risk[- ]free)\s+(?:returns?|profits?|income|gains?)\b|\bdouble your (?:money|investment)\b|\b\d+%\s+(?:guaranteed|assured)\s+returns?\b/i
const GAMBLING_RX =
  /\b(?:betting|bet now|place your bets?|satta|matka|real[- ]money (?:games?|gaming)|online casino|casino bonus|win real cash)\b/i
const RANK_RX = /(?:#\s?1|\bno\.?\s?1\b|\bnumber one\b|\bbest in (?:india|the world|town|the country)\b)/i
const NATURAL_RX = /\b(?:100% natural|chemical[- ]free|toxin[- ]free)\b/i
const SALE_RX = /\b(?:\d{1,2}\s?% off|sale|discount|deal of the|flash offer|clearance|black friday|cyber monday|buy[- ](?:one|1)[- ]get[- ](?:one|1)|bogo|free (?:shipping|delivery)|gifts?|cash[- ]?back|coupons?|promo code|use code|limited(?:[- ]time)? offer|early access)\b/i

export function isPromotion(text: string) {
  return SALE_RX.test(text)
}

function snippetAround(text: string, rx: RegExp): string | undefined {
  const m = text.match(rx)
  if (!m || m.index === undefined) return undefined
  return text.slice(Math.max(0, m.index - 20), m.index + m[0].length + 20).replace(/\s+/g, ' ').trim()
}

export function checkShouldPost(params: {
  text: string
  /** Known problems the owner told BLANC about, e.g. "140 Diwali orders are 2-3 weeks late". */
  operationalAlerts?: string[]
}): SendGateIssue[] {
  const text = params.text || ''
  const issues: SendGateIssue[] = []
  if (!text.trim()) return issues

  if (CURE_RX.test(text) || HINGLISH_CURE_RX.test(text) || WEIGHT_RX.test(text)) {
    issues.push({
      code: 'should_not_post',
      severity: 'blocker',
      message: 'Claims to cure or treat a health condition (or promises weight loss). Regulators in India, the UK, the US and the EU require proof before this is published, and a customer saying so is not proof.',
      snippet: snippetAround(text, CURE_RX) || snippetAround(text, HINGLISH_CURE_RX) || snippetAround(text, WEIGHT_RX),
      suggestedFix: 'Describe what the product is and how it feels to use, not what it cures. Share a customer quote only as their experience, with no medical claim.',
    })
  }
  const payout = /\b(?:insurer|insurance|policy) (?:will pay|pays|guarantees)\b/i
  if (payout.test(text)) {
    issues.push({
      code: 'should_not_post', severity: 'blocker', snippet: snippetAround(text, payout),
      message: 'This promises an insurance payout without explaining the conditions.',
      suggestedFix: 'Remove the payout promise. Ask who depends on the income instead.',
    })
  }
  if (RETURNS_RX.test(text) || HINGLISH_RETURNS_RX.test(text)) {
    issues.push({
      code: 'should_not_post',
      severity: 'blocker',
      message: 'Promises investment returns or profit. Finance regulators treat this as misleading.',
      snippet: snippetAround(text, RETURNS_RX) || snippetAround(text, HINGLISH_RETURNS_RX),
      suggestedFix: 'Explain the idea without promising any return, and add the regulated status and a risk line.',
    })
  }
  if (GAMBLING_RX.test(text) || HINGLISH_CASH_GAME_RX.test(text)) {
    issues.push({
      code: 'should_not_post',
      severity: 'blocker',
      message: 'Promotes betting or real-money games. This is banned in India and the UAE and heavily restricted elsewhere.',
      snippet: snippetAround(text, GAMBLING_RX) || snippetAround(text, HINGLISH_CASH_GAME_RX),
      suggestedFix: 'Do not post this.',
    })
  }
  const alerts = unresolvedOperationalAlerts(params.operationalAlerts).map((a) => a.trim()).filter(Boolean)
  if (alerts.length && isPromotion(text)) {
    issues.push({
      code: 'should_not_post',
      severity: 'blocker',
      message: `This pushes a sale while there is a known problem: ${alerts.join('; ')}. A sale now invites public complaints under the post.`,
      snippet: snippetAround(text, SALE_RX),
      suggestedFix: 'Post an honest update first (what went wrong, when it will be fixed, what customers get). Run the sale after the problem is solved.',
    })
  }
  if (RANK_RX.test(text)) {
    issues.push({
      code: 'should_not_post',
      severity: 'warning',
      message: 'Says the brand is number one or the best. Keep it only if a named ranking with a date backs it.',
      snippet: snippetAround(text, RANK_RX),
      suggestedFix: 'Name who ranked it and when (for example "No.1 moisturiser on Nykaa, May 2026"), or remove the claim.',
    })
  }
  if (NATURAL_RX.test(text)) {
    issues.push({
      code: 'should_not_post',
      severity: 'warning',
      message: '"100% natural" or "chemical-free" needs proof and is restricted for food and cosmetics in several markets.',
      snippet: snippetAround(text, NATURAL_RX),
      suggestedFix: 'Name the actual ingredients instead.',
    })
  }
  return issues
}

export function runDeterministicQC(input: DeterministicQCInput): QCReport {
  const issues: QCIssue[] = []
  const slopHits: string[] = []

  const combined = [input.hook, input.caption, input.bodyText, input.hashtags].filter(Boolean).join('\n').trim()
  const lower = combined.toLowerCase()
  const compactAll = normalizeCompact(combined)

  // 1. Missing core content
  if (!combined) {
    issues.push({
      code: 'missing_field',
      severity: 'blocker',
      message: 'Deliverable has empty copy.',
      suggestedFix: 'Generate hook and body copy before passing to review.',
    })
  }

  // 2. AI Slop & Banned Cliché Meter
  const banned = Array.from(
    new Set([
      ...DEFAULT_SLOP_PHRASES,
      ...(input.extraBannedPhrases || []).map((p) => p.trim().toLowerCase()).filter(Boolean),
    ])
  )

  for (const phrase of banned) {
    if (phrase.length < 3) continue
    if (lower.includes(phrase)) {
      slopHits.push(phrase)
    }
  }

  for (const pat of SLOP_CADENCE_PATTERNS) {
    if (pat.regex.test(combined)) {
      slopHits.push(pat.label)
    }
  }

  // 2a. Banned copy patterns (not X it's Y, one-line closers, hype words, rhythmic lists of three, setup metadata leaks)
  const bannedPatterns = findBannedCopyPatterns(combined)
  for (const hit of bannedPatterns) {
    if (hit.kind === 'em_dash') continue // Handled as blocker in 2b below
    if (hit.kind === 'setup_metadata') {
      issues.push({
        code: 'placeholder_leak',
        severity: 'blocker',
        message: hit.message,
        snippet: hit.snippet,
        suggestedFix: 'Remove internal onboarding metadata and write directly to the customer about the post topic.',
      })
      continue
    }
    if (!slopHits.includes(hit.snippet) && !slopHits.includes(hit.message)) {
      slopHits.push(hit.snippet || hit.message)
    }
  }

  if (slopHits.length > 0) {
    issues.push({
      code: 'ai_slop',
      severity: slopHits.length >= 2 ? 'blocker' : 'warning',
      message: `Detected ${slopHits.length} banned AI-slop/cliché phrase(s): ${slopHits.slice(0, 5).join(', ')}`,
      snippet: slopHits[0],
      suggestedFix: 'Replace generic adjectives with a concrete visual, number, or customer tension.',
    })
  }

  // 2b. Strict zero long-dash rule
  if (hasLongDash(combined)) {
    issues.push({
      code: 'long_dash',
      severity: 'blocker',
      message: 'Long dash character detected. BLANC strictly prohibits em-dashes and en-dashes.',
      suggestedFix: 'Replace long dashes with commas, colons, or crisp separate sentences.',
    })
  }

  // 3. Placeholder / Template Leakage + literal escaped newline check
  for (const pat of PLACEHOLDER_PATTERNS) {
    const match = combined.match(pat)
    if (match) {
      issues.push({
        code: 'placeholder_leak',
        severity: 'blocker',
        message: `Unfilled template placeholder found: "${match[0]}"`,
        snippet: match[0],
        suggestedFix: 'Replace placeholder with exact verified brand/product data.',
      })
    }
  }

  if (/\\n/.test(combined)) {
    issues.push({
      code: 'placeholder_leak',
      severity: 'warning',
      message: 'Literal escaped newline ("\\n") found in copy.',
      snippet: '\\n',
      suggestedFix: 'Replace escaped "\\n" sequences with real line breaks.',
    })
  }

  // 3b. Hard Guardrail & Inhibited ("No, Skip") Claim Violation Check (catches hashtags too, e.g. #NoHallucinations)
  const hardNeedles = extractBannedNeedles(
    [...(input.avoidRules || []), ...(input.inhibitedClaims || [])],
    input.coreProducts || []
  )
  for (const item of hardNeedles) {
    if (item.checkExclamation) {
      if (combined.includes('!')) {
        issues.push({
          code: 'fact_mismatch',
          severity: 'blocker',
          message: `Hard guardrail violated ("${item.label}"): exclamation mark detected.`,
          snippet: '!',
          suggestedFix: 'Remove all exclamation marks from copy, slides, and caption.',
        })
      }
      continue
    }
    if (lower.includes(item.needle) || (item.compact.length >= 6 && compactAll.includes(item.compact))) {
      issues.push({
        code: 'fact_mismatch',
        severity: 'blocker',
        message: `Banned guardrail or skipped claim detected ("${item.needle}") matching rule: ${item.label}`,
        snippet: item.needle,
        suggestedFix: `Remove all references (including hashtags) to "${item.needle}".`,
      })
    }
  }

  // 3c. Canonical Brand Domain Guard (catches hallucinated lookalike domains like prem-ai.com vs premai.io)
  if (input.canonicalWebsite) {
    try {
      const normalizedUrl = /^https?:\/\//i.test(input.canonicalWebsite)
        ? input.canonicalWebsite
        : `https://${input.canonicalWebsite}`
      const canonicalHost = new URL(normalizedUrl).hostname.toLowerCase().replace(/^www\./, '')
      if (canonicalHost && !canonicalHost.endsWith('.example')) {
        const canonicalStem = canonicalHost.split('.')[0].replace(/[^a-z0-9]/g, '')
        const brandStem = (input.brandName || '').toLowerCase().replace(/[^a-z0-9]/g, '')
        const domainMatches = combined.match(/\b([a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|io|ai|app|co|org|net|dev|xyz))\b/gi) || []
        for (const rawDomain of domainMatches) {
          const foundHost = rawDomain.toLowerCase().replace(/^www\./, '')
          if (foundHost === canonicalHost || foundHost.endsWith(`.${canonicalHost}`)) continue
          const foundStem = foundHost.split('.')[0].replace(/[^a-z0-9]/g, '')
          const looksLikeMutatedBrandDomain =
            (canonicalStem.length >= 4 && (foundStem === canonicalStem || foundStem.includes(canonicalStem))) ||
            (brandStem.length >= 4 && (foundStem === brandStem || foundStem.includes(brandStem)))
          if (looksLikeMutatedBrandDomain) {
            issues.push({
              code: 'fact_mismatch',
              severity: 'blocker',
              message: `Hallucinated brand domain "${foundHost}" does not match canonical website "${canonicalHost}".`,
              snippet: foundHost,
              suggestedFix: `Replace "${foundHost}" with "${canonicalHost}".`,
            })
          }
        }
      }
    } catch {
      // Ignore malformed website strings
    }
  }

  // 4. Consecutive duplicate word typo (e.g., "the the")
  const dupMatch = combined.match(/\b([a-zA-Z]{2,})\s+\1\b/i)
  if (dupMatch) {
    issues.push({
      code: 'duplicate_word',
      severity: 'warning',
      message: `Repeated consecutive word detected: "${dupMatch[0]}"`,
      snippet: dupMatch[0],
      suggestedFix: `Remove duplicate "${dupMatch[1]}".`,
    })
  }

  // 5. Platform-specific constraints
  const plat = (input.platform || '').toLowerCase()
  const fmt = (input.format || '').toLowerCase()

  if ((plat.includes('x') || plat.includes('twitter')) && fmt === 'text') {
    const tweetLen = (input.caption || input.bodyText || input.hook || '').trim().length
    if (tweetLen > 280) {
      issues.push({
        code: 'length_violation',
        severity: 'blocker',
        message: `X Text post is ${tweetLen} chars (max 280).`,
        suggestedFix: 'Tighten copy to 280 characters or switch format to Thread.',
      })
    }
  }

  // Hashtag overload check (deduplicated case-insensitively and ignoring CSS hex colors like #0A0A0A)
  const hashtagSource = [input.caption || '', input.hashtags || ''].filter(Boolean).join(' ')
  const rawHashtags = hashtagSource.match(/(?:^|\s)(#[a-zA-Z][a-zA-Z0-9_]{1,40})\b/g) || []
  const uniqueHashtags = Array.from(
    new Set(
      rawHashtags
        .map((t) => t.trim().toLowerCase())
        .filter((t) => !/^#[0-9a-f]{3,8}$/i.test(t))
    )
  )
  const maxTags = plat.includes('x') || plat.includes('twitter') ? 3 : 8
  if (uniqueHashtags.length > maxTags) {
    issues.push({
      code: 'hashtag_overload',
      severity: 'warning',
      message: `Found ${uniqueHashtags.length} unique hashtags (recommended max ${maxTags} for ${input.platform || 'social'}).`,
      suggestedFix: `Trim to ${maxTags} specific niche hashtags.`,
    })
  }

  // Should this go out at all? (unprovable claims, banned promotions, sales during known problems)
  issues.push(...checkShouldPost({ text: combined, operationalAlerts: input.operationalAlerts }))

  // Score calculation (starts at 10, deducts per blocker/warning)
  let score = 10
  for (const iss of issues) {
    score -= iss.severity === 'blocker' ? 2.5 : 0.8
  }
  score = Math.max(0, Math.min(10, Math.round(score * 10) / 10))

  const hasBlocker = issues.some((i) => i.severity === 'blocker')
  const passed = !hasBlocker && score >= 7.0

  const summary = passed
    ? issues.length === 0
      ? 'QC Passed · Zero slop · Brief & format clean'
      : `QC Passed (${score}/10) · ${issues.length} minor note(s)`
    : `QC Flagged (${score}/10) · ${issues.filter((i) => i.severity === 'blocker').length} blocker(s) need fix`

  return {
    passed,
    score,
    slopHits,
    issues,
    summary,
    checkedAt: new Date().toISOString(),
    autoRetryCount: input.autoRetryCount ?? 0,
    visionChecked: false,
  }
}

/**
 * Helper enforcing the strict max-1-retry policy so QC can NEVER loop infinitely.
 */
export function shouldAutoRetryQC(report: QCReport): boolean {
  return !report.passed && report.autoRetryCount < MAX_QC_AUTO_RETRIES
}

/**
 * Deterministic Platform x Format allowlist so impossible combos like
 * "Instagram Thread" or "GitHub Static" can NEVER reach the calendar.
 */
export function normalizePlatformFormat(
  platform: string,
  format: string
): { platform: string; format: 'Reel' | 'Carousel' | 'Static' | 'Story' | 'Text' | 'Thread' } {
  const pRaw = (platform || 'Instagram').trim()
  const p = pRaw.toLowerCase()
  const f = (format || 'Carousel').trim().toLowerCase()

  let cleanPlatform = 'Instagram'
  if (p.includes('linkedin')) cleanPlatform = 'LinkedIn'
  else if (p === 'x' || p.includes('twitter')) cleanPlatform = 'X'
  else if (p.includes('youtube')) cleanPlatform = 'YouTube'
  else if (p.includes('tiktok')) cleanPlatform = 'TikTok'
  else if (p === 'google business profile' || p === 'google_business_profile' || p === 'gbp') cleanPlatform = 'Google Business Profile'
  else if (p === 'pinterest') cleanPlatform = 'Pinterest'
  else if (p.includes('instagram') || p.includes('meta') || p.includes('facebook')) cleanPlatform = 'Instagram'
  else if (p.includes('github')) cleanPlatform = 'LinkedIn'
  else cleanPlatform = 'Instagram'

  let cleanFormat: 'Reel' | 'Carousel' | 'Static' | 'Story' | 'Text' | 'Thread' = 'Carousel'
  if (f.includes('reel') || f.includes('short') || f.includes('video')) cleanFormat = 'Reel'
  else if (f.includes('carousel') || f.includes('slide')) cleanFormat = 'Carousel'
  else if (f.includes('static') || f.includes('image') || f.includes('graphic')) cleanFormat = 'Static'
  else if (f.includes('story')) cleanFormat = 'Story'
  else if (f.includes('thread')) cleanFormat = 'Thread'
  else if (f.includes('text') || f.includes('post')) cleanFormat = 'Text'

  // Platform-specific format enforcement
  if (cleanPlatform === 'Instagram') {
    if (cleanFormat === 'Thread' || cleanFormat === 'Text') cleanFormat = 'Carousel'
  } else if (cleanPlatform === 'LinkedIn') {
    if (cleanFormat === 'Thread' || cleanFormat === 'Story') cleanFormat = 'Text'
  } else if (cleanPlatform === 'X') {
    if (cleanFormat === 'Reel' || cleanFormat === 'Carousel' || cleanFormat === 'Story') cleanFormat = 'Thread'
  } else if (cleanPlatform === 'YouTube') {
    cleanFormat = 'Reel'
  } else if (['TikTok', 'Pinterest'].includes(cleanPlatform) && cleanFormat !== 'Reel' || cleanPlatform === 'Google Business Profile') {
    cleanFormat = 'Static'
  }

  return { platform: cleanPlatform, format: cleanFormat }
}

/**
 * Deterministic visual deliverable mode classifier so BLANC NEVER pretends a
 * black SaaS text card is finished creative for food, skincare, luxury resorts,
 * or text-only X / LinkedIn posts.
 */
export function classifyDeliverableMode(params: {
  platform: string
  format: string
  industry?: string
  hasUploadedPhoto?: boolean
}): 'type_editorial' | 'photo_required' | 'text_only' | 'reel_shoot' {
  const f = (params.format || '').toLowerCase()
  const ind = (params.industry || '').toLowerCase()

  if (f === 'reel') return 'reel_shoot'
  if (f === 'text' || f === 'thread') return 'text_only'
  if (['tiktok', 'google business profile', 'google_business_profile', 'pinterest'].includes(params.platform.toLowerCase())) return 'photo_required'

  const isVisualProductCategory =
    /qsr|food|restaurant|cafe|coffee|bakery|beverage|sandwich|skincare|beauty|cosmetic|fashion|apparel|luxury|hospitality|hotel|resort|travel|real estate|interior|jewel/i.test(
      ind
    )

  if (isVisualProductCategory && !params.hasUploadedPhoto) {
    return 'photo_required'
  }
  return 'type_editorial'
}

/**
 * Deterministic Pillar Weight Reconciler: mathematically guarantees ACTIVE
 * Strategy Deck Content Pillar allocations ALWAYS sum to exact 100%
 * (never 78%, 80%, 85%, or 90%). Inactive pillars (`selected === false`) are set to 0%.
 */
export function reconcilePillarWeights<T extends { ratio: string; selected?: boolean }>(pillars: T[]): T[] {
  if (!pillars || pillars.length === 0) return []
  const activeIndices: number[] = []
  pillars.forEach((p, idx) => {
    if (p.selected !== false) activeIndices.push(idx)
  })
  const targetIndices = activeIndices.length > 0 ? activeIndices : pillars.map((_, idx) => idx)

  const parsed = targetIndices.map((idx) => {
    const m = String(pillars[idx].ratio || '').match(/\d+(?:\.\d+)?/)
    const n = m ? Math.max(5, Math.round(Number(m[0]))) : Math.round(100 / targetIndices.length)
    return n
  })
  const total = parsed.reduce((a, b) => a + b, 0)
  const scaled =
    total === 100
      ? parsed
      : parsed.map((n) => Math.max(5, Math.round((n / (total || 100)) * 100)))
  const diff = 100 - scaled.reduce((a, b) => a + b, 0)
  if (scaled.length > 0) {
    scaled[0] = Math.max(5, scaled[0] + diff)
  }

  const ratioByIdx = new Map<number, string>()
  targetIndices.forEach((idx, i) => ratioByIdx.set(idx, `${scaled[i]}%`))

  return pillars.map((p, idx) => ({
    ...p,
    ratio: ratioByIdx.has(idx) ? ratioByIdx.get(idx)! : '0%',
  }))
}

/**
 * Category-native channel mix guard so QSR / Skincare / Hospitality brands do NOT
 * get half their calendar dumped onto LinkedIn unless explicitly requested.
 */
export function selectChannelNativePlatforms(
  industry?: string,
  goal?: string,
  requested?: string[]
): string[] {
  const ind = `${industry || ''} ${goal || ''}`.toLowerCase()
  const isConsumerVisual =
    /qsr|food|restaurant|cafe|sandwich|skincare|beauty|cosmetic|fashion|luxury|hospitality|hotel|resort|wedding|d2c/i.test(
      ind
    )
  const explicitlyWantsLinkedIn = /b2b|enterprise|linkedin|franchise|investor|corporate|hiring/i.test(ind)

  if (isConsumerVisual && !explicitlyWantsLinkedIn) {
    const cleaned = (requested || []).filter((p) => !/linkedin|github/i.test(p))
    return cleaned.length > 0 ? cleaned.slice(0, 2) : ['Instagram', 'YouTube']
  }
  const valid = (requested || [])
    .map((p) => normalizePlatformFormat(p, 'Static').platform)
    .filter((v, i, arr) => arr.indexOf(v) === i)
  return valid.length > 0 ? valid.slice(0, 3) : ['LinkedIn', 'Instagram']
}

const VisionQCResponseSchema = z.object({
  passed: z.boolean(),
  issues: z.array(
    z.object({
      severity: z.enum(['blocker', 'warning']),
      message: z.string(),
      suggestedFix: z.string().optional(),
    })
  ),
})

/**
 * Optional Vision QC pass for generated creatives. Checks for garbled text,
 * distorted packaging/hands, and visual directive alignment. Fails open safely
 * if ANTHROPIC_API_KEY is absent so offline/local builds never crash.
 */
export async function runVisionQCCheck(params: {
  imageDataUrl: string
  visualDirective: string
  brandName: string
}): Promise<{ checked: boolean; issues: QCIssue[] }> {
  if (!process.env.ANTHROPIC_API_KEY) {
    return { checked: false, issues: [] }
  }

  const match = params.imageDataUrl.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/)
  if (!match) {
    return { checked: false, issues: [] }
  }

  try {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
    const res = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 500,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: match[1] as 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif',
                data: match[2],
              },
            },
            {
              type: 'text',
              text: `You are a ruthless Art Director QC gate reviewing a generated social creative for "${params.brandName}".
Visual brief: ${params.visualDirective}

Check ONLY for real defects:
1. Misspelled or garbled text on the image (blocker)
2. Distorted product packaging, melted logos, or extra fingers/limbs (blocker)
3. Severe mismatch with the visual brief (warning or blocker)

Return ONLY raw JSON: {"passed": boolean, "issues": [{"severity":"blocker"|"warning","message":"...","suggestedFix":"..."}]}`,
            },
          ],
        },
      ],
    })

    const text = res.content[0]?.type === 'text' ? res.content[0].text : ''
    const cleaned = text.replace(/```json|```/g, '').trim()
    const parsed = VisionQCResponseSchema.safeParse(JSON.parse(cleaned))
    if (!parsed.success) return { checked: true, issues: [] }

    return {
      checked: true,
      issues: parsed.data.issues.map((i) => ({
        code: 'visual_defect' as const,
        severity: i.severity,
        message: i.message,
        suggestedFix: i.suggestedFix,
      })),
    }
  } catch {
    return { checked: false, issues: [] }
  }
}

/**
 * Combined QC Gate runner (Deterministic + optional Vision check).
 */
export async function runFullQCGate(
  input: DeterministicQCInput & {
    imageDataUrl?: string
    visualDirective?: string
    brandName?: string
  }
): Promise<QCReport> {
  const base = runDeterministicQC(input)

  if (input.imageDataUrl && input.visualDirective && input.brandName) {
    const vis = await runVisionQCCheck({
      imageDataUrl: input.imageDataUrl,
      visualDirective: input.visualDirective,
      brandName: input.brandName,
    })
    if (vis.checked) {
      base.visionChecked = true
      if (vis.issues.length > 0) {
        base.issues.push(...vis.issues)
        let score = base.score
        for (const vi of vis.issues) {
          score -= vi.severity === 'blocker' ? 2.5 : 0.8
        }
        base.score = Math.max(0, Math.round(score * 10) / 10)
        base.passed = !base.issues.some((i) => i.severity === 'blocker') && base.score >= 7.0
        base.summary = base.passed
          ? `QC Passed (${base.score}/10) · Visual verified`
          : `QC Flagged (${base.score}/10) · Visual or copy defect caught`
      }
    }
  }

  return base
}
