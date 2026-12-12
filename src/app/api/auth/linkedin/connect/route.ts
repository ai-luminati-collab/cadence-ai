import { isProofMapPreview } from '@/lib/brand-chat/preview'
import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { oauthPopupResponse } from '@/lib/server/oauth-finish'

/**
 * Initiates LinkedIn 3-Legged OAuth 2.0 Authorization Code Flow
 * using OpenID Connect (`openid profile email`) + Share on LinkedIn (`w_member_social`).
 * Requires LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET in Vercel env vars.
 */
export const GET = withApiTelemetry("api/auth/linkedin/connect", async function GET(req: NextRequest) {
  const clientId = process.env.LINKEDIN_CLIENT_ID?.trim()
  const origin = req.nextUrl.origin
  const brandId = (req.nextUrl.searchParams.get('brandId') || '').trim()
  if (brandId.startsWith('brand_chat_') && isProofMapPreview()) {
    return NextResponse.json({ error: 'Preview uses public metrics and share-only delivery.' }, { status: 403 })
  }
  const popup = req.nextUrl.searchParams.get('popup') === '1'

  if (!clientId) {
    const msg = 'Add LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET in Vercel Environment Variables first.'
    if (popup) return oauthPopupResponse({ provider: 'linkedin', ok: false, error: msg })
    const errUrl = new URL('/studio', origin)
    if (brandId) errUrl.searchParams.set('brandId', brandId)
    errUrl.searchParams.set('tab', 'connectors')
    errUrl.searchParams.set('li_error', msg)
    const errRes = NextResponse.redirect(errUrl)
    errRes.cookies.delete('blanc_oauth_popup')
    return errRes
  }

  const redirectUri = `${origin}/api/auth/linkedin/callback`
  const state = crypto.randomBytes(16).toString('hex')
  const scopes = process.env.LINKEDIN_SCOPES?.trim() || 'openid profile email w_member_social'

  const authUrl = new URL('https://www.linkedin.com/oauth/v2/authorization')
  authUrl.searchParams.set('response_type', 'code')
  authUrl.searchParams.set('client_id', clientId)
  authUrl.searchParams.set('redirect_uri', redirectUri)
  authUrl.searchParams.set('state', state)
  authUrl.searchParams.set('scope', scopes)

  const res = NextResponse.redirect(authUrl.toString())
  res.cookies.set('blanc_linkedin_oauth_state', state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 600,
  })
  if (brandId) {
    res.cookies.set('blanc_oauth_brand_id', brandId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 600,
    })
  }
  if (popup) {
    res.cookies.set('blanc_oauth_popup', '1', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 600,
    })
  } else {
    res.cookies.delete('blanc_oauth_popup')
  }
  return res
})
