import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import type { BrandData } from '@/stores/brand'
import { getAdmin } from '@/lib/server/admin'
import { shopifyOrdersEnabled } from '@/lib/sales/links'
import { eraseOrders, recordOrder } from '@/lib/sales/orders'
import { receiveShopifyOrderWebhook } from '@/lib/sales/shopify-webhook'

export const runtime = 'nodejs'

export const POST = withApiTelemetry("api/webhooks/shopify", async function POST(request: Request) {
  const topic = request.headers.get('x-shopify-topic')
  if (!shopifyOrdersEnabled() && !['customers/redact', 'shop/redact'].includes(topic || '')) return new Response(null, { status: 404 })
  return receiveShopifyOrderWebhook(request, process.env.SHOPIFY_CLIENT_SECRET, async (shop, topic, payload) => {
    if (topic !== 'orders/create' && (payload as { shop_domain?: unknown } | null)?.shop_domain !== shop) {
      throw new Error('Shopify erasure shop did not match the signed payload.')
    }
    const admin = getAdmin()
    if (!admin) throw new Error('Sales storage is unavailable.')
    if (topic === 'shop/redact') {
      const erased = await admin.rpc('erase_sales_shop', { p_shop: shop })
      if (erased.error) throw new Error('Shop erasure failed.')
      return
    }
    const result = await admin.from('offer_shopify_connections').select('brand_id,orders_authorized').eq('shop', shop).maybeSingle()
    if (result.error) throw new Error('Shop lookup failed.')
    if (!result.data) return
    const { brand_id, orders_authorized } = result.data
    if (topic === 'customers/redact') {
      const ids = (payload as { orders_to_redact?: unknown } | null)?.orders_to_redact
      if (Array.isArray(ids)) await eraseOrders(admin, brand_id, shop, ids)
      return
    }
    if (!orders_authorized || !shopifyOrdersEnabled()) return
    const doc = await admin.from('brand_documents').select('data,brands!inner(archived_at)').eq('brand_id', brand_id)
      .is('brands.archived_at', null).maybeSingle()
    if (doc.error) throw new Error('Brand lookup failed.')
    if (doc.data) await recordOrder(admin, shop, { ...doc.data.data as BrandData, id: brand_id }, payload, 'webhook', new Date())
  })
})
