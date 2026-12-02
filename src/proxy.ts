import { type NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/middleware'

export async function proxy(request: NextRequest) {
  return await updateSession(request)
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * Feel free to modify this pattern to include more paths.
     */
    /*
     * Cron and provider webhooks are authenticated by their route handlers.
     */
    '/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|docs|privacy|terms|data-deletion|api/health(?:/|$)|api/cron|api/apify/webhook|api/mcp|api/webhooks/slack|r/|api/webhooks/shopify|api/webhooks/meta|api/webhooks/whatsapp|api/webhooks/razorpay|api/webhooks/paddle|api/auth/meta/data-deletion|api/auth/meta/deauthorize|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
