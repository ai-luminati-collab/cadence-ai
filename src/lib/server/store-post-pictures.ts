import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData, CalendarPost } from '@/stores/brand'
import { attestClaudeArtwork, checkedArtwork, claudeArtworkKey } from '@/lib/post-artwork'
import { getPostRow, isBrandDocumentPostsMigrated, updatePostRowVersioned } from '@/lib/posts/store'
import { calendarPostFromRow } from '@/lib/posts/types'
import { withOwnerAi } from '@/lib/billing/ai-usage'
import { updateBrandDocument } from './brand-document'
import { isFinishedPictureBatch, makeFinishedPostPictures, type FinishedPictureBatch } from './post-picture-pipeline'

export async function uploadFinishedPictureBatch(db: SupabaseClient, brandId: string, batch: FinishedPictureBatch, folder = 'studio-artwork') {
  if (!isFinishedPictureBatch(batch)) throw new Error('Claude must finish the picture design first.')
  const bucket = db.storage.from('brand-media')
  await db.storage.createBucket('brand-media', { public: true }).catch(() => {})
  const path = ['studio', encodeURIComponent(brandId), folder, crypto.randomUUID()].join('/')
  const names: string[] = []
  try {
    const urls: string[] = []
    for (const [index, slide] of batch.slides.entries()) {
      const name = path + '/' + String(index + 1).padStart(2, '0') + '.png'
      const result = await bucket.upload(name, slide.png, { contentType: 'image/png', upsert: false })
      if (result.error) throw new Error('Picture storage is unavailable.')
      names.push(name)
      const url = bucket.getPublicUrl(name).data.publicUrl
      if (!url.startsWith('https://')) throw new Error('Picture storage is unavailable.')
      urls.push(url)
    }
    return { urls, remove: async () => { await bucket.remove(names) } }
  } catch (error) {
    if (names.length) await bucket.remove(names).catch(() => undefined)
    throw error
  }
}

export async function finishSavedPostPictures(db: SupabaseClient, brand: BrandData, post: CalendarPost, direction?: string) {
  const existing = checkedArtwork(brand, post)
  if (existing?.author === 'claude' && !direction) return existing
  const generated = await withOwnerAi(brand.id, async () => ({
    success: true as const, batch: await makeFinishedPostPictures({ brand, post, direction }),
  }))
  if (!generated.success) throw new Error(generated.error)
  const batch = generated.batch
  const productSource = batch.slides.find(slide => slide.productSource)?.productSource
  const shipped = await uploadFinishedPictureBatch(db, brand.id, batch)
  let retained = false
  let saveAttempted = false
  try {
    const artifact = attestClaudeArtwork(brand, post, shipped.urls, productSource)
    const getPatch = (currentBrand: BrandData, current: CalendarPost) => {
      if (claudeArtworkKey(currentBrand, current) !== artifact.key) return null
      const month = current.chatMonth
      const chatMonth = month && batch.faceVisible ? { ...month, reviewFlags: [...new Set([...month.reviewFlags, 'face' as const])] } : month
      return { ...current, chatMonth, kitVersion: current.kitVersion || batch.kitVersion, finishedPictures: artifact, pictureStatus: 'ready' as const, pictureError: undefined }
    }
    let selected: typeof artifact | undefined
    const postLookup = await getPostRow(brand.id, post.id, db)
    if (postLookup.fromTable) {
      const draft = await db.from('brand_documents').select('data').eq('brand_id', brand.id).maybeSingle()
      const latest = draft.data?.data as BrandData | undefined
      if (!latest) throw new Error('Brand details are unavailable.')
      const updated = await updatePostRowVersioned(brand.id, post.id, current => {
        selected = undefined
        const currentPost = calendarPostFromRow(current)
        const patch = getPatch(latest, currentPost)
        if (!patch) return null
        const concurrent = checkedArtwork({ ...latest, id: brand.id }, currentPost)
        if (concurrent?.author === 'claude' && !direction) { selected = concurrent; return null }
        selected = artifact
        saveAttempted = true
        return { content: { ...current.content, chatMonth: patch.chatMonth, kitVersion: patch.kitVersion, finishedPictures: patch.finishedPictures, pictureStatus: patch.pictureStatus, pictureError: undefined } }
      }, db)
      if (!updated.ok) selected = undefined
    } else if (!isBrandDocumentPostsMigrated(brand)) {
      const updated = await updateBrandDocument(brand.id, current => {
        selected = undefined
        const item = current.calendar?.find(candidate => candidate.id === post.id)
        const patch = item && getPatch(current, item)
        if (!patch || !item) return null
        const concurrent = checkedArtwork({ ...current, id: brand.id }, item)
        if (concurrent?.author === 'claude' && !direction) { selected = concurrent; return null }
        selected = artifact
        saveAttempted = true
        return { ...current, calendar: current.calendar?.map(candidate => candidate.id === post.id ? patch : candidate) || [] }
      }, db)
      if (!updated) selected = undefined
    }
    if (!selected) throw new Error('This post changed while the picture was being made. Try again.')
    retained = selected === artifact
    return selected
  } finally {
    if (!retained && !saveAttempted) await shipped.remove().catch(() => undefined)
  }
}
