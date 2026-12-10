// Contract section 5 voice hygiene for BLANC v1 Phase 3.
// Short sentences, first person ("I"), contractions, plain words, zero AI clichés or emojis.

import { stripLongDashes } from '@/lib/text-hygiene'

export const BANNED_WORDS = [
  'delve',
  'seamless',
  'elevate',
  'unlock',
  'game-changing',
  'ultra',
  'leverage',
  'empower',
  'journey',
  'robust',
  'cutting-edge',
  'ai-powered',
] as const

export const BANNED_PHRASES = [
  "i'd be happy to help",
  'i’d be happy to help',
  'great question',
  'certainly',
  'insight:',
  'pro tip:',
  '[hypothesis - verify]',
  'an unexpected error occurred',
  'checking...',
  'checking…',
  'checking & wiring',
  'blanc autonomous os',
  'zero auto-approvals',
  'enter live workspace',
  'approve all and send to the designer',
  'brief my team & build presentation',
  '3d brand brain',
] as const

export const EMOJI_IN_VOICE_RE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|[0-9#*]\uFE0F?\u20E3/u

const wordPattern = new RegExp(
  `\\b(${BANNED_WORDS.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?:s|ed|ing|ly)?\\b`,
  'i',
)

export function findVoiceViolations(text: string, options: { isError?: boolean } = {}): string[] {
  const issues: string[] = []
  const trimmed = text.trim()
  if (!trimmed) return issues

  const lower = trimmed.toLowerCase()
  const matchedWord = trimmed.match(wordPattern)
  if (matchedWord) {
    issues.push(`Banned word: "${matchedWord[0]}"`)
  }
  for (const phrase of BANNED_PHRASES) {
    if (lower.includes(phrase)) {
      issues.push(`Banned phrase: "${phrase}"`)
    }
  }
  if (EMOJI_IN_VOICE_RE.test(trimmed)) {
    issues.push('Emoji in BLANC text')
  }
  if (options.isError && trimmed.includes('!')) {
    issues.push('Exclamation mark in error message')
  }
  return issues
}

/**
 * Cleans dynamic external or model-sourced snippets before placing them inside BLANC prompts/notes.
 * Removes emojis, long dashes, bracketed labels, and replaces banned buzzwords with plain equivalents.
 */
export function cleanBlancText(raw: string): string {
  if (!raw) return ''
  let text = stripLongDashes(raw)
    .replace(/\[Hypothesis\s*-\s*verify\]\s*/gi, '')
    .replace(/\b(?:Insight|Pro tip)\s*:\s*/gi, '')
    .replace(/\p{Extended_Pictographic}|\p{Regional_Indicator}|[0-9#*]\uFE0F?\u20E3|\uFE0F/gu, '')
    .replace(/\bdelve(?:s|d|ing)?\s+into\b/gi, 'look into')
    .replace(/\bdelve(?:s|d|ing)?\b/gi, 'look')
    .replace(/\bseamless(?:ly)?\b/gi, 'smooth')
    .replace(/\belevate(?:s|d|ing)?\b/gi, 'improve')
    .replace(/\bunlock(?:s|ed|ing)?\b/gi, 'open up')
    .replace(/\bgame-changing\b/gi, 'useful')
    .replace(/\bultra[-\s]?/gi, 'very ')
    .replace(/\bleverage(?:s|d|ing)?\b/gi, 'use')
    .replace(/\bempower(?:s|ed|ing)?\b/gi, 'help')
    .replace(/\bjourney(?:s)?\b/gi, 'path')
    .replace(/\brobust\b/gi, 'steady')
    .replace(/\bcutting-edge\b/gi, 'modern')
    .replace(/\bAI-powered\b/gi, 'automated')
    .replace(/\bCertainly[!,.]?\s*/gi, '')
    .replace(/\bGreat question[!,.]?\s*/gi, '')
    .replace(/\bI['’]d be happy to help[!,.]?\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim()

  const startedUpper = /^[A-Z]/.test(raw.replace(/^\[[^\]]*\]\s*/, '').replace(/^(?:Insight|Pro tip)\s*:\s*/i, '').trim())
  text = text.replace(/\s+([.,?!;:])/g, '$1')
  if (startedUpper && text.length > 0 && /^[a-z]/.test(text)) {
    text = text.charAt(0).toUpperCase() + text.slice(1)
  }
  return text
}

export function formatHonestEta(etaSeconds?: number): string {
  if (!etaSeconds || etaSeconds <= 0) return 'ready now'
  if (etaSeconds < 15) return `about ${Math.max(1, Math.ceil(etaSeconds))} seconds`
  if (etaSeconds < 90) return 'about a minute'
  const mins = Math.round(etaSeconds / 60)
  return `about ${mins} minutes`
}

export function isVerifiedHttpsUrl(url: string | undefined | null): url is string {
  if (!url || typeof url !== 'string') return false
  try {
    const parsed = new URL(url.trim())
    return parsed.protocol === 'https:' && parsed.hostname.includes('.') && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

export function extractUrlsFromQuestion(q: { why?: string; prompt?: string }): string[] {
  const combined = `${q.why || ''} ${q.prompt || ''}`
  const matches = combined.match(/https:\/\/[^\s<>)"']+/g) || []
  return matches.map((u) => u.replace(/[.,;:!?]+$/, '')).filter(isVerifiedHttpsUrl)
}
