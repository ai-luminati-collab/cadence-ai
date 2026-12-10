import { after } from 'next/server'
import { generateFalVisualAction, pollFalVisualAction, produceStage2PostAction, startFalVisualAction } from '@/actions/agencySuite'
import { requireUser } from '@/lib/auth/session'
import { runAsSystem } from '@/lib/auth/system-context'
import { BUDGETS, computeCopyInputHash } from '@/lib/copy-jobs'
import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import {
  calendarPostFromRow,
  computeJobInputHash,
  dispatchPostJob,
  enqueuePostJob,
  getPostRow,
  insertPostRow,
  listOpenOwnerQuestions,
  listPostJobsForPost,
  postState,
  rowFieldsFromCalendarPost,
  runPostJob,
  toPlainJobError,
} from '@/lib/posts'
import { getAdmin } from '@/lib/server/admin'
import { checkBrandAccess } from '@/lib/server/brand-access'

export const maxDuration = 300

type ProduceInput = Parameters<typeof produceStage2PostAction>[0]

type RequestBody =
  | { step: 'copy'; input: ProduceInput }
  | { step: 'copy_start'; input: ProduceInput & { requestId?: string } }
  | { step: 'picture'; input: Parameters<typeof generateFalVisualAction>[0] }
  | { step: 'picture_start'; input: Parameters<typeof startFalVisualAction>[0] }
  | { step: 'picture_poll'; input: { brandId: string; jobToken: string } }

const PLAIN_ERROR = "I couldn't finish this step. Try again."

export const POST = withApiTelemetry('api/studio/production', async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as RequestBody | null
  if (
    !body ||
    typeof body.input?.brandId !== 'string' ||
    !body.input.brandId ||
    !['copy', 'copy_start', 'picture', 'picture_start', 'picture_poll'].includes(body.step)
  ) {
    return Response.json({ success: false, error: 'Choose a brand and post first.' }, { status: 400 })
  }
  const access = await checkBrandAccess(body.input.brandId, 'edit')
  if (!access.ok) return Response.json({ success: false, error: access.error }, { status: access.status })

  try {
    if (body.step === 'picture_start') {
      return Response.json(await startFalVisualAction(body.input))
    }
    if (body.step === 'picture_poll') {
      if (typeof body.input.jobToken !== 'string' || !body.input.jobToken) {
        return Response.json({ success: false, error: 'That picture session timed out. Try again.' }, { status: 400 })
      }
      return Response.json(await pollFalVisualAction(body.input))
    }

    if (body.step === 'copy_start') {
      const input = body.input
      const postId = input.post?.id
      if (!postId) {
        return Response.json({ success: false, error: 'Choose a post first.' }, { status: 400 })
      }

      const auth = await requireUser().catch(() => null)
      const admin = getAdmin()
      const inputHash = computeJobInputHash(postId, 'copy', {
        legacyHash: computeCopyInputHash(input.post, input.revisionInstruction),
        revisionInstruction: input.revisionInstruction || '',
      })

      if (admin) {
        // Ensure a row exists in `posts` for this postId so `post_jobs` FK succeeds.
        const existing = await getPostRow(input.brandId, postId, admin)
        if (!existing.fromTable && existing.tableAvailable) {
          const fields = rowFieldsFromCalendarPost(input.brandId, {
            ...input.post,
            stage1Approved: true,
            stage1Reviewed: true,
          })
          await insertPostRow(fields, admin)
        }

        const enqueued = await enqueuePostJob(
          {
            brandId: input.brandId,
            postId,
            kind: 'copy',
            lane: 'now',
            inputHash,
            payload: {
              revisionInstruction: input.revisionInstruction,
              interactive: Boolean(input.interactive),
              requestId: input.requestId,
            },
          },
          admin,
        )

        if (enqueued.ok) {
          if (!enqueued.reused) {
            const runTask = async () => {
              const exec = () => runPostJob(enqueued.job.id, { db: admin })
              if (auth) {
                await runAsSystem(auth.supabase, auth.user.id, exec)
              } else {
                await exec()
              }
            }
            try {
              after(runTask)
            } catch {
              dispatchPostJob(enqueued.job.id, { db: admin })
            }
          }

          return Response.json(
            {
              success: true,
              status: 'running',
              jobId: enqueued.job.id,
              deadlineAt: enqueued.job.deadline_at || new Date(Date.now() + BUDGETS.copyTotalMs).toISOString(),
              reused: enqueued.reused,
            },
            { status: 202 },
          )
        }
      }

      // Direct fallback when running without Supabase tables (e.g. local offline mode).
      const direct = await produceStage2PostAction({ ...input, interactive: Boolean(input.interactive) })
      if ('questions' in direct && direct.questions?.length) {
        return Response.json({
          success: true,
          status: 'questions',
          questions: direct.questions,
          missingFacts: direct.missingFacts,
        })
      }
      if (direct.success && direct.data) {
        return Response.json({
          success: true,
          status: 'done',
          data: direct.data,
        })
      }
      return Response.json({
        success: false,
        status: 'failed',
        error: toPlainJobError('copy', direct.error),
      }, { status: 500 })
    }

    const result = body.step === 'copy'
      ? await produceStage2PostAction({ ...body.input, interactive: false })
      : await generateFalVisualAction(body.input)
    return Response.json(result)
  } catch (err) {
    return Response.json({ success: false, error: toPlainJobError('copy', err) || PLAIN_ERROR }, { status: 500 })
  }
})

/** Single-post status snapshot from `posts`, `post_jobs`, and `owner_questions` (never reads `brand_documents`). */
export const GET = withApiTelemetry('api/studio/production', async function GET(request: Request) {
  const url = new URL(request.url)
  const brandId = (url.searchParams.get('brandId') || '').trim()
  const postId = (url.searchParams.get('postId') || '').trim()
  if (!brandId || !postId) {
    return Response.json({ success: false, error: 'Choose a brand and post first.' }, { status: 400 })
  }
  const access = await checkBrandAccess(brandId, 'read')
  if (!access.ok) return Response.json({ success: false, error: access.error }, { status: access.status })

  const admin = getAdmin()
  if (!admin) return Response.json({ success: false, error: 'Database is not ready yet.' }, { status: 503 })

  const [lookup, jobs, openQuestions] = await Promise.all([
    getPostRow(brandId, postId, admin),
    listPostJobsForPost(postId, admin),
    listOpenOwnerQuestions(brandId, admin, postId),
  ])
  if (!lookup.row) return Response.json({ success: false, error: 'Post not found.' }, { status: 404 })

  const computed = postState({ post: lookup.row, jobs, openQuestions, scheduled: null })
  return Response.json({
    success: true,
    state: computed.state,
    etaSeconds: computed.etaSeconds,
    questionId: computed.questionId,
    plainError: computed.plainError,
    post: calendarPostFromRow(lookup.row),
    jobs,
    openQuestions,
  })
})
