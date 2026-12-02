import type { Offer } from '@/lib/offers/catalog'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'

export const redirectEnabled = () => process.env.BLANC_LINK_REDIRECTS_ENABLED?.trim() === 'true'
export const shopifyOrdersEnabled = () => process.env.SHOPIFY_ORDERS_ENABLED?.trim() === 'true'
export const linkPattern = /(?:https?:\/\/|www\.)[^\s<>]+/giu
export const trimLink = (value: string) => value.replace(/[).,!]+$/, '')
export type LinkKind = 'listing' | 'booking'
export type LinkMedium = 'social' | 'paid'

export function webUrl(value: string) {
  try {
    const url = new URL(value.replace(/^www\./i, 'https://www.'))
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url : null
  } catch { return null }
}

export function canonicalOfferLink(value: string) {
  const url = webUrl(value)
  if (!url) return ''
  for (const name of [...url.searchParams.keys()]) if (/^utm_/i.test(name)) url.searchParams.delete(name)
  url.searchParams.sort()
  url.pathname = url.pathname.replace(/\/$/, '') || '/'
  // A page anchor (#reviews) is the same page; a hash route (#/product/2) is a different page and is kept.
  if (!url.hash.startsWith('#/')) url.hash = ''
  return url.href
}

export function linkTags(platform: string, medium: LinkMedium, postId?: string | null) {
  const tags = new URLSearchParams({ utm_source: normalizePublishPlatformKey(platform), utm_medium: medium, utm_campaign: 'blanc' })
  if (postId) tags.set('utm_content', postId)
  return tags
}

export function tagLink(value: string, platform: string, postId: string | null, medium: LinkMedium, noTracking?: boolean) {
  if (noTracking) return value
  const url = webUrl(value)
  if (!url) return value
  for (const name of [...url.searchParams.keys()]) if (/^utm_/i.test(name)) url.searchParams.delete(name)
  for (const [name, tag] of linkTags(platform, medium, postId)) url.searchParams.set(name, tag)
  return url.href
}

export function tagCaption(text: string, platform: string, postId: string | null, noTracking?: boolean, replacements = new Map<string, string>(), untracked: ReadonlySet<string> = new Set()) {
  if (noTracking) return text
  return text.replace(linkPattern, match => {
    const link = trimLink(match)
    const canonical = canonicalOfferLink(link)
    if (untracked.has(canonical)) return match
    return (replacements.get(canonical) || tagLink(link, platform, postId, 'social')) + match.slice(link.length)
  })
}

export function targetFor(offer: Offer | undefined, kind: LinkKind) {
  const value = kind === 'booking' ? offer?.bookingLink : offer?.link
  return offer?.confirmedAt && !offer.removedAt && value && webUrl(value) ? value : null
}
