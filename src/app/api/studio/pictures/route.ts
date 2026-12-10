import { z } from 'zod'
import type { BrandData } from '@/stores/brand'
import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { artworkOfferSource, attestArtwork, checkedArtwork, currentArtworkKey } from '@/lib/post-artwork'
import { needsSavedArtwork, postDesign } from '@/lib/post-design'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { renderSavedPostPictures } from '@/lib/server/post-artwork-renderer'
import { calendarPostFromRow, getPostRow, isBrandDocumentPostsMigrated, updatePostRowVersioned } from '@/lib/posts'

export const runtime = 'nodejs'
export const maxDuration = 60
const params = z.object({ brandId: z.string().min(1).max(160), postId: z.string().min(1).max(160) })
const fail = (status: number, error: string) => Response.json({ error }, { status })

export const POST = withApiTelemetry('api/studio/pictures', async function POST(request: Request) {
  if (request.headers.get('origin') && request.headers.get('origin') !== new URL(request.url).origin) {
    return fail(403, 'Open Studio to prepare this picture.')
  }
  const input = params.safeParse(await request.json().catch(() => null))
  if (!input.success) return fail(400, 'Choose a brand and a post.')
  const { brandId, postId } = input.data
  const edit = await checkBrandAccess(brandId, 'edit')
  const access = edit.ok && edit.userId ? edit : await checkBrandAccess(brandId, 'publish')
  if (!access.ok || !access.userId) return fail(403, 'You need edit or publish access to prepare this picture.')
  const admin = getAdmin()
  if (!admin) return fail(503, 'Picture storage is unavailable. Try again.')
  const row = await admin.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle()
  const found = row.data?.data as BrandData | undefined
  const postLookup = await getPostRow(brandId, postId, admin)
  const post = postLookup.row ? calendarPostFromRow(postLookup.row) : found?.calendar?.find(candidate => candidate.id === postId)
  if (!found || !post) return fail(404, 'Save this draft before preparing its pictures.')
  const brand = { ...found, id: brandId }
  if (!needsSavedArtwork(brand, post)) return fail(409, 'This post uses the pictures already shown in Studio.')
  const design = postDesign(brand, post)
  if (!design.photo) return fail(409, 'Add a picture to this post first.')
  const cached = checkedArtwork(brand, post)
  if (cached) return Response.json(cached)
  let saved = false
  try {
    artworkOfferSource(brand, post)
    const buffers = await renderSavedPostPictures(design)
    const bucket = admin.storage.from('brand-media')
    await admin.storage.createBucket('brand-media', { public: true }).catch(() => {})
    const folder = ['studio', encodeURIComponent(brandId), 'studio-artwork', crypto.randomUUID()].join('/')
    const urls: string[] = []
    for (const [index, bytes] of buffers.entries()) {
      const name = folder + '/' + String(index + 1).padStart(2, '0') + '.png'
      const result = await bucket.upload(name, bytes, { contentType: 'image/png', upsert: false })
      if (result.error) throw new Error('Picture storage is unavailable.')
      const url = bucket.getPublicUrl(name).data.publicUrl
      if (!url.startsWith('https://')) throw new Error('Picture storage is unavailable.')
      urls.push(url)
    }
    const artifact = attestArtwork(brand, post, urls)
    let selected = artifact
    if (postLookup.fromTable) {
      const rowUpdated = await updatePostRowVersioned(
        brandId,
        postId,
        (currentRow) => {
          saved = false
          const item = calendarPostFromRow(currentRow)
          if (currentArtworkKey(brand, item) !== artifact.key || !needsSavedArtwork(brand, item)
            || artworkOfferSource(brand, item) !== artifact.source) return null
          const existing = checkedArtwork(brand, item)
          saved = true
          if (existing) { selected = existing; return null }
          selected = artifact
          return { content: { ...currentRow.content, finishedPictures: artifact } }
        },
        admin,
      )
      if (rowUpdated.ok && saved) return Response.json(selected)
      return fail(409, 'This post changed while the picture was being made. Try again.')
    }
    if (isBrandDocumentPostsMigrated(found)) {
      return fail(404, 'Save this draft before preparing its pictures.')
    }
    const updated = await updateBrandDocument(brandId, current => {
      saved = false
      const item = current.calendar?.find(candidate => candidate.id === postId)
      if (!item || currentArtworkKey(current, item) !== artifact.key || !needsSavedArtwork(current, item)
        || artworkOfferSource(current, item) !== artifact.source) return null
      const existing = checkedArtwork({ ...current, id: brandId }, item)
      saved = true
      if (existing) { selected = existing; return null }
      selected = artifact
      return { ...current, calendar: current.calendar?.map(candidate => candidate.id === postId ? { ...candidate, finishedPictures: artifact } : candidate) || [] }
    })
    if (updated && saved) return Response.json(selected)
    return fail(409, 'This post changed while the picture was being made. Try again.')
  } catch (error) {
    const text = error instanceof Error ? error.message : ''
    return fail(422, /^(Choose a |The saved font)/.test(text) ? text : 'Could not prepare the finished pictures. Try again.')
  }
})
