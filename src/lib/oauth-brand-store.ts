import type { NextRequest, NextResponse } from 'next/server'

/**
 * Per-Brand OAuth Session Store (Strict Brand Isolation).
 *
 * Keys httpOnly OAuth cookies strictly by sanitized `brandId` so connecting
 * Brand A's Instagram or LinkedIn can NEVER leak into or cross-publish from Brand B.
 */

export type OAuthProviderKey = 'meta' | 'linkedin'

export function sanitizeOAuthBrandKey(brandId?: string | null): string {
  return (brandId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)
}

export function getBrandOAuthCookieName(provider: OAuthProviderKey, brandId?: string | null): string | null {
  const safe = sanitizeOAuthBrandKey(brandId)
  if (!safe) return null
  return provider === 'meta' ? `blanc_meta_conn_${safe}` : `blanc_linkedin_conn_${safe}`
}

export function readBrandOAuthCookie<T = Record<string, unknown>>(
  req: NextRequest,
  provider: OAuthProviderKey,
  brandId?: string | null
): T | null {
  const name = getBrandOAuthCookieName(provider, brandId)
  if (!name) return null
  const raw = req.cookies.get(name)?.value
  if (!raw) return null
  try {
    return JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) as T
  } catch {
    return null
  }
}

export function setBrandOAuthCookie(
  res: NextResponse,
  provider: OAuthProviderKey,
  brandId: string,
  payload: Record<string, unknown>,
  maxAgeSeconds: number
): void {
  const name = getBrandOAuthCookieName(provider, brandId)
  if (!name) return
  res.cookies.set(name, Buffer.from(JSON.stringify(payload), 'utf8').toString('base64'), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeSeconds,
  })
}

export function deleteBrandOAuthCookie(
  res: NextResponse,
  provider: OAuthProviderKey,
  brandId?: string | null
): void {
  const name = getBrandOAuthCookieName(provider, brandId)
  if (name) {
    res.cookies.delete(name)
  }
  // Also clear legacy unscoped singleton cookie so stale cross-brand cookies never linger
  res.cookies.delete(provider === 'meta' ? 'blanc_meta_conn' : 'blanc_linkedin_conn')
}
