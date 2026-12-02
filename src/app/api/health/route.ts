import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { getAdmin } from '@/lib/server/admin'
import { cachedHealth } from '@/lib/monitoring/health'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = withApiTelemetry("api/health", async function GET() {
  const state = await cachedHealth(getAdmin())
  return Response.json(state, { status: state.status === 'ok' ? 200 : 503, headers: { 'Cache-Control': 'no-store' } })
})
