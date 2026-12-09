import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { stripLongDashes } from '@/lib/text-hygiene'
import { finishOAuth, oauthPopupResponse } from '@/lib/server/oauth-finish'

/**
 * LinkedIn OAuth 2.0 Callback (`/api/auth/linkedin/callback`).
 * Exchanges authorization code at `POST https://www.linkedin.com/oauth/v2/accessToken`,
 * fetches member identity (`sub`, `name`, `email`) via OpenID Connect `/v2/userinfo`,
 * and stores the token + `urn:li:person:{sub}` securely in an httpOnly cookie.
 */
export const GET = withApiTelemetry("api/auth/linkedin/callback", async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin
  const code = req.nextUrl.searchParams.get('code')
  const state = req.nextUrl.searchParams.get('state')
  const errorDesc = req.nextUrl.searchParams.get('error_description') || req.nextUrl.searchParams.get('error')
  const savedBrandId = (req.cookies.get('blanc_oauth_brand_id')?.value || '').trim()
  const isPopup = req.cookies.get('blanc_oauth_popup')?.value === '1'

  const buildStudioUrl = (extraParams: Record<string, string>) => {
    const url = new URL('/studio', origin)
    if (savedBrandId) url.searchParams.set('brandId', savedBrandId)
    url.searchParams.set('tab', 'connectors')
    for (const [k, v] of Object.entries(extraParams)) {
      url.searchParams.set(k, v)
    }
    return url
  }

  const fail = (message: string) => {
    if (isPopup) return oauthPopupResponse({ provider: 'linkedin', ok: false, error: message })
    const res = NextResponse.redirect(buildStudioUrl({ li_error: message }))
    res.cookies.delete('blanc_oauth_brand_id')
    res.cookies.delete('blanc_oauth_popup')
    return res
  }

  if (errorDesc) {
    return fail(stripLongDashes(errorDesc))
  }

  const expectedState = req.cookies.get('blanc_linkedin_oauth_state')?.value
  if (!code || !state || !expectedState || state !== expectedState) {
    return fail('LinkedIn OAuth verification failed. Please retry.')
  }

  const clientId = process.env.LINKEDIN_CLIENT_ID?.trim()
  const clientSecret = process.env.LINKEDIN_CLIENT_SECRET?.trim()
  if (!clientId || !clientSecret) {
    return fail('Missing LINKEDIN_CLIENT_ID or LINKEDIN_CLIENT_SECRET in Vercel.')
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

    try {
      const infoRes = await fetch('https://api.linkedin.com/v2/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (infoRes.ok) {
        const info = await infoRes.json()
        if (info?.sub) personUrn = `urn:li:person:${info.sub}`
        if (info?.name) memberName = String(info.name)
      }
    } catch {
      // Handled below
    }

    if (!personUrn) {
      const res = NextResponse.redirect(buildStudioUrl({ li_error: 'LinkedIn did not share your profile. Please connect again.' }))
      res.cookies.delete('blanc_oauth_brand_id')
      return res
    }
    return finishOAuth({
      provider: 'linkedin',
      brandId: savedBrandId,
      accessToken,
      account: { personUrn, memberName },
      providerUserId: personUrn,
      expiresInSeconds: expiresIn,
      successUrl: buildStudioUrl({ linkedin: 'connected', li: memberName }),
      errorUrl: (message) => buildStudioUrl({ li_error: message }),
      popup: isPopup,
      successLabel: memberName,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'LinkedIn connection failed.'
    const res = NextResponse.redirect(buildStudioUrl({ li_error: stripLongDashes(msg) }))
    res.cookies.delete('blanc_oauth_brand_id')
    return res
  }
})
