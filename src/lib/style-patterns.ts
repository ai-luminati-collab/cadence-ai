// Reads the owner's style references for the patterns they share, so pictures take inspiration
// from them instead of copying them. The references never reach the image model as pictures.
import { createHash } from 'node:crypto'
import OpenAI from 'openai'
import { reserveAutomaticModelCall } from './agents/ai-budget'
import { getZdrConfig, stripReasoningTags } from './zdr-provider'

const DEFAULT_VISION_MODEL = 'mistral-small-3.2-24b-instruct-2506'
const MAX_REFS = 6
const cache = new Map<string, string>()

export const STYLE_PATTERN_FIELDS = ['background', 'colours', 'energy', 'setting', 'light', 'framing', 'people', 'avoid', 'mood'] as const

const READER_PROMPT = `These are a brand's style references. Do not describe any single image.
Find the PATTERNS they share, so a designer can make new pictures with the same feel without copying any of them.
If a reference is an app screen, website or document, take only its colour theme, background treatment and mood. Never describe the screen, its layout, buttons or words.
Ignore all text, fonts, logos and UI.
Reply with JSON only, one short phrase per key:
{"thinking":"brief visual rationale","people":"people or no people","avoid":"what would clash","background":"","colours":"","energy":"how still or dynamic: movement, angles, motion","setting":"what surrounds the subject","light":"","framing":"crop, distance, negative space","mood":""}`

const usable = (url: string) =>
  /^https:\/\//i.test(url) ? !/\.svg(\?|$)/i.test(url) : /^data:image\/(png|jpe?g|webp);base64,/i.test(url)

/** Turns the reader's JSON into one line for the image prompt. Pure, so it can be tested. */
export function stylePatternBrief(raw: string): string {
  const match = raw.match(/\{[\s\S]*\}/)
  if (!match) return ''
  let parsed: Record<string, unknown>
  try { parsed = JSON.parse(match[0]) } catch { return '' }
  const parts = STYLE_PATTERN_FIELDS
    .map(key => [key, typeof parsed[key] === 'string' ? (parsed[key] as string).replace(/\s+/g, ' ').trim().slice(0, 140) : ''] as const)
    .filter(([, value]) => value && !/^(none|n\/a|unknown)\.?$/i.test(value))
    .map(([key, value]) => `${key}: ${value}`)
  return parts.length >= 3 ? parts.join('; ') : ''
}

/** One vision call per set of references, cached for the life of the server instance. Empty string when unreadable. */
export async function readStylePatterns(urls: string[]): Promise<string> {
  const refs = urls.filter(url => typeof url === 'string' && usable(url)).slice(0, MAX_REFS)
  if (!refs.length) return ''
  const key = createHash('sha256').update(refs.join('\n')).digest('hex')
  const known = cache.get(key)
  if (known !== undefined) return known
  const cfg = getZdrConfig()
  if (!cfg) return ''
  try {
    const model = process.env.SCALEWAY_VISION_MODEL?.trim() || DEFAULT_VISION_MODEL
    await reserveAutomaticModelCall(cfg.provider, model, 16_384 * refs.length, 500)
    const client = new OpenAI({ apiKey: cfg.apiKey, baseURL: cfg.baseURL, timeout: 25_000, maxRetries: 0 })
    const res = await client.chat.completions.create({
      model,
      max_tokens: 500,
      temperature: 0,
      messages: [{ role: 'user', content: [
        { type: 'text', text: READER_PROMPT },
        ...refs.map(url => ({ type: 'image_url' as const, image_url: { url } })),
      ] }],
    })
    const brief = stylePatternBrief(stripReasoningTags(res.choices[0]?.message?.content || ''))
    if (brief) cache.set(key, brief)
    return brief
  } catch {
    return ''
  }
}
