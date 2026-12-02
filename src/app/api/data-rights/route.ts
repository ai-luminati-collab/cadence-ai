import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { requireUser } from '@/lib/auth/session'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { deleteAccount, exportBrand } from '@/lib/support/data-rights'

export const runtime = 'nodejs'
export const maxDuration = 300
const headers = { 'Cache-Control': 'private, no-store' }
const reply = (error: string, status: number) => Response.json({ error }, { status, headers })
const brandSchema = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/)
const confirmation = z.object({ confirmation: z.literal('DELETE ACCOUNT') }).strict()

export const GET = withApiTelemetry('api/data-rights', async function GET(req: Request) {
  const brand = brandSchema.safeParse(new URL(req.url).searchParams.get('brandId'))
  if (!brand.success) return reply('Choose a brand to export.', 400)
  const access = await checkBrandAccess(brand.data, 'admin')
  if (!access.ok || !access.userId) return reply('Only workspace admins can export brand data.', 403)
  const db = getAdmin()
  if (!db) return reply('Data export is unavailable.', 503)
  const exported = await exportBrand(db, brand.data)
  return exported ? Response.json(exported, { headers: { ...headers, 'Content-Disposition': 'attachment; filename="blanc-' + brand.data + '.json"' } })
    : reply('Brand data could not be found.', 404)
})

export const POST = withApiTelemetry('api/data-rights', async function POST(req: Request) {
  if (req.headers.get('origin') && req.headers.get('origin') !== new URL(req.url).origin) return reply('Open Studio to delete your account.', 403)
  if (!confirmation.safeParse(await req.json().catch(() => null)).success) return reply('Type DELETE ACCOUNT to confirm.', 400)
  const identity = await requireUser().catch(() => null)
  if (!identity?.user) return reply('Sign in to delete your account.', 401)
  const db = getAdmin()
  if (!db) return reply('Account deletion is temporarily unavailable.', 503)
  const key = 'deletion:' + identity.user.id
  const lease = randomUUID()
  const claim = await db.rpc('claim_monitor_lease', { p_key: key, p_lease: lease, p_seconds: 300 })
  if (claim.error) return reply('Account deletion is temporarily unavailable.', 503)
  if (claim.data !== true) return reply('Account deletion is already in progress.', 409)
  try {
    return Response.json(await deleteAccount(db, identity.user), { headers })
  } catch (error) {
    const message = error instanceof Error && error.message === 'Login deletion could not finish. Try again.'
      ? error.message : 'Account deletion did not finish. Try again or contact support.'
    return reply(message, 503)
  } finally {
    await db.from('monitor_leases').delete().eq('key', key).eq('lease_id', lease)
  }
})
