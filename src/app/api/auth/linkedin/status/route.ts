import { NextRequest, NextResponse } from 'next/server'

/**
 * Returns public LinkedIn connection status without ever exposing the raw OAuth token.
 */
export async function GET(req: NextRequest) {
  const raw = req.cookies.get('blanc_linkedin_conn')?.value
  if (!raw) {
    return NextResponse.json({
      connected: Boolean(process.env.LINKEDIN_ACCESS_TOKEN && process.env.LINKEDIN_AUTHOR_URN),
      memberName: process.env.LINKEDIN_MEMBER_NAME || null,
      personUrn: process.env.LINKEDIN_AUTHOR_URN || null,
      configured: Boolean(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET),
    })
  }

  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'))
    return NextResponse.json({
      connected: Boolean(parsed?.accessToken),
      memberName: parsed?.memberName || null,
      personUrn: parsed?.personUrn || null,
      configured: Boolean(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET),
    })
  } catch {
    return NextResponse.json({
      connected: false,
      configured: Boolean(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET),
    })
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true, connected: false })
  res.cookies.delete('blanc_linkedin_conn')
  return res
}
