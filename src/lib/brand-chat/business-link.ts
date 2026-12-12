import { createHash } from 'node:crypto'
import { isIP } from 'node:net'

const listingHosts = /(?:^|\.)(?:linktr\.ee|beacons\.ai|bio\.link|google\.[a-z.]+|goo\.gl|app\.goo\.gl|share\.google|zomato\.com|swiggy\.com|justdial\.com|amazon\.[a-z.]+|etsy\.com|flipkart\.com)$/
const username = /^[a-z0-9._]{1,30}$/
const instagramPath = /^\/(?:p|reel|reels|stories|explore|accounts|direct)(?:\/|$)/i

export function instagramHandle(raw?: string) {
  if (!raw) return ''
  try {
    const url = new URL(raw)
    if (!/(?:^|\.)instagram\.com$/.test(url.hostname) || instagramPath.test(url.pathname)) return ''
    const first = url.pathname.split('/')[1]?.toLowerCase() || ''
    return username.test(first) ? first : ''
  } catch { return '' }
}

export function businessLink(raw: string) {
  const url = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw)
  const host = url.hostname.replace(/^www\./, '').replace(/\.$/, '')
  if (url.protocol !== 'https:' || url.port || url.username || url.password || isIP(host)
    || !host.includes('.') || /\.(?:local|localhost|internal|test)$/.test(host)) throw new Error('Use a public business link.')
  url.hash = ''
  for (const key of [...url.searchParams.keys()]) if (/^(utm_|igsh|fbclid|gclid|hl$)/.test(key)) url.searchParams.delete(key)
  const instagram = instagramHandle(url.href)
  if (/(?:^|\.)instagram\.com$/.test(host)) {
    if (!instagram) throw new Error('Use the business’s Instagram profile link.')
    url.search = ''
    url.pathname = '/' + instagram + '/'
    return { url, key: 'ig.' + createHash('sha256').update(instagram).digest('hex').slice(0, 24), instagram, kind: 'instagram' as const }
  }
  if (listingHosts.test(host)) {
    if (url.pathname === '/' && !url.search) throw new Error('Paste the link to your listing.')
    const path = url.pathname.replace(/\/$/, '') || '/'
    const key = 'listing.' + createHash('sha256').update(host + path + url.search).digest('hex').slice(0, 24)
    return { url, key, instagram: '', kind: 'listing' as const }
  }
  url.search = ''
  return { url, key: host, instagram: '', kind: 'website' as const }
}
