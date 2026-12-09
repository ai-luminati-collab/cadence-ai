import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { stripLongDashes } from '@/lib/text-hygiene'
import { toMetaAccount, type MetaAccountOption } from '@/lib/server/connections'
import { finishOAuth, oauthPopupResponse } from '@/lib/server/oauth-finish'

/**
 * Meta Unified Login OAuth Callback (`/api/auth/meta/callback`).
 * Exchanges authorization code for a System-User Access Token (SUAT),
 * discovers linked Instagram Business Account & Facebook Page, and stores
 * the session securely in an httpOnly cookie.
 */
export const GET = withApiTelemetry("api/auth/meta/callback", async function GET(req: NextRequest) {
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
    if (isPopup) return oauthPopupResponse({ provider: 'meta', ok: false, error: message })
    const res = NextResponse.redirect(buildStudioUrl({ meta_error: message }))
    res.cookies.delete('blanc_oauth_brand_id')
    res.cookies.delete('blanc_oauth_popup')
    return res
  }

  if (errorDesc) {
    return fail(stripLongDashes(errorDesc))
  }

  const expectedState = req.cookies.get('blanc_meta_oauth_state')?.value
  if (!code || !state || !expectedState || state !== expectedState) {
    return fail('Meta OAuth verification failed. Please retry.')
  }

  const appId = process.env.META_APP_ID?.trim() || '4780941765525594'
  const appSecret = process.env.META_APP_SECRET?.trim()
  if (!appSecret) {
    return fail('Add META_APP_SECRET in Vercel Environment Variables and redeploy.')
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

    // Every Page this person shared. With more than one, they choose which belongs to this brand.
    const options: MetaAccountOption[] = []
    let providerUserId: string | null = null
    const graph = async (path: string, fields: string) => {
      const url = new URL(`https://graph.facebook.com/v22.0/${path}`)
      url.searchParams.set('fields', fields)
      url.searchParams.set('limit', '100')
      url.searchParams.set('access_token', accessToken)
      const r = await fetch(url.toString(), { signal: AbortSignal.timeout(10_000) })
      return r.json()
    }
    const [accounts, me] = await Promise.all([
      graph('me/accounts', 'id,name,instagram_business_account{id,username}'),
      graph('me', 'id').catch(() => null),
    ])
    if (me?.id) providerUserId = String(me.id)
    for (const p of Array.isArray(accounts?.data) ? accounts.data : []) {
      if (!p?.id) continue
      options.push({
        pageId: String(p.id),
        pageName: String(p.name || 'Facebook Page'),
        igUserId: p.instagram_business_account?.id ? String(p.instagram_business_account.id) : null,
        igUsername: p.instagram_business_account?.username ? String(p.instagram_business_account.username) : null,
      })
    }
    const finish = (url: URL) => {
      const res = NextResponse.redirect(url)
      res.cookies.delete('blanc_meta_oauth_state')
      res.cookies.delete('blanc_oauth_brand_id')
      return res
    }
    if (options.length === 0) {
      return finish(buildStudioUrl({ meta_error: 'No Facebook Page was shared. Connect again and select the Page for this brand.' }))
    }
    const account = toMetaAccount(options)
    const label = account.igUsername ? `@${account.igUsername}` : account.pageName || 'choose the account below'
    return finishOAuth({
      provider: 'meta',
      brandId: savedBrandId,
      accessToken,
      account,
      providerUserId,
      expiresInSeconds: typeof tokenJson.expires_in === 'number' ? tokenJson.expires_in : null,
      successUrl: buildStudioUrl({ meta: 'connected', ig: label }),
      errorUrl: (message) => buildStudioUrl({ meta_error: message }),
      popup: isPopup,
      successLabel: label,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Meta connection failed.'
    const res = NextResponse.redirect(buildStudioUrl({ meta_error: stripLongDashes(msg) }))
    res.cookies.delete('blanc_oauth_brand_id')
    return res
  }
})
