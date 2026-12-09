import type { BrandData, BrandInfo, BrandVisualKit } from '@/stores/brand'
import type { ImageProfile } from '@/lib/image-profile'
import type { BrandKitColour, TasteAnswer } from '@/lib/onboarding-contracts'
import { stripLongDashes } from '@/lib/text-hygiene'

/** Generous character limit for a formatted Brand Kit passed to agents before summarising. */
export const BRAND_KIT_MAX_CHARS = 4000

/** Keep palette synced with colours so studio components and renderers read identical hexes. */
export function syncVisualKitPalette(kit: BrandVisualKit): BrandVisualKit {
  if (!kit.colours || kit.colours.length === 0) return kit
  return {
    ...kit,
    palette: kit.colours.map((c) => c.hex).filter(Boolean),
  }
}

/**
 * Formats the full Brand Kit for the copywriter, art director, and checker.
 * Never silently truncates to 220 characters; only summarises when the whole kit
 * exceeds maxChars, and logs whenever summarisation occurs.
 */
export function formatBrandKitForAgent(
  kit?: BrandVisualKit | null,
  opts?: { maxChars?: number; scope?: 'copy' | 'art' | 'checker' | 'all' }
): string {
  if (!kit) return ''
  const maxChars = opts?.maxChars ?? BRAND_KIT_MAX_CHARS
  const scope = opts?.scope ?? 'all'
  const lines: string[] = []

  if (kit.colours && kit.colours.length > 0) {
    const desc = kit.colours
      .map((c: BrandKitColour) => `${c.hex} (${c.job}${c.note ? `: ${stripLongDashes(c.note)}` : ''})`)
      .join(', ')
    lines.push(`Colours: ${desc}`)
  } else if (kit.palette && kit.palette.length > 0) {
    lines.push(`Colours: ${kit.palette.join(', ')}`)
  }

  if (kit.font) {
    lines.push(`Font: ${stripLongDashes(kit.font)}`)
  }

  if (kit.logoDataUrl || kit.logoName) {
    const place = kit.logoPlacement ? ` (${stripLongDashes(kit.logoPlacement)})` : ''
    lines.push(`Logo: provided${place}`)
  }

  if (kit.voice) {
    const voiceParts: string[] = []
    if (kit.voice.oneLine?.trim()) voiceParts.push(stripLongDashes(kit.voice.oneLine.trim()))
    if (kit.voice.useWords?.length) voiceParts.push(`Words to use: ${kit.voice.useWords.map(stripLongDashes).join(', ')}`)
    if (kit.voice.neverWords?.length) voiceParts.push(`Words never to use: ${kit.voice.neverWords.map(stripLongDashes).join(', ')}`)
    if (voiceParts.length > 0) lines.push(`Voice: ${voiceParts.join('. ')}`)
  }

  if (kit.rules && kit.rules.length > 0) {
    const cleanRules = kit.rules.map((r) => stripLongDashes(r.trim())).filter(Boolean)
    if (cleanRules.length > 0) {
      lines.push(`Rules:\n${cleanRules.map((r) => `- ${r}`).join('\n')}`)
    }
  }

  if (kit.externalBrief?.trim()) {
    lines.push(`Art direction brief: ${stripLongDashes(kit.externalBrief.trim())}`)
  }

  if (kit.missing && kit.missing.length > 0 && scope !== 'art') {
    lines.push(`Not provided yet (do not invent): ${kit.missing.map(stripLongDashes).join('; ')}`)
  }

  const full = lines.join('\n').trim()
  if (!full || full.length <= maxChars) return full

  // Summarise cleanly when the kit is genuinely very long, keeping every section represented.
  const originalLength = full.length
  const summarisedParts: string[] = []
  let budget = maxChars - 80
  for (const line of lines) {
    if (budget <= 0) break
    if (line.length <= budget) {
      summarisedParts.push(line)
      budget -= line.length + 1
    } else if (budget > 60) {
      summarisedParts.push(line.slice(0, budget - 3).trimEnd() + '...')
      budget = 0
    }
  }
  const summarised = summarisedParts.join('\n')
  console.info(
    '[BLANC:brand-kit]',
    JSON.stringify({ event: 'summarised', scope, originalLength, finalLength: summarised.length, limit: maxChars })
  )
  return summarised
}

export interface TasteTraits {
  energy: 'calm' | 'bold'
  mix: 'graphics' | 'people' | 'balance'
  faces: 'none' | 'real'
  colours: 'warm' | 'cool' | 'light' | 'dark'
}

export interface TasteSummary {
  traits: TasteTraits
  summaryLine: string
  profilePatch: Pick<ImageProfile, 'feel' | 'people' | 'settings' | 'avoid'>
}

function topTag(weighted: Array<{ value: string; weight: number }>): string {
  const counts = new Map<string, number>()
  for (const item of weighted) {
    const key = (item.value || '').trim().toLowerCase()
    if (!key) continue
    counts.set(key, (counts.get(key) || 0) + item.weight)
  }
  let best = ''
  let bestScore = -Infinity
  for (const [k, score] of counts.entries()) {
    if (score > bestScore) {
      bestScore = score
      best = k
    }
  }
  return best
}

export function formatTasteSummaryLine(traits: TasteTraits): string {
  const energyWord = traits.energy === 'calm' ? 'Calm' : 'Bold'
  const mixWord =
    traits.mix === 'graphics' ? 'mostly graphic' : traits.mix === 'people' ? 'people-led' : 'a mix of graphics and people'
  const faceWord = traits.faces === 'none' ? 'no faces' : 'real faces'
  const colourWord =
    traits.colours === 'warm'
      ? 'warm colours'
      : traits.colours === 'cool'
        ? 'cool colours'
        : traits.colours === 'dark'
          ? 'dark tones'
          : 'light, airy tones'
  return `${energyWord}, ${mixWord}, ${faceWord}, ${colourWord}`
}

/**
 * Turns taste swipe answers into structured traits, a one-line summary,
 * and an ImageProfile patch (feel, people, settings, avoid).
 */
export function summariseTasteAnswers(
  answers: TasteAnswer[],
  overrides?: Partial<TasteTraits>
): TasteSummary {
  const positives = answers.filter((a) => a.answer === 'love' || a.answer === 'like')
  const negatives = answers.filter((a) => a.answer === 'no')
  const weighted = (key: string) =>
    positives
      .map((a) => ({ value: a.tags[key] || '', weight: a.answer === 'love' ? 2 : 1 }))
      .filter((x) => x.value)

  const energyTag = topTag(weighted('energy'))
  const mixTag = topTag(weighted('mix'))
  const facesTag = topTag(weighted('faces'))
  const coloursTag = topTag(weighted('colours'))
  const bgTag = topTag(weighted('background'))
  const moodTag = topTag(weighted('mood'))
  const lightTag = topTag(weighted('light'))
  const framingTag = topTag(weighted('framing'))
  const settingTag = topTag(weighted('setting'))

  const inferredTraits: TasteTraits = {
    energy: /bold|kinetic|loud|vivid|high/i.test(energyTag + ' ' + moodTag) ? 'bold' : 'calm',
    mix:
      mixTag === 'graphics' || mixTag === 'people' || mixTag === 'balance'
        ? mixTag
        : /no people|graphic|object|still/i.test(topTag(weighted('people')))
          ? 'graphics'
          : 'balance',
    faces:
      facesTag === 'real' || facesTag === 'none'
        ? facesTag
        : /real|face|portrait|person/i.test(topTag(weighted('people')))
          ? 'real'
          : 'none',
    colours: /dark|moody|charcoal|black|night/i.test(bgTag + ' ' + coloursTag)
      ? 'dark'
      : /cool|blue|slate|silver|teal/i.test(coloursTag)
        ? 'cool'
        : /warm|cream|amber|sand|terracotta|gold|honey/i.test(coloursTag + ' ' + bgTag)
          ? 'warm'
          : 'light',
  }

  const traits: TasteTraits = { ...inferredTraits, ...overrides }
  const summaryLine = formatTasteSummaryLine(traits)

  const rejectedFeels = Array.from(
    new Set(
      negatives
        .map((a) => a.tags.mood || a.tags.energy || a.tags.avoid || '')
        .map((s) => s.trim())
        .filter(Boolean)
    )
  ).slice(0, 4)

  const feelParts = [
    summaryLine,
    moodTag && `mood: ${moodTag}`,
    lightTag && `light: ${lightTag}`,
    framingTag && `framing: ${framingTag}`,
  ].filter(Boolean)

  const peopleLine =
    traits.faces === 'none'
      ? traits.mix === 'graphics'
        ? 'No people or faces; focus on graphics, objects, and textures'
        : 'No close-up faces; use hands, objects, or calm graphic framing'
      : 'Real, natural people in authentic moments'

  const avoidParts = [
    traits.faces === 'none' ? 'close-up faces and stock portraits' : '',
    traits.energy === 'calm' ? 'loud neon or cluttered layouts' : 'flat generic corporate templates',
    ...rejectedFeels,
  ].filter(Boolean)

  return {
    traits,
    summaryLine,
    profilePatch: {
      feel: feelParts.join('; '),
      people: peopleLine,
      settings: settingTag || (traits.mix === 'graphics' ? 'clean graphic layouts and studio surfaces' : 'real everyday spaces'),
      avoid: Array.from(new Set(avoidParts)).join(', '),
    },
  }
}

/**
 * Returns true if the brand already completed onboarding (either the new flow via finishedAt,
 * or a brand created before this change whose research was already approved / onboarded).
 */
export function isOnboardingComplete(brand?: BrandData | null): boolean {
  if (!brand) return false
  if (brand.brandInfo?.onboarding?.finishedAt) return true
  if (!brand.brandInfo?.onboarding && (brand.researchVerified || brand.hasOnboarded)) return true
  return false
}

/**
 * Extracts previously saved taste traits from imageProfile.feel so edits made via
 * "Change" (e.g. flipping Calm to Bold) stay intact when revisiting the summary.
 */
export function parseTasteTraitsFromFeel(feel?: string): Partial<TasteTraits> {
  if (!feel) return {}
  const lead = feel.split(';')[0]?.trim().toLowerCase() || ''
  if (!lead) return {}
  const out: Partial<TasteTraits> = {}
  if (lead.startsWith('bold,') || lead === 'bold') out.energy = 'bold'
  else if (lead.startsWith('calm,') || lead === 'calm') out.energy = 'calm'

  if (lead.includes('mostly graphic')) out.mix = 'graphics'
  else if (lead.includes('people-led')) out.mix = 'people'
  else if (lead.includes('mix of graphics and people')) out.mix = 'balance'

  if (lead.includes('no faces')) out.faces = 'none'
  else if (lead.includes('real faces')) out.faces = 'real'

  if (lead.includes('warm colours')) out.colours = 'warm'
  else if (lead.includes('cool colours')) out.colours = 'cool'
  else if (lead.includes('dark tones')) out.colours = 'dark'
  else if (lead.includes('light, airy tones')) out.colours = 'light'

  return out
}

/**
 * Builds the single playback sentence for Step 8.
 */
export function buildPlaybackSentence(brand: BrandData): string {
  const name = brand.brandInfo?.name || 'Your brand'
  const voice = brand.visualKit?.voice?.oneLine?.trim()
  const savedFeel = brand.brandInfo?.imageProfile?.feel?.split(';')[0]?.trim()
  const taste = savedFeel
    ? savedFeel.toLowerCase()
    : brand.brandInfo?.tasteAnswers?.length
      ? summariseTasteAnswers(brand.brandInfo.tasteAnswers).summaryLine.toLowerCase()
      : ''
  const platforms = (brand.brandInfo?.platforms || []).filter(Boolean)
  const approvedComps = (brand.brandInfo?.competitorHandles || [])
    .filter((c) => Boolean(c.approvedAt))
    .map((c) => c.name)
    .filter(Boolean)

  const joinHuman = (items: string[]) => {
    if (items.length <= 1) return items[0] || ''
    if (items.length === 2) return `${items[0]} and ${items[1]}`
    return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
  }

  const parts: string[] = []
  const cleanVoice = voice ? voice.replace(/\.$/, '').charAt(0).toLowerCase() + voice.replace(/\.$/, '').slice(1) : ''
  if (cleanVoice) parts.push(cleanVoice)
  if (taste) {
    let cleanTaste = taste.replace(', no faces', ' with no faces').replace(', real faces', ' with real faces')
    if (cleanVoice && /^(calm|bold),\s*/i.test(cleanTaste)) {
      const leadWord = cleanTaste.split(',')[0].trim().toLowerCase()
      if (cleanVoice.toLowerCase().includes(leadWord)) {
        cleanTaste = cleanTaste.replace(/^(calm|bold),\s*/i, '')
      }
    }
    if (cleanTaste) parts.push(cleanTaste)
  }
  if (platforms.length > 0) parts.push(`posting on ${joinHuman(platforms)}`)
  if (approvedComps.length > 0) parts.push(`watching ${joinHuman(approvedComps)}`)

  const summary = parts.length > 0 ? parts.join(', ') : 'ready to plan your posts'
  return `${name}: ${summary}. Right?`
}

/**
 * Returns the exact platforms ticked by the owner in BrandInfo.platforms (BLA-19).
 * Falls back to `fallback` only when the owner has not chosen any platforms yet.
 */
export function resolveBrandPlatforms(
  brandInfo?: Pick<BrandInfo, 'platforms'> | null,
  fallback: string[] = ['LinkedIn', 'Instagram']
): string[] {
  const chosen = (brandInfo?.platforms || [])
    .map((p) => p.trim())
    .filter(Boolean)
  if (chosen.length === 0) return fallback
  return Array.from(new Set(chosen))
}
