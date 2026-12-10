import type { BrandData } from '@/stores/brand'
import { createHash } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import https from 'node:https'
import { BlockList, isIP } from 'node:net'
import { newOffer, readOffers, type Offer } from './catalog'

const market = /(?:^|\.)(?:amazon|etsy|meesho|ebay|flipkart|walmart|aliexpress|alibaba|shopee|mercadolibre)\./i
const host = (url: URL) => url.hostname.replace(/^www\./, '')
const unescapeHtml = (value: string) => value.replace(/&(amp|quot|apos|lt|gt|#39);/g, (_, entity: string) =>
  ({ amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', '#39': "'" })[entity] || '')

export function ownerSite(value: string, savedWebsite?: string) {
  const parse = (input: string) => new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`)
  const site = parse(value.trim())
  if (site.protocol !== 'https:' || site.username || site.password || site.port || !site.hostname.includes('.') ||
      isIP(site.hostname) || market.test(site.hostname) || savedWebsite && host(site) !== host(parse(savedWebsite.trim()))) {
    throw new Error('Use your own HTTPS store domain. For marketplaces, paste a spreadsheet instead.')
  }
  return site
}

const blocked = new BlockList()
for (const [prefix, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]] as const) blocked.addSubnet(prefix, bits)

const unreadableSite = "We can't read this site. Use photos or a spreadsheet instead."
class NoIpv4Address extends Error {
  constructor() { super(unreadableSite) }
}

async function publicResource(url: URL, image: boolean | 'artwork' = false, resolve = lookup): Promise<{ status: number; bytes: Buffer; redirect?: string }> {
  if (url.protocol !== 'https:' || url.port || url.username || url.password || isIP(url.hostname)) throw new Error('Invalid public URL.')
  const addresses = await resolve(url.hostname, { family: 4, all: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOTFOUND' || error.code === 'ENODATA') throw new NoIpv4Address()
    throw error
  })
  if (!addresses.length) throw new NoIpv4Address()
  if (addresses.some(({ address }) => blocked.check(address))) throw new Error('Invalid website address.')
  return new Promise((resolve, reject) => {
    const request = https.get(url, { agent: false, family: 4, lookup: (_, options, callback) => {
      if (options.all) callback(null, addresses)
      else callback(null, addresses[0].address, 4)
    }, headers: { 'User-Agent': 'BLANCOfferReader/1.0', Accept: image === 'artwork' ? 'image/*, font/*, application/octet-stream, text/css' : image ? 'image/png, image/jpeg, image/webp' : 'text/html, application/xml, text/plain' }, signal: AbortSignal.timeout(6000) }, response => {
      const status = response.statusCode || 500
      if (status !== 200) {
        response.resume()
        resolve({ status, bytes: Buffer.alloc(0), redirect: response.headers.location })
        return
      }
      if (image === true && !/^image\/(?:jpeg|png|webp)(?:;|$)/i.test(response.headers['content-type'] || '')) {
        response.resume()
        reject(new Error('The photo is not a supported raster image.'))
        return
      }
      const chunks: Buffer[] = []
      let bytes = 0
      response.on('data', (chunk: Buffer) => {
        bytes += chunk.length
        if (bytes > (image ? 7_000_000 : 2_000_000)) request.destroy(new Error('Page too large.'))
        else chunks.push(chunk)
      })
      response.on('error', reject)
      response.on('end', () => resolve({ status, bytes: Buffer.concat(chunks) }))
    })
    request.on('error', reject)
  })
}

async function publicPage(url: URL, resolve?: typeof lookup) {
  const { bytes, ...response } = await publicResource(url, false, resolve)
  return { ...response, text: bytes.toString('utf8') }
}

export async function readOfferPhoto(url: string) {
  const result = await publicResource(new URL(url), true)
  if (result.status !== 200 || !result.bytes.length) throw new Error('Could not read the offer photo.')
  return result.bytes
}

/** The same bounded, DNS-pinned requests used for offer photos. File types are validated by the decoders. */
export async function readPublicArtworkAsset(url: string) {
  const result = await publicResource(new URL(url), 'artwork')
  if (result.status !== 200 || !result.bytes.length) throw new Error('Could not read the picture or font.')
  return result.bytes
}

export function robotsAllows(robots: string, url: URL) {
  const groups: Array<{ agents: string[]; rules: Array<{ path: string; allow: boolean }> }> = []
  let current = { agents: [] as string[], rules: [] as Array<{ path: string; allow: boolean }> }
  for (const line of robots.split(/\r?\n/)) {
    const match = line.split('#')[0].match(/^\s*(user-agent|allow|disallow)\s*:\s*(.*?)\s*$/i)
    if (!match) continue
    const key = match[1].toLowerCase()
    const value = match[2]
    if (key === 'user-agent') {
      if (current.rules.length) { groups.push(current); current = { agents: [], rules: [] } }
      current.agents.push(value.toLowerCase())
    } else if (current.agents.length) current.rules.push({ path: value, allow: key === 'allow' })
  }
  groups.push(current)
  const matched = groups.filter(group => group.agents.includes('blancofferreader'))
  const rules = (matched.length ? matched : groups.filter(group => group.agents.includes('*'))).flatMap(group => group.rules)
  const path = url.pathname + url.search
  const found = rules.filter(rule => {
    if (!rule.path) return false
    const normalized = rule.path.replace(/\$$/, '').split('*').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')
    return new RegExp('^' + normalized + (rule.path.endsWith('$') ? '$' : '')).test(path)
  }).sort((a, b) => b.path.replace(/[*$]/g, '').length - a.path.replace(/[*$]/g, '').length || Number(b.allow) - Number(a.allow))
  return found[0]?.allow ?? true
}

type ObjectRow = Record<string, unknown>
const row = (value: unknown): ObjectRow => value && typeof value === 'object' && !Array.isArray(value) ? value as ObjectRow : {}
const values = (value: unknown) => Array.isArray(value) ? value : value == null ? [] : [value]
const scalar = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value).trim().slice(0, 500) : ''
const meta = (tag: string, key: string) => unescapeHtml(tag.match(new RegExp(`\\b${key}\\s*=\\s*(['"])(.*?)\\1`, 'i'))?.[2] || '')

function products(value: unknown, depth = 0): ObjectRow[] {
  if (!value || typeof value !== 'object' || depth > 12) return []
  if (Array.isArray(value)) return value.flatMap(item => products(item, depth + 1))
  const item = row(value)
  return values(item['@type']).some(type => /(?:^|\/)Product$/i.test(scalar(type))) ? [item]
    : Object.values(item).flatMap(child => products(child, depth + 1))
}

export function parseProductPage(html: string, page: URL): Offer[] {
  const tags = new Map<string, string>()
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) tags.set(meta(tag, 'property') || meta(tag, 'name'), meta(tag, 'content'))
  const structured = [...html.matchAll(/<script\b[^>]*\btype\s*=\s*['"]application\/ld\+json['"][^>]*>([\s\S]*?)<\/script>/gi)].flatMap(match => {
    try { return products(JSON.parse(match[1])) } catch { return [] }
  })
  const openGraph: ObjectRow[] = tags.get('og:type')?.startsWith('product') && tags.get('og:title') ? [{
    name: tags.get('og:title'), image: tags.get('og:image'), description: tags.get('og:description'),
    offers: { price: tags.get('product:price:amount') || tags.get('og:price:amount'), priceCurrency: tags.get('product:price:currency') || tags.get('og:price:currency'),
      availability: tags.get('product:availability') },
  }] : []
  return (structured.length ? structured : openGraph).flatMap((product, index) => {
    const name = unescapeHtml(scalar(product.name))
    if (!name) return []
    const offer = values(product.offers).map(row)[0] || {}
    const availability = scalar(offer.availability).split('/').at(-1)?.toLowerCase().replace(/[ _-]/g, '')
    const stock = availability === 'instock' ? 'in' : availability === 'limitedavailability' ? 'low' :
      ['outofstock', 'soldout', 'discontinued'].includes(availability || '') ? 'out' : 'unknown'
    const price = scalar(offer.price || row(offer.priceSpecification).price)
    const currency = scalar(offer.priceCurrency || row(offer.priceSpecification).priceCurrency)
    const photos = values(product.image).flatMap((image, i) => {
      try {
        const url = new URL(scalar(row(image).url || row(image).contentUrl || image), page)
        return url.protocol === 'https:' && !url.username && !url.password ? [{ id: `photo:${i}`, url: url.href,
          role: i === 0 ? 'main' as const : 'detail' as const, grade: 'use_after_cleanup' as const, ownPhoto: false }] : []
      } catch { return [] }
    })
    return [{ ...newOffer(`website:${createHash('sha256').update(page.href).digest('hex')}:${index}`, name), description: unescapeHtml(scalar(product.description)),
      category: scalar(product.category), link: page.href, price: price ? [currency, price].filter(Boolean).join(' ') : undefined,
      priceSource: price ? 'website' as const : undefined, stock, stockCheckedAt: stock === 'unknown' ? undefined : new Date().toISOString(),
      stockSource: stock === 'unknown' ? undefined : 'website' as const, photos,
      language: html.match(/<html\b[^>]*\blang=["']([^"']+)/i)?.[1],
    }]
  })
}

export function siteReader(site: URL, fetchPage = (url: URL) => publicPage(url), resolve?: typeof lookup) {
  const readPage = resolve ? (url: URL) => publicPage(url, resolve) : fetchPage
  const checked = new Map<string, Promise<string>>()
  const sameDomain = (url: URL) => url.protocol === 'https:' && !url.username && !url.password && !url.port && host(url) === host(site)
  const rules = (url: URL) => {
    let result = checked.get(url.origin)
    if (!result) {
      result = readPage(new URL('/robots.txt', url)).then(response => {
        if (response.status === 404 || response.status === 410) return ''
        if (response.status === 200) return response.text
        return 'User-agent: *\nDisallow: /'
      }).catch(error => {
        if (error instanceof NoIpv4Address) throw error
        return 'User-agent: *\nDisallow: /'
      })
      checked.set(url.origin, result)
    }
    return result
  }
  const read = async (url: URL, hops = 0): Promise<{ text: string; page: URL }> => {
    if (!sameDomain(url) || !robotsAllows(await rules(url), url)) return { text: '', page: url }
    const response = await readPage(url)
    if (response.status >= 300 && response.status < 400 && response.redirect && hops < 3) return read(new URL(response.redirect, url), hops + 1)
    return { text: response.text, page: url }
  }
  return { read, rules }
}

export async function readWebsite(site: URL, fetchPage = (url: URL) => publicPage(url), resolve?: typeof lookup) {
  const { read, rules } = siteReader(site, fetchPage, resolve)
  const { text, page } = await read(site)
  if (!text) throw new Error('Can’t read this site. Try photos or paste a spreadsheet.')
  const direct = parseProductPage(text, page)
  const sitemapLinks = [...(await rules(page)).matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map(match => match[1])
  const sitemap = (value: string) => new URL(unescapeHtml(value), page)
  const locations = (xml: string) => [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)].map(match => match[1])
  const index = await Promise.allSettled((sitemapLinks.length ? sitemapLinks : ['/sitemap.xml']).slice(0, 3).map(link => read(sitemap(link))))
  const links = index.flatMap(result => result.status === 'fulfilled' ? locations(result.value.text) : [])
  const submaps = await Promise.allSettled(links.filter(link => /sitemap.*(?:product|store)|(?:product|store).*\.xml/i.test(link)).slice(0, 4).map(link => read(sitemap(link))))
  const candidates = [...new Set([...links, ...submaps.flatMap(result => result.status === 'fulfilled' ? locations(result.value.text) : [])])]
    .filter(link => /\/(?:products?|product-page|shop|store|p)\//i.test(link) && !/\.xml(?:\?|$)/.test(link)).slice(0, 60)
  for (let start = 0; start < candidates.length; start += 6) {
    const results = await Promise.allSettled(candidates.slice(start, start + 6).map(link => read(sitemap(link))))
    direct.push(...results.flatMap(result => result.status === 'fulfilled' && result.value.page.href !== page.href ? parseProductPage(result.value.text, result.value.page) : []))
  }
  if (!direct.length) throw new Error('No active products found. Try a product page, photos or a spreadsheet.')
  return [...new Map(direct.map(offer => [offer.id, offer])).values()]
}

export function reviewWebsiteCatalog(brand: BrandData, listed: Offer[]): Offer[] {
  const existing = new Map(readOffers(brand.brandInfo).map(offer => [offer.id, offer]))
  return listed.flatMap(candidate => {
    const prior = existing.get(candidate.id)
    if (!prior) return [candidate]
    if (prior.price === candidate.price && prior.stock === candidate.stock && prior.link === candidate.link && prior.name === candidate.name) return []
    return [{ ...prior, name: candidate.name, price: candidate.price,
      priceOnRequest: candidate.price ? false : prior.priceOnRequest, priceSource: candidate.priceSource,
      stock: candidate.stock, stockSource: candidate.stockSource, stockCheckedAt: candidate.stockCheckedAt, link: candidate.link }]
  })
}

export async function runWebsiteOfferReview(brand: BrandData, now: Date) {
  const info = brand.brandInfo
  if (!info?.offerWebsite) return { summary: 'No offer website connected.' }
  const source = ownerSite(info.offerWebsite, info.website)
  const pages = await readWebsite(source)
  const candidates = reviewWebsiteCatalog(brand, pages)
  return { summary: candidates.length ? 'Website offers to review.' : 'No offer changes found.',
    items: candidates.length ? [{ id: `offer-website:${now.toISOString().slice(0, 10)}`, agent: 'safety' as const,
      summary: `${candidates.length} website offers need confirmation. Open Offers to review the changes.`, createdAt: now.toISOString() }] : [],
    change: (live: BrandData) => live.brandInfo && live.brandInfo.offerWebsite === info.offerWebsite ? { ...live,
      brandInfo: { ...live.brandInfo, offerWebsiteReviews: reviewWebsiteCatalog(live, pages) } } : live }
}
