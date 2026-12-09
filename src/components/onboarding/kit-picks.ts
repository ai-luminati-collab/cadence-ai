// Ready-made choices for the one-question-per-screen brand kit.
// Every brand gets the same kinds of options, built from its own drafted colours, font and voice.
import type { BrandKitColour, BrandKitVoice } from '@/lib/onboarding-contracts'

export type KitScreen = 'logo' | 'colours' | 'font' | 'voice' | 'rules'
export const KIT_SCREENS: Array<{ id: KitScreen; question: string; help: string }> = [
  { id: 'logo', question: 'Is this your logo?', help: 'Keep it, replace it, or add product photos.' },
  { id: 'colours', question: 'Which colours feel like you?', help: 'Pick one. Each is shown on a sample post.' },
  { id: 'font', question: 'Which font fits?', help: 'Pick one for headlines on every post.' },
  { id: 'voice', question: 'Which of these sounds like you?', help: 'Pick the caption closest to how you talk.' },
  { id: 'rules', question: 'Anything BLANC should always or never do?', help: 'Tap the ones that apply. Add your own below.' },
]

export interface PaletteOption {
  id: string
  label: string
  colours: BrandKitColour[]
}

const HEX = /^#[0-9a-f]{6}$/i
const clean = (hex?: string) => (hex && HEX.test(hex.trim()) ? hex.trim().toUpperCase() : undefined)

function channels(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
function toHex(rgb: number[]) {
  return '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase()
}
function mix(a: string, b: string, amountOfB: number) {
  const x = channels(a)
  const y = channels(b)
  return toHex(x.map((v, i) => v + (y[i] - v) * amountOfB))
}
export function lightness(hex: string) {
  const [r, g, b] = channels(hex).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function saturation(hex: string) {
  const v = channels(hex).map((c) => c / 255)
  return Math.max(...v) - Math.min(...v)
}
const readableOn = (bg: string) => (lightness(bg) > 0.4 ? '#141414' : '#FFFFFF')

/** The brand's main colour: the accent, else the headline colour, else the most colourful one. */
export function brandAccent(colours: BrandKitColour[] = []): string {
  const valid = colours.filter((c) => clean(c.hex))
  const byJob = (job: BrandKitColour['job']) => valid.find((c) => c.job === job && saturation(c.hex) > 0.15)?.hex
  const vivid = [...valid].sort((a, b) => saturation(b.hex) - saturation(a.hex))[0]?.hex
  return clean(byJob('accent') || byJob('headline') || (vivid && saturation(vivid) > 0.15 ? vivid : undefined)) || '#2B4BFF'
}

export function paletteOptions(colours: BrandKitColour[] = []): PaletteOption[] {
  const accent = brandAccent(colours)
  const ink = clean(colours.find((c) => c.job === 'text')?.hex) || '#141414'
  const inkIsDark = lightness(ink) < 0.2
  const darkInk = inkIsDark ? ink : '#141414'
  const options: PaletteOption[] = []
  const valid = colours.filter((c) => clean(c.hex)).map((c) => ({ ...c, hex: clean(c.hex)! }))
  if (valid.length >= 2) options.push({ id: 'website', label: 'From your website', colours: valid })
  options.push({
    id: 'light', label: 'Light and clean',
    colours: [
      { hex: '#FFFFFF', job: 'background' }, { hex: darkInk, job: 'text' }, { hex: darkInk, job: 'headline' }, { hex: accent, job: 'accent' },
    ],
  })
  options.push({
    id: 'soft', label: 'Soft colour',
    colours: [
      { hex: mix(accent, '#FFFFFF', 0.88), job: 'background' }, { hex: darkInk, job: 'text' },
      { hex: mix(accent, '#000000', lightness(accent) > 0.4 ? 0.55 : 0.15), job: 'headline' }, { hex: accent, job: 'accent' },
    ],
  })
  options.push({
    id: 'dark', label: 'Dark and calm',
    colours: [
      { hex: '#111111', job: 'background' }, { hex: '#E9E9E9', job: 'text' }, { hex: '#FFFFFF', job: 'headline' },
      { hex: lightness(accent) < 0.08 ? mix(accent, '#FFFFFF', 0.45) : accent, job: 'accent' },
    ],
  })
  options.push({
    id: 'bold', label: 'Bold colour',
    colours: [
      { hex: accent, job: 'background' }, { hex: readableOn(accent), job: 'text' }, { hex: readableOn(accent), job: 'headline' },
      { hex: readableOn(accent) === '#FFFFFF' ? '#141414' : '#FFFFFF', job: 'accent' },
    ],
  })
  return options.slice(0, 4)
}

export const pick = (colours: BrandKitColour[], job: BrandKitColour['job'], fallback: string) =>
  colours.find((c) => c.job === job)?.hex || fallback

export function samePalette(a: BrandKitColour[] = [], b: BrandKitColour[] = []) {
  const key = (list: BrandKitColour[]) => list.map((c) => `${c.job}:${c.hex.toUpperCase()}`).join('|')
  return key(a) === key(b)
}

export interface FontOption {
  family: string
  label: string
}

export function fontOptions(current?: string, matched?: string): FontOption[] {
  const base: FontOption[] = [
    { family: 'Plus Jakarta Sans', label: 'Clean and modern' },
    { family: 'Fraunces', label: 'Editorial and warm' },
    { family: 'Bricolage Grotesque', label: 'Bold with character' },
    { family: 'IBM Plex Sans', label: 'Precise and technical' },
  ]
  const own = [current, matched].filter((f): f is string => Boolean(f && f.trim()))
  const ownOptions = own.map((family) => ({ family, label: family === matched ? 'From your website' : 'Your current font' }))
  const seen = new Set<string>()
  return [...ownOptions, ...base].filter((o) => {
    const k = o.family.toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  }).slice(0, 4)
}

export interface VoiceOption {
  id: string
  label: string
  oneLine: string
  sample: string
}

export function voiceOptions(brandName: string, drafted?: BrandKitVoice): VoiceOption[] {
  const name = brandName.trim() || 'we'
  const options: VoiceOption[] = [
    {
      id: 'calm', label: 'Calm and clear', oneLine: 'Calm, plain and specific. Short sentences, one idea at a time, no hype.',
      sample: `One small change that gives you back an hour a week. Here is how ${name} does it.`,
    },
    {
      id: 'bold', label: 'Bold and direct', oneLine: 'Bold and direct. Says the point first, uses strong verbs, never waffles.',
      sample: 'Stop doing this by hand. There is a faster way, and it takes one click.',
    },
    {
      id: 'warm', label: 'Warm and friendly', oneLine: 'Warm and friendly, like a helpful friend. Simple words, a little humour, never cheesy.',
      sample: `We built ${name} for the days when everything feels like too much. Here is a little help.`,
    },
    {
      id: 'expert', label: 'Expert and precise', oneLine: 'Expert and precise. Explains how things work, uses real numbers only when they are known.',
      sample: 'Three things worth checking before you choose a tool. Most people miss the second one.',
    },
  ]
  const own = drafted?.oneLine?.trim()
  if (own && !options.some((o) => o.oneLine === own)) {
    return [{ id: 'website', label: 'From your website', oneLine: own, sample: own }, ...options.slice(0, 3)]
  }
  return options
}

export const RULE_SUGGESTIONS: string[] = [
  'Lead with one clear benefit',
  'End with one simple next step',
  'Use real numbers only when we have them',
  'Never use exclamation marks',
  'No emojis in headlines',
  'Never promise results we cannot prove',
  'No buzzwords like revolutionary or game-changer',
  'Never mention competitors by name',
]
