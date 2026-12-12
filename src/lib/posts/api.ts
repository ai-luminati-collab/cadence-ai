import { manualChatDelivery } from '@/lib/brand-chat/manual-delivery'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { PostRequest, PostView, RequestPost } from '@/lib/v1/contract'
import { getAdmin } from '@/lib/server/admin'
import { getConnection } from '@/lib/server/connections'
import { getPublishText } from '@/lib/post-copy'
import { scheduleHash } from '@/lib/server/scheduler'
import type { CalendarPost } from '@/stores/brand'
import { computeJobInputHash, enqueuePostJob, listPostJobsForBrand, listPostJobsForPost } from './jobs'
import { listOpenOwnerQuestions } from './questions'
import { dispatchPostJob } from './runner'
import { toPostView } from './state'
import { getPostRow, insertPostRow, listBrandPosts, updatePostRowVersioned } from './store'
import {
  calendarPostFromRow,
  displayFormat,
  displayPlatform,
  normalizeFormat,
  normalizePlatform,
  toDateOnly,
  toScheduledForIso,
  type ScheduledPostSummary,
} from './types'

export interface RequestPostOptions {
  client?: SupabaseClient | null
  dispatch?: boolean
}

/**
 * Contract implementation of `RequestPost` (Phase 1, Item C).
 * This is the single entry point Phases 2 and 3 call to create a post.
 * Never writes to `brand_documents`. Creates one `posts` row + one `post_jobs` row (`copy`).
 */
export async function requestPostWithOptions(
  req: PostRequest,
  options: RequestPostOptions = {},
): Promise<{ postId: string }> {
  const db = options.client ?? getAdmin()
  if (!db) throw new Error('Database is not available.')

  const postId = `post_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`
  const platform = normalizePlatform(req.platform)
  const format = normalizeFormat(req.format)
  const scheduledFor = req.scheduledFor === null ? null : toScheduledForIso(req.scheduledFor)
  const lane = req.lane || 'now'

  const ownerFacts = (req.brief.mustUse || [])
    .filter((line) => typeof line === 'string' && line.trim().length > 0)
    .map((text) => ({
      text: text.trim(),
      source: 'brief' as const,
      createdAt: new Date().toISOString(),
    }))

  const initialContent: CalendarPost = {
    id: postId,
    date: toDateOnly(scheduledFor),
    platform: displayPlatform(platform),
    platforms: [displayPlatform(platform)],
    format: displayFormat(format),
    pillar: req.brief.angle?.trim() || 'Core',
    topic: req.brief.topic.trim(),
    conceptSummary: [
      req.brief.angle?.trim(),
      req.brief.avoid?.length ? `Avoid: ${req.brief.avoid.join(', ')}` : '',
    ].filter(Boolean).join(' · ') || req.brief.topic.trim(),
    stage1Approved: true,
    stage1Reviewed: true,
    stage2Ready: false,
    ...(format === 'text' ? { deliverableMode: 'text_only' as const } : {}),
    ...(ownerFacts.length ? { ownerFacts } : {}),
  }

  const inserted = await insertPostRow(
    {
      id: postId,
      brand_id: req.brandId,
      platform,
      format,
      scheduled_for: scheduledFor,
      source: req.source,
      plan_slot: req.planSlot ?? null,
      idea_id: req.ideaId ?? null,
      content: initialContent,
      approved_at: null,
      approved_by: null,
      published_at: null,
      published_url: null,
    },
    db,
  )

  if (!inserted.ok) {
    throw new Error(inserted.error)
  }

  const inputHash = computeJobInputHash(postId, 'copy', {
    topic: req.brief.topic,
    angle: req.brief.angle,
    mustUse: req.brief.mustUse,
    avoid: req.brief.avoid,
    productIds: req.brief.productIds,
  })

  const enqueued = await enqueuePostJob(
    {
      brandId: req.brandId,
      postId,
      kind: 'copy',
      lane,
      inputHash,
      payload: { brief: req.brief },
    },
    db,
  )

  if (enqueued.ok && !enqueued.reused && options.dispatch !== false && lane === 'now') {
    dispatchPostJob(enqueued.job.id, { db })
  }

  return { postId }
}

/** Contract-typed `RequestPost` function for Phases 2 and 3. */
export const requestPost: RequestPost = (req) => requestPostWithOptions(req)

/**
 * Contract implementation for reading a single `PostView` (Phase 1, Item C).
 * Computes `state` purely from facts (`posts`, `post_jobs`, `owner_questions`, `scheduled_posts`).
 */
export async function getPostView(
  brandId: string,
  postId: string,
  client?: SupabaseClient | null,
): Promise<PostView | null> {
  const db = client ?? getAdmin()
  if (!db) return null

  const [postRes, jobs, openQuestions, scheduleRes] = await Promise.all([
    getPostRow(brandId, postId, db),
    listPostJobsForPost(postId, db),
    listOpenOwnerQuestions(brandId, db, postId),
    db
      .from('scheduled_posts')
      .select('id, post_id, platform, run_at, status, note, url')
      .eq('brand_id', brandId)
      .eq('post_id', postId)
      .in('status', ['scheduled', 'running'])
      .limit(1)
      .maybeSingle(),
  ])

  if (!postRes.row) return null
  return toPostView({
    post: postRes.row,
    jobs,
    openQuestions,
    scheduled: (scheduleRes.data as ScheduledPostSummary | null) || null,
  })
}

/**
 * List `PostView` objects for every post in a brand.
 * Phases 2 and 3 read post status exclusively through this or `getPostView`.
 */
export async function listPostViews(
  brandId: string,
  client?: SupabaseClient | null,
): Promise<PostView[]> {
  const db = client ?? getAdmin()
  if (!db) return []

  const [postsRes, jobs, openQuestions, schedulesRes] = await Promise.all([
    listBrandPosts(brandId, db),
    listPostJobsForBrand(brandId, db),
    listOpenOwnerQuestions(brandId, db),
    db
      .from('scheduled_posts')
      .select('id, post_id, platform, run_at, status, note, url')
      .eq('brand_id', brandId)
      .in('status', ['scheduled', 'running']),
  ])

  const jobsByPost = new Map<string, typeof jobs>()
  for (const job of jobs) {
    const arr = jobsByPost.get(job.post_id) || []
    arr.push(job)
    jobsByPost.set(job.post_id, arr)
  }

  const questionsByPost = new Map<string, typeof openQuestions>()
  for (const q of openQuestions) {
    if (!q.postId) continue
    const arr = questionsByPost.get(q.postId) || []
    arr.push(q)
    questionsByPost.set(q.postId, arr)
  }

  const scheduleByPost = new Map<string, ScheduledPostSummary>()
  for (const row of (schedulesRes.data || []) as ScheduledPostSummary[]) {
    if (!scheduleByPost.has(row.post_id)) scheduleByPost.set(row.post_id, row)
  }

  return postsRes.rows.map((row) =>
    toPostView({
      post: row,
      jobs: jobsByPost.get(row.id) || [],
      openQuestions: questionsByPost.get(row.id) || [],
      scheduled: scheduleByPost.get(row.id) || null,
    }),
  )
}

/**
 * Phase 1, Item G & H:
 * Approve a finished post on its own `posts` row.
 * - If the account is connected, creates a `scheduled_posts` row so `publish-due` posts it on time.
 * - If no account is connected, marks approved and returns `manualPosting: true`
 *   so the screen shows "Ready. Post it yourself" with copy and a download.
 */
export async function approvePostRow(params: {
  brandId: string
  postId: string
  userId: string | null
  imageUrls?: string[]
  runAt?: string
  client?: SupabaseClient | null
}): Promise<
  | { ok: true; scheduled: boolean; manualPosting: boolean; scheduleId?: string; message: string }
  | { ok: false; error: string }
> {
  const db = params.client ?? getAdmin()
  if (!db) return { ok: false, error: 'Database is not available.' }

  const postLookup = await getPostRow(params.brandId, params.postId, db)
  if (!postLookup.row) return { ok: false, error: 'Post not found.' }

  const nowIso = new Date().toISOString()
  const row = postLookup.row
  const post = calendarPostFromRow(row)
  if (post.chatMonth) return { ok: false, error: 'Approve the finished post in Month first.' }
  const platform = row.platform

  if (postLookup.fromTable) {
    await updatePostRowVersioned(
      params.brandId,
      params.postId,
      () => ({
        approved_at: nowIso,
        approved_by: params.userId,
      }),
      db,
    )
  }

  const provider = platform === 'linkedin' ? 'linkedin' : platform === 'instagram' || platform === 'facebook' ? 'meta' : null
  if (manualChatDelivery(params.brandId)) {
    return { ok: true, scheduled: false, manualPosting: true, message: 'Ready. Post it yourself' }
  }
  const connection = provider ? await getConnection(params.brandId, provider) : null
  const connected = Boolean(
    connection &&
      (platform === 'linkedin'
        ? connection.personUrn
        : platform === 'instagram'
          ? connection.igUserId
          : connection.pageId),
  )

  if (!connected) {
    return {
      ok: true,
      scheduled: false,
      manualPosting: true,
      message: 'Ready. Post it yourself',
    }
  }

  const candidateRunAt = params.runAt || row.scheduled_for || new Date(Date.now() + 10 * 60_000).toISOString()
  const runAtMs = Math.max(Date.now() + 5 * 60_000, Date.parse(candidateRunAt) || Date.now() + 10 * 60_000)
  const runAtIso = new Date(runAtMs).toISOString()
  const caption = getPublishText(post, platform)
  if (!caption.trim()) {
    return { ok: false, error: 'Add a caption before approving this post.' }
  }

  const imageUrls = (params.imageUrls || post.finishedPictures?.urls || [post.generatedImageUrl, post.uploadedPhotoUrl])
    .filter((u): u is string => typeof u === 'string' && u.startsWith('https://'))
    .slice(0, 20)

  const { data: scheduledRow, error: schedErr } = await db
    .from('scheduled_posts')
    .insert({
      brand_id: params.brandId,
      post_id: params.postId,
      platform,
      run_at: runAtIso,
      text_hash: scheduleHash(post, platform),
      image_urls: imageUrls,
      created_by: params.userId,
    })
    .select('id')
    .single()

  if (schedErr && schedErr.code !== '23505') {
    return {
      ok: true,
      scheduled: false,
      manualPosting: true,
      message: 'Approved. Post it yourself or schedule it from here.',
    }
  }

  return {
    ok: true,
    scheduled: true,
    manualPosting: false,
    scheduleId: scheduledRow?.id as string | undefined,
    message: 'Approved and scheduled.',
  }
}
