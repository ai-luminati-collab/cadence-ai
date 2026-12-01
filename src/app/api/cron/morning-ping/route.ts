import { NextRequest, NextResponse } from 'next/server'
import { getAdmin } from '@/lib/server/admin'
import { refuseUnlessCron } from '@/lib/server/cron-auth'
import { countWaiting, sendPing } from '@/lib/server/morning-ping'
import { checkBrandAccess } from '@/lib/server/brand-access'
import type { BrandData } from '@/stores/brand'

export const maxDuration = 120
export const dynamic = 'force-dynamic'

/** Daily: one message with the real number of posts waiting. Silent when there are none. */
export async function GET(req: NextRequest) {
  const refused = refuseUnlessCron(req)
  if (refused) return refused
  const admin = getAdmin()
  if (!admin) return NextResponse.json({ error: 'Not configured.' }, { status: 503 })
  // Only the workspaces of the person who receives the message, never another customer's brands
  const email = process.env.MORNING_PING_EMAIL?.trim().toLowerCase()
  if (!email) return NextResponse.json({ ok: true, sent: [], note: 'MORNING_PING_EMAIL is not set.' })
  const { data: member } = await admin.from('workspace_members').select('workspace_id').eq('email', email)
  const workspaces = (member || []).map((m) => m.workspace_id as string)
  if (!workspaces.length) return NextResponse.json({ ok: true, sent: [] })
  const { data: rows } = await admin
    .from('brand_documents')
    .select('data, brands!inner ( archived_at, workspace_id )')
    .is('brands.archived_at', null)
    .in('brands.workspace_id', workspaces)
  const waiting = (rows || [])
    .map((r) => ({ name: (r.data as BrandData).brandInfo?.name || 'Brand', count: countWaiting(r.data as BrandData) }))
    .filter((b) => b.count > 0)
  return NextResponse.json({ ok: true, ...(await sendPing(waiting)) })
}

/** "Test" button: shows the message for one brand. Sends nothing. */
export async function POST(req: NextRequest) {
  const { brandId } = (await req.json().catch(() => ({}))) as { brandId?: string }
  const access = await checkBrandAccess(String(brandId || ''), 'read')
  if (!access.ok) return NextResponse.json({ ok: false, error: access.error }, { status: access.status })
  const { data } = (await getAdmin()?.from('brand_documents').select('data').eq('brand_id', String(brandId)).maybeSingle()) || { data: null }
  const doc = data?.data as BrandData | undefined
  const count = doc ? countWaiting(doc) : 0
  const { previewMessage } = await sendPing(count ? [{ name: doc?.brandInfo?.name || 'Brand', count }] : [], false)
  return NextResponse.json({ ok: true, previewMessage })
}
