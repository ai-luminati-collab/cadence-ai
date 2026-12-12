import { isProofMapPreview } from '@/lib/brand-chat/preview'
import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'

/**
 * Initiates Meta Unified Login (Instagram API SUAT) OAuth flow.
 * Matches the exact Meta-generated Unified Login URL shape.
 */
export const GET = withApiTelemetry("api/auth/meta/connect", async function GET(req: NextRequest) {
  const appId = process.env.META_APP_ID?.trim() || '4780941765525594'
  const configId = process.env.META_CONFIG_ID?.trim() || '29316594238006051'
  const origin = req.nextUrl.origin
  const brandId = (req.nextUrl.searchParams.get('brandId') || '').trim()
  if (brandId.startsWith('brand_chat_') && isProofMapPreview()) {
    return NextResponse.json({ error: 'Preview uses public metrics and share-only delivery.' }, { status: 403 })
  }
  const popup = req.nextUrl.searchParams.get('popup') === '1'

  const redirectUri = `${origin}/api/auth/meta/callback`
  const state = crypto.randomBytes(16).toString('hex')

  const authUrl = new URL('https://www.facebook.com/dialog/oauth')
  authUrl.searchParams.set('client_id', appId)
  authUrl.searchParams.set('config_id', configId)
  authUrl.searchParams.set('override_default_response_type', 'true')
  authUrl.searchParams.set('redirect_uri', redirectUri)
  authUrl.searchParams.set('response_type', 'code')
  authUrl.searchParams.set('state', state)
  authUrl.searchParams.set('prompt', 'login')

  const res = NextResponse.redirect(authUrl.toString())
  res.cookies.set('blanc_meta_oauth_state', state, {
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
