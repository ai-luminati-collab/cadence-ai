import { NextRequest, NextResponse } from 'next/server'
import { deleteBrandOAuthCookie, readBrandOAuthCookie } from '@/lib/oauth-brand-store'

interface MetaConnPayload {
  accessToken?: string
  igUserId?: string | null
  igUsername?: string | null
  pageId?: string | null
  pageName?: string | null
}

/**
 * Returns public per-brand connection status for Meta Unified Login without
 * exposing raw access tokens or leaking Brand A's connection into Brand B.
 */
export async function GET(req: NextRequest) {
  const brandId = (req.nextUrl.searchParams.get('brandId') || '').trim()
  const configured = Boolean(process.env.META_APP_ID && process.env.META_CONFIG_ID)
  const parsed = readBrandOAuthCookie<MetaConnPayload>(req, 'meta', brandId)

  if (!parsed) {
    return NextResponse.json({
      connected: false,
      igUserId: null,
      igUsername: null,
      pageName: null,
      configured,
    })
  }

  return NextResponse.json({
    connected: Boolean(parsed.accessToken),
    igUserId: parsed.igUserId || null,
    igUsername: parsed.igUsername || null,
    pageName: parsed.pageName || null,
    configured,
  })
}

export async function DELETE(req: NextRequest) {
  const brandId = (req.nextUrl.searchParams.get('brandId') || '').trim()
  const res = NextResponse.json({ ok: true, connected: false })
  deleteBrandOAuthCookie(res, 'meta', brandId)
  return res
}
