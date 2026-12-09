import { profileLink } from './data'
import type { SearchPage } from './apify'

/**
 * Finding competitors and their pages, for onboarding (brief 3, section 6).
 *
 * - findPages: the owner types a name (and maybe a website); BLANC finds the pages. First from the links on the
 *   website itself (free), then one Google search per platform still missing. A link is only returned when it has
 *   the shape of a real profile and the result names the brand; anything else is "not found", never a guess.
 * - scanCompetitors: three Google searches about the brand, then BLANC's open model picks competitors that are
 *   actually named in those results. Names that never appear in the results are dropped.
 *
 * Everything outside (search, model, website reader) is passed in, so this file is testable without the network.
 */

export type Platform = 'instagram' | 'linkedin' | 'facebook' | 'x'
export const PLATFORMS: Platform[] = ['instagram', 'linkedin', 'facebook', 'x']

export type FoundPages = {
  name: string
  website?: string
  why?: string
  handles: Partial<Record<Platform, string>>
}

export type CompetitorScan = {
  status: 'found' | 'none' | 'failed'
  competitors: FoundPages[]
}

export type ScanDeps = {
  search: (queries: string[]) => Promise<SearchPage[] | null>
  readWebsite: (url: string) => Promise<string | null>
  think: (system: string, user: string) => Promise<string | null>
}

const X_RESERVED = /^(?:home|search|explore|intent|share|i|settings|login|signup|hashtag|messages|notifications|tos|privacy)$/i

/** The canonical profile link for a platform, or null when the value does not look like one. Accepts links and bare handles. */
export function pageLink(platform: Platform, value: string): string | null {
  const raw = value.trim().replace(/^@/, '')
  if (!raw) return null
  const asUrl = /^https?:\/\//i.test(raw) ? raw.replace(/^http:/i, 'https:')
    : /^(?:www\.)?(?:[a-z]{2,3}\.)?(?:instagram|linkedin|facebook|x|twitter)\.com\//i.test(raw) ? 'https://' + raw
    : platform === 'instagram' ? 'https://www.instagram.com/' + raw + '/'
    : platform === 'x' ? 'https://x.com/' + raw
    : platform === 'facebook' ? 'https://www.facebook.com/' + raw + '/'
    : null
  if (!asUrl) return null
  if (platform !== 'x') {
    let clean = asUrl.split(/[?#]/)[0]
    if (platform === 'linkedin') clean = clean.replace(/^https:\/\/[a-z]{2,3}\.linkedin\.com\//i, 'https://www.linkedin.com/')
    // A search result often links a sub-page (…/company/acme/posts, instagram.com/acme/reels): keep the profile part only.
    const match = clean.match(/^(https:\/\/[^/]+)\/(.*)$/)
    if (!match) return null
    const parts = match[2].split('/').filter(Boolean)
    if (platform !== 'linkedin' && /^(?:reels?|tv|direct|about|legal|developer|stories|p|explore|accounts|hashtag|watch|groups|people|pages|events|marketplace|share|sharer|login|profile\.php)$/i.test(parts[0] || '')) return null
    const keep = platform === 'linkedin' ? parts.slice(0, 2) : parts.slice(0, 1)
    return profileLink(platform, match[1] + '/' + keep.join('/'))
  }
  try {
    const url = new URL(asUrl)
    const host = url.hostname.replace(/^www\./, '').toLowerCase()
    const parts = url.pathname.split('/').filter(Boolean)
    if (!['x.com', 'twitter.com'].includes(host) || parts.length !== 1) return null
    if (!/^[A-Za-z0-9_]{1,15}$/.test(parts[0]) || X_RESERVED.test(parts[0])) return null
    return 'https://x.com/' + parts[0]
  } catch {
    return null
  }
}

const tokens = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, ' ')
  .split(/\s+/).filter(word => word.length >= 2 && !['the', 'inc', 'ltd', 'llc', 'gmbh', 'ag', 'sa', 'co', 'and'].includes(word))
const squash = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '')

/** True when the text clearly names the brand: all its words, or the name written together (as in a handle). */
export function namesBrand(name: string, text: string): boolean {
  const words = tokens(name)
  if (!words.length) return false
  const lower = text.toLowerCase().normalize('NFKD')
  return words.every(word => lower.includes(word)) || squash(text).includes(squash(name))
}

/** Profile links found in a page's text (markdown or HTML). The first good link per platform wins. */
export function linksInText(text: string): Partial<Record<Platform, string>> {
  const found: Partial<Record<Platform, string>> = {}
  const urls = text.match(/https?:\/\/(?:[a-z]{2,3}\.|www\.|m\.)?(?:instagram|linkedin|facebook|x|twitter)\.com\/[^\s)"'<>\]]+/gi) || []
  for (const url of urls) {
    for (const platform of PLATFORMS) {
      if (found[platform]) continue
      const link = pageLink(platform, url.replace(/[.,;]+$/, ''))
      if (link) found[platform] = link
    }
  }
  return found
}

const SEARCH_FOR: Record<Platform, string> = {
  instagram: 'site:instagram.com',
  linkedin: 'site:linkedin.com/company',
  facebook: 'site:facebook.com',
  x: 'site:x.com',
}

function websiteOf(value?: string): string | undefined {
  if (!value?.trim()) return undefined
  try {
    const url = new URL(/^https?:\/\//i.test(value.trim()) ? value.trim() : 'https://' + value.trim())
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : undefined
  } catch {
    return undefined
  }
}

/**
 * Pages for several brands at once: website links first, then ONE search run for every platform still missing,
 * so a scan of 8 competitors costs one search run, not 24.
 */
export async function findPagesMany(
  brands: Array<{ name: string; website?: string; why?: string }>,
  platforms: Platform[],
  deps: Pick<ScanDeps, 'search' | 'readWebsite'>,
): Promise<FoundPages[]> {
  const wanted = platforms.filter(p => PLATFORMS.includes(p))
  const results: FoundPages[] = await Promise.all(brands.map(async brand => {
    const website = websiteOf(brand.website)
    const page = website ? await deps.readWebsite(website).catch(() => null) : null
    const fromSite = page ? linksInText(page) : {}
    const handles: FoundPages['handles'] = {}
    for (const platform of wanted) if (fromSite[platform]) handles[platform] = fromSite[platform]
    return { name: brand.name.trim(), website, why: brand.why, handles }
  }))

  const missing = results.flatMap(found => wanted.filter(p => !found.handles[p]).map(platform => ({ found, platform,
    query: `"${found.name.replace(/"/g, '')}" ${SEARCH_FOR[platform]}` })))
  if (!missing.length) return results
  const pages = await deps.search(missing.map(m => m.query)).catch(() => null)
  if (!pages) return results
  const byQuery = new Map(pages.map(page => [page.query.replace(/\s+/g, ' ').trim(), page.results]))
  for (const { found, platform, query } of missing) {
    for (const result of byQuery.get(query) || []) {
      const link = pageLink(platform, result.url)
      if (!link || !namesBrand(found.name, `${result.title} ${result.url}`)) continue
      found.handles[platform] = link
      break
    }
  }
  return results
}

export async function findPages(
  name: string, website: string | undefined, platforms: Platform[], deps: Pick<ScanDeps, 'search' | 'readWebsite'>,
): Promise<FoundPages | null> {
  if (!name.trim()) return null
  const [found] = await findPagesMany([{ name, website }], platforms, deps)
  return found && (Object.keys(found.handles).length || found.website) ? found : null
}

export type BrandForScan = {
  name: string
  website?: string
  industry?: string
  products?: string[]
  audience?: string[]
  summary?: string
}

export function scanQueries(brand: BrandForScan): string[] {
  const product = brand.products?.find(Boolean)?.slice(0, 60)
  const what = product || brand.industry || ''
  return [
    `${brand.name} competitors`,
    `${brand.name} alternatives`,
    what ? `best ${what} brands` : `companies like ${brand.name}`,
  ]
}

function parseJson(text: string | null): unknown {
  if (!text) return null
  const body = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}

/** Logs why a scan came back empty (no brand data, no tokens, no search text), so a failed run can be explained. */
function note(why: string, scan: CompetitorScan): CompetitorScan {
  console.info('[BLANC:competitor-scan]', JSON.stringify({ status: scan.status, why }))
  return scan
}

export async function scanCompetitors(
  brand: BrandForScan, exclude: string[], platforms: Platform[], deps: ScanDeps,
): Promise<CompetitorScan> {
  const pages = await deps.search(scanQueries(brand)).catch(() => null)
  if (!pages) return note('search failed', { status: 'failed', competitors: [] })
  const results = pages.flatMap(page => page.results).slice(0, 40)
  if (!results.length) return note('search found nothing', { status: 'none', competitors: [] })

  const evidence = results.map((r, i) => `${i + 1}. ${r.title} | ${r.url} | ${r.description}`).join('\n')
  const skip = [brand.name, ...exclude].filter(Boolean)
  const answer = await deps.think(
    'You find the real competitors of a brand from web search results. Think first. Only name brands that appear in the results. ' +
    'A competitor sells something a customer of this brand would buy instead. Skip review sites, directories, marketplaces, media, ' +
    'agencies and list articles themselves (name the brands inside them instead). Return JSON only.',
    `Brand: ${brand.name}${brand.website ? ` (${brand.website})` : ''}\n` +
    `What it does: ${[brand.industry, ...(brand.products || []).slice(0, 5), brand.summary].filter(Boolean).join('; ').slice(0, 800)}\n` +
    `Who it serves: ${(brand.audience || []).slice(0, 4).join('; ') || 'unknown'}\n` +
    `Never include: ${skip.join(', ')}\n\nSearch results:\n${evidence}\n\n` +
    'Return {"thinking": "...", "competitors": [{"name": "...", "website": "https://... or empty", "why": "one plain sentence a business owner understands"}]} with at most 8, best match first.',
  ).catch(() => null)
  const parsed = parseJson(answer) as { competitors?: Array<{ name?: unknown; website?: unknown; why?: unknown }> } | null
  if (!parsed || !Array.isArray(parsed.competitors)) return note(answer ? 'model answer was not JSON' : 'model gave no answer', { status: 'failed', competitors: [] })

  const allText = results.map(r => `${r.title} ${r.url} ${r.description}`).join('\n')
  const skipped = skip.map(squash)
  const seen = new Set<string>()
  const picked = parsed.competitors.flatMap(item => {
    const name = typeof item?.name === 'string' ? item.name.replace(/\s+/g, ' ').trim().slice(0, 80) : ''
    const key = squash(name)
    if (!name || !key || seen.has(key) || skipped.some(s => s && (s === key))) return []
    if (!namesBrand(name, allText)) return [] // the model may only name brands the results show
    seen.add(key)
    const website = typeof item.website === 'string' ? websiteOf(item.website) : undefined
    const why = typeof item.why === 'string' ? item.why.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
    return [{ name, website, why: why || undefined }]
  }).slice(0, 8)
  if (!picked.length) return note(`model named ${parsed.competitors.length}, none found in the results`, { status: 'none', competitors: [] })

  const competitors = await findPagesMany(picked, platforms, deps)
  return { status: 'found', competitors }
}
