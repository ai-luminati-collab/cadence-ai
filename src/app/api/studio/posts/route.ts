import { NextRequest, NextResponse } from 'next/server'
import type { PostRequest } from '@/lib/v1/contract'
import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import {
  insertPostRow,
  listBrandPosts,
  listOpenOwnerQuestions,
  listPostJobsForBrand,
  migrateBrandPostsToTable,
  requestPostWithOptions,
  rowFieldsFromCalendarPost,
  toPostView,
  type ScheduledPostSummary,
} from '@/lib/posts'
import type { CalendarPost } from '@/stores/brand'

export const dynamic = 'force-dynamic'

const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })

/**
 * GET /api/studio/posts?brandId=...
 * Reads per-row posts, post_jobs, owner_questions, scheduled_posts and computed PostViews.
 * Never polls brand_documents once a brand is migrated.
 */
export const GET = withApiTelemetry('api/studio/posts', async function GET(req: NextRequest) {
  const brandId = (req.nextUrl.searchParams.get('brandId') || '').trim()
  if (!brandId) return fail(400, 'Choose a brand first.')
  const access = await checkBrandAccess(brandId, 'read')
  if (!access.ok) return fail(access.status, access.error)

  const admin = getAdmin()
  if (!admin) return fail(503, 'Database is not ready yet. Try again in a moment.')

  const [postsRes, jobs, openQuestions, schedulesRes] = await Promise.all([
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
  ])

  const schedules = ((schedulesRes.data || []) as ScheduledPostSummary[])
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
 * - { action: 'migrate', brandId } -> runs one-time migration for this brand
 */
export const POST = withApiTelemetry('api/studio/posts', async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as
    | { action?: 'request'; request?: PostRequest; brandId?: string }
    | { action: 'insert'; brandId: string; post: CalendarPost; source?: PostRequest['source']; planSlot?: string | null }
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

  if (!body.request?.brief?.topic?.trim()) {
    return fail(400, 'Add a topic before making a post.')
  }
  const { postId } = await requestPostWithOptions({ ...body.request, brandId }, { client: admin })
  return NextResponse.json({ ok: true, postId }, { status: 202 })
})
