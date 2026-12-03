/**
 * Global Text Hygiene & Anti-AI-Slop Writing Constitution
 *
 * Enforces two non-negotiable product standards across every LLM call and UI surface:
 * 1. ZERO em-dashes or en-dashes anywhere.
 * 2. Plainspoken, concrete human writing with ZERO AI copywriting cadence tells.
 */

export const NO_DASH_SYSTEM_RULE =
  'STRICT PUNCTUATION RULE: NEVER use em-dashes or en-dashes anywhere in your output. Use commas, colons, periods, or parentheses instead.'

export const ANTI_SLOP_CONSTITUTION = `ANTI-AI-SLOP WRITING RULES (STRICT):
1. Write like a grounded founder or senior strategist talking to a smart peer. Plain English, concrete facts, zero theater.
2. NEVER use AI copywriting cadence tells:
   - NO negative parallelisms ("Not X. Y.", "It is not about X, it is about Y.", "Not just a...", "More than just...").
   - NO antithetical aphorism pairs ("X is the floor. Y is the ceiling.", "Speed is free. Proof is the product.").
   - NO rule-of-three slogan sign-offs ("One line, two ICPs, zero compromise.", "Three incumbents, three different lies.").
   - NO melodramatic agency jargon ("caught in the act", "weaponize", "supercharge", "elevate", "seamless", "game-changer", "unleash", "delve", "unlock", "10x", "tapestry", "testament").
3. NEVER invent unverified features, product capabilities, pricing, or stats not provided by the user or verified research.
4. Keep presentation slide copy tight and scannable (2 to 3 crisp sentences max per narrative block, never a 150-word wall of text).
5. ZERO em-dashes or en-dashes anywhere.`

// Posts are public. The ICP list decides which problem a post solves; it is not copy.
export const AUDIENCE_REACH_RULE = `AUDIENCE REACH (posts are public: everyone in the feed sees them, not only the target segments):
- The target ICPs tell you which problem to pick. They are not words to put in the post.
- Write about the problem the ICPs share, in words anyone with that problem recognises (for example "client files that cannot leave your own servers", not "hospitals").
- Never name a sector, job title or type of organisation in the hook, the cover slide, the image text or the first caption line.
- In the body, a sector may appear only as one of two or more examples ("a clinic, a law firm or a bank"), never as the only reader.
- Never say or imply that a sector or named organisation uses the brand unless a saved fact says so.`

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
