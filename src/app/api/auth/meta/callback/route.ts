import { NextRequest, NextResponse } from 'next/server'
import { stripLongDashes } from '@/lib/text-hygiene'
import { setBrandOAuthCookie } from '@/lib/oauth-brand-store'

/**
 * Meta Unified Login OAuth Callback (`/api/auth/meta/callback`).
 * Exchanges authorization code for a System-User Access Token (SUAT),
 * discovers linked Instagram Business Account & Facebook Page, and stores
 * the session securely in an httpOnly cookie.
 */
export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin
  const code = req.nextUrl.searchParams.get('code')
  const state = req.nextUrl.searchParams.get('state')
  const errorDesc = req.nextUrl.searchParams.get('error_description') || req.nextUrl.searchParams.get('error')
  const savedBrandId = (req.cookies.get('blanc_oauth_brand_id')?.value || '').trim()

  const buildStudioUrl = (extraParams: Record<string, string>) => {
    const url = new URL('/studio', origin)
    if (savedBrandId) url.searchParams.set('brandId', savedBrandId)
    url.searchParams.set('tab', 'connectors')
    for (const [k, v] of Object.entries(extraParams)) {
      url.searchParams.set(k, v)
    }
    return url
  }

  if (errorDesc) {
    const res = NextResponse.redirect(buildStudioUrl({ meta_error: stripLongDashes(errorDesc) }))
    res.cookies.delete('blanc_oauth_brand_id')
    return res
  }

  const expectedState = req.cookies.get('blanc_meta_oauth_state')?.value
  if (!code || !state || !expectedState || state !== expectedState) {
    const res = NextResponse.redirect(buildStudioUrl({ meta_error: 'Meta OAuth verification failed. Please retry.' }))
    res.cookies.delete('blanc_oauth_brand_id')
    return res
  }

  const appId = process.env.META_APP_ID?.trim() || '4780941765525594'
  const appSecret = process.env.META_APP_SECRET?.trim()
  if (!appSecret) {
    const res = NextResponse.redirect(
      buildStudioUrl({ meta_error: 'Add META_APP_SECRET in Vercel Environment Variables and redeploy.' })
    )
    res.cookies.delete('blanc_oauth_brand_id')
    return res
  }

  try {
    const redirectUri = `${origin}/api/auth/meta/callback`
    const tokenUrl = new URL('https://graph.facebook.com/v22.0/oauth/access_token')
    tokenUrl.searchParams.set('client_id', appId)
    tokenUrl.searchParams.set('client_secret', appSecret)
    tokenUrl.searchParams.set('redirect_uri', redirectUri)
    tokenUrl.searchParams.set('code', code)

    const tokenRes = await fetch(tokenUrl.toString())
    const tokenJson = await tokenRes.json()
    if (!tokenRes.ok || !tokenJson?.access_token) {
      const msg = tokenJson?.error?.message || 'Could not exchange Meta authorization code.'
      const res = NextResponse.redirect(buildStudioUrl({ meta_error: stripLongDashes(msg) }))
      res.cookies.delete('blanc_oauth_brand_id')
      return res
    }

    const accessToken = String(tokenJson.access_token)

    // Discover linked Pages and Instagram Business Accounts
    let igUserId: string | null = null
    let igUsername: string | null = null
    let pageId: string | null = null
    let pageName: string | null = null

    try {
      const acctUrl = new URL('https://graph.facebook.com/v22.0/me/accounts')
      acctUrl.searchParams.set('fields', 'id,name,instagram_business_account{id,username}')
      acctUrl.searchParams.set('access_token', accessToken)
      const acctRes = await fetch(acctUrl.toString())
      const acctJson = await acctRes.json()
      const pages = Array.isArray(acctJson?.data) ? acctJson.data : []
      for (const p of pages) {
        if (!pageId && p?.id) {
          pageId = String(p.id)
          pageName = String(p.name || 'Facebook Page')
        }
        if (p?.instagram_business_account?.id) {
          igUserId = String(p.instagram_business_account.id)
          igUsername = String(p.instagram_business_account.username || 'instagram_account')
          pageId = String(p.id)
          pageName = String(p.name || pageName || '')
          break
        }
      }
    } catch {
      // Keep token stored even if page discovery returned partial data
    }

    const label = igUsername ? `@${igUsername}` : pageName || 'Meta Account'
    const res = NextResponse.redirect(buildStudioUrl({ meta: 'connected', ig: label }))
    res.cookies.delete('blanc_meta_oauth_state')
    res.cookies.delete('blanc_oauth_brand_id')
    if (savedBrandId) {
      setBrandOAuthCookie(
        res,
        'meta',
        savedBrandId,
        {
          brandId: savedBrandId,
          accessToken,
          igUserId,
          igUsername,
          pageId,
          pageName,
          connectedAt: new Date().toISOString(),
        },
        60 * 60 * 24 * 180
      )
    }
    // Remove legacy unscoped cookie so it never bleeds into other brands
    res.cookies.delete('blanc_meta_conn')
    return res
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Meta connection failed.'
    const res = NextResponse.redirect(buildStudioUrl({ meta_error: stripLongDashes(msg) }))
    res.cookies.delete('blanc_oauth_brand_id')
    return res
  }
}
