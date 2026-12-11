import type { BrandInfo, BrandVisualKit } from '@/stores/brand'

/** App and software brands should use real screenshots of their products. */
export function isScreenProductBrand(industry: string): boolean {
  return /\b(apps?|saas|software|ai|mac|ios|android|productivity|developer|api)\b/i.test(industry || '')
}

export type PictureLayout = 'top-left' | 'bottom-band' | 'split' | 'big-number' | 'quote'
export type Placement = { layout: PictureLayout; textSpace: string }
export interface SceneDiagnostics {
  criticCopy?: number
  criticBrand?: number
  criticNote?: string
  rewritten: boolean
  elapsedMs: number
  timedOut?: boolean
}
const sceneDiagnosticsMap = new WeakMap<object, SceneDiagnostics>()
export function recordSceneDiagnostics(scene: object, diagnostics: SceneDiagnostics) {
  sceneDiagnosticsMap.set(scene, diagnostics)
}
export function getSceneDiagnostics(scene?: object | null): SceneDiagnostics | undefined {
  return scene ? sceneDiagnosticsMap.get(scene) : undefined
}
export interface ImageProfile {
  palette: { background: string; accent: string; ink: string }
  font: string
  logos: string[]
  feel: string
  people: string
  settings: string
  avoid: string
  lessons: string[]
  history: string[]
  learnedThrough?: string
}

export const DEFAULT_PALETTE = {
  background: '#141518',
  accent: '#d6c8b2',
  ink: '#f7f5f0',
} as const

export function imageProfile(info: Partial<BrandInfo>, kit?: BrandVisualKit | null, patterns = ''): ImageProfile {
  const old = info.imageProfile
  const normHex = (x?: string): string | null => {
    if (!x || !/^#([a-f0-9]{3}|[a-f0-9]{6})$/i.test(x.trim())) return null
    const clean = x.trim()
    return clean.length === 4 ? '#' + [...clean.slice(1)].map(c => c + c).join('') : clean
  }
  const jobHex = (jobs: string[]): string | null => {
    const match = kit?.colours?.find(c => jobs.includes(c.job) && normHex(c.hex))
    return match ? normHex(match.hex) : null
  }
  const rawList = kit?.colours?.length
    ? kit.colours.map(c => c.hex)
    : kit?.palette?.length
      ? kit.palette
      : [info.primaryColorHex, info.secondaryColorHex, ...info.additionalColors || []]
  const colours = rawList.map(normHex).filter((x): x is string => Boolean(x))
  const field = (name: string) => patterns.split('; ').find(x => x.startsWith(name + ': '))?.slice(name.length + 2)
  const rawLogos = [
    kit?.logoDataUrl,
    ...(info.brandLogos || []).map(l => l.url),
    ...(old?.logos || []),
  ].filter((x): x is string => Boolean(x && x.trim()))
  const dedupedLogos = Array.from(new Set(rawLogos))
  return {
    ...old,
    palette: {
      background: jobHex(['background']) || colours[0] || old?.palette.background || DEFAULT_PALETTE.background,
      accent: jobHex(['accent']) || colours[1] || old?.palette.accent || DEFAULT_PALETTE.accent,
      ink: jobHex(['text', 'headline']) || colours[2] || old?.palette.ink || DEFAULT_PALETTE.ink,
    },
    font: kit?.font || info.headingFont || old?.font || 'Arial',
    logos: dedupedLogos,
    feel: patterns || kit?.externalBrief || old?.feel || info.visualDirective || '',
    people: field('people') || old?.people || 'Only when the action needs someone',
    settings: field('setting') || old?.settings || info.industry || '',
    avoid: field('avoid') || old?.avoid || 'Stock poses, invented packaging and screen text',
    history: old?.history || [], lessons: old?.lessons || [],
  }
}

export function hasCustomPalette(profile?: ImageProfile): boolean {
  if (!profile?.palette) return false
  return !(
    profile.palette.background.toLowerCase() === DEFAULT_PALETTE.background &&
    profile.palette.accent.toLowerCase() === DEFAULT_PALETTE.accent &&
    profile.palette.ink.toLowerCase() === DEFAULT_PALETTE.ink
  ) && !(
    profile.palette.background.toLowerCase() === '#17212d' &&
    profile.palette.accent.toLowerCase() === '#ffc979' &&
    profile.palette.ink.toLowerCase() === '#fffaf1'
  )
}

/** Natural-language visual hints safe to send to an image model (never raw JSON, font names, or empty arrays). */
export function profileStyleHints(profile?: ImageProfile): string {
  if (!profile) return ''
  const parts: string[] = []
  const feel = (profile.feel || '').trim().replace(/\s+/g, ' ').slice(0, 420)
  if (feel) parts.push(`visual feel: ${feel}`)
  if (hasCustomPalette(profile)) {
    parts.push(`brand palette cues: dominant ${profile.palette.background}, accent ${profile.palette.accent}, light tone ${profile.palette.ink}`)
  }
  const settings = (profile.settings || '').trim().slice(0, 140)
  if (settings) parts.push(`setting cues: ${settings}`)
  const people = (profile.people || '').trim().slice(0, 140)
  if (people && !/^only when the action needs someone$/i.test(people)) parts.push(`people: ${people}`)
  const avoid = (profile.avoid || '').trim().slice(0, 180)
  if (avoid && !/^stock poses, invented packaging and screen text$/i.test(avoid)) parts.push(`avoid: ${avoid}`)
  return parts.join('; ')
}

// Describe the files without leaking addresses or putting base64 into the model context.
export function describeProfile(profile?: ImageProfile) {
  if (!profile) return ''
  return JSON.stringify({
    ...(hasCustomPalette(profile) ? { palette: profile.palette } : { palette: 'not set yet; choose natural tones that suit this brand and moment' }),
    font: profile.font,
    logos: profile.logos.length,
    feel: profile.feel.slice(0, 900),
    people: profile.people,
    settings: profile.settings,
    avoid: profile.avoid,
    ...(profile.lessons.length ? { lessons: profile.lessons.slice(-6) } : {}),
    ...(profile.history.length ? { history: profile.history.slice(-6) } : {}),
  })
}
