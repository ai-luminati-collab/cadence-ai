import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { computeJobInputHash, enqueuePostJob } from '@/lib/posts/jobs'
import { getPostRow, updatePostRowVersioned } from '@/lib/posts/store'
import { calendarPostFromRow } from '@/lib/posts/types'
import { readBrandDocument, updateBrandDocumentVersioned } from '@/lib/server/brand-document'
import { checkMonthCaption } from './month'
import { reserveBrandChatWorkspace, chatRpc } from './production'
import { chatProviders } from './providers'
import { isProofMapPreview } from './preview'

const common = { brandId: z.string().regex(/^brand_chat_[a-f\d]+$/), postId: z.string().regex(/^post_chat_[a-f\d]+$/),
  version: z.number().int().positive() }
export const postEditSchema = z.discriminatedUnion('operation', [
  z.object({ ...common, operation: z.literal('caption'), caption: z.string().trim().min(1).max(2200) }),
  z.object({ ...common, operation: z.literal('direction'), instruction: z.string().trim().min(1).max(800) }),
  z.object({ ...common, operation: z.literal('photo'), src: z.url({ protocol: /^https$/ }).max(2200), hasConsent: z.literal(true) }),
  z.object({ ...common, operation: z.literal('retry_picture') }),
  z.object({ ...common, operation: z.literal('retry_copy') }),
  z.object({ ...common, operation: z.literal('hold') }),
  z.object({ ...common, operation: z.literal('restore') }),
  z.object({ ...common, operation: z.literal('move'), slotId: z.iso.datetime() }),
])

export function isOwnerPhoto(url: string, userId: string, brandId: string) {
  const storage = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://not-configured.invalid')
  const image = new URL(url)
  return image.origin === storage.origin && image.pathname.startsWith(`/storage/v1/object/public/brand-media/${userId}/${brandId}/`)
    && /\.(?:png|webp|jpe?g)$/i.test(image.pathname)
}

export async function editChatPost(db: SupabaseClient, input: z.infer<typeof postEditSchema>, userId: string) {
  const { brandId, postId, version, operation } = input
  const [document, lookup] = await Promise.all([readBrandDocument(brandId, db), getPostRow(brandId, postId, db)])
  const setup = document?.data.chatOnboarding
  const row = lookup.row
  const existing = row && calendarPostFromRow(row)
  const month = existing?.chatMonth
  if (!setup || !row || !existing || !month || row.version !== version) throw new Error('The post changed. Open its latest revision and try again.')
  if (row.published_at || row.published_url || month.shareState === 'shared') throw new Error('A post that has gone out can’t be changed here.')
  const active = await db.from('scheduled_posts').select('id').eq('brand_id', brandId).eq('post_id', postId)
    .in('status', ['scheduled', 'running', 'published', 'unknown']).limit(1)
  if (active.error || active.data.length) throw new Error('Pause this scheduled delivery before changing it.')
  if (row.approved_at && !isProofMapPreview()) throw new Error('Open an unapproved revision to change this post.')
  const session = [setup.monthSession, ...setup.priorMonths || []].find(item => item?.id === month.sessionId)
  const kit = session?.kitSnapshot || setup.brandKit
  let content = existing
  let slot = row.scheduled_for
  let kind: 'copy' | 'picture' | undefined
  if (operation === 'caption') {
    if (!kit) throw new Error('I need the Brand Kit to check this caption.')
    if (existing.outerCaption === input.caption) return { post: row }
    const claude = chatProviders(chatRpc(db), { brandId, id: null }, amount => reserveBrandChatWorkspace(db, brandId, amount)).claude
    content = await checkMonthCaption(existing, input.caption, kit, claude)
  } else if (operation === 'direction') {
    content = { ...existing, stage2Ready: false, productionStatus: 'queued', pictureStatus: undefined, finishedPictures: undefined,
      chatMonth: { ...month, held: undefined, reviewFlags: [], confirmedFlags: [], creativeDirection: input.instruction } }
    kind = 'copy'
  } else if (operation === 'photo') {
    const match = document?.data.brandInfo?.productImages?.find(asset => asset.url === input.src)
    if (!match && !isOwnerPhoto(input.src, userId, brandId)) throw new Error('Choose a confirmed product photo or upload it here.')
    content = { ...existing, uploadedPhotoUrl: input.src, productionStatus: 'queued', pictureStatus: undefined, finishedPictures: undefined,
      chatMonth: { ...month, confirmedFlags: [], creativeDirection: 'Use the owner-supplied photo as the real reference for this post.' } }
    kind = 'picture'
  } else if (operation === 'retry_copy') {
    if (!session || row.approved_at || existing.stage2Ready || existing.productionStatus !== 'failed' || month.held) {
      throw new Error('Open a failed caption first.')
    }
    content = { ...existing, productionStatus: 'queued', productionError: undefined }
    kind = 'copy'
  } else if (operation === 'retry_picture') {
    if (!existing.stage2Ready || existing.finishedPictures || row.approved_at) throw new Error('There’s no failed design to retry.')
    const last = await db.from('post_jobs').select('status').eq('brand_id', brandId).eq('post_id', postId)
      .eq('kind', 'picture').order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (last.error || last.data?.status !== 'failed') throw new Error('Designer is already working on this post.')
    content = { ...existing, productionStatus: 'ready', pictureStatus: undefined, pictureError: undefined }
    kind = 'picture'
  } else if (operation === 'hold') {
    content = { ...existing, chatMonth: { ...month, shareState: 'shelved', held: { question: 'You shelved this version.', discoveredAt: new Date().toISOString() } } }
  } else if (operation === 'restore') {
    if (month.shareState !== 'shelved' || !slot || Date.parse(slot) <= Date.now()) throw new Error('Choose a fresh slot for this post.')
    content = { ...existing, chatMonth: { ...month, shareState: 'ready', held: undefined } }
  } else {
    if (Date.parse(input.slotId) <= Date.now() || !session || input.slotId.slice(0,10) > session.cutoff) throw new Error('Choose a future slot in the approved cadence.')
    const collision = await db.from('posts').select('id').eq('brand_id', brandId).eq('platform', row.platform)
      .eq('scheduled_for', input.slotId).neq('id', postId).limit(1)
    if (collision.error || collision.data.length) throw new Error('That slot is already taken.')
    slot = input.slotId
  }
  const saved = await updatePostRowVersioned(brandId, postId, current => current.version === version && !current.published_at ? {
    content, scheduled_for: slot, approved_at: null, approved_by: null,
  } : null, db)
  if (!saved.ok || saved.version !== version + 1) throw new Error('The post changed before I could save this revision.')
  if (operation === 'caption' && setup.brandKit) {
    const lessonId = crypto.randomUUID()
    await updateBrandDocumentVersioned(brandId, doc => {
      const live = doc.chatOnboarding
      const brandKit = live?.brandKit
      if (!live || !brandKit) return null
      const before = { id: postId, title: existing.topic, detail: existing.outerCaption || '', evidence: month.evidence, review: false }
      return { ...doc, chatOnboarding: { ...live, brandKit: { ...brandKit, edits: [...brandKit.edits, {
        id: lessonId, item: postId, section: 'Voice', before, after: { ...before, detail: input.caption },
        at: new Date().toISOString(), reason: 'You changed the caption.', lesson: 'candidate',
      }] } } }
    }, db)
  }
  if (kind) {
    const requested = await enqueuePostJob({ brandId, postId, kind, lane: 'now',
      inputHash: computeJobInputHash(postId, kind, { revision: saved.version }) }, db)
    if (!requested.ok) throw new Error(requested.error)
    return { post: saved.row, job: requested.job.id }
  }
  return { post: saved.row }
}
