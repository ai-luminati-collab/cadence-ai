import { safeLog, withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api-auth'
import { chatWithNiks } from '@/actions/agencySuite'

export const maxDuration = 120

export const POST = withApiTelemetry("api/niks", async function POST(req: NextRequest) {
  const auth = await requireAuth()
  if (auth.error) return auth.error

  try {
    const body = await req.json()
    const { input, brandInfo, strategy } = body || {}
    if (!input || !brandInfo) {
      return NextResponse.json({ success: false, error: 'Missing input or brandInfo' }, { status: 400 })
    }

    const result = await chatWithNiks(input, brandInfo, strategy)
    return NextResponse.json(result, { status: result.success ? 200 : 400 })
  } catch (err) {
    safeLog('failed')
    return NextResponse.json({ success: false, error: 'NIKS request failed.' }, { status: 500 })
  }
})
