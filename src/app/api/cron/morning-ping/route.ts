import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { getAdmin } from '@/lib/server/admin'
import { refuseUnlessCron } from '@/lib/server/cron-auth'
import { buildMorningReport } from '@/lib/agents/report'
import { checkBrandAccess } from '@/lib/server/brand-access'
import type { BrandData } from '@/stores/brand'
import { deliverDueBrandChats } from '@/lib/brand-chat/schedule'

export const maxDuration = 120
export const dynamic = 'force-dynamic'

/** Delivers in-app notes from work already saved by routines and metric refresh. */
export const GET = withApiTelemetry("api/cron/morning-ping", async function GET(req: NextRequest) {
  const refused = refuseUnlessCron(req)
  if (refused) return refused
  const admin = getAdmin()
  if (!admin || process.env.BLANC_CHAT_ONBOARDING !== '1') return NextResponse.json({ ok: true, sent: [] })
  const sent = await deliverDueBrandChats(admin, new Date())
  return NextResponse.json({ ok: true, sent })
})

/** "Test" button: shows the message for one brand. Sends nothing. */
export const POST = withApiTelemetry("api/cron/morning-ping", async function POST(req: NextRequest) {
  const { brandId } = (await req.json().catch(() => ({}))) as { brandId?: string }
  const access = await checkBrandAccess(String(brandId || ''), 'read')
  if (!access.ok) return NextResponse.json({ ok: false, error: access.error }, { status: access.status })
  const { data } = (await getAdmin()?.from('brand_documents').select('data').eq('brand_id', String(brandId)).maybeSingle()) || { data: null }
  const doc = data?.data as BrandData | undefined
  const report = doc ? buildMorningReport(doc, new Date()) : null
  const previewMessage = report?.reportLines?.map(line => line.text).join('\n') || 'Nothing new for the morning FYI.'
  return NextResponse.json({ ok: true, previewMessage })
})
