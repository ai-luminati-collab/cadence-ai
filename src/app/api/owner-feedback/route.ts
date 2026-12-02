import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { z } from 'zod'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { resolveFeedback } from '@/lib/learning/review'

const bodySchema = z.object({ brandId: z.string().min(1), id: z.string().min(1).max(300), action: z.enum(['yes', 'no', 'delete']) })
export const POST = withApiTelemetry("api/owner-feedback", async function POST(req: Request) {
  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'Choose a rule or fact to review.' }, { status: 400 })
  const { brandId, id, action } = parsed.data
  const access = await checkBrandAccess(brandId, 'brain')
  if (!access.ok || !access.userId) return Response.json({ error: 'Brand Brain permission is required.' }, { status: 403 })
  let changed = false
  const saved = await updateBrandDocument(brandId, doc => {
    const next = resolveFeedback(doc, id, action, new Date())
    changed = Boolean(next && next !== doc)
    return changed ? next : null
  })
  return saved && changed ? Response.json({ ok: true }) : Response.json({ error: 'This suggestion was already resolved or the underlying fact changed.' }, { status: 409 })
})
