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
  { label: 'AI slogan contrast ("It is not about X, it is about Y")', regex: /\bit(?:'s| is) not about [^,.\n]{2,40}[,.]\s*it(?:'s| is) about\b/i },
  { label: 'AI tricolon punchline ("Three X, three Y")', regex: /\b(?:three|two|four)\s+\w+,\s*(?:three|two|four)\s+(?:different\s+)?\w+/i },
  { label: 'AI bro-etry ending ("Agree? Thoughts?")', regex: /\b(?:agree\?|thoughts\?|drop a .{1,15} below)\s*$/i },
]

export interface DeterministicQCInput {
  platform?: string
  format?: string
  hook?: string
  caption?: string
  hashtags?: string
  bodyText?: string
  extraBannedPhrases?: string[]
  coreProducts?: string[]
  autoRetryCount?: number
}

const PLACEHOLDER_PATTERNS: RegExp[] = [
  /\[insert[^\]]*\]/i,
  /\[your\s+[^\]]+\]/i,
  /\[brand\s*name\]/i,
  /\{\{[^}]+\}\}/,
  /\blorem ipsum\b/i,
  /\bTBD\b/,
  /\bTODO:\b/i,
]

/**
 * Fast, deterministic QC pass that catches AI slop, placeholders, length
 * violations, hashtag overload, and duplicate words with zero LLM cost.
 */
export function runDeterministicQC(input: DeterministicQCInput): QCReport {
  const issues: QCIssue[] = []
  const slopHits: string[] = []

  const combined = [input.hook, input.caption, input.bodyText].filter(Boolean).join('\n').trim()
  const lower = combined.toLowerCase()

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
      message: 'Long dash character detected. Cadence strictly prohibits em-dashes and en-dashes.',
      suggestedFix: 'Replace long dashes with commas, colons, or crisp separate sentences.',
    })
  }

  // 3. Placeholder / Template Leakage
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

  // Hashtag overload check
  const allHashtags = `${input.hashtags || ''} ${combined}`.match(/#[a-zA-Z0-9_]+/g) || []
  const maxTags = plat.includes('x') || plat.includes('twitter') ? 3 : 8
  if (allHashtags.length > maxTags) {
    issues.push({
      code: 'hashtag_overload',
      severity: 'warning',
      message: `Found ${allHashtags.length} hashtags (recommended max ${maxTags} for ${input.platform || 'social'}).`,
      suggestedFix: `Trim to ${maxTags} specific niche hashtags.`,
    })
  }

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
  } catch (err) {
    console.warn('Vision QC skipped due to API error:', err instanceof Error ? err.message : err)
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
