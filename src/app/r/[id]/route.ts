import { getAdmin } from '@/lib/server/admin'
import { redirectEnabled } from '@/lib/sales/links'
import { followSalesLink } from '@/lib/sales/redirects'

export const runtime = 'nodejs'
const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' }

async function go(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!redirectEnabled()) return new Response(null, { status: 404, headers })
  const admin = getAdmin()
  if (!admin) return new Response(null, { status: 503, headers })
  const { id } = await context.params
  // Count visits only. The request URL, cookies, IP and request headers are never stored.
  const prefetch = /prefetch|preview/i.test((request.headers.get('sec-purpose') || '') + ' ' + (request.headers.get('purpose') || ''))
  try {
    const destination = await followSalesLink(admin, id, request.method === 'GET' && !prefetch)
    return destination ? new Response(null, { status: 302, headers: { ...headers, Location: destination } })
      : new Response(null, { status: 404, headers })
  } catch {
    return new Response(null, { status: 503, headers })
  }
}

export const GET = go
export const HEAD = go
