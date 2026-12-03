import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { sendEmail } from '@/lib/monitoring/alerts'
import { billingEnabled } from '@/lib/billing/plans'
import { workspaceEntitlement } from '@/lib/billing/entitlements'
import { findHelp, helpArticles } from '@/lib/support/help'
import { cleanFeedbackNote, feedbackKinds, feedbackSubject, feedbackTheme, suggestFeedbackRule } from '@/lib/support/feedback'
import { requireUser } from '@/lib/auth/session'

const base = z.object({ brandId: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/) })
const input = z.discriminatedUnion('action', [
  base.extend({ action: z.literal('help'), question: z.string().trim().min(1).max(500) }).strict(),
  base.extend({ action: z.literal('contact'), topic: z.enum(['Billing', 'Channel connection', 'Publishing', 'Inbox', 'Reels', 'Data rights', 'Other']) }).strict(),
  base.extend({ action: z.literal('feedback'), kind: z.enum(feedbackKinds), subject: z.string().min(1).max(150),
    rating: z.enum(['up', 'down']), note: z.string().trim().max(500).optional() }).strict(),
])
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })

export const POST = withApiTelemetry('api/support', async function POST(req: Request) {
  if (req.headers.get('origin') && req.headers.get('origin') !== new URL(req.url).origin) return reply({ error: 'Open Studio to send this request.' }, 403)
  const parsed = input.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return reply({ error: 'Check the support request.' }, 400)
  const body = parsed.data
  const access = await checkBrandAccess(body.brandId, 'read')
  if (!access.ok || !access.userId) return reply({ error: 'Sign in with access to this brand.' }, 403)
  if (body.action === 'help') return reply(await findHelp(body.question, await helpArticles()))
  const db = getAdmin()
  if (!db) return reply({ error: 'Support is temporarily unavailable.' }, 503)
  if (body.action === 'contact') {
    const to = process.env.SUPPORT_EMAIL?.trim()
    const { user } = await requireUser()
    if (!to || !user.email || !process.env.RESEND_API_KEY) return reply({ error: 'Contact support is temporarily unavailable.' }, 503)
    const leaseId = randomUUID()
    const key = 'support:' + access.userId + ':' + body.brandId
    const lease = await db.rpc('claim_monitor_lease', { p_key: key, p_lease: leaseId, p_seconds: 300 })
    if (lease.error) return reply({ error: 'Contact support is temporarily unavailable.' }, 503)
    if (!lease.data) return reply({ error: 'A request was sent recently. Wait five minutes before sending another.' }, 429)
    const [plan, errors] = await Promise.all([
      billingEnabled() && access.workspaceId ? workspaceEntitlement(db, access.workspaceId) : null,
      db.from('monitor_events').select('id').eq('brand_id', body.brandId).in('kind', ['api_error', 'worker_error'])
        .order('created_at', { ascending: false }).limit(5),
    ])
    const ids = errors.data?.map(row => row.id).join(', ') || 'None recorded'
    const sent = await sendEmail(to, 'BLANC support request · ' + body.topic,
      [body.topic, 'Brand ' + body.brandId, 'Plan ' + (plan?.plan.name || 'Unavailable'), 'Recent error IDs ' + ids].join('\n'),
      leaseId, fetch, user.email)
    if (!sent) await db.from('monitor_leases').delete().eq('key', key).eq('lease_id', leaseId)
    return sent ? reply({ ok: true }) : reply({ error: 'The request could not be sent. Try again.' }, 503)
  }
  if (body.kind !== 'draft' && !z.uuid().safeParse(body.subject).success) return reply({ error: 'Choose an item from this brand.' }, 400)
  if (!await feedbackSubject(db, body.brandId, body.kind, body.subject)) return reply({ error: 'This item is unavailable.' }, 404)
  const note = cleanFeedbackNote(body.note || '')
  const saved = await db.from('brand_feedback').upsert({ brand_id: body.brandId, actor_id: access.userId,
    kind: body.kind, subject_id: body.subject, rating: body.rating, note, theme: feedbackTheme(note), updated_at: new Date().toISOString(),
  }, { onConflict: 'brand_id,actor_id,kind,subject_id' })
  if (saved.error) return reply({ error: 'Feedback could not be saved.' }, 503)
  if (body.rating === 'down' && note) {
    const permission = await checkBrandAccess(body.brandId, 'brain')
    if (permission.ok) await suggestFeedbackRule(db, body.brandId, body.kind, body.subject, note).catch(() => undefined)
  }
  return reply({ ok: true })
})
