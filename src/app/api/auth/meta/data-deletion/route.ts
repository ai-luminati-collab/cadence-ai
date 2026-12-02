import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { getAdmin } from '@/lib/server/admin'
import { deleteConnectionsOfUser } from '@/lib/server/connections'
import { readMetaUser } from '@/lib/server/meta-signed-request'

/** Meta data deletion callback: verifies Meta's signature, deletes the stored connection, returns a status code. */
export const POST = withApiTelemetry("api/auth/meta/data-deletion", async function POST(req: NextRequest) {
  const userId = await readMetaUser(req)
  if (!userId) return NextResponse.json({ error: 'Invalid signed_request.' }, { status: 400 })
  try {
    const deleted = await deleteConnectionsOfUser('meta', userId)
    const code = `blanc_del_${crypto.randomBytes(8).toString('hex')}`
    await getAdmin()?.from('data_deletion_requests').insert({ code, provider: 'meta', deleted })
    return NextResponse.json({ url: `${req.nextUrl.origin}/data-deletion?code=${code}`, confirmation_code: code })
  } catch {
    return NextResponse.json({ error: 'Deletion could not be completed. Please retry.' }, { status: 500 })
  }
})

export const GET = withApiTelemetry("api/auth/meta/data-deletion", async function GET(req: NextRequest) {
  return NextResponse.redirect(new URL('/data-deletion', req.nextUrl.origin))
})
