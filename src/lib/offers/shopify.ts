import { shopifyOrdersEnabled } from '@/lib/sales/links'
import { createHmac, timingSafeEqual } from 'node:crypto'
import type { BrandData } from '@/stores/brand'
import { getAdmin } from '@/lib/server/admin'
import { open, seal } from '@/lib/server/secret-box'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { addAgentItems } from '@/lib/agents/state'
import { newOffer, readOffers, type Offer, type OfferStock } from './catalog'

export const shopifyEnabled = () => process.env.SHOPIFY_ENABLED?.trim() === 'true'
export const shopifyScope = 'read_products,read_inventory'
export const requestedShopifyScope = () => shopifyOrdersEnabled() ? shopifyScope + ',read_orders' : shopifyScope
export const shopifyTopics = ['PRODUCTS_UPDATE', 'PRODUCTS_DELETE', 'INVENTORY_LEVELS_UPDATE'] as const
export const shopDomain = (value: string) => /^[a-z\d][a-z\d-]{0,62}\.myshopify\.com$/.test(value) ? value : null
export const shopHmac = (text: string | Buffer, key: string, encoding: 'base64' | 'hex') => createHmac('sha256', key).update(text).digest(encoding)
export function sameSignature(actual: string | null, expected: string) {
  return Boolean(actual && Buffer.byteLength(actual) === Buffer.byteLength(expected) && timingSafeEqual(Buffer.from(actual), Buffer.from(expected)))
}

export function oauthMessage(params: URLSearchParams) {
  const copy = new URLSearchParams(params)
  copy.delete('hmac')
  copy.delete('signature')
  copy.sort()
  return [...copy].map(([key, value]) => `${key}=${value}`).join('&')
}

const apiVersion = '2026-10'
const productFields = `id title status description handle onlineStoreUrl images(first: 30) { nodes { id url } }
  variants(first: 250) { nodes { id title price inventoryQuantity inventoryPolicy inventoryItem { id tracked } image { id url } } }`
type Image = { id: string; url: string }
type ShopifyProduct = { id: string; title: string; description?: string; status: string; onlineStoreUrl?: string | null;
  images?: { nodes?: Image[] }; variants?: { nodes?: Array<{ id: string; title: string; price: string; inventoryQuantity?: number; inventoryPolicy?: string; inventoryItem?: { id: string; tracked: boolean }; image?: Image }> } }
export type ShopConnection = { shop: string; token: string }

export async function shopGraph<T>({ shop, token }: ShopConnection, query: string, variables: Record<string, unknown> = {}, fetcher = fetch): Promise<T> {
  if (!shopDomain(shop)) throw new Error('Invalid shop.')
  const reply = await fetcher(`https://${shop}/admin/api/${apiVersion}/graphql.json`, { method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
    body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(12_000) })
  if (!reply.ok) throw new Error('Shopify could not be read. Check the connection or try the photos path.')
  const payload = await reply.json() as { data?: T; errors?: unknown[] }
  if (payload.errors?.length || !payload.data) throw new Error('Shopify could not complete the request.')
  return payload.data
}

export function productOffer(product: ShopifyProduct, currency: string, now: Date): Offer | null {
  if (product.status !== 'ACTIVE') return null
  const price = (value: string) => `${currency} ${value}`
  const inventory = (variant: NonNullable<NonNullable<ShopifyProduct['variants']>['nodes']>[number]): OfferStock => {
    if (variant.inventoryPolicy === 'CONTINUE' && (variant.inventoryQuantity ?? 0) <= 0) return 'made_to_order'
    if (variant.inventoryItem?.tracked !== true || typeof variant.inventoryQuantity !== 'number') return 'unknown'
    return variant.inventoryQuantity <= 0 ? 'out' : variant.inventoryQuantity <= 3 ? 'low' : 'in'
  }
  const at = now.toISOString()
  const sourceVariants = product.variants?.nodes || []
  const variants = sourceVariants.map(variant => ({ id: variant.id, name: variant.title, stock: inventory(variant),
    stockCheckedAt: at, price: price(variant.price), photoIds: variant.image ? [variant.image.id] : [] }))
  const stock = (['in', 'low', 'made_to_order', 'unknown', 'out'] as const).find(state => variants.some(variant => variant.stock === state)) || 'unknown'
  const images = new Map([...(product.images?.nodes || []), ...sourceVariants.flatMap(variant => variant.image ? [variant.image] : [])].map(image => [image.id, image]))
  const uniquePrices = [...new Set(variants.map(variant => variant.price))]
  return { ...newOffer(`shopify:${product.id}`, product.title), sourceId: product.id, description: product.description?.slice(0, 500),
    price: uniquePrices.length === 1 ? uniquePrices[0] : undefined, priceSource: 'store',
    priceConfirmedAt: at, stockSource: 'store', stockCheckedAt: at, stock, link: product.onlineStoreUrl || undefined,
    variants: variants.length === 1 && variants[0].name === 'Default Title' ? [] : variants,
    photos: [...images.values()].map((image, index) => ({ ...image, role: index === 0 ? 'main' : 'detail', grade: 'use_after_cleanup', ownPhoto: false })),
  }
}

export async function shopProducts(connection: ShopConnection, now = new Date(), fetcher = fetch) {
  type Page = { shop: { currencyCode: string }; products: { nodes: ShopifyProduct[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } }
  const items: Offer[] = []
  let after: string | null = null
  do {
    const result: Page = await shopGraph(connection,
      `query Products($after: String) { shop { currencyCode } products(first: 3, after: $after, query: "status:active") { nodes { ${productFields} } pageInfo { hasNextPage endCursor } } }`, { after }, fetcher)
    items.push(...result.products.nodes.flatMap(product => productOffer(product, result.shop.currencyCode, now) || []))
    after = result.products.pageInfo.hasNextPage ? result.products.pageInfo.endCursor : null
  } while (after && items.length < 1000)
  if (after) throw new Error('The Shopify catalog exceeds the current sync limit.')
  return items
}

export async function getShopConnection(brandId: string): Promise<ShopConnection | null> {
  if (!shopifyEnabled()) return null
  const result = await getAdmin()?.from('offer_shopify_connections').select('shop, token_ciphertext').eq('brand_id', brandId).maybeSingle()
  const row = result?.data
  if (!row) return null
  const token = open(row.token_ciphertext, `shopify:${brandId}:${row.shop}`)
  return token ? { shop: row.shop, token } : null
}

export async function readLiveOffer(brandId: string, offer: Offer) {
  if (!shopifyEnabled() || !offer.sourceId) return offer
  const connection = await getShopConnection(brandId)
  if (!connection) throw new Error('Shopify is unavailable.')
  const result = await shopGraph<{ shop: { currencyCode: string }; product?: ShopifyProduct | null }>(connection,
    `query Product($id: ID!) { shop { currencyCode } product(id: $id) { ${productFields} } }`, { id: offer.sourceId })
  const fresh = result.product ? productOffer(result.product, result.shop.currencyCode, new Date()) : null
  return fresh && { ...mergeStoreOffer(offer, fresh), stock: fresh.stock, stockCheckedAt: fresh.stockCheckedAt, price: fresh.price }
}

function mergeStoreOffer(before: Offer, fresh: Offer): Offer {
  const photos = new Map(before.photos.map(photo => [photo.id, photo]))
  return { ...before, removedAt: undefined, stock: before.stockSource === 'owner' ? before.stock : fresh.stock,
    stockCheckedAt: before.stockSource === 'owner' ? before.stockCheckedAt : fresh.stockCheckedAt,
    price: before.priceSource === 'owner' ? before.price : fresh.price,
    variants: fresh.variants, photos: [...fresh.photos.map(photo => {
      const prior = photos.get(photo.id)
      const unchanged = prior?.url === photo.url
      photos.delete(photo.id)
      return unchanged ? prior : photo
    }), ...[...photos.values()].filter(photo => !photo.id.startsWith('gid://shopify/'))],
  }
}

export async function syncShopCatalog(brandId: string, now = new Date()) {
  const connection = await getShopConnection(brandId)
  if (!connection) throw new Error('Connect your Shopify store first, or use photos.')
  const listings = await shopProducts(connection, now)
  const active = new Map(listings.map(item => [item.id, item]))
  const saved = await updateBrandDocument(brandId, (doc: BrandData) => {
    if (!doc.brandInfo) return null
    const offers = readOffers(doc.brandInfo).map(offer => {
      if (!offer.sourceId) return offer
      const fresh = active.get(offer.id)
      return fresh ? mergeStoreOffer(offer, fresh) : { ...offer, removedAt: offer.removedAt || now.toISOString() }
    })
    const existing = new Set(offers.map(offer => offer.id))
    const additions = listings.filter(offer => !existing.has(offer.id))
    const notices = offers.filter(offer => offer.removedAt === now.toISOString()).map(offer => ({ id: `shopify-removed:${offer.id}:${now.toISOString()}`,
      agent: 'safety' as const, createdAt: now.toISOString(), summary: `${offer.name} was removed in Shopify. Future sends are on hold.` }))
    if (additions.length) notices.push({ id: `shopify-new:${now.toISOString()}`, agent: 'safety', createdAt: now.toISOString(),
      summary: `${additions.length} new Shopify offers are ready to confirm.` })
    return addAgentItems({ ...doc, brandInfo: { ...doc.brandInfo, offers: [...offers, ...additions.map(offer => ({ ...offer, priceConfirmedAt: undefined }))] } }, notices)
  })
  if (!saved) throw new Error('Could not save the Shopify catalog. Try again.')
  const admin = getAdmin()
  const lookup = await admin?.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle()
  const doc = lookup?.data?.data as BrandData | undefined
  if (doc) {
    const removed = new Set(readOffers(doc.brandInfo).filter(offer => offer.removedAt).map(offer => offer.id))
    const posts = (doc.calendar || []).filter(post => post.offerSelection && removed.has(post.offerSelection.offerId)).map(post => post.id)
    if (posts.length) await admin?.from('scheduled_posts').update({ status: 'needs_attention', note: 'Offer removed from Shopify.' })
      .eq('brand_id', brandId).eq('status', 'scheduled').in('post_id', posts)
  }
  await admin?.from('offer_shopify_connections').update({ synced_at: now.toISOString() }).eq('brand_id', brandId)
  return listings
}

export async function installShopConnection(brandId: string, shop: string, code: string, webhook: string) {
  const response = await fetch(`https://${shop}/admin/oauth/access_token`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
    body: JSON.stringify({ client_id: process.env.SHOPIFY_CLIENT_ID, client_secret: process.env.SHOPIFY_CLIENT_SECRET, code }), signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error('Shopify could not connect.')
  const result = await response.json() as { access_token?: string; scope?: string }
  if (!result.access_token || !requestedShopifyScope().split(',').every(scope => result.scope?.split(',').includes(scope))) throw new Error('Shopify did not grant product and inventory access.')
  const connection = { shop, token: result.access_token }
  const admin = getAdmin()
  if (!admin) throw new Error('Shopify storage is unavailable.')
  const save = await admin.from('offer_shopify_connections').upsert({ brand_id: brandId, shop, token_ciphertext: seal(connection.token, `shopify:${brandId}:${shop}`),
    ...(shopifyOrdersEnabled() ? { orders_authorized: true, orders_next_at: new Date().toISOString(), orders_cursor: null, orders_anchor: null, orders_claim: null } : {}),
  }, { onConflict: 'brand_id' })
  if (save.error) throw new Error('Shopify connection could not be saved.')
  const topics = [...shopifyTopics.map(topic => ({ topic, uri: webhook })),
    ...(shopifyOrdersEnabled() ? [{ topic: 'ORDERS_CREATE', uri: new URL('/api/webhooks/shopify', webhook).href }] : [])]
  for (const { topic, uri } of topics) {
    const subscription = { uri, format: 'JSON', ...(topic === 'ORDERS_CREATE' ? {
      includeFields: ['id','admin_graphql_api_id','created_at','total_price','currency','line_items.product_id',
        'line_items.variant_id','landing_site','referring_site'],
    } : {}) }
    const registered = await shopGraph<{ webhookSubscriptionCreate: { userErrors: Array<{ message: string }> } }>(connection,
      'mutation Subscribe($topic: WebhookSubscriptionTopic!, $subscription: WebhookSubscriptionInput!) { webhookSubscriptionCreate(topic: $topic, webhookSubscription: $subscription) { userErrors {message} } }', { topic, subscription })
    if (registered.webhookSubscriptionCreate.userErrors.some(error => !/already|taken/i.test(error.message))) throw new Error('Shopify webhooks could not be registered.')
  }
}

// The public feed has no access token and doesn't always carry a currency.
export function publicProducts(text: string, page: URL): Offer[] {
  const feed = JSON.parse(text)
  if (!Array.isArray(feed?.products)) return []
  return feed.products.slice(0, 6).flatMap((p: { id: number; title: string; handle: string; images?: { id: number; src: string }[]; variants?: {id:number; title:string; price:string; available:boolean}[] }) => {
    if (!p?.title || !p.handle || !p.id) return []
    const variants = (p.variants || []).filter(v => v.available !== false && /^\d+(\.\d+)?$/.test(v.price))
    if (p.variants?.length && !variants.length) return []
    const offer = productOffer({
      id: String(p.id), status: 'ACTIVE', title: p.title, onlineStoreUrl: new URL('/products/' + encodeURIComponent(p.handle), page).href,
      images: { nodes: (p.images || []).filter(i => /^https:\/\//.test(i.src)).map(i => ({id:String(i.id),url:i.src})) },
      variants: { nodes: variants.map(v => ({id:String(v.id),title:v.title,price:v.price})) },
    }, typeof feed.currency === 'string' ? feed.currency : '', new Date())
    if (!offer) return []
    const prices = variants.map(v => Number(v.price))
    return [{...offer, priceConfirmedAt: undefined, price: offer.price?.trim() || (prices.length ? 'from ' + Math.min(...prices) : undefined)}]
  })
}
