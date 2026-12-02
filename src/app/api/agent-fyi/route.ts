import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { scheduledIds } from '@/lib/agents/plan'
import { undoAgentItem } from '@/lib/agents/state'
import type { BrandData } from '@/stores/brand'

export async function GET(req: Request) {
  const brandId = new URL(req.url).searchParams.get('brandId') || ''
  if (!brandId) return Response.json({ error: 'Choose a brand.' }, { status: 400 })
  const access = await checkBrandAccess(brandId, 'read')
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status })
  const row = await getAdmin()?.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle()
  if (row?.error) return Response.json({ error: 'The FYI could not be loaded.' }, { status: 503 })
  const doc = row?.data?.data as BrandData | undefined
  const items = (doc?.agentItems || []).filter(item => !item.undoneAt).slice(-30).reverse()
  return Response.json({ items }, { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function POST(req: Request) {
  const input = await req.json().catch(() => null)
  if (typeof input?.brandId !== 'string' || typeof input?.id !== 'string') {
    return Response.json({ error: 'Choose an item to undo.' }, { status: 400 })
  }
  const access = await checkBrandAccess(input.brandId, 'edit')
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status })
  const admin = getAdmin()
  if (!admin) return Response.json({ error: 'This change could not be undone.' }, { status: 503 })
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
