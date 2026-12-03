import { withBrandLimit } from '@/lib/billing/limits'
import { billingEnabled } from '@/lib/billing/plans'
import { getAdmin } from './admin'
import { NextResponse, type NextRequest } from 'next/server'
import { deleteBrandOAuthCookie, setBrandOAuthCookie } from '@/lib/oauth-brand-store'
import { checkBrandAccess } from './brand-access'
import { chooseMetaAccount, deleteConnection, getConnection, saveConnection, type ConnectionAccount, type Provider } from './connections'

/** Last step of connecting an account: only someone who may publish for this brand, saved for every device. */
export async function finishOAuth(p: {
  provider: Provider
  brandId: string
  accessToken: string
  account: ConnectionAccount
  providerUserId: string | null
  expiresInSeconds: number | null
  successUrl: URL
  errorUrl: (message: string) => URL
}): Promise<NextResponse> {
  const done = (url: URL) => {
    const res = NextResponse.redirect(url)
    res.cookies.delete(`blanc_${p.provider}_oauth_state`)
    res.cookies.delete('blanc_oauth_brand_id')
    return res
  }
  if (!p.brandId) return done(p.errorUrl('Open Connectors inside a brand and connect again. Nothing was saved.'))
  const access = await checkBrandAccess(p.brandId, 'publish')
  if (!access.ok) return done(p.errorUrl(access.error))

  const save = () => saveConnection({
    brandId: p.brandId,
    provider: p.provider,
    accessToken: p.accessToken,
    account: p.account,
    providerUserId: p.providerUserId,
    expiresAt: p.expiresInSeconds ? new Date(Date.now() + p.expiresInSeconds * 1000).toISOString() : null,
    userId: access.userId,
  })
  const admin = billingEnabled() ? getAdmin() : null
  if (billingEnabled() && !admin) return done(p.errorUrl('Billing is unavailable.'))
  const channels = p.provider === 'linkedin' ? ['linkedin'] : p.account.igUserId ? ['facebook', 'instagram'] : ['facebook']
  const result = admin ? await withBrandLimit(admin, p.brandId, 'channels', save,
    channels, p.provider === 'meta' ? ['facebook', 'instagram'] : channels) : { ok: true as const, value: await save() }
  if (!result.ok) return done(p.errorUrl(result.error))
  const saved = result.value
  if (saved.ok) {
    const res = done(p.successUrl)
    deleteBrandOAuthCookie(res, p.provider, p.brandId)
    return res
  }
  if (!saved.missingTable) return done(p.errorUrl('Could not save the connection. Please try again.'))
  // Before the publishing migration: keep working in this browser only
  if (p.provider === 'meta' && !p.account.pageId) return done(p.errorUrl('Share exactly one Page when connecting.'))
  const res = done(p.successUrl)
  setBrandOAuthCookie(res, p.provider, p.brandId, { brandId: p.brandId, accessToken: p.accessToken, ...p.account }, p.expiresInSeconds || 60 * 60 * 24 * 60)
  return res
}

const CONFIGURED: Record<Provider, () => boolean> = {
  meta: () => Boolean(process.env.META_APP_SECRET),
  linkedin: () => Boolean(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET),
}

/** What a browser may know about a connection. Never a token. */
export async function connectionStatus(req: NextRequest, provider: Provider): Promise<NextResponse> {
  const brandId = (req.nextUrl.searchParams.get('brandId') || '').trim()
  const configured = CONFIGURED[provider]()
  const access = await checkBrandAccess(brandId, 'read')
  const c = access.ok ? await getConnection(brandId, provider, req) : null
  return NextResponse.json({
    configured,
    connected: Boolean(c && (provider === 'linkedin' ? c.personUrn : c.pageId || c.igUserId)),
    memberName: c?.memberName || null,
    pageName: c?.pageName || null,
    igUsername: c?.igUsername || null,
    expiresAt: c?.expiresAt || null,
    options: c?.options && c.options.length > 1 ? c.options.map((o) => ({ pageId: o.pageId, pageName: o.pageName, igUsername: o.igUsername })) : [],
  })
}

export async function disconnect(req: NextRequest, provider: Provider): Promise<NextResponse> {
  const brandId = (req.nextUrl.searchParams.get('brandId') || '').trim()
  const access = await checkBrandAccess(brandId, 'publish')
  if (!access.ok) return NextResponse.json({ ok: false, error: access.error }, { status: access.status })
  await deleteConnection(brandId, provider)
  const res = NextResponse.json({ ok: true, connected: false })
  deleteBrandOAuthCookie(res, provider, brandId)
  return res
}

export async function chooseAccount(req: NextRequest): Promise<NextResponse> {
  const brandId = (req.nextUrl.searchParams.get('brandId') || '').trim()
  const { pageId } = (await req.json().catch(() => ({}))) as { pageId?: string }
  const access = await checkBrandAccess(brandId, 'publish')
  if (!access.ok) return NextResponse.json({ ok: false, error: access.error }, { status: access.status })
  if (billingEnabled()) {
    const admin = getAdmin()
    if (!admin) return NextResponse.json({ error: 'Billing is unavailable.' }, { status: 503 })
    const connection = await getConnection(brandId, 'meta')
    const picked = connection?.options?.find(option => option.pageId === pageId)
    if (picked) {
      const result = await withBrandLimit(admin, brandId, 'channels', () => chooseMetaAccount(brandId, picked.pageId),
        picked.igUserId ? ['facebook', 'instagram'] : ['facebook'], ['facebook', 'instagram'])
      return result.ok ? NextResponse.json({ ok: result.value }, { status: result.value ? 200 : 400 })
        : NextResponse.json({ error: result.error }, { status: 409 })
    }
  }
  const ok = Boolean(pageId) && (await chooseMetaAccount(brandId, String(pageId)))
  return NextResponse.json({ ok }, { status: ok ? 200 : 400 })
}
