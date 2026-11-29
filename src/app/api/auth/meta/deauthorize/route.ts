import { NextResponse } from 'next/server'

/**
 * Meta Deauthorize Callback (`POST /api/auth/meta/deauthorize`).
 * Acknowledges app deauthorization cleanly with HTTP 200.
 */
export async function POST() {
  const res = NextResponse.json({ ok: true })
  res.cookies.delete('blanc_meta_conn')
  return res
}

export async function GET() {
  return NextResponse.json({ ok: true })
}
