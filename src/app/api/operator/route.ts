import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { z } from 'zod'
import { getAdmin } from '@/lib/server/admin'
import { operatorAccess, operatorBrands, pauseAutomation } from '@/lib/monitoring/operator'

export const runtime = 'nodejs'
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
const denied = () => reply({ error: 'Operator access is required.' }, 403)
const edit = z.object({ action: z.literal('pause'), brandId: z.string().min(1).max(150) }).strict()

export const GET = withApiTelemetry("api/operator", async function GET(req: Request) {
  if (!await operatorAccess()) return denied()
  const db = getAdmin()
  if (!db) return reply({ error: 'The operator hub is unavailable.' }, 503)
  const offset = Number(new URL(req.url).searchParams.get('offset') ?? '0')
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) return reply({ error: 'Invalid page.' }, 400)
  return reply({ brands: await operatorBrands(db, offset) })
})

export const POST = withApiTelemetry("api/operator", async function POST(req: Request) {
  if (!await operatorAccess()) return denied()
  if (req.headers.get('origin') && req.headers.get('origin') !== new URL(req.url).origin) return denied()
  const db = getAdmin()
  if (!db) return reply({ error: 'The operator hub is unavailable.' }, 503)
  const input = edit.safeParse(await req.json().catch(() => null))
  if (!input.success) return reply({ error: 'Choose a brand to pause.' }, 400)
  return await pauseAutomation(db, input.data.brandId) ? reply({ paused: true }) : reply({ error: 'Brand not found.' }, 404)
})
