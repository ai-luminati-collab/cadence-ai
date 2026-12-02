import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData } from '@/stores/brand'
import { readOffers } from '@/lib/offers/catalog'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { shopGraph, type ShopConnection } from '@/lib/offers/shopify'
import { open, secretLookup } from '@/lib/server/secret-box'
import { shopifyOrdersEnabled, webUrl } from './links'

const day = 86_400_000
type Dict = Record<string, unknown>
const dict = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) ? value as Dict : {}
const list = (value: unknown) => Array.isArray(value) ? value : []
type Item = { product_id: string | null; variant_id: string | null; offer_id: string | null }
type UTM = { source: string; medium: 'social' | 'paid'; campaign: 'blanc'; content: string }
type OrderRow = { created_at: string; total: string; currency: string; items: Item[]; utm: UTM | null; landing: string | null; referrer: string | null }

export function shopifyId(value: unknown, type: 'Order' | 'Product' | 'ProductVariant') {
  const raw = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : typeof value === 'string' ? value : ''
  const prefix = 'gid://shopify/' + type + '/'
  const id = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw
  return /^[1-9]\d{0,29}$/.test(id) ? prefix + id : null
}

export function orderHash(brand: string, shop: string, id: string) {
  return secretLookup(id, JSON.stringify(['shopify-order', brand, shop]))
}

const safeReferrers = new Set(['instagram.com', 'facebook.com', 'linkedin.com', 'youtube.com', 'tiktok.com', 'x.com', 'twitter.com', 'pinterest.com', 'google.com', 'bing.com'])
function referrerOrigin(raw: unknown, storeOrigins: Set<string>) {
  const url = typeof raw === 'string' && raw.length <= 4000 ? webUrl(raw) : null
  if (!url) return null
  const host = url.hostname.replace(/^(?:www|l|lm|m)\./, '')
  return storeOrigins.has(url.origin) ? url.origin : safeReferrers.has(host) ? 'https://' + host : null
}

function marketingVisit(visit: Dict, brand: BrandData, created: number, storeOrigins: Set<string>) {
  const raw = visit.landing
  const url = typeof raw === 'string' && raw.length <= 4000
    ? webUrl(raw.startsWith('/') && !raw.startsWith('//') ? 'https://local-store.invalid' + raw : raw) : null
  const parameters = dict(visit.utm)
  const tag = (key: string) => url?.searchParams.getAll('utm_' + key).at(-1) || parameters[key]
  const source = tag('source')
  const medium = tag('medium')
  const content = tag('content')
  const tagged = tag('campaign') === 'blanc' && typeof source === 'string' && ['social', 'paid'].includes(String(medium)) &&
    typeof content === 'string' && ['instagram', 'facebook', 'linkedin', 'x', 'tiktok', 'youtube', 'pinterest', 'whatsapp'].includes(source)
  const post = tagged && brand.calendar?.find(post => post.id === content && (post.publishResults?.[source]?.status === 'published' ||
    (post.publishStatus === 'published' && normalizePublishPlatformKey(post.platform) === source)))
  const publishedAt = post ? Date.parse(post.publishResults?.[source as string]?.at || post.publishedAt || post.date) : NaN
  const utm: UTM | null = post && publishedAt <= created ? { source: source as string, medium: medium as UTM['medium'], campaign: 'blanc', content: post.id } : null
  // The landing URL is reduced to a known store origin. Untrusted path, query and fragment can contain personal data.
  const landing = url && storeOrigins.has(url.origin) ? url.origin : url?.origin === 'https://local-store.invalid' ? 'store-relative' : null
  return { utm, landing, referrer: referrerOrigin(visit.referrer, storeOrigins) }
}

export function sanitizeOrder(payload: unknown, shape: 'webhook' | 'graphql', brand: BrandData, shop: string, now: Date,
  hash = orderHash): { hash: string; row: OrderRow } | null {
  const input = dict(payload)
  const webhook = shape === 'webhook'
  const id = shopifyId(webhook ? input.admin_graphql_api_id || input.id : input.id, 'Order')
  const at = webhook ? input.created_at : input.createdAt
  const created = typeof at === 'string' ? Date.parse(at) : NaN
  const money = webhook ? { amount: input.total_price, currencyCode: input.currency } : dict(dict(input.totalPriceSet).shopMoney)
  const total = money.amount
  const currency = money.currencyCode
  if (!id || !Number.isFinite(created) || created > now.getTime() + 60_000 || created <= now.getTime() - 90 * day ||
    typeof total !== 'string' || !/^\d{1,16}(?:\.\d{1,6})?$/.test(total) || typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return null

  const catalog = new Map(readOffers(brand.brandInfo).filter(offer => offer.sourceId && offer.confirmedAt && !offer.noTracking && !offer.removedAt)
    .map(offer => [offer.sourceId!, offer]))
  const items = (webhook ? list(input.line_items) : list(dict(input.lineItems).nodes)).map(raw => {
    const line = dict(raw)
    const product_id = shopifyId(webhook ? line.product_id : dict(line.product).id, 'Product')
    const variant_id = shopifyId(webhook ? line.variant_id : dict(line.variant).id, 'ProductVariant')
    const offer = product_id ? catalog.get(product_id) : undefined
    return offer ? { product_id, variant_id, offer_id: offer.id } : { product_id: null, variant_id: null, offer_id: null }
  })
  if (!items.some(item => item.offer_id)) return null
  const origins = new Set(['https://' + shop, ...[...catalog.values()].flatMap(offer => {
    const url = offer.link && webUrl(offer.link)
    return url ? [url.origin] : []
  })])
  if (brand.brandInfo?.website) {
    const site = webUrl(brand.brandInfo.website)
    if (site) origins.add(site.origin)
  }
  const journey = dict(input.customerJourneySummary)
  const visits = webhook ? [{ landing: input.landing_site, referrer: input.referring_site }] :
    [journey.lastVisit, journey.firstVisit].map(visit => {
      const raw = dict(visit)
      return { landing: raw.landingPage, referrer: raw.referrerUrl, utm: raw.utmParameters }
    })
  const entries = visits.map(visit => marketingVisit(visit, brand, created, origins))
  const attribution = entries.find(visit => visit.utm) || entries.find(visit => visit.landing || visit.referrer) || entries[0]
  return { hash: hash(brand.id, shop, id), row: { created_at: new Date(created).toISOString(), total, currency, items, ...attribution } }
}

export async function recordOrder(admin: SupabaseClient, shop: string, brand: BrandData, input: unknown, shape: 'webhook' | 'graphql', now: Date) {
  const order = sanitizeOrder(input, shape, brand, shop, now)
  if (!order) return
  const saved = await admin.rpc('record_sales_order', { p_brand: brand.id, p_shop: shop, p_hash: order.hash, p_data: order.row })
  if (saved.error) throw new Error('Order intake could not save the receipt.')
}

export function orderHashes(brandId: string, shop: string, ids: unknown[]) {
  return [...new Set(ids.flatMap(value => {
    const id = shopifyId(value, 'Order')
    return id ? [orderHash(brandId, shop, id)] : []
  }))]
}

export async function eraseOrders(admin: SupabaseClient, brandId: string, shop: string, ids: unknown[]) {
  const hashes = orderHashes(brandId, shop, ids)
  if (!hashes.length) return
  const result = await admin.rpc('erase_sales_orders', { p_brand: brandId, p_hashes: hashes })
  if (result.error) throw new Error('Could not erase the selected Shopify orders.')
}

type PageInfo = { hasNextPage: boolean; endCursor: string | null }
type LineItems = { pageInfo: PageInfo; nodes: unknown[] }
type GraphOrder = { id: string; lineItems: LineItems; [key: string]: unknown }
const lineFields = 'nodes { product { id } variant { id } } pageInfo { hasNextPage endCursor }'
const visitFields = 'landingPage referrerUrl utmParameters { source medium campaign content }'
const ordersQuery = `query Orders($after: String, $search: String!) {
  orders(first: 15, after: $after, query: $search, sortKey: CREATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes { id createdAt totalPriceSet { shopMoney { amount currencyCode } }
      customerJourneySummary { firstVisit { ${visitFields} } lastVisit { ${visitFields} } }
      lineItems(first: 20) { ${lineFields} }
    }
  }
}`

export async function orderPage(connection: ShopConnection, after: string | null, anchor: Date, fetcher = fetch) {
  const from = new Date(+anchor - 59 * day).toISOString()
  const result = await shopGraph<{ orders: { nodes: GraphOrder[]; pageInfo: PageInfo } }>(connection, ordersQuery,
    { after, search: `created_at:>='${from}' created_at:<='${anchor.toISOString()}'` }, fetcher)
  const { nodes, pageInfo } = result.orders
  for (const order of nodes) {
    let page = order.lineItems.pageInfo
    while (page.hasNextPage) {
      if (!page.endCursor) throw new Error('Shopify did not return a line-item cursor.')
      const more: { order: { lineItems: LineItems } } = await shopGraph(connection,
        `query OrderLines($id: ID!, $after: String!) { order(id: $id) { lineItems(first: 100, after: $after) { ${lineFields} } } }`,
        { id: order.id, after: page.endCursor }, fetcher)
      const items = more.order.lineItems
      if (items.pageInfo.hasNextPage && items.pageInfo.endCursor === page.endCursor) throw new Error('Shopify returned the same cursor.')
      order.lineItems.nodes.push(...items.nodes)
      page = items.pageInfo
    }
  }
  if (pageInfo.hasNextPage && (!pageInfo.endCursor || pageInfo.endCursor === after)) throw new Error('Shopify did not return an order cursor.')
  return { nodes, after: pageInfo.hasNextPage ? pageInfo.endCursor : null }
}

type ShopRow = { brand_id: string; shop: string; token_ciphertext: string; orders_cursor: string | null; orders_anchor: string | null; orders_next_at: string }
export async function backfillShopOrders(admin: SupabaseClient, now: Date) {
  if (!shopifyOrdersEnabled()) return
  const deadline = Date.now() + 150_000
  const rows = await admin.from('offer_shopify_connections').select('brand_id,shop,token_ciphertext,orders_cursor,orders_anchor,orders_next_at,brands!inner(archived_at)')
    .eq('orders_authorized', true).lte('orders_next_at', now.toISOString()).is('brands.archived_at', null)
    .order('orders_next_at').limit(50)
  for (const row of (rows.data || []) as ShopRow[]) {
    if (Date.now() >= deadline - 15_000) break
    const token = open(row.token_ciphertext, `shopify:${row.brand_id}:${row.shop}`)
    if (!token) continue
    const claim = crypto.randomUUID()
    const anchor = row.orders_anchor && Date.parse(row.orders_anchor) > +now - day ? new Date(row.orders_anchor) : now
    const acquired = await admin.from('offer_shopify_connections').update({
      orders_claim: claim, orders_next_at: new Date(+now + 15 * 60_000).toISOString(),
    }).eq('brand_id', row.brand_id).eq('shop', row.shop).eq('orders_next_at', row.orders_next_at)
      .eq('orders_authorized', true).select('brand_id').maybeSingle()
    if (!acquired.data) continue
    try {
      const doc = await admin.from('brand_documents').select('data').eq('brand_id', row.brand_id).single()
      if (doc.error) throw new Error('Brand lookup failed.')
      const brand = { ...doc.data.data as BrandData, id: row.brand_id }
      let cursor = anchor === now ? null : row.orders_cursor
      for (let i = 0; i < 12 && Date.now() < deadline - 15_000; i++) {
        const page = await orderPage({ shop: row.shop, token }, cursor, anchor)
        for (const order of page.nodes) await recordOrder(admin, row.shop, brand, order, 'graphql', now)
        cursor = page.after
        await admin.from('offer_shopify_connections').update({
          orders_cursor: cursor, orders_anchor: cursor ? anchor.toISOString() : null,
          orders_next_at: new Date(+now + (cursor ? 30 * 60_000 : day)).toISOString(),
        }).eq('brand_id', row.brand_id).eq('orders_claim', claim)
        if (!cursor) break
      }
    } catch { /* The next tick retries from the last completely saved page. */ }
  }
}
