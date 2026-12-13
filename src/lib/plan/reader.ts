import { siteReader, parseProductPage } from '@/lib/offers/website'
import { publicProducts } from '@/lib/offers/shopify'
import type { Offer } from '@/lib/offers/catalog'
import { linksInText, pageLink } from '@/lib/competitors/scan'
import { readApifyPosts, apifyToken } from '@/lib/competitors/apify'
import { getConnection } from '@/lib/server/connections'
import type { Platform } from '@/lib/v1/contract'

export type Fact = {
  type:
    | 'Name'
    | 'Logo'
    | 'Colour'
    | 'Font'
    | 'Voice'
    | 'Caption'
    | 'Product'
    | 'Photo'
    | 'Account'
    | 'Industry'
    | 'BookingLink'
    | 'Review'
    | 'Competitor'
    | 'Location'
  value: string
  source: string
  image?: string
  productId?: string
  platform?: Platform
  id?: string
  review?: 'kept' | 'fixed'
}
function safe(raw: string | undefined, page: URL) {
  if (!raw) return
  try {
    const u = new URL(raw.replaceAll('&amp;', '&'), page)
    if (u.protocol === 'https:' && !u.username && !u.password) return u.href
  } catch {}
}
function items(offers: Offer[], source?: string) {
  const facts: Fact[] = []
  // Shops list each size or colour as its own offer: keep one per product name.
  const seen = new Set<string>()
  const products = offers.filter((o) => {
    const key = (o.name ?? '').trim().toLowerCase()
    if (o.stock === 'out' || seen.has(key)) return false
    seen.add(key)
    return true
  })
  for (const o of products.slice(0, 6)) {
    const url = source || o.link
    if (!url) continue
    const image = safe(o.photos?.[0]?.url, new URL(url))
    facts.push({
      type: 'Product',
      source: url,
      // A zero price means the shop has no price for it, never that it is free.
      value: [o.name, Number(String(o.price ?? '').replace(/[^0-9.]/g, '')) > 0 ? o.price : null].filter(Boolean).join(' · ').slice(0, 300),
      image,
      productId: o.id,
    })
    if (image) facts.push({ type: 'Photo', source: url, value: o.name, image, productId: o.id })
    if (o.category && !facts.some((f) => f.type === 'Industry'))
      facts.push({ type: 'Industry', value: o.category, source: url })
  }
  return facts
}
function publicMetadata(html: string) {
  const nodes: Record<string, unknown>[] = []
  for (const match of html.matchAll(/<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(match[1])
      const items = Array.isArray(data) ? data : [data, ...(Array.isArray(data?.['@graph']) ? data['@graph'] : [])]
      nodes.push(...items.filter(item => item && typeof item === 'object'))
    } catch { /* An unrelated script may be malformed. */ }
  }
  return nodes
}

export function pageFacts(html: string, page: URL) {
  const source = page.href
  const facts: Fact[] = []
  const text = (s: string) =>
    s
      .replace(/<[^>]*>/g, ' ')
      .replaceAll('&amp;', '&')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 210)
  const tags = html.match(/<meta\b[^>]+>/gi) || []
  const meta = (key: string) =>
    tags
      .find((t) => t.includes('"' + key + '"') || t.includes("'" + key + "'"))
      ?.match(/content=["']([^"']+)/i)?.[1]
  const records = publicMetadata(html)
  const site = records.find(node => node['@type'] === 'WebSite' && typeof node.name === 'string')
  const name = meta('og:site_name') || String(site?.name || '') || html.match(/<title[^>]*>([^<|–]+)/i)?.[1]
  if (name) facts.push({ type: 'Name', value: text(name).slice(0, 80), source })
  const logo = safe(
    html.match(/<img\b(?=[^>]*logo)[^>]*?\s(?:data-)?src=["']([^"']+)/i)?.[1] ||
      html.match(/"logo"\s*:\s*"(https:[^"]+)"/i)?.[1] ||
      html.match(/<link\b(?=[^>]*rel=["'](?:shortcut )?icon["'])[^>]*href=["']([^"']+)/i)?.[1],
    page,
  )
  if (logo) facts.push({ type: 'Logo', value: logo, source, image: logo })
  for (const node of records) {
    const address = node.address as Record<string, unknown> | undefined
    if (typeof address?.addressLocality === 'string') {
      const country = typeof address.addressCountry === 'string' ? address.addressCountry : ''
      facts.push({ type: 'Location', source, value: [text(address.addressLocality), text(country)].filter(Boolean).join(', ') })
    }
    const reviews = Array.isArray(node.review) ? node.review : node.review ? [node.review] : []
    for (const review of reviews.slice(0, 4)) {
      if (typeof review?.reviewBody === 'string') {
        facts.push({ type: 'Review', source, value: text(review.reviewBody) })
      }
    }
    if (Array.isArray(node.sameAs)) for (const value of node.sameAs) {
      if (typeof value !== 'string') continue
      for (const [platform, profile] of Object.entries(linksInText(value))) {
        facts.push({ type: 'Account', source, value: profile, platform: platform as Platform })
      }
    }
  }
  const snippets = [
    meta('description'),
    ...[...html.matchAll(/<(h1|h2|p)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => m[2]),
  ]
    .map((s) => text(s || ''))
    .filter((s) => s.length > 15 && !/cookie|privacy policy|skip to/i.test(s))
  for (const value of [...new Set(snippets)].slice(0, 4)) facts.push({ type: 'Voice', source, value })
  for (const [platform, value] of Object.entries(linksInText(html)))
    facts.push({ type: 'Account', platform: platform as Platform, value, source })
  for (const [, href, label] of html.matchAll(/<a\b[^>]*\shref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    if (!/^(?:book(?: now| (?:a|an|your) (?:appointment|slot|visit|service|table|call))?|schedule (?:an |your )?(?:appointment|service|visit)|reserv(?:e|ation)s?(?: a table| now)?)$/i.test(text(label))) continue
    const url = safe(href, page)
    if (!url) continue
    const destination = new URL(url)
    if (destination.origin === page.origin && (destination.pathname !== page.pathname || destination.search !== page.search)) {
      facts.push({ type: 'BookingLink', source, value: destination.href })
      break
    }
  }
  return facts
}
export function styleFacts(css: string, source: string) {
  const facts: Fact[] = []
  const colours = [
    ...css.matchAll(/(?:color|background|--[\w-]+)\s*:\s*(#[0-9a-f]{6}|#[0-9a-f]{3})\b/gi),
  ].map((m) => m[1].toUpperCase())
  for (const value of [...new Set(colours)].slice(0, 5)) facts.push({ type: 'Colour', value, source })
  const fonts = [...css.matchAll(/font-family\s*:\s*['"]?([\w -]{2,50})['"]?\s*[,;}]/gi)]
    .map((m) => m[1].trim())
    .filter((f) => !/^(-|inherit|sans-serif|serif|system-ui)/i.test(f))
  for (const value of [...new Set(fonts)].slice(0, 2)) facts.push({ type: 'Font', value, source })
  return facts
}
export async function readSite(site: URL, part: string) {
  const { read } = siteReader(site)
  if (part === 'feed') {
    const feed = await read(new URL('/products.json?limit=6', site))
    if (!feed.text.trim().startsWith('{')) return []
    return items(publicProducts(feed.text, feed.page), feed.page.href)
  }
  const { text, page } = await read(site)
  if (!text) return []
  if (part === 'site') return [...pageFacts(text, page), ...styleFacts(text, page.href)]
  const links = [
    ...new Set(
      [...text.matchAll(/\bhref=["']([^"']+)["']/gi)]
        .map((m) => safe(m[1], page))
        .filter((v): v is string => !!v),
    ),
  ]
  if (part === 'style') {
    const styles = await Promise.all(
      links
        .filter((l) => /\.css(\?|$)/i.test(l))
        .slice(0, 2)
        .map(async (l) => {
          const r = await read(new URL(l))
          return styleFacts(r.text, r.page.href)
        }),
    )
    return styles.flat()
  }
  const more = await Promise.allSettled(
    links
      .filter((l) => /\/(products?|shop|p|store|services)\/[^/?]+/i.test(l))
      .slice(0, 6)
      .map(async (l) => {
        const r = await read(new URL(l))
        return parseProductPage(r.text, r.page)
      }),
  )
  return items([
    ...parseProductPage(text, page),
    ...more.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])),
  ])
}

export async function social(brandId: string, profile: string) {
  const meta = await getConnection(brandId, 'meta')
  const account = pageLink('instagram', meta?.igUsername || profile)
  if (!account) return []
  const facts: Fact[] = [{ type: 'Account', platform: 'instagram', value: account, source: account }]
  if (meta?.igUserId && /^\d+$/.test(meta.igUserId)) {
    const response = await fetch(
      'https://graph.facebook.com/v22.0/' +
        meta.igUserId +
        '/media?fields=caption,permalink,media_url,media_type&limit=20',
      { headers: { Authorization: 'Bearer ' + meta.accessToken }, signal: AbortSignal.timeout(8000) },
    )
    if (response.ok) {
      const rows = await response.json()
      for (const row of rows.data || []) {
        if (!row.permalink || !row.caption) continue
        facts.push({
          type: 'Caption',
          value: String(row.caption).slice(0, 250),
          source: row.permalink,
          image: row.media_type === 'IMAGE' ? safe(row.media_url, new URL(account)) : undefined,
        })
      }
      return facts
    }
  }
  const result = await readApifyPosts(apifyToken(), 'instagram', account, shortFetch)
  for (const post of result?.posts || [])
    if (post.firstLine)
      facts.push({
        type: 'Caption',
        value: post.firstLine,
        source: post.link,
        image: safe(post.picture, new URL(account)),
      })
  return facts
}
export const shortFetch: typeof fetch = (url, init) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(8500) })
