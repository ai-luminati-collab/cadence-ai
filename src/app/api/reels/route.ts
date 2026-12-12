import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { workspaceAiFor } from '@/lib/billing/ai-usage'
import { withBrandLimit } from '@/lib/billing/limits'
import { after, type NextRequest } from 'next/server'
import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { BrandData } from '@/stores/brand'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import { isPostLiveOrPossiblyLive } from '@/lib/agent-calendar-merge'
import { computePostTextFingerprint } from '@/lib/verification-status'
import { reelOffer, reelsEnabled } from '@/lib/reels/catalog'
import { motionEnabled } from '@/lib/reels/media'
import { motionModels } from '@/lib/reels/motion'
import { availableReelMusic, reelMusic } from '@/lib/reels/music'
import { reelJobColumns, savedReelForPost, type ReelJob } from '@/lib/reels/records'
import { runReelJob } from '@/lib/reels/worker'

export const runtime = 'nodejs'
export const maxDuration = 300

const fail = (message: string, status = 422) => Response.json({ error: message }, { status })
const legacyPathPrefix = (brand: string, post: string) => createHash('sha256').update(JSON.stringify([brand, post])).digest('hex') + '/'
const pathPrefix = (brand: string, post: string) => 'clips/' + brand + '/' + legacyPathPrefix(brand, post)
const ids = z.object({ brandId: z.string().min(1).max(150), postId: z.string().min(1).max(150) })
const request = z.discriminatedUnion('action', [
  ids.extend({ action: z.literal('upload'), contentType: z.enum(['video/mp4', 'video/quicktime']),
    bytes: z.number().int().min(1).max(35_000_000) }),
  ids.extend({ action: z.literal('enqueue'), mode: z.enum(['owner', 'template', 'motion']),
    clipPaths: z.array(z.string().max(200)).max(3).default([]), endCard: z.boolean().default(false),
    musicId: z.string().max(100).optional(), motionFrom: z.uuid().optional(), model: z.enum(motionModels).optional(), draftHash: z.string().length(16) }),
  ids.extend({ action: z.literal('approve'), id: z.uuid() }),
])

async function context(brandId: string, postId: string, edit: boolean) {
  if (!reelsEnabled()) return { error: fail('Reels are not enabled for this deployment.', 404) }
  const access = await checkBrandAccess(brandId, edit ? 'edit' : 'read')
  if (!access.ok || !access.userId) return { error: fail('Sign in with access to the brand.', 403) }
  const admin = getAdmin()
  if (!admin) return { error: fail('Reel storage is unavailable.', 503) }
  const row = await admin.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle()
  const brand = row.data?.data as BrandData | undefined
  const post = brand?.calendar?.find(item => item.id === postId)
  if (!brand || !post) return { error: fail('Save the draft and reopen Reels.', 404) }
  return { admin, brand, post }
}

function present(row: ReelJob) {
  return { id: row.id, status: row.status, note: row.note, verification: row.verification,
    artifact: row.artifact ? { ...row.artifact, approvedAt: row.approved_at || undefined } : undefined,
    motionAttempts: row.motion_attempts }
}

export const GET = withApiTelemetry("api/reels", async function GET(req: NextRequest) {
  const input = ids.safeParse(Object.fromEntries(req.nextUrl.searchParams))
  if (!input.success) return fail('Choose a draft first.', 400)
  if (!reelsEnabled()) {
    return Response.json({ enabled: false, job: null, library: [], tracks: [], motion: false })
  }
  const { brandId, postId } = input.data
  const state = await context(brandId, postId, false)
  if (state.error) {
    if (process.env.NODE_ENV === 'development') {
      return Response.json({ enabled: false, job: null, library: [], tracks: [], motion: false })
    }
    return state.error
  }
  const { admin, brand, post } = state
  const { data, error } = await admin.from('reel_jobs').select(reelJobColumns).eq('brand_id', brandId).eq('post_id', postId)
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (error) return fail('Reel storage is unavailable.', 503)
  const job = data as ReelJob | null
  if (job?.status === 'queued') after(() => runReelJob(admin, job.id))
  if (job?.status === 'running') {
    const stale = new Date(Date.now() - 6 * 60_000).toISOString()
    const stopped = await admin.from('reel_jobs').update({ status: 'failed', note: 'Rendering was interrupted. Start a new render.' })
      .eq('id', job.id).eq('status', 'running').lt('started_at', stale).select('status,note').maybeSingle()
    if (stopped.data) Object.assign(job, stopped.data)
  }
  const offer = reelOffer(brand, post)
  const approved = offer ? await admin.from('reel_jobs').select(reelJobColumns).eq('brand_id', brandId).eq('status', 'ready')
    .contains('request', { offerId: offer.id }).not('approved_at', 'is', null).order('created_at', { ascending: false }).limit(30) : null
  const library = (approved?.data || []).flatMap(row => {
    const asset = savedReelForPost(row as ReelJob, brand, post)
    return asset ? [asset] : []
  })
  const tracks = availableReelMusic().map(({ id, title, creator, source, licenseUrl }) => ({ id, title, creator, source, licenseUrl }))
  return Response.json({ enabled: true, job: job && present(job), library, tracks, motion: motionEnabled() && !!offer?.detailListConfirmed })
})

export const POST = withApiTelemetry("api/reels", async function POST(req: NextRequest) {
  const input = request.safeParse(await req.json().catch(() => null))
  if (!input.success) return fail('Choose a draft and valid reel settings.', 400)
  const { brandId, postId, action } = input.data
  const state = await context(brandId, postId, true)
  if (state.error) return state.error
  const { admin, brand, post } = state
  if (isPostLiveOrPossiblyLive(post)) return fail('This post is already live or may be live.', 409)
  if (action === 'upload') {
    const path = pathPrefix(brandId, postId) + randomUUID() + (input.data.contentType === 'video/quicktime' ? '.mov' : '.mp4')
    const result = await admin.storage.from('reel-inputs').createSignedUploadUrl(path, { upsert: false })
    if (!result.data) return fail('Clip storage is unavailable.', 503)
    return Response.json({ path, token: result.data.token })
  }
  if (post.format !== 'Reel') return fail('Save this draft as a Reel first.', 409)
  if (action === 'approve') {
    const { data } = await admin.from('reel_jobs').select(reelJobColumns).eq('id', input.data.id).eq('brand_id', brandId).maybeSingle()
    const job = data as ReelJob | null
    if (!job || !savedReelForPost(job, brand, post)) return fail('The reel or its source assets changed.', 409)
    const approvedAt = job.approved_at || new Date().toISOString()
    const updated = await admin.from('reel_jobs').update({ approved_at: approvedAt }).eq('id', job.id).eq('status', 'ready')
    if (updated.error) return fail('The reel could not be approved.', 503)
    return Response.json({ artifact: { ...job.artifact, approvedAt } })
  }
  const { mode, clipPaths, endCard, musicId, motionFrom, model, draftHash } = input.data
  if (draftHash !== computePostTextFingerprint(post)) return fail('Save the current draft and try again.', 409)
  const offer = reelOffer(brand, post)
  if (post.offerSelection && !offer) return fail('Confirm the linked Offer card first.')
  if (mode === 'motion' && ((!motionFrom && !motionEnabled()) || !offer?.detailListConfirmed || !offer.detailList.length))
    return fail('Confirm the offer’s product details before using AI motion.')
  if (mode === 'owner' && (!clipPaths.length || clipPaths.some(path => {
    const prefixes = [pathPrefix(brandId, postId), legacyPathPrefix(brandId, postId)]
    return !prefixes.some(prefix => path.startsWith(prefix) && /^[a-f0-9-]{36}\.(mp4|mov)$/.test(path.slice(prefix.length)))
  }))) return fail('Upload the original clips for this draft first.')
  try { reelMusic(musicId) } catch { return fail('Choose a library track with a commercial-use licence record.') }

  const budget = await workspaceAiFor(admin, brandId).catch(() => ({ blocked: 'Your workspace’s AI budget could not be checked.' }))
  if (budget?.blocked) return fail(budget.blocked, 409)
  const enqueued = await withBrandLimit(admin, brandId, 'reelsPerMonth', async () => {
    const stale = new Date(Date.now() - 6 * 60_000).toISOString()
    await admin.from('reel_jobs').update({ status: 'failed', note: 'Rendering was interrupted. Start a new render.' }).eq('brand_id', brandId)
      .eq('post_id', postId).eq('status', 'running').lt('started_at', stale)
    return admin.from('reel_jobs').insert({ brand_id: brandId, post_id: postId,
      request: { mode, clipPaths: mode === 'owner' ? clipPaths : [], endCard, musicId, motionFrom: mode === 'motion' ? motionFrom : undefined, model, draftHash,
        offerId: post.offerSelection?.offerId, variantId: post.offerSelection?.variantId } }).select(reelJobColumns).single()
  })
  if (!enqueued.ok) return fail(enqueued.error, 409)
  const create = enqueued.value
  if (create.error || !create.data) return fail(create.error?.code === '23505' ? 'This draft already has a reel rendering.' : 'Reel storage is unavailable.',
    create.error?.code === '23505' ? 409 : 503)
  const job = create.data as ReelJob
  after(() => runReelJob(admin, job.id))
  return Response.json({ job: present(job) }, { status: 202 })
})
