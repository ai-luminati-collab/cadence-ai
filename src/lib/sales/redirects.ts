import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData } from '@/stores/brand'
import { readOffers, type Offer } from '@/lib/offers/catalog'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { canonicalOfferLink, linkPattern, redirectEnabled, tagCaption, tagLink, targetFor, trimLink, webUrl, type LinkKind, type LinkMedium } from './links'
import { sha256 } from '@/lib/server/secret-box'

type Link = { id: string; brand_id: string; offer_id: string; post_id: string | null; platform: string; kind: LinkKind;
  medium: LinkMedium; destination_hash: string }
const columns = 'id,brand_id,offer_id,post_id,platform,kind,medium,destination_hash'
const redirectId = /^[a-f0-9]{32}$/

const appOrigin = () => {
  const url = webUrl(process.env.NEXT_PUBLIC_APP_URL || '')
  return url?.protocol === 'https:' ? url.origin : null
}
export const linkFingerprint = (value: string) => sha256(canonicalOfferLink(value))

export function resolveRedirect(link: Link, offer: Offer | undefined) {
  const target = targetFor(offer, link.kind)
  if (!target || offer?.id !== link.offer_id || offer.noTracking || offer.allowClickTracking !== true ||
    link.destination_hash !== linkFingerprint(target)) return null
  return tagLink(target, link.platform, link.post_id, link.medium)
}

async function ownedRedirect(admin: SupabaseClient, brandId: string, offer: Offer, kind: LinkKind, postId: string | null,
  platform: string, medium: LinkMedium) {
  const destination = targetFor(offer, kind)
  const origin = appOrigin()
  if (!destination || !origin || !redirectEnabled() || offer.noTracking || !offer.allowClickTracking ||
    webUrl(destination)?.origin === origin) return null
  const destinationHash = linkFingerprint(destination)
  const sourceKey = sha256(JSON.stringify([brandId, offer.id, postId, platform, kind, medium, destinationHash]))
  const fields = { source_key: sourceKey, brand_id: brandId, offer_id: offer.id, post_id: postId, platform: normalizePublishPlatformKey(platform),
    kind, medium, destination_hash: destinationHash }
  const result = await admin.from('sales_links').upsert(fields, { onConflict: 'source_key' }).select('id').single()
  return result.data?.id ? new URL('/r/' + result.data.id, origin).href : null
}

export async function outgoingCaption(admin: SupabaseClient | null, brandId: string, offer: Offer | undefined, postId: string | null,
  platform: string, text: string, onlyOfferLinks = false, untracked?: ReadonlySet<string>) {
  if (offer?.noTracking) return text
  const urls = new Set([...text.matchAll(linkPattern)].map(match => canonicalOfferLink(trimLink(match[0]))).filter(Boolean))
  if (!urls.size) return text
  const replacements = new Map<string, string>()
  if (offer && admin && redirectEnabled()) {
    for (const kind of ['booking', 'listing'] as const) {
      const raw = targetFor(offer, kind)
      if (!raw) continue
      const canonical = canonicalOfferLink(raw)
      if (!urls.has(canonical) || untracked?.has(canonical) || replacements.has(canonical)) continue
      const redirect = await ownedRedirect(admin, brandId, offer, kind, postId, platform, 'social').catch(() => null)
      if (redirect) replacements.set(canonical, redirect)
    }
  }
  if (onlyOfferLinks) return text.replace(linkPattern, match => {
    const raw = trimLink(match)
    const key = canonicalOfferLink(raw)
    if (!offer || ![offer.link, offer.bookingLink].some(url => url && canonicalOfferLink(url) === key)) return match
    return (replacements.get(key) || tagLink(raw, platform, postId, 'social')) + match.slice(raw.length)
  })
  return tagCaption(text, platform, postId, false, replacements, untracked)
}

export async function preparePaidDestination(admin: SupabaseClient, brandId: string, offer: Offer, postId: string, platform: string) {
  const kind = offer.link ? 'listing' : 'booking'
  const target = targetFor(offer, kind)
  if (!target) return undefined
  return await ownedRedirect(admin, brandId, offer, kind, postId, platform, 'paid').catch(() => null) ||
    tagLink(target, platform, postId, 'paid', offer.noTracking)
}

export async function restoreOfferLinks(admin: SupabaseClient, brandId: string, offer: Offer, postId: string, text: string) {
  const origin = appOrigin()
  if (!origin) return text
  const found = [...text.matchAll(linkPattern)].flatMap(match => {
    const raw = trimLink(match[0])
    const url = webUrl(raw)
    const id = url?.pathname.split('/')[2]
    return url?.origin === origin && url.pathname === '/r/' + id && id && redirectId.test(id) ? [{ raw, id }] : []
  })
  if (!found.length) return text
  const data = await admin.from('sales_links').select(columns).eq('brand_id', brandId).eq('post_id', postId)
    .eq('offer_id', offer.id).in('id', found.map(link => link.id))
  if (data.error) return text
  const replaced = new Map(found.flatMap(({ raw, id }) => {
    const link = ((data.data || []) as Link[]).find(row => row.id === id)
    const target = link && resolveRedirect(link, offer)
    return target ? [[raw, target] as const] : []
  }))
  return text.replace(linkPattern, match => {
    const raw = trimLink(match)
    return (replaced.get(raw) || raw) + match.slice(raw.length)
  })
}

export async function followSalesLink(admin: SupabaseClient, id: string, count: boolean) {
  if (!redirectId.test(id)) return null
  const route = await admin.from('sales_links').select(columns).eq('id', id).maybeSingle()
  const link = route.data as Link | null
  if (route.error) throw new Error('Link lookup failed.')
  if (!link) return null
  const document = await admin.from('brand_documents').select('data,brands!inner(archived_at)')
    .eq('brand_id', link.brand_id).is('brands.archived_at', null).maybeSingle()
  if (document.error) throw new Error('Offer lookup failed.')
  const brand = document.data?.data as BrandData | undefined
  const offer = readOffers(brand?.brandInfo).find(item => item.id === link.offer_id)
  const destination = resolveRedirect(link, offer)
  if (!destination) return null
  if (count) await admin.from('sales_clicks').insert({ link_id: id })
  return destination
}

export async function replyPostId(admin: SupabaseClient, brandId: string, platform: string, parent?: string, adId?: string) {
  if (adId && /^\d+$/.test(adId)) {
    const ad = await admin.from('boosts').select('post_id').eq('brand_id', brandId).eq('ad_id', adId)
      .eq('quote->>platform', platform).not('approved_at', 'is', null).maybeSingle()
    if (ad.data?.post_id) return ad.data.post_id as string
  }
  if (!parent || !/^\d+(?:_\d+)?$/.test(parent)) return null
  const result = await admin.from('publish_ledger').select('post_id').eq('brand_id', brandId).eq('platform', platform)
    .eq('external_id', parent).eq('status', 'published').limit(2)
  return result.data?.length === 1 ? result.data[0].post_id as string : null
}

/** Tag after the exact draft passes review. A Facebook text post can also carry a native link preview. */
export async function publishCaption(admin: SupabaseClient | null, brandId: string, offer: Offer | undefined,
  postId: string, platform: string, text: string, catalog: Offer[]) {
  const untracked = new Set(catalog.filter(item => item.noTracking && !item.removedAt)
    .flatMap(item => [item.link, item.bookingLink].flatMap(link => link ? [canonicalOfferLink(link)] : [])))
  const target = targetFor(offer, 'listing') || targetFor(offer, 'booking')
  const link = platform === 'facebook' && target && [...text.matchAll(linkPattern)]
    .some(match => canonicalOfferLink(trimLink(match[0])) === canonicalOfferLink(target)) ? tagLink(target, platform, postId, 'social', offer?.noTracking || untracked.has(canonicalOfferLink(target))) : undefined
  return { text: await outgoingCaption(admin, brandId, offer, postId, platform, text, false, untracked), link }
}
