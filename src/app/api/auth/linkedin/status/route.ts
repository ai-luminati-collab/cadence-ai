import { NextRequest, NextResponse } from 'next/server'
import { deleteBrandOAuthCookie, readBrandOAuthCookie } from '@/lib/oauth-brand-store'

interface LinkedInConnPayload {
  accessToken?: string
  personUrn?: string | null
  memberName?: string | null
}

/**
 * Returns public per-brand LinkedIn connection status without exposing raw tokens
 * or leaking Brand A's connection into Brand B.
 */
export async function GET(req: NextRequest) {
  const brandId = (req.nextUrl.searchParams.get('brandId') || '').trim()
  const configured = Boolean(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET)
  const parsed = readBrandOAuthCookie<LinkedInConnPayload>(req, 'linkedin', brandId)

  if (!parsed) {
    return NextResponse.json({
      connected: false,
      memberName: null,
      personUrn: null,
      configured,
    })
  }

  return NextResponse.json({
    connected: Boolean(parsed.accessToken),
    memberName: parsed.memberName || null,
    personUrn: parsed.personUrn || null,
    configured,
  })
}

export async function DELETE(req: NextRequest) {
  const brandId = (req.nextUrl.searchParams.get('brandId') || '').trim()
  const res = NextResponse.json({ ok: true, connected: false })
  deleteBrandOAuthCookie(res, 'linkedin', brandId)
  return res
}
