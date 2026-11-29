import { NextRequest, NextResponse } from 'next/server'

/**
 * Returns public connection status for Meta Unified Login without ever exposing
 * the raw access token to client-side JavaScript.
 */
export async function GET(req: NextRequest) {
  const raw = req.cookies.get('blanc_meta_conn')?.value
  if (!raw) {
    return NextResponse.json({
      connected: Boolean(process.env.META_ACCESS_TOKEN && process.env.META_IG_USER_ID),
      igUsername: process.env.META_IG_USERNAME || null,
      pageName: null,
      configured: Boolean(process.env.META_APP_ID && process.env.META_CONFIG_ID),
    })
  }

  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'))
    return NextResponse.json({
      connected: Boolean(parsed?.accessToken),
      igUserId: parsed?.igUserId || null,
      igUsername: parsed?.igUsername || null,
      pageName: parsed?.pageName || null,
      configured: Boolean(process.env.META_APP_ID && process.env.META_CONFIG_ID),
    })
  } catch {
    return NextResponse.json({ connected: false, configured: Boolean(process.env.META_APP_ID && process.env.META_CONFIG_ID) })
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true, connected: false })
  res.cookies.delete('blanc_meta_conn')
  return res
}
