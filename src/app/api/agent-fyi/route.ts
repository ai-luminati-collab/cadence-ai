import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { clearOperationalSignal } from '@/lib/agents/safety'
import { acceptAgentItem } from '@/lib/agents/accept'
import { scheduledIds } from '@/lib/agents/plan'
import { undoAgentItem } from '@/lib/agents/state'
import type { BrandData } from '@/stores/brand'

export async function GET(req: Request) {
  const query = new URL(req.url).searchParams
  const brandId = query.get('brandId') || ''
  if (!brandId) return Response.json({ error: 'Choose a brand.' }, { status: 400 })
  const access = await checkBrandAccess(brandId, 'read')
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status })
  if (!access.userId) return Response.json({ items: [] })
  const row = await getAdmin()?.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle()
  if (row?.error) return Response.json({ error: 'The FYI could not be loaded.' }, { status: 503 })
  const doc = row?.data?.data as BrandData | undefined
  const all = doc?.agentItems || []
  const hidden = new Set(all.filter(item => item.undoneAt).map(item => item.id))
  const items = all.filter(item => !item.undoneAt && (item.agent !== 'report' || !!item.reportLines?.length)).slice(-30).reverse()
  for (const item of all) {
    if (item.alertId && !item.undoneAt && !items.some(current => current.id === item.id)) items.push(item)
  }
  const selected = all.find(item => item.id === query.get('fyiItem') && !item.undoneAt)
  if (selected && !items.some(item => item.id === selected.id)) items.unshift(selected)
  for (const item of items) {
    if (item.reportLines) item.reportLines = item.reportLines.filter(line => !line.undoId || !hidden.has(line.undoId))
  }
  return Response.json({ items }, { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function POST(req: Request) {
  const input = await req.json().catch(() => null)
  if (typeof input?.brandId !== 'string' || typeof input?.id !== 'string') {
    return Response.json({ error: 'Choose an item to undo.' }, { status: 400 })
  }
  const access = await checkBrandAccess(input.brandId, 'edit')
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status })
  if (!access.userId) return Response.json({ error: 'Sign in to undo this change.' }, { status: 401 })
  const admin = getAdmin()
  if (!admin) return Response.json({ error: 'This change could not be undone.' }, { status: 503 })
  if (input.action === 'clear') {
    let cleared = false
    const saved = await updateBrandDocument(input.brandId, doc => {
      const item = doc.agentItems?.find(entry => entry.id === input.id)
      const now = new Date().toISOString()
      const result = item?.alertId ? clearOperationalSignal(doc, item.alertId, now) : null
      cleared = !!result
      return result ? undoAgentItem(result, input.id, now) : null
    })
    return saved && cleared ? Response.json({ ok: true }) : Response.json({ error: 'This alert could not be cleared.' }, { status: 409 })
  }
  const info = await admin.from('brand_documents').select('data').eq('brand_id', input.brandId).maybeSingle()
  if (info.error) return Response.json({ error: 'The brand could not be loaded.' }, { status: 503 })
  const selected = (info.data?.data as BrandData | undefined)?.agentItems?.find(item => item.id === input.id)
  if (selected?.alertId && input.action !== 'make') return Response.json({ error: 'Clear the service alert explicitly.' }, { status: 400 })
  if (selected?.scheduleId) {
    const permission = await checkBrandAccess(input.brandId, 'publish')
    if (!permission.ok) return Response.json({ error: permission.error }, { status: permission.status })
    const result = await admin.from('scheduled_posts').update({ status: 'cancelled', updated_at: new Date().toISOString() })
      .eq('brand_id', input.brandId).eq('id', selected.scheduleId).eq('status', 'scheduled').select('id')
    if (result.error || !result.data?.length) return Response.json({ error: 'This post is already publishing or no longer scheduled.' }, { status: 409 })
  }
  if (input.action === 'make') {
    let postId: string | undefined
    const saved = await updateBrandDocument(input.brandId, doc => {
      const result = acceptAgentItem(doc, input.id, new Date())
      postId = result?.postId
      return result?.doc && result.doc !== doc ? result.doc : null
    })
    return saved && postId ? Response.json({ ok: true, postId })
      : Response.json({ error: 'This suggestion is no longer available.' }, { status: 409 })
  }
  const scheduled = await scheduledIds(admin, input.brandId).catch(() => null)
  if (!scheduled) return Response.json({ error: 'The schedule could not be checked.' }, { status: 503 })
  let undone = false
  const saved = await updateBrandDocument(input.brandId, doc => {
    const result = undoAgentItem(doc, input.id, new Date().toISOString(), scheduled)
    undone = Boolean(result)
    return result
  })
  if (!saved || !undone) return Response.json({ error: 'This change could not be undone.' }, { status: 409 })
  return Response.json({ ok: true })
}
