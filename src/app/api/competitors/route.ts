import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { randomUUID } from 'node:crypto'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { parseCompetitorCsv } from '@/lib/competitors/csv'
import { combinePosts } from '@/lib/competitors/agent'
import { postLink, profileLink } from '@/lib/competitors/data'
import type { BrandData } from '@/stores/brand'

export const GET = withApiTelemetry("api/competitors", async function GET(req: Request) {
  const brandId = new URL(req.url).searchParams.get('brandId') || ''
  const access = await checkBrandAccess(brandId, 'read')
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status })
  if (!access.userId) return Response.json({ competitors: [] })
  const result = await getAdmin()?.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle()
  if (result?.error) return Response.json({ error: 'The competitor list could not be loaded.' }, { status: 503 })
  const doc = result?.data?.data as BrandData | undefined
  const competitors = (doc?.brandInfo?.competitorHandles || []).map(({ id, name, handles, approvedAt }) => ({ id, name, handles, approvedAt }))
  return Response.json({ competitors }, { headers: { 'Cache-Control': 'private, no-store' } })
})

export const POST = withApiTelemetry("api/competitors", async function POST(req: Request) {
  const input = await req.json().catch(() => null)
  if (typeof input?.brandId !== 'string' || !['approve','remove','import'].includes(input?.action)) {
    return Response.json({ error: 'Choose a competitor action.' }, { status: 400 })
  }
  const access = await checkBrandAccess(input.brandId, 'edit')
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status })
  if (!access.userId) return Response.json({ error: 'Sign in to manage this list.' }, { status: 401 })
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 100) : ''
  const insta = typeof input.instagram === 'string' ? input.instagram.trim() : ''
  const li = typeof input.linkedin === 'string' ? input.linkedin.trim() : ''
  const instagram = profileLink('instagram', insta)
  const linkedin = profileLink('linkedin', li)
  if (input.action === 'approve' && (!name || (insta && !instagram) || (li && !linkedin) || (!instagram && !linkedin))) {
    return Response.json({ error: 'Add a name and a valid Instagram or LinkedIn profile link.' }, { status: 400 })
  }
  let imported: ReturnType<typeof parseCompetitorCsv> = []
  if (input.action === 'import') {
    try { imported = parseCompetitorCsv(typeof input.csv === 'string' ? input.csv : '') }
    catch (error) { return Response.json({ error: error instanceof Error ? error.message : 'The CSV is invalid.' }, { status: 400 }) }
  }
  let changed = false
  const id = typeof input.id === 'string' ? input.id : randomUUID()
  const now = new Date().toISOString()
  const saved = await updateBrandDocument(input.brandId, doc => {
    changed = false
    if (!doc.brandInfo) return null
    const list = doc.brandInfo.competitorHandles || []
    const existing = list.find(item => item.id === id)
    let next = list
    if (input.action === 'approve') {
      const duplicate = list.some(item => item.id !== id &&
        ((instagram && item.handles.instagram === instagram) || (linkedin && item.handles.linkedin === linkedin)))
      if (duplicate || (list.length >= 8 && !existing)) return null
      const handles = { ...(instagram ? { instagram } : {}), ...(linkedin ? { linkedin } : {}) }
      const record = { id, name, handles, addedAt: now, approvedAt: now }
      next = existing ? list.map(item => item.id === id ? record : item) : [...list, record]
    } else {
      if (!existing) return null
      if (input.action === 'remove') next = list.filter(item => item.id !== id)
      else {
        if (!existing.approvedAt || imported.some(row => {
          const platform = postLink(row.link)?.platform
          return !platform || !profileLink(platform, existing.handles[platform] || '')
        })) return null
        next = list.map(item => item.id === id ? { ...item, posts: combinePosts(item.posts || [], imported) } : item)
      }
    }
    changed = true
    return { ...doc, brandInfo: { ...doc.brandInfo, competitorHandles: next } }
  })
  return saved && changed ? Response.json({ ok: true })
    : Response.json({ error: 'Check the approved profiles, duplicate links and the limit of eight competitors.' }, { status: 409 })
})
