import { NextRequest, NextResponse } from 'next/server'
import { deleteConnectionsOfUser } from '@/lib/server/connections'
import { readMetaUser } from '@/lib/server/meta-signed-request'

/** A person removed BLANC in their Meta settings: forget their connection. */
export async function POST(req: NextRequest) {
  const userId = await readMetaUser(req)
  if (!userId) return NextResponse.json({ error: 'Invalid signed_request.' }, { status: 400 })
  await deleteConnectionsOfUser('meta', userId).catch(() => 0)
  return NextResponse.json({ ok: true })
}

export async function GET() {
  return NextResponse.json({ ok: true })
}
