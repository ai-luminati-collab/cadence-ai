/**
 * Global Text Hygiene Engine
 *
 * Non-negotiable product rule: Cadence NEVER emits em-dashes or en-dashes
 * anywhere in UI copy, prompts, research dossiers, strategy decks, calendars,
 * captions, or chat replies.
 */

export const NO_DASH_SYSTEM_RULE =
  'STRICT PUNCTUATION RULE: NEVER use em-dashes or en-dashes anywhere in your output. Use commas, colons, periods, or parentheses instead.'

export function hasLongDash(text: string): boolean {
  return /[\u2014\u2013]/.test(text)
}

/**
 * Cleanly replace every em-dash and en-dash with natural punctuation.
 */
export function stripLongDashes(text: string): string {
  if (!text || !hasLongDash(text)) return text
  return text
    .replace(/\s*[\u2014\u2013]\s*/g, ', ')
    .replace(/([.,:;!?])\s*,\s*/g, '$1 ')
    .replace(/\(\s*,\s*/g, '(')
    .replace(/\s+([.,:;!?])/g, '$1')
    .replace(/ {2,}/g, ' ')
    .trim()
}

/**
 * Recursively sanitize every string value inside a JSON-compatible object/array.
 */
export function sanitizeObjectNoDashes<T>(value: T): T {
  if (typeof value === 'string') {
    return stripLongDashes(value) as unknown as T
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeObjectNoDashes(item)) as unknown as T
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizeObjectNoDashes(v)
    }
    return out as T
  }
  return value
}
