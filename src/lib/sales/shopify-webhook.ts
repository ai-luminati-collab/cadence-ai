import { sameSignature, shopDomain, shopHmac } from '@/lib/offers/shopify'

export async function receiveShopifyOrderWebhook(request: Request, secret: string | undefined,
  handle: (shop: string, topic: string, payload: unknown) => Promise<unknown>) {
  const response = (status: number) => new Response(null, { status })
  const signature = request.headers.get('x-shopify-hmac-sha256')
  if (!secret || !signature) return response(401)
  const reader = request.body?.getReader()
  if (!reader) return response(400)
  try {
    const chunks: Uint8Array[] = []
    let length = 0
    for (;;) {
      const part = await reader.read()
      if (part.done) break
      length += part.value.length
      if (length > 2_097_152) { await reader.cancel(); return response(413) }
      chunks.push(part.value)
    }
    const raw = Buffer.concat(chunks)
    if (!sameSignature(signature, shopHmac(raw, secret, 'base64'))) return response(401)
    const shop = shopDomain(request.headers.get('x-shopify-shop-domain') || '')
    const topic = request.headers.get('x-shopify-topic') || ''
    if (!shop) return response(400)
    if (!['orders/create', 'customers/redact', 'shop/redact'].includes(topic)) return response(204)
    let parsed: unknown
    try { parsed = JSON.parse(raw.toString('utf8')) } catch { return response(400) }
    await handle(shop, topic, parsed)
    return response(204)
  } catch { return response(503) }
}
