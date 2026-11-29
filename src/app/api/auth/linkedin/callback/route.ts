import { NextRequest, NextResponse } from 'next/server'
import { stripLongDashes } from '@/lib/text-hygiene'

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

  if (errorDesc) {
    return NextResponse.redirect(
      new URL(`/studio?tab=connectors&li_error=${encodeURIComponent(stripLongDashes(errorDesc))}`, origin)
    )
  }

  const expectedState = req.cookies.get('blanc_linkedin_oauth_state')?.value
  if (!code || !state || !expectedState || state !== expectedState) {
    return NextResponse.redirect(
      new URL('/studio?tab=connectors&li_error=' + encodeURIComponent('LinkedIn OAuth verification failed. Please retry.'), origin)
    )
  }

  const clientId = process.env.LINKEDIN_CLIENT_ID?.trim()
  const clientSecret = process.env.LINKEDIN_CLIENT_SECRET?.trim()
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(
      new URL(
        '/studio?tab=connectors&li_error=' +
          encodeURIComponent('Missing LINKEDIN_CLIENT_ID or LINKEDIN_CLIENT_SECRET in Vercel.'),
        origin
      )
    )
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
      return NextResponse.redirect(
        new URL(`/studio?tab=connectors&li_error=${encodeURIComponent(stripLongDashes(msg))}`, origin)
      )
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

    const payload = JSON.stringify({
      accessToken,
      personUrn,
      memberName,
      email,
      connectedAt: new Date().toISOString(),
    })

    const res = NextResponse.redirect(
      new URL(`/studio?tab=connectors&linkedin=connected&li=${encodeURIComponent(memberName)}`, origin)
    )
    res.cookies.delete('blanc_linkedin_oauth_state')
    res.cookies.set('blanc_linkedin_conn', Buffer.from(payload, 'utf8').toString('base64'), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: expiresIn,
    })
    return res
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'LinkedIn connection failed.'
    return NextResponse.redirect(
      new URL(`/studio?tab=connectors&li_error=${encodeURIComponent(stripLongDashes(msg))}`, origin)
    )
  }
}
