/**
 * Hardened Brand Brain Curator Engine
 *
 * Implements the red-teamed self-learning rules cleanly and deterministically:
 * 1. Separates Unlimited Brand/Product Facts (retrieved dynamically per post)
 *    from Tight Active Voice & Style Rules (capped at 20 active rules).
 * 2. Net-Diff Buffer: collapses repeated saves on the same (postId, field) into
 *    1 net diff and triggers batch curation only after 5 distinct substantial edits.
 * 3. Deterministically Verifiable Proof Pills ONLY (never displays unverified claims).
 * 4. Conflict, 60-day Stale Rule, and 4-of-7 Objective Override Maintenance Audits.
 */

export interface BrainRuleEntry {
  id: string
  kind: 'fact' | 'constitution' | 'rule' | 'lesson' | 'audience_trait' | 'user_preference' | 'plan_rationale'
  polarity: 'do' | 'avoid' | 'neutral'
  statement: string
  scope?: 'permanent' | 'platform' | 'campaign'
  platform?: string
  expiresAt?: string | null
  lastAppliedAt?: string | null
  overrideCount?: number
  createdAt?: string
  status?: 'active' | 'proposed' | 'retired'
}

export interface NetDiffRecord {
  key: string // `${postId}:${field}`
  postId: string
  platform: string
  field: string
  originalText: string
  finalText: string
  changeRatio: number
  updatedAt: string
}

export interface VerifiedProofPill {
  ruleId: string
  label: string
  verificationMethod: 'word_limit' | 'banned_word_absent' | 'product_anchor' | 'no_emoji' | 'no_long_dash'
}

export interface BrainMaintenanceItem {
  id: string
  ruleId: string
  reason: 'stale_60d' | 'overridden_4x' | 'expiring_campaign' | 'over_cap'
  ruleStatement: string
  prompt: string
}

export const MAX_ACTIVE_VOICE_RULES = 20
export const NET_DIFF_BATCH_THRESHOLD = 5
export const MIN_SUBSTANTIAL_DIFF_RATIO = 0.15

/**
 * Partition Brand Brain into unlimited Facts (retrieved dynamically per topic)
 * vs. tight Global Voice Rules (strictly capped at MAX_ACTIVE_VOICE_RULES).
 */
export function partitionBrainMemory(
  rules: BrainRuleEntry[],
  topicContext = ''
): {
  relevantFacts: BrainRuleEntry[]
  activeVoiceRules: BrainRuleEntry[]
  overflowVoiceCount: number
} {
  const active = rules.filter((r) => r.status !== 'retired' && r.status !== 'proposed')
  const facts = active.filter((r) => r.kind === 'fact' || r.polarity === 'neutral')
  const voice = active.filter((r) => r.kind !== 'fact' && r.polarity !== 'neutral')

  const tokens = new Set(
    topicContext
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3)
  )

  const scoredFacts = facts
    .map((f) => {
      const fTokens = f.statement.toLowerCase().split(/[^a-z0-9]+/)
      const overlap = fTokens.reduce((acc, w) => acc + (tokens.has(w) ? 1 : 0), 0)
      return { fact: f, overlap }
    })
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, 6)
    .map((x) => x.fact)

  return {
    relevantFacts: scoredFacts,
    activeVoiceRules: voice.slice(0, MAX_ACTIVE_VOICE_RULES),
    overflowVoiceCount: Math.max(0, voice.length - MAX_ACTIVE_VOICE_RULES),
  }
}

/**
 * Compute normalized token difference ratio between original and edited text (0 to 1).
 */
export function computeDiffRatio(before: string, after: string): number {
  const a = before.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const b = after.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (a.length === 0 && b.length === 0) return 0
  if (a.length === 0 || b.length === 0) return 1
  const setA = new Set(a)
  const setB = new Set(b)
  let shared = 0
  for (const w of setA) {
    if (setB.has(w)) shared++
  }
  const union = new Set([...a, ...b]).size
  return union === 0 ? 0 : Math.round((1 - shared / union) * 100) / 100
}

/**
 * Upsert a net diff per `(postId, field)` so repeated saves on the same post
 * within a session collapse into ONE clean original -> final diff.
 */
export function upsertNetDiff(
  buffer: NetDiffRecord[],
  input: {
    postId: string
    platform: string
    field: string
    originalText: string
    finalText: string
  }
): { nextBuffer: NetDiffRecord[]; readyForBatchCuration: boolean } {
  const key = `${input.postId}:${input.field}`
  const existing = buffer.find((item) => item.key === key)
  const baselineOriginal = existing ? existing.originalText : input.originalText
  const changeRatio = computeDiffRatio(baselineOriginal, input.finalText)

  const record: NetDiffRecord = {
    key,
    postId: input.postId,
    platform: input.platform,
    field: input.field,
    originalText: baselineOriginal,
    finalText: input.finalText,
    changeRatio,
    updatedAt: new Date().toISOString(),
  }

  const nextBuffer = existing
    ? buffer.map((item) => (item.key === key ? record : item))
    : [...buffer, record]

  const substantialCount = nextBuffer.filter((d) => d.changeRatio >= MIN_SUBSTANTIAL_DIFF_RATIO).length
  return {
    nextBuffer,
    readyForBatchCuration: substantialCount >= NET_DIFF_BATCH_THRESHOLD,
  }
}

/**
 * Deterministically verify which active Brand Brain rules were genuinely
 * satisfied by a generated post draft. Returns ONLY verified proof pills
 * (never relies on unverified LLM self-reports).
 */
export function verifyAppliedBrainRules(params: {
  hook: string
  caption: string
  rules: BrainRuleEntry[]
  coreProducts?: string[]
}): VerifiedProofPill[] {
  const pills: VerifiedProofPill[] = []
  const hookWords = params.hook.trim().split(/\s+/).filter(Boolean).length
  const fullText = `${params.hook}\n${params.caption}`
  const lower = fullText.toLowerCase()

  for (const r of params.rules) {
    if (r.status === 'retired' || r.status === 'proposed') continue
    const stmt = r.statement.trim()
    const sLow = stmt.toLowerCase()

    // 1. Objective word-count cap rule (e.g., "under 12 words", "max 15 words")
    const wordCapMatch = sLow.match(/(?:under|below|max(?:imum)?|<=)\s*(\d{1,2})\s+words/)
    if (wordCapMatch && hookWords > 0 && hookWords <= Number(wordCapMatch[1])) {
      pills.push({
        ruleId: r.id,
        label: `Verified: ${stmt} (${hookWords} words)`,
        verificationMethod: 'word_limit',
      })
      continue
    }

    // 2. Objective banned-word rule (e.g., 'Never use the word "elevate"')
    const quotedBan = stmt.match(/(?:never|avoid|ban|don't)[^"']*["']([^"']{3,32})["']/i)
    if (quotedBan && !lower.includes(quotedBan[1].toLowerCase())) {
      pills.push({
        ruleId: r.id,
        label: `Verified: Banned phrase "${quotedBan[1]}" absent`,
        verificationMethod: 'banned_word_absent',
      })
      continue
    }

    // 3. No-emoji rule
    if (/(?:no|never|avoid)\s+emojis?/i.test(sLow)) {
      const hasEmoji = /\p{Extended_Pictographic}/u.test(fullText)
      if (!hasEmoji) {
        pills.push({
          ruleId: r.id,
          label: 'Verified: Zero emojis per Brain guardrail',
          verificationMethod: 'no_emoji',
        })
      }
    }
  }

  // 4. Verified product anchor presence
  if (params.coreProducts?.length) {
    const matchedProduct = params.coreProducts.find((prod) => prod.length >= 3 && lower.includes(prod.toLowerCase()))
    if (matchedProduct) {
      pills.push({
        ruleId: 'verified_product',
        label: `Verified Product Anchor: ${matchedProduct}`,
        verificationMethod: 'product_anchor',
      })
    }
  }

  // Return at most 2 crisp, strictly verified proof pills so UI never feels noisy
  return pills.slice(0, 2)
}

/**
 * Audit active rules for 60-day staleness, 4-of-7 objective overrides,
 * or campaign rules expiring within 24 hours.
 */
export function detectBrainMaintenanceItems(
  rules: BrainRuleEntry[],
  now = new Date()
): BrainMaintenanceItem[] {
  const items: BrainMaintenanceItem[] = []
  const nowMs = now.getTime()
  const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000
  const ONE_DAY_MS = 24 * 60 * 60 * 1000

  for (const r of rules) {
    if (r.status === 'retired' || r.status === 'proposed') continue

    if (typeof r.overrideCount === 'number' && r.overrideCount >= 4) {
      items.push({
        id: `maint_ov_${r.id}`,
        ruleId: r.id,
        reason: 'overridden_4x',
        ruleStatement: r.statement,
        prompt: `You overrode "${r.statement}" ${r.overrideCount} times recently. Retire or replace this rule?`,
      })
      continue
    }

    if (r.scope === 'campaign' && r.expiresAt) {
      const expMs = new Date(r.expiresAt).getTime()
      if (!Number.isNaN(expMs) && expMs - nowMs <= ONE_DAY_MS) {
        items.push({
          id: `maint_exp_${r.id}`,
          ruleId: r.id,
          reason: 'expiring_campaign',
          ruleStatement: r.statement,
          prompt: `Campaign rule "${r.statement}" expires soon. Extend 7 days or retire it?`,
        })
        continue
      }
    }

    const lastUsedStr = r.lastAppliedAt || r.createdAt
    if (lastUsedStr && r.kind !== 'constitution' && r.kind !== 'fact') {
      const lastMs = new Date(lastUsedStr).getTime()
      if (!Number.isNaN(lastMs) && nowMs - lastMs >= SIXTY_DAYS_MS) {
        items.push({
          id: `maint_stale_${r.id}`,
          ruleId: r.id,
          reason: 'stale_60d',
          ruleStatement: r.statement,
          prompt: `"${r.statement}" has not been used in over 60 days. Keep it or retire it permanently?`,
        })
      }
    }
  }

  return items.slice(0, 4)
}

/**
 * Detect potential semantic overlap/conflict between a candidate rule and active rules.
 */
export function findConflictingRule(
  candidateStatement: string,
  activeRules: BrainRuleEntry[]
): BrainRuleEntry | null {
  const candTokens = new Set(
    candidateStatement
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4)
  )
  if (candTokens.size === 0) return null

  const opposites: Array<[string, string]> = [
    ['short', 'long'],
    ['under', 'long'],
    ['under', 'over'],
    ['under', 'above'],
    ['concise', 'long'],
    ['brief', 'detailed'],
    ['never', 'always'],
    ['formal', 'casual'],
    ['humble', 'bold'],
    ['emoji', 'emojis'],
  ]

  for (const r of activeRules) {
    if (r.status === 'retired' || r.status === 'proposed') continue
    const rLow = r.statement.toLowerCase()
    const cLow = candidateStatement.toLowerCase()
    const rTokens = rLow.split(/[^a-z0-9]+/).filter((w) => w.length >= 4)
    const shared = rTokens.filter((t) => candTokens.has(t)).length

    const hasOppositePair = opposites.some(
      ([a, b]) => (rLow.includes(a) && cLow.includes(b)) || (rLow.includes(b) && cLow.includes(a))
    )

    if ((shared >= 2 && hasOppositePair) || shared >= 4) {
      return r
    }
  }
  return null
}
