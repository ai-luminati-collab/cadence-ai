import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { randomUUID } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import { open, seal } from '@/lib/server/secret-box'
import { installShopConnection, oauthMessage, sameSignature, shopDomain, shopHmac, shopifyEnabled, requestedShopifyScope } from '@/lib/offers/shopify'

export const maxDuration = 300
const cookie = 'blanc-shopify-state'
const disabled = () => Response.json({ error: 'Shopify is off. Import from your website, photos, or a spreadsheet.' }, { status: 404 })

export const GET = withApiTelemetry("api/offers/shopify", async function GET(req: NextRequest) {
  if (!shopifyEnabled()) return disabled()
  const secret = process.env.SHOPIFY_CLIENT_SECRET
  const client = process.env.SHOPIFY_CLIENT_ID
  const appUrl = process.env.SHOPIFY_APP_URL
  if (!secret || !client || !appUrl) return Response.json({ error: 'Shopify is not configured. Try another import.' }, { status: 503 })
  const callback = new URL('/api/offers/shopify', appUrl)
  const params = req.nextUrl.searchParams
  const shop = shopDomain(params.get('shop') || '')
  if (!shop) return Response.json({ error: 'Enter your store’s myshopify.com domain.' }, { status: 400 })
  const code = params.get('code')
  if (!code) {
    const brandId = params.get('brandId') || ''
    const access = await checkBrandAccess(brandId, 'admin')
    if (!access.ok || !access.userId) return Response.json({ error: 'A workspace admin must connect Shopify.' }, { status: 403 })
    const nonce = randomUUID()
    const redirect = new URL(`https://${shop}/admin/oauth/authorize`)
    redirect.search = new URLSearchParams({ client_id: client, scope: requestedShopifyScope(), redirect_uri: callback.href, state: nonce }).toString()
    const response = NextResponse.redirect(redirect)
    response.cookies.set(cookie, seal(JSON.stringify({ nonce, shop, brandId, user: access.userId, until: Date.now() + 600_000 }), cookie),
      { httpOnly: true, sameSite: 'lax', secure: true, maxAge: 600, path: callback.pathname })
    return response
  }
  const saved = open(req.cookies.get(cookie)?.value || '', cookie)
  const session = saved ? JSON.parse(saved) as { nonce: string; shop: string; brandId: string; user: string; until: number } : null
  if (!session || session.shop !== shop || session.nonce !== params.get('state') || session.until < Date.now() ||
      !sameSignature(params.get('hmac'), shopHmac(oauthMessage(params), secret, 'hex'))) {
    return Response.json({ error: 'Shopify login expired. Start the connection again.' }, { status: 400 })
  }
  const access = await checkBrandAccess(session.brandId, 'admin')
  if (!access.ok || access.userId !== session.user) return Response.json({ error: 'Sign in to the same workspace to connect Shopify.' }, { status: 403 })
  const next = new URL('/offers', appUrl)
  next.searchParams.set('brandId', session.brandId)
  try {
    await installShopConnection(session.brandId, shop, code, callback.href)
    next.searchParams.set('shopify', 'connected')
  } catch {
    next.searchParams.set('shopify', 'error')
  }
  const response = NextResponse.redirect(next)
  response.cookies.set(cookie, '', { maxAge: 0, path: callback.pathname })
  return response
})

export const POST = withApiTelemetry("api/offers/shopify", async function POST(req: Request) {
  if (!shopifyEnabled()) return disabled()
  const secret = process.env.SHOPIFY_CLIENT_SECRET
  const raw = await req.text()
  if (!secret || !sameSignature(req.headers.get('x-shopify-hmac-sha256'), shopHmac(raw, secret, 'base64'))) return new Response(null, { status: 401 })
  const shop = shopDomain(req.headers.get('x-shopify-shop-domain') || '')
  const topic = req.headers.get('x-shopify-topic') || ''
  if (!shop || !['products/update', 'products/delete', 'inventory_levels/update'].includes(topic)) return new Response(null, { status: 204 })
  const admin = getAdmin()
  const row = await admin?.from('offer_shopify_connections').select('brand_id').eq('shop', shop).maybeSingle()
  if (!row || row.error) return new Response(null, { status: 503 })
  if (!row.data) return new Response(null, { status: 204 })
  const result = await admin?.from('offer_shopify_connections').update({ synced_at: null }).eq('brand_id', row.data.brand_id)
  return new Response(null, { status: result?.error ? 503 : 204 })
})
