import type { NextRequest } from 'next/server'
import { readBrandOAuthCookie } from '@/lib/oauth-brand-store'
import { getAdmin, isMissingTable } from './admin'
import { open, seal } from './secret-box'

export type Provider = 'meta' | 'linkedin'

export interface MetaAccountOption {
  pageId: string
  pageName: string
  igUserId: string | null
  igUsername: string | null
}

export interface ConnectionAccount {
  personUrn?: string | null
  memberName?: string | null
  pageId?: string | null
  pageName?: string | null
  igUserId?: string | null
  igUsername?: string | null
  /** More than one Page was shared: nothing is published until one is chosen. */
  options?: MetaAccountOption[]
}

export interface Connection extends ConnectionAccount {
  accessToken: string
  expiresAt: string | null
}

const context = (brandId: string, provider: Provider) => `${brandId}:${provider}`

export function openSavedConnection(brandId: string, provider: Provider, encoded: string) {
  return open(encoded, context(brandId, provider))
}

export async function saveConnection(params: {
  brandId: string
  provider: Provider
  accessToken: string
  account: ConnectionAccount
  providerUserId: string | null
  expiresAt: string | null
  userId: string | null
}): Promise<{ ok: true } | { ok: false; missingTable: boolean; error: string }> {
  const admin = getAdmin()
  if (!admin) return { ok: false, missingTable: true, error: 'Server storage is not configured.' }
  const { error } = await admin.from('brand_connections').upsert(
    {
      brand_id: params.brandId,
      provider: params.provider,
      token_enc: seal(params.accessToken, context(params.brandId, params.provider)),
      account: params.account,
      provider_user_id: params.providerUserId,
      expires_at: params.expiresAt,
      connected_by: params.userId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'brand_id,provider' }
  )
  return error ? { ok: false, missingTable: isMissingTable(error), error: error.message } : { ok: true }
}

/** The saved connection. Falls back to the older browser cookie so nobody is cut off by the upgrade. */
export async function getConnection(brandId: string, provider: Provider, req?: NextRequest): Promise<Connection | null> {
  if (!brandId) return null
  const admin = getAdmin()
  if (admin) {
    const { data } = await admin
      .from('brand_connections')
      .select('token_enc, account, expires_at')
      .eq('brand_id', brandId)
      .eq('provider', provider)
      .maybeSingle()
    if (data) {
      const accessToken = openSavedConnection(brandId, provider, data.token_enc)
      if (!accessToken) return null
      if (data.expires_at && Date.parse(data.expires_at) <= Date.now()) return null
      return { ...(data.account as ConnectionAccount), accessToken, expiresAt: data.expires_at }
    }
  }
  const cookie = req ? readBrandOAuthCookie<ConnectionAccount & { accessToken?: string }>(req, provider, brandId) : null
  return cookie?.accessToken ? { ...cookie, accessToken: cookie.accessToken, expiresAt: null } : null
}

export async function chooseMetaAccount(brandId: string, pageId: string): Promise<boolean> {
  const admin = getAdmin()
  if (!admin) return false
  const { data } = await admin.from('brand_connections').select('account').eq('brand_id', brandId).eq('provider', 'meta').maybeSingle()
  const account = data?.account as ConnectionAccount | undefined
  const picked = account?.options?.find((o) => o.pageId === pageId)
  if (!picked) return false
  const { error } = await admin
    .from('brand_connections')
    .update({ account: { ...account, ...picked }, updated_at: new Date().toISOString() })
    .eq('brand_id', brandId)
    .eq('provider', 'meta')
  return !error
}

export async function deleteConnection(brandId: string, provider: Provider): Promise<void> {
  await getAdmin()?.from('brand_connections').delete().eq('brand_id', brandId).eq('provider', provider)
}

/** Everything stored for a Meta user who removed the app or asked for deletion. */
export async function deleteConnectionsOfUser(provider: Provider, providerUserId: string): Promise<number> {
  const admin = getAdmin()
  if (!admin) throw new Error('Server storage is not configured.')
  const { data, error } = await admin
    .from('brand_connections')
    .delete()
    .eq('provider', provider)
    .eq('provider_user_id', providerUserId)
    .select('id')
  if (error && !isMissingTable(error)) throw new Error(error.message)
  return data?.length || 0
}

/** One Page: use it. Several: the person must choose, so one brand never posts on another's account. */
export function toMetaAccount(options: MetaAccountOption[]): ConnectionAccount {
  if (options.length === 1) return { ...options[0], options }
  return { pageId: null, pageName: null, igUserId: null, igUsername: null, options }
}
