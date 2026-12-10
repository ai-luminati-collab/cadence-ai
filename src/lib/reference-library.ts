import fs from 'node:fs'
import path from 'node:path'
import type { PictureLayout } from './image-profile'

export type ReferenceKind = 'photo' | 'graphic' | 'carousel_cover' | 'quote' | 'product' | 'editorial' | 'reel_cover'

export interface ReferenceLibraryEntry {
  id: string
  source: string
  storagePath?: string
  kind: ReferenceKind
  industry: string
  layout: PictureLayout
  layoutNotes: string
  background: string
  colours: string
  energy: string
  setting: string
  light: string
  framing: string
  people: string
  avoid: string
  mood: string
  scrollStop: string
  vibeCluster: string
  tags: string[]
}

const LIBRARY_FILE = path.join(process.cwd(), 'src/knowledge-base/reference-library/entries.json')
let cachedEntries: ReferenceLibraryEntry[] | null = null
let cachedMtime = 0

export function readReferenceLibrary(): ReferenceLibraryEntry[] {
  try {
    const stat = fs.statSync(LIBRARY_FILE)
    if (cachedEntries && cachedMtime === stat.mtimeMs) return cachedEntries
    const parsed = JSON.parse(fs.readFileSync(LIBRARY_FILE, 'utf8'))
    if (!Array.isArray(parsed)) return []
    cachedEntries = parsed.filter((item): item is ReferenceLibraryEntry => Boolean(item && typeof item.id === 'string' && typeof item.scrollStop === 'string'))
    cachedMtime = stat.mtimeMs
    return cachedEntries
  } catch {
    return []
  }
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'over', 'your', 'brand', 'brands',
  'post', 'posts', 'image', 'visual', 'feel', 'style', 'look', 'only', 'when', 'needs', 'not',
  'are', 'was', 'has', 'have', 'one', 'two', 'more', 'very', 'some', 'such', 'like', 'real',
])

const SECTOR_FAMILIES: Array<{ name: string; terms: RegExp }> = [
  { name: 'tech', terms: /\b(saas|software|ai|app|apps|productivity|developer|api|tech|fintech|tool|utility|reading|desktop|cloud|b2b|startup|digital|design)\b/i },
  { name: 'luxury', terms: /\b(luxury|jewellery|jewelry|fashion|skincare|beauty|fragrance|cosmetics|apparel|watch|accessories|editorial|boutique)\b/i },
  { name: 'food', terms: /\b(food|drink|coffee|cafe|bakery|restaurant|qsr|beverage|fmcg|snack|tea|wine|kitchen|dining|culinary)\b/i },
  { name: 'home', terms: /\b(home|interior|kitchen|architecture|furniture|decor|real estate|hospitality|hotel|studio|ceramic|craft)\b/i },
  { name: 'health', terms: /\b(health|wellness|pharma|medical|fitness|supplement|nutrition|sport|running|athleisure)\b/i },
  { name: 'auto', terms: /\b(auto|automotive|car|mobility|bike|hardware|electronics|audio|camera|industrial|consumer)\b/i },
]

function tokenize(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(token => token.length >= 3 && !STOPWORDS.has(token))
}

export function sectorFamilies(text: string): Set<string> {
  const out = new Set<string>()
  for (const family of SECTOR_FAMILIES) {
    if (family.terms.test(text)) out.add(family.name)
  }
  return out
}

const OFF_SECTOR_SUBJECTS: Record<string, RegExp> = {
  food: /\b(car|cars|electric vehicle|ev\b|automotive|garage|motorcycle|truck|suv|sedan|dashboard|software|saas|fintech|crypto|smartphone app|laptop screen)\b/i,
  luxury: /\b(car|cars|electric vehicle|automotive|garage|truck|suv|saas|dashboard|spreadsheet|fast food|burger)\b/i,
  health: /\b(car|cars|electric vehicle|automotive|garage|truck|suv|fast food|cocktail|alcohol)\b/i,
  home: /\b(car|cars|electric vehicle|automotive|motorcycle|truck|suv|saas|crypto)\b/i,
  tech: /\b(sourdough|pastry|croissant|bakery|cupcake|lipstick|perfume bottle)\b/i,
}

/**
 * Strictly selects Taste Swipe reference entries that fit the brand's industry.
 * Never returns incompatible-sector entries (e.g. an electric car for a bakery).
 */
export function selectIndustryTasteEntries(
  entries: ReferenceLibraryEntry[],
  params: { brandName?: string; industry?: string; goal?: string }
): ReferenceLibraryEntry[] {
  const brandSignal = [params.industry, params.brandName, params.goal].filter(Boolean).join(' ')
  const brandFamilies = sectorFamilies(brandSignal)
  if (brandFamilies.size === 0) return entries

  const matched: ReferenceLibraryEntry[] = []
  const neutral: ReferenceLibraryEntry[] = []

  for (const entry of entries) {
    const haystack = [entry.industry, entry.setting, entry.scrollStop, entry.layoutNotes, ...entry.tags].join(' ')
    // Reject obvious off-sector subjects (e.g. cars/garages for food/bakery)
    let blockedSubject = false
    for (const fam of brandFamilies) {
      const rx = OFF_SECTOR_SUBJECTS[fam]
      if (rx && rx.test(haystack)) {
        blockedSubject = true
        break
      }
    }
    if (blockedSubject) continue

    const entryFamilies = sectorFamilies([entry.industry, entry.setting, ...entry.tags].join(' '))
    const overlaps = [...entryFamilies].some(f => brandFamilies.has(f))
    if (overlaps) {
      matched.push(entry)
    } else if (entryFamilies.size === 0) {
      neutral.push(entry)
    }
    // Incompatible sector (entryFamilies.size > 0 && !overlaps) is strictly excluded.
  }

  return [...matched, ...neutral]
}

function preferredKinds(format?: string, productPhoto?: boolean): Set<ReferenceKind> {
  const f = (format || '').toLowerCase()
  if (f.includes('carousel')) return new Set<ReferenceKind>(['carousel_cover', 'editorial', 'graphic', 'photo'])
  if (f.includes('reel') || f.includes('video')) return new Set<ReferenceKind>(['reel_cover', 'editorial', 'photo'])
  if (productPhoto) return new Set<ReferenceKind>(['product', 'photo', 'editorial'])
  return new Set<ReferenceKind>(['photo', 'editorial', 'graphic', 'product', 'quote'])
}

export function matchReferenceExamples(params: {
  industry?: string
  format?: string
  platform?: string
  feel?: string
  stylePatterns?: string
  productPhoto?: boolean
  limit?: number
  entries?: ReferenceLibraryEntry[]
}): ReferenceLibraryEntry[] {
  const pool = params.entries ?? readReferenceLibrary()
  if (!pool.length) return []

  const limit = Math.max(1, Math.min(params.limit ?? 4, 6))
  const industryTokens = new Set(tokenize(params.industry || ''))
  const industryFamilies = sectorFamilies(params.industry || '')
  const styleTokens = new Set(tokenize([params.feel || '', params.stylePatterns || ''].join(' ')))
  const kinds = preferredKinds(params.format, params.productPhoto)
  const isCarousel = /carousel/i.test(params.format || '')

  const scored = pool.map(entry => {
    let score = 0
    if (kinds.has(entry.kind)) score += 4
    if (isCarousel && entry.kind === 'carousel_cover') score += 3
    if (params.productPhoto && entry.kind === 'product') score += 4

    const entryIndustryTokens = tokenize(entry.industry)
    for (const token of entryIndustryTokens) {
      if (industryTokens.has(token)) score += 5
    }
    const entryFamilies = sectorFamilies([entry.industry, entry.setting, ...entry.tags].join(' '))
    let familyMatch = false
    for (const fam of industryFamilies) {
      if (entryFamilies.has(fam)) {
        score += 4
        familyMatch = true
      }
    }
    if (industryFamilies.size > 0 && entryFamilies.size > 0 && !familyMatch) {
      score -= 3
    }
    if (industryFamilies.has('tech')) {
      const uiHaystack = [entry.layoutNotes, entry.setting, entry.framing, entry.scrollStop, ...entry.tags].join(' ')
      if (/\b(phone|smartphone|app screen|mobile ui|dashboard|interface|mockup|call-to-action|cta|checkmark|icons?|step-by-step|success message|payment terminal|laptop screen|computer screen|monitor)\b/i.test(uiHaystack)) {
        score -= 14
      }
      if (entry.kind === 'graphic' || entry.kind === 'quote') {
        score -= 6
      } else if (entry.kind === 'photo' || entry.kind === 'editorial') {
        score += 3
      }
    }

    if (styleTokens.size > 0) {
      const styleHaystack = new Set(tokenize([
        entry.mood, entry.colours, entry.light, entry.framing, entry.background,
        entry.energy, entry.vibeCluster, ...entry.tags,
      ].join(' ')))
      let overlap = 0
      for (const token of styleTokens) {
        if (styleHaystack.has(token)) overlap++
      }
      score += Math.min(overlap * 2, 10)
    }

    if (entry.scrollStop.length >= 25 && entry.light && entry.framing) score += 1
    return { entry, score }
  })

  // Greedily pick top entries while encouraging diversity across vibe clusters and layouts.
  const picked: ReferenceLibraryEntry[] = []
  const usedClusters = new Set<string>()
  const usedLayouts = new Set<string>()
  const remaining = [...scored]

  while (picked.length < limit && remaining.length > 0) {
    let bestIdx = 0
    let bestAdjusted = -Infinity
    for (let i = 0; i < remaining.length; i++) {
      const candidate = remaining[i]
      let adjusted = candidate.score
      if (usedClusters.has(candidate.entry.vibeCluster)) adjusted -= 3
      if (usedLayouts.has(candidate.entry.layout)) adjusted -= 2
      if (adjusted > bestAdjusted || (adjusted === bestAdjusted && candidate.entry.id < remaining[bestIdx].entry.id)) {
        bestAdjusted = adjusted
        bestIdx = i
      }
    }
    const [chosen] = remaining.splice(bestIdx, 1)
    picked.push(chosen.entry)
    usedClusters.add(chosen.entry.vibeCluster)
    usedLayouts.add(chosen.entry.layout)
  }

  return picked
}

/** Formats matched reference entries as concise written craft examples for the Art Director (never brand names or URLs). */
export function formatReferenceExamples(entries: ReferenceLibraryEntry[]): string {
  if (!entries.length) return ''
  const cut = (v: string, max: number) => (v || '').trim().slice(0, max)
  return entries.map((entry, idx) => {
    const parts = [
      `${idx + 1}. [${entry.kind} | ${entry.layout} | ${entry.vibeCluster}]`,
      entry.framing && `Framing: ${cut(entry.framing, 90)}.`,
      entry.light && `Light: ${cut(entry.light, 70)}.`,
      entry.colours && `Colours: ${cut(entry.colours, 70)}.`,
      entry.mood && `Mood: ${cut(entry.mood, 50)}.`,
      entry.scrollStop && `Why it stops the scroll: ${cut(entry.scrollStop, 140)}`,
    ].filter(Boolean)
    return parts.join(' ')
  }).join('\n')
}

export function libraryVibeClusters(entries = readReferenceLibrary()) {
  const grouped = new Map<string, ReferenceLibraryEntry[]>()
  for (const entry of entries) {
    const list = grouped.get(entry.vibeCluster) || []
    list.push(entry)
    grouped.set(entry.vibeCluster, list)
  }
  return [...grouped.entries()]
    .map(([cluster, list]) => ({
      cluster,
      count: list.length,
      sampleMoods: [...new Set(list.map(e => e.mood).filter(Boolean))].slice(0, 4),
      sampleLights: [...new Set(list.map(e => e.light).filter(Boolean))].slice(0, 3),
    }))
    .sort((a, b) => b.count - a.count)
}

export function libraryLayoutDistribution(entries = readReferenceLibrary()) {
  const counts: Record<PictureLayout, number> = {
    'top-left': 0,
    'bottom-band': 0,
    split: 0,
    'big-number': 0,
    quote: 0,
  }
  for (const entry of entries) {
    if (entry.layout in counts) counts[entry.layout]++
  }
  return counts
}
