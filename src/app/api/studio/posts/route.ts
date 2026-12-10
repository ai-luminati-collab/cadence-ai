import { NextRequest, NextResponse } from 'next/server'
import type { PostRequest } from '@/lib/v1/contract'
import { replaceDroppedIdeaAction } from '@/actions/agencySuite'
import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin, isMissingTable } from '@/lib/server/admin'
import { readBrandDocument, updateBrandDocumentVersioned } from '@/lib/server/brand-document'
import { getConnection } from '@/lib/server/connections'
import {
  insertPostRow,
  isBrandDocumentPostsMigrated,
  listBrandPosts,
  listOpenOwnerQuestions,
  listPostJobsForBrand,
  migrateBrandPostsToTable,
  requestPostWithOptions,
  rowFieldsFromCalendarPost,
  stripLegacyCopyJobFields,
  toPostView,
  type PostRow,
  type ScheduledPostSummary,
} from '@/lib/posts'
import type { BrandData, CalendarPost } from '@/stores/brand'

export const dynamic = 'force-dynamic'

const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })

/**
 * GET /api/studio/posts?brandId=...
 * Reads per-row posts, post_jobs, owner_questions, scheduled_posts, connectedPlatforms, and computed PostViews.
 * Never polls brand_documents once a brand is migrated.
 */
export const GET = withApiTelemetry('api/studio/posts', async function GET(req: NextRequest) {
  const brandId = (req.nextUrl.searchParams.get('brandId') || '').trim()
  if (!brandId) return fail(400, 'Choose a brand first.')
  const access = await checkBrandAccess(brandId, 'read')
  if (!access.ok) return fail(access.status, access.error)

  const admin = getAdmin()
  if (!admin) return fail(503, 'Database is not ready yet. Try again in a moment.')

  const [postsRes, jobs, openQuestions, schedulesRes, metaConn, linkedinConn] = await Promise.all([
    listBrandPosts(brandId, admin),
    listPostJobsForBrand(brandId, admin),
    listOpenOwnerQuestions(brandId, admin),
    admin
      .from('scheduled_posts')
      .select('id, post_id, platform, run_at, status, note, url')
      .eq('brand_id', brandId)
      .neq('status', 'cancelled')
      .order('created_at', { ascending: false })
      .limit(200),
    getConnection(brandId, 'meta', req).catch(() => null),
    getConnection(brandId, 'linkedin', req).catch(() => null),
  ])

  const connectedPlatforms: Record<string, boolean> = {
    instagram: Boolean(metaConn?.igUserId),
    facebook: Boolean(metaConn?.pageId),
    linkedin: Boolean(linkedinConn?.personUrn),
    x: false,
  }

  const schedules = (schedulesRes.data || []) as ScheduledPostSummary[]
  const jobsByPost = new Map<string, typeof jobs>()
  for (const j of jobs) {
    const arr = jobsByPost.get(j.post_id) || []
    arr.push(j)
    jobsByPost.set(j.post_id, arr)
  }
  const questionsByPost = new Map<string, typeof openQuestions>()
  for (const q of openQuestions) {
    if (!q.postId) continue
    const arr = questionsByPost.get(q.postId) || []
    arr.push(q)
    questionsByPost.set(q.postId, arr)
  }
  const activeScheduleByPost = new Map<string, ScheduledPostSummary>()
  for (const s of schedules) {
    if ((s.status === 'scheduled' || s.status === 'running') && !activeScheduleByPost.has(s.post_id)) {
      activeScheduleByPost.set(s.post_id, s)
    }
  }

  const views = postsRes.rows.map((row) =>
    toPostView({
      post: row,
      jobs: jobsByPost.get(row.id) || [],
      openQuestions: questionsByPost.get(row.id) || [],
      scheduled: activeScheduleByPost.get(row.id) || null,
    }),
  )

  return NextResponse.json({
    ok: true,
    migrated: postsRes.migrated,
    tableAvailable: postsRes.tableAvailable,
    connectedPlatforms,
    rows: postsRes.rows,
    posts: postsRes.posts,
    jobs,
    openQuestions,
    schedules,
    views,
  })
})

/**
 * POST /api/studio/posts
 * Supports:
 * - { action: 'request', request: PostRequest } -> calls RequestPost
 * - { action: 'insert', brandId, post: CalendarPost, source?, planSlot? } -> inserts one row
 * - { action: 'upsert_many', brandId, posts: CalendarPost[], source? } -> upserts generated calendar rows into `posts`
 * - { action: 'replace_idea', brandId, droppedPost: CalendarPost, existingTopics? } -> Gate 1 replacement idea in same slot
 * - { action: 'migrate', brandId } -> runs one-time migration for this brand
 */
export const POST = withApiTelemetry('api/studio/posts', async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as
    | { action?: 'request'; request?: PostRequest; brandId?: string }
    | { action: 'insert'; brandId: string; post: CalendarPost; source?: PostRequest['source']; planSlot?: string | null }
    | { action: 'upsert_many'; brandId: string; posts: CalendarPost[]; source?: PostRequest['source'] }
    | { action: 'replace_idea'; brandId: string; droppedPost: CalendarPost; existingTopics?: string[] }
    | { action: 'migrate'; brandId: string }
    | null

  if (!body) return fail(400, 'Missing request details.')

  const brandId = body.action === 'request' ? body.request?.brandId || body.brandId : body.brandId
  if (!brandId) return fail(400, 'Choose a brand first.')

  const access = await checkBrandAccess(brandId, 'edit')
  if (!access.ok) return fail(access.status, access.error)

  const admin = getAdmin()
  if (!admin) return fail(503, 'Database is not ready yet. Try again in a moment.')

  if (body.action === 'migrate') {
    const res = await migrateBrandPostsToTable(brandId, admin)
    if (!res.ok) return fail(500, res.error || "I couldn't move your posts yet. Try again.")
    return NextResponse.json(res)
  }

  if (body.action === 'insert') {
    if (!body.post?.id) return fail(400, 'Missing post details.')
    const fields = rowFieldsFromCalendarPost(brandId, body.post, {
      source: body.source || 'plan',
      planSlot: body.planSlot ?? null,
    })
    const inserted = await insertPostRow(fields, admin)
    if (!inserted.ok) return fail(500, inserted.error)
    return NextResponse.json({ ok: true, row: inserted.row }, { status: 201 })
  }

  if (body.action === 'upsert_many') {
    const list = Array.isArray(body.posts) ? body.posts.filter((p) => Boolean(p?.id)) : []
    if (list.length === 0) return NextResponse.json({ ok: true, rows: [] })
    const nowIso = new Date().toISOString()
    const payload = list.map((p) => ({
      ...rowFieldsFromCalendarPost(brandId, stripLegacyCopyJobFields(p), { source: body.source || 'plan' }),
      created_at: nowIso,
      updated_at: nowIso,
    }))
    const { data, error } = await admin
      .from('posts')
      .upsert(payload, { onConflict: 'id' })
      .select('*')

    if (error) {
      if (isMissingTable(error)) return NextResponse.json({ ok: false, missingTable: true, error: error.message }, { status: 503 })
      return fail(500, "I couldn't save your calendar posts right now. Try again.")
    }

    // Mark brand document migrated so `brand_documents.data.calendar` is never written again.
    const snap = await readBrandDocument(brandId, admin)
    if (snap && !isBrandDocumentPostsMigrated(snap.data)) {
      await updateBrandDocumentVersioned(
        brandId,
        (doc) => ({ ...doc, calendar: [], postsMigratedAt: nowIso } as BrandData),
        admin,
      ).catch(() => {})
    }

    return NextResponse.json({ ok: true, rows: (data || []) as PostRow[] })
  }

  if (body.action === 'replace_idea') {
    if (!body.droppedPost?.date || !body.droppedPost?.platform) {
      return fail(400, 'Missing dropped slot details.')
    }
    const snap = await readBrandDocument(brandId, admin)
    const brandInfo = snap?.data?.brandInfo || {
      name: 'Your brand',
      industry: 'General',
      primaryAudiences: [],
      primaryGoals: [],
      tone: [],
      communicationStyle: 'Clear and direct',
      platforms: [body.droppedPost.platform],
      referenceUrls: [],
    }
    const replaced = await replaceDroppedIdeaAction({
      brandId,
      brandInfo,
      droppedPost: body.droppedPost,
      existingTopics: body.existingTopics,
    })
    if (!replaced.success || !replaced.data) {
      return fail(500, "I couldn't make a replacement idea right now. Try again.")
    }
    if (snap && !isBrandDocumentPostsMigrated(snap.data) && (snap.data.calendar?.length ?? 0) > 0) {
      const mig = await migrateBrandPostsToTable(brandId, admin)
      if (mig.ok) {
        await admin.from('posts').delete().eq('brand_id', brandId).eq('id', body.droppedPost.id)
      }
    }
    const fields = rowFieldsFromCalendarPost(brandId, replaced.data, { source: 'plan' })
    const inserted = await insertPostRow(fields, admin)
    if (inserted.ok) {
      return NextResponse.json({ ok: true, post: replaced.data, row: inserted.row }, { status: 201 })
    }
    // Pre-migration table fallback: still return the replacement idea to the caller.
    return NextResponse.json({ ok: true, post: replaced.data, row: null }, { status: 200 })
  }

  if (!body.request?.brief?.topic?.trim()) {
    return fail(400, 'Add a topic before making a post.')
  }
  const { postId } = await requestPostWithOptions({ ...body.request, brandId }, { client: admin })
  return NextResponse.json({ ok: true, postId }, { status: 202 })
})
