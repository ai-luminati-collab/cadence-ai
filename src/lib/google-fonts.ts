import rawCatalog from './google-fonts.json' with { type: 'json' }

export type FontCategory = 'sans' | 'serif' | 'display' | 'mono'

export interface GoogleFontEntry {
  family: string
  category: FontCategory
  weights: number[]
}

export const GOOGLE_FONTS: GoogleFontEntry[] = rawCatalog as GoogleFontEntry[]

const BY_LOWER = new Map<string, GoogleFontEntry>(
  GOOGLE_FONTS.map((entry) => [entry.family.toLowerCase(), entry])
)

const POPULAR_ORDER = [
  'Funnel Display',
  'Funnel Sans',
  'Inter',
  'Plus Jakarta Sans',
  'DM Sans',
  'Playfair Display',
  'Newsreader',
  'Instrument Serif',
  'Lora',
  'Space Grotesk',
  'Manrope',
  'Outfit',
  'Work Sans',
  'Fraunces',
  'Bricolage Grotesque',
  'Libre Baskerville',
  'Cormorant Garamond',
  'JetBrains Mono',
  'IBM Plex Mono',
  'Syne',
]

const POPULAR_RANK = new Map(POPULAR_ORDER.map((name, idx) => [name.toLowerCase(), idx]))

/** Known commercial / system font -> closest free Google Font in the same category. */
const PAID_FONT_MATCHES: Record<string, { match: string; category: FontCategory }> = {
  circular: { match: 'Plus Jakarta Sans', category: 'sans' },
  'circular std': { match: 'Plus Jakarta Sans', category: 'sans' },
  'sf pro': { match: 'Inter', category: 'sans' },
  'sf pro display': { match: 'Inter', category: 'sans' },
  'sf pro text': { match: 'Inter', category: 'sans' },
  'helvetica neue': { match: 'Inter', category: 'sans' },
  helvetica: { match: 'Inter', category: 'sans' },
  'neue haas grotesk': { match: 'Inter', category: 'sans' },
  'proxima nova': { match: 'Montserrat', category: 'sans' },
  avenir: { match: 'Nunito Sans', category: 'sans' },
  'avenir next': { match: 'Nunito Sans', category: 'sans' },
  gotham: { match: 'Montserrat', category: 'sans' },
  futura: { match: 'Jost', category: 'sans' },
  gilroy: { match: 'Plus Jakarta Sans', category: 'sans' },
  satoshi: { match: 'DM Sans', category: 'sans' },
  sohne: { match: 'Inter', category: 'sans' },
  'gt america': { match: 'Work Sans', category: 'sans' },
  'gt walsheim': { match: 'Outfit', category: 'sans' },
  'graphik': { match: 'DM Sans', category: 'sans' },
  'apercu': { match: 'Space Grotesk', category: 'sans' },
  'aeonik': { match: 'Space Grotesk', category: 'sans' },
  'suisse intl': { match: 'Inter', category: 'sans' },
  'pp editorial new': { match: 'Instrument Serif', category: 'serif' },
  'editorial new': { match: 'Instrument Serif', category: 'serif' },
  'freight text': { match: 'Newsreader', category: 'serif' },
  'freight display': { match: 'Playfair Display', category: 'serif' },
  garamond: { match: 'EB Garamond', category: 'serif' },
  'adobe garamond': { match: 'EB Garamond', category: 'serif' },
  baskerville: { match: 'Libre Baskerville', category: 'serif' },
  didot: { match: 'Playfair Display', category: 'serif' },
  bodoni: { match: 'Bodoni Moda', category: 'serif' },
  caslon: { match: 'Libre Caslon Text', category: 'serif' },
  georgia: { match: 'Lora', category: 'serif' },
  'times new roman': { match: 'Newsreader', category: 'serif' },
  'canela': { match: 'Cormorant Garamond', category: 'serif' },
  'tiempos': { match: 'Newsreader', category: 'serif' },
  'sf mono': { match: 'JetBrains Mono', category: 'mono' },
  'berkeley mono': { match: 'IBM Plex Mono', category: 'mono' },
  'monaco': { match: 'JetBrains Mono', category: 'mono' },
  'menlo': { match: 'JetBrains Mono', category: 'mono' },
  'courier new': { match: 'Courier Prime', category: 'mono' },
  'druk': { match: 'Anton', category: 'display' },
  'cooper black': { match: 'Fraunces', category: 'display' },
}

const CATEGORY_DEFAULT: Record<FontCategory, string> = {
  sans: 'Plus Jakarta Sans',
  serif: 'Newsreader',
  display: 'Bricolage Grotesque',
  mono: 'JetBrains Mono',
}

export function findGoogleFont(family: string): GoogleFontEntry | undefined {
  const clean = family.replace(/['"]/g, '').trim().toLowerCase()
  if (!clean) return undefined
  return BY_LOWER.get(clean)
}

export function inferFontCategory(fontName: string, cssStack = ''): FontCategory {
  const hay = `${fontName} ${cssStack}`.toLowerCase()
  if (/\b(mono|code|courier|consolas|menlo|monaco)\b/.test(hay)) return 'mono'
  if (/\b(display|poster|condensed|grotesk display|black|script|hand)\b/.test(hay)) return 'display'
  if (/\b(serif|garamond|baskerville|georgia|times|didot|bodoni|caslon|editorial|canela|tiempos)\b/.test(hay) && !/\bsans-serif\b/.test(fontName.toLowerCase())) {
    return 'serif'
  }
  return 'sans'
}

export interface FontMatchResult {
  exact: boolean
  detectedFont: string
  matchedFont: string
  category: FontCategory
  note?: string
}

/**
 * Matches a website font name against the free Google Fonts catalog.
 * Exact matches preselect directly; paid/unlisted fonts return the closest
 * free Google Font in the same category with the exact plain-English note.
 */
export function matchWebsiteFont(detectedFont: string, cssStack = ''): FontMatchResult {
  const clean = detectedFont.replace(/['"]/g, '').trim()
  if (!clean) {
    return {
      exact: false,
      detectedFont: '',
      matchedFont: 'Inter',
      category: 'sans',
    }
  }

  const exact = findGoogleFont(clean)
  if (exact) {
    return {
      exact: true,
      detectedFont: clean,
      matchedFont: exact.family,
      category: exact.category,
    }
  }

  const mapped = PAID_FONT_MATCHES[clean.toLowerCase()]
  if (mapped && findGoogleFont(mapped.match)) {
    return {
      exact: false,
      detectedFont: clean,
      matchedFont: mapped.match,
      category: mapped.category,
      note: `Your site uses ${clean}. The closest free match is ${mapped.match}.`,
    }
  }

  const category = inferFontCategory(clean, cssStack)
  const fallback = CATEGORY_DEFAULT[category]
  return {
    exact: false,
    detectedFont: clean,
    matchedFont: fallback,
    category,
    note: `Your site uses ${clean}. The closest free match is ${fallback}.`,
  }
}

export function searchGoogleFonts(
  query: string,
  category?: FontCategory | 'all',
  limit = 40
): GoogleFontEntry[] {
  const q = query.trim().toLowerCase()
  const filtered = GOOGLE_FONTS.filter((f) => {
    if (category && category !== 'all' && f.category !== category) return false
    if (!q) return true
    return f.family.toLowerCase().includes(q)
  })

  return filtered
    .sort((a, b) => {
      if (q) {
        const aStarts = a.family.toLowerCase().startsWith(q) ? 0 : 1
        const bStarts = b.family.toLowerCase().startsWith(q) ? 0 : 1
        if (aStarts !== bStarts) return aStarts - bStarts
      }
      const aPop = POPULAR_RANK.get(a.family.toLowerCase()) ?? 999
      const bPop = POPULAR_RANK.get(b.family.toLowerCase()) ?? 999
      if (aPop !== bPop) return aPop - bPop
      return a.family.localeCompare(b.family)
    })
    .slice(0, limit)
}

/**
 * The font file to draw a post with. A kit that names a Google font (say Inter) but still carries
 * another font's file (an old Afacad upload) drew Afacad; then the file is dropped and the named font loads by name.
 */
export function fontFileFor(font?: string, fontUrl?: string): string | undefined {
  if (!font || !fontUrl) return fontUrl
  const entry = findGoogleFont(font)
  if (!entry) return fontUrl
  const slug = entry.family.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)
  return fontUrl.includes(`/fonts/${slug}-`) ? fontUrl : undefined
}
