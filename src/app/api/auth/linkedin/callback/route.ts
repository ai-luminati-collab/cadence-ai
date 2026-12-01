import { NextRequest, NextResponse } from 'next/server'
import { stripLongDashes } from '@/lib/text-hygiene'
import { setBrandOAuthCookie } from '@/lib/oauth-brand-store'

/**
 * LinkedIn OAuth 2.0 Callback (`/api/auth/linkedin/callback`).
 * Exchanges authorization code at `POST https://www.linkedin.com/oauth/v2/accessToken`,
 * fetches member identity (`sub`, `name`, `email`) via OpenID Connect `/v2/userinfo`,
 * and stores the token + `urn:li:person:{sub}` securely in an httpOnly cookie.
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
    const res = NextResponse.redirect(buildStudioUrl({ li_error: stripLongDashes(errorDesc) }))
    res.cookies.delete('blanc_oauth_brand_id')
    return res
  }

  const expectedState = req.cookies.get('blanc_linkedin_oauth_state')?.value
  if (!code || !state || !expectedState || state !== expectedState) {
    const res = NextResponse.redirect(buildStudioUrl({ li_error: 'LinkedIn OAuth verification failed. Please retry.' }))
    res.cookies.delete('blanc_oauth_brand_id')
    return res
  }

  const clientId = process.env.LINKEDIN_CLIENT_ID?.trim()
  const clientSecret = process.env.LINKEDIN_CLIENT_SECRET?.trim()
  if (!clientId || !clientSecret) {
    const res = NextResponse.redirect(
      buildStudioUrl({ li_error: 'Missing LINKEDIN_CLIENT_ID or LINKEDIN_CLIENT_SECRET in Vercel.' })
    )
    res.cookies.delete('blanc_oauth_brand_id')
    return res
  }

  try {
    const redirectUri = `${origin}/api/auth/linkedin/callback`
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
    })

    const tokenRes = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    })
    const tokenJson = await tokenRes.json().catch(() => ({}))
    if (!tokenRes.ok || !tokenJson?.access_token) {
      const msg = tokenJson?.error_description || tokenJson?.error || 'Could not exchange LinkedIn authorization code.'
      const res = NextResponse.redirect(buildStudioUrl({ li_error: stripLongDashes(msg) }))
      res.cookies.delete('blanc_oauth_brand_id')
      return res
    }

    const accessToken = String(tokenJson.access_token)
    const expiresIn = typeof tokenJson.expires_in === 'number' ? tokenJson.expires_in : 60 * 60 * 24 * 60

    // Fetch authenticated member URN via official OpenID Connect userinfo endpoint
    let personUrn: string | null = null
    let memberName = 'LinkedIn Member'
    let email: string | null = null

    try {
      const infoRes = await fetch('https://api.linkedin.com/v2/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (infoRes.ok) {
        const info = await infoRes.json()
        if (info?.sub) personUrn = `urn:li:person:${info.sub}`
        if (info?.name) memberName = String(info.name)
        if (info?.email) email = String(info.email)
      }
    } catch {
      // Keep token stored even if userinfo fetch fails transiently
    }

    const res = NextResponse.redirect(buildStudioUrl({ linkedin: 'connected', li: memberName }))
    res.cookies.delete('blanc_linkedin_oauth_state')
    res.cookies.delete('blanc_oauth_brand_id')
    if (savedBrandId) {
      setBrandOAuthCookie(
        res,
        'linkedin',
        savedBrandId,
        {
          brandId: savedBrandId,
          accessToken,
          personUrn,
          memberName,
          email,
          connectedAt: new Date().toISOString(),
        },
        expiresIn
      )
    }
    // Remove legacy unscoped cookie so it never bleeds into other brands
    res.cookies.delete('blanc_linkedin_conn')
    return res
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'LinkedIn connection failed.'
    const res = NextResponse.redirect(buildStudioUrl({ li_error: stripLongDashes(msg) }))
    res.cookies.delete('blanc_oauth_brand_id')
    return res
  }
}
