// Other versions of a post's caption, so the owner can read each full option before choosing it.
// Same facts as the current caption; only the opening and rhythm change.
import { callZdrChat } from './zdr-provider'
import { ANTI_SLOP_CONSTITUTION, NO_DASH_SYSTEM_RULE } from './text-hygiene'
import { cleanCaptionOption } from './post-copy'

export { cleanCaptionOption }

export interface CaptionOptionsInput {
  brandName: string
  industry: string
  tone?: string[]
  platform: string
  format: string
  topic: string
  caption: string
  rules?: string[]
}

const OPTIONS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['thinking', 'options'],
  properties: {
    thinking: { type: 'string' },
    options: { type: 'array', items: { type: 'string' } },
  },
} as const

export function captionOptionsRequest(input: CaptionOptionsInput): string {
  return [
    `Brand: ${input.brandName}. What it sells: ${input.industry}.`,
    input.tone?.length ? `Voice: ${input.tone.join(', ')}.` : '',
    `Post: ${input.platform} ${input.format}. Topic: ${input.topic}`,
    input.rules?.length ? `The owner's rules (always follow):\n- ${input.rules.slice(0, 20).join('\n- ')}` : '',
    `Current caption:\n"""\n${input.caption.slice(0, 2200)}\n"""`,
    'Think first about two genuinely different angles, then write exactly 2 other complete, ready-to-post versions of this caption.',
    'Each version must be the actual publishable post text only. NEVER include "Angle:", "Option 1:", "Version 1:", or any strategist notes.',
    'Each version takes a clearly different angle, opening, and rhythm, not the same text lightly reworded.',
    'Use only facts, numbers, names and products already in the current caption. Add no new claims, prices or results.',
    'Keep about the same length and hashtags. Write like a person, for this platform.',
  ].filter(Boolean).join('\n\n')
}

/** Keeps up to 2 usable, distinct full versions with all "Angle:" notes stripped. */
export function parseCaptionOptions(raw: string, current: string): string[] {
  const start = raw.indexOf('{'), end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return []
  let data: unknown
  try { data = JSON.parse(raw.slice(start, end + 1)) } catch { return [] }
  const options = (data as { options?: unknown }).options
  if (!Array.isArray(options)) return []
  const seen = new Set([current.trim()])
  const out: string[] = []
  for (const item of options) {
    if (typeof item !== 'string') continue
    const text = cleanCaptionOption(item)
    if (text.length < 20 || seen.has(text)) continue
    seen.add(text)
    out.push(text)
    if (out.length === 2) break
  }
  return out
}

export async function writeCaptionOptions(input: CaptionOptionsInput): Promise<string[]> {
  if (!input.caption.trim()) return []
  const res = await callZdrChat({
    job: 'caption_options',
    system: `You are BLANC's copywriter. You write social captions that sound like the brand, never like AI. Never output "Angle:" notes or meta commentary.\n\n${ANTI_SLOP_CONSTITUTION}\n\n${NO_DASH_SYSTEM_RULE}`,
    user: captionOptionsRequest(input),
    jsonSchema: OPTIONS_SCHEMA as unknown as Record<string, unknown>,
    maxTokens: 2200,
    temperature: 0.85,
  })
  return parseCaptionOptions(res.text, input.caption)
}
