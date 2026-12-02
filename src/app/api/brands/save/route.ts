import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { saveBrandState } from '@/actions/workspace'

export const maxDuration = 30

/**
 * Save a brand. A plain route rather than a Server Action, because Next.js runs a browser's
 * Server Actions one at a time: a save would otherwise wait behind a minute of AI work.
 * `saveBrandState` checks the caller and the version.
 */
export const POST = withApiTelemetry("api/brands/save", async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { brandId?: unknown; data?: unknown; baseVersion?: unknown } | null
  if (!body || typeof body.brandId !== 'string' || typeof body.baseVersion !== 'number' || !body.data || typeof body.data !== 'object') {
    return NextResponse.json({ ok: false, error: 'Invalid save request.' }, { status: 400 })
  }
  return NextResponse.json(await saveBrandState(body.brandId, body.data, body.baseVersion))
})
