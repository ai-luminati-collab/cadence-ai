import { NextRequest, NextResponse } from 'next/server'
import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import {
  answerOwnerQuestion,
  approvePostRow,
  computeJobInputHash,
  deletePostRow,
  dispatchPostJob,
  enqueuePostJob,
  getPostRow,
  getPostView,
  listOpenOwnerQuestions,
  listPostJobsForPost,
  skipOwnerQuestion,
  updatePostRowVersioned,
  type PostJobKind,
} from '@/lib/posts'
import type { CalendarPost } from '@/stores/brand'

export const dynamic = 'force-dynamic'

const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })

type RouteContext = { params: Promise<{ postId: string }> }

export const GET = withApiTelemetry('api/studio/posts/[postId]', async function GET(req: NextRequest, context: RouteContext) {
  const { postId } = await context.params
  const brandId = (req.nextUrl.searchParams.get('brandId') || '').trim()
  if (!brandId || !postId) return fail(400, 'Choose a brand and post first.')

  const access = await checkBrandAccess(brandId, 'read')
  if (!access.ok) return fail(access.status, access.error)

  const admin = getAdmin()
  if (!admin) return fail(503, 'Database is not ready yet. Try again in a moment.')

  const [lookup, view, jobs, openQuestions] = await Promise.all([
    getPostRow(brandId, postId, admin),
    getPostView(brandId, postId, admin),
    listPostJobsForPost(postId, admin),
    listOpenOwnerQuestions(brandId, admin, postId),
  ])

  if (!lookup.row) return fail(404, 'Post not found.')
  return NextResponse.json({ ok: true, row: lookup.row, view, jobs, openQuestions })
})

/**
 * PATCH /api/studio/posts/[postId]
 * Single-post version-checked mutations. Never touches brand_documents.
 */
export const PATCH = withApiTelemetry('api/studio/posts/[postId]', async function PATCH(req: NextRequest, context: RouteContext) {
  const { postId } = await context.params
  const body = (await req.json().catch(() => null)) as
    | {
        brandId: string
        action: 'update'
        patch: Partial<CalendarPost>
        scheduledFor?: string | null
      }
    | {
        brandId: string
        action: 'keep'
      }
    | {
        brandId: string
        action: 'change'
        instruction: string
      }
    | {
        brandId: string
        action: 'approve'
        imageUrls?: string[]
        runAt?: string
      }
    | {
        brandId: string
        action: 'retry'
        kind?: PostJobKind
      }
    | {
        brandId: string
        action: 'answer_question'
        questionId: string
        values?: string[]
        text?: string
      }
    | {
        brandId: string
        action: 'skip_question'
        questionId: string
      }
    | null

  if (!body?.brandId || !postId) return fail(400, 'Choose a brand and post first.')
  const need = body.action === 'approve' ? 'publish' : 'edit'
  const access = await checkBrandAccess(body.brandId, need)
  if (!access.ok) return fail(access.status, access.error)

  const admin = getAdmin()
  if (!admin) return fail(503, 'Database is not ready yet. Try again in a moment.')

  if (body.action === 'update') {
    const saved = await updatePostRowVersioned(
      body.brandId,
      postId,
      (row) => ({
        content: { ...row.content, ...body.patch },
        ...(body.scheduledFor !== undefined ? { scheduled_for: body.scheduledFor } : {}),
      }),
      admin,
    )
    if (saved.missing) return fail(404, 'Post not found.')
    if (!saved.ok) return fail(409, "I couldn't save that change just now. Try again.")
    return NextResponse.json({ ok: true, row: saved.row, version: saved.version })
  }

  if (body.action === 'keep') {
    const saved = await updatePostRowVersioned(
      body.brandId,
      postId,
      (row) => ({
        content: { ...row.content, stage1Approved: true, stage1Reviewed: true },
      }),
      admin,
    )
    if (saved.missing) return fail(404, 'Post not found.')
    const enqueued = await enqueuePostJob(
      {
        brandId: body.brandId,
        postId,
        kind: 'copy',
        lane: 'now',
        inputHash: computeJobInputHash(postId, 'copy', { keep: true, topic: saved.row?.content?.topic }),
      },
      admin,
    )
    if (enqueued.ok && !enqueued.reused) dispatchPostJob(enqueued.job.id, { db: admin })
    return NextResponse.json({ ok: true, row: saved.row, job: enqueued.ok ? enqueued.job : null })
  }

  if (body.action === 'change') {
    const instruction = (body.instruction || '').trim()
    if (!instruction) return fail(400, 'Tell me what you want changed first.')
    const enqueued = await enqueuePostJob(
      {
        brandId: body.brandId,
        postId,
        kind: 'copy',
        lane: 'now',
        inputHash: computeJobInputHash(postId, 'copy', { revisionInstruction: instruction }),
        payload: { revisionInstruction: instruction, interactive: true },
      },
      admin,
    )
    if (!enqueued.ok) return fail(500, "I couldn't start that edit right now. Try again.")
    if (!enqueued.reused) dispatchPostJob(enqueued.job.id, { db: admin })
    return NextResponse.json({ ok: true, job: enqueued.job }, { status: 202 })
  }

  if (body.action === 'approve') {
    const approved = await approvePostRow({
      brandId: body.brandId,
      postId,
      userId: access.userId ?? null,
      imageUrls: body.imageUrls,
      runAt: body.runAt,
      client: admin,
    })
    if (!approved.ok) return fail(409, approved.error)
    return NextResponse.json(approved)
  }

  if (body.action === 'retry') {
    const kind: PostJobKind = body.kind || 'copy'
    const enqueued = await enqueuePostJob(
      {
        brandId: body.brandId,
        postId,
        kind,
        lane: 'now',
        inputHash: computeJobInputHash(postId, kind, { retryAt: Date.now() }),
      },
      admin,
    )
    if (!enqueued.ok) return fail(500, "I couldn't restart that job right now. Try again.")
    dispatchPostJob(enqueued.job.id, { db: admin })
    return NextResponse.json({ ok: true, job: enqueued.job }, { status: 202 })
  }

  if (body.action === 'answer_question') {
    const answered = await answerOwnerQuestion(
      body.questionId,
      { values: body.values, text: body.text },
      access.userId ?? null,
      admin,
    )
    if (!answered.ok) return fail(404, answered.error)
    return NextResponse.json({ ok: true, question: answered.question })
  }

  if (body.action === 'skip_question') {
    const ok = await skipOwnerQuestion(body.questionId, access.userId ?? null, admin)
    return NextResponse.json({ ok })
  }

  return fail(400, 'Unknown action.')
})

export const DELETE = withApiTelemetry('api/studio/posts/[postId]', async function DELETE(req: NextRequest, context: RouteContext) {
  const { postId } = await context.params
  const brandId = (req.nextUrl.searchParams.get('brandId') || '').trim()
  if (!brandId || !postId) return fail(400, 'Choose a brand and post first.')

  const access = await checkBrandAccess(brandId, 'edit')
  if (!access.ok) return fail(access.status, access.error)

  const admin = getAdmin()
  if (!admin) return fail(503, 'Database is not ready yet. Try again in a moment.')

  const deleted = await deletePostRow(brandId, postId, admin)
  if (!deleted.ok) return fail(500, "I couldn't remove that post right now. Try again.")
  return NextResponse.json({ ok: true })
})
