import crypto from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'

/** Background jobs run only with the shared secret. No secret configured means no one may call them. */
export function refuseUnlessCron(req: NextRequest): NextResponse | null {
  const secret = process.env.CRON_SECRET?.trim()
  const given = Buffer.from(req.headers.get('authorization') || '')
  const expected = Buffer.from(`Bearer ${secret || ''}`)
  const ok = Boolean(secret) && given.length === expected.length && crypto.timingSafeEqual(given, expected)
  return ok ? null : NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
}
