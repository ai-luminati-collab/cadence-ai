import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import { updateBrandDocument } from '@/lib/server/brand-document'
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
