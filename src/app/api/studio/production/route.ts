import { after } from 'next/server'
import { generateFalVisualAction, pollFalVisualAction, produceStage2PostAction, startFalVisualAction } from '@/actions/agencySuite'
import { requireUser } from '@/lib/auth/session'
import { runAsSystem } from '@/lib/auth/system-context'
import {
  applyCopyResultToBrand,
  BUDGETS,
  computeCopyInputHash,
  COULD_NOT_FINISH_MESSAGE,
  expireCopyJobInBrand,
  hasActiveCopyJob,
  isCopyJobExpired,
  markCopyJobStartedInBrand,
} from '@/lib/copy-jobs'
import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { getAdmin } from '@/lib/server/admin'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { readBrandDocument, updateBrandDocumentVersioned } from '@/lib/server/brand-document'
import type { CalendarPost } from '@/stores/brand'

export const maxDuration = 300

type DevJobRecord = {
  status: 'running' | 'done' | 'questions' | 'failed'
  jobId: string
  deadlineAt?: string
  post?: CalendarPost
  questions?: string[]
  missingFacts?: string[]
  error?: string
}

function devJobStore(): Map<string, DevJobRecord> {
  const g = globalThis as unknown as { __blancDevCopyJobs?: Map<string, DevJobRecord> }
  if (!g.__blancDevCopyJobs) g.__blancDevCopyJobs = new Map()
  return g.__blancDevCopyJobs
}

type ProduceInput = Parameters<typeof produceStage2PostAction>[0]

type RequestBody =
  | { step: 'copy'; input: ProduceInput }
  | { step: 'copy_start'; input: ProduceInput & { requestId?: string } }
  | { step: 'copy_poll'; input: { brandId: string; postId: string; jobId?: string } }
  | { step: 'picture'; input: Parameters<typeof generateFalVisualAction>[0] }
  | { step: 'picture_start'; input: Parameters<typeof startFalVisualAction>[0] }
  | { step: 'picture_poll'; input: { brandId: string; jobToken: string } }

function scheduleBackground(task: () => Promise<void>) {
  try {
    after(task)
  } catch {
    // Outside a Next.js request context (for example direct unit tests).
    void task()
  }
}

async function runWithBudget<T>(task: Promise<T>, timeoutMs: number): Promise<{ timedOut: true } | { timedOut: false; value: T }> {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    const result = await Promise.race([
      task.then(value => ({ timedOut: false as const, value })),
      new Promise<{ timedOut: true }>(resolve => {
        timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs)
      }),
    ])
    return result
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export const POST = withApiTelemetry('api/studio/production', async function POST(request: Request) {
  const body = await request.json().catch(() => null) as RequestBody | null
  if (
    !body ||
    typeof body.input?.brandId !== 'string' ||
    !body.input.brandId ||
    !['copy', 'copy_start', 'copy_poll', 'picture', 'picture_start', 'picture_poll'].includes(body.step)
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
        return Response.json({ success: false, error: 'The picture session expired. Please retry.' }, { status: 400 })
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
      const dbClient = getAdmin() || auth?.supabase || null
      const inputHash = computeCopyInputHash(input.post, input.revisionInstruction)
      const candidateJobId = `copy_${crypto.randomUUID()}`
      const requestId = typeof input.requestId === 'string' && input.requestId.trim() ? input.requestId.trim() : undefined

      let startInfo: { jobId: string; deadlineAt: string; reused: boolean; missing?: boolean } = {
        jobId: candidateJobId,
        deadlineAt: new Date(Date.now() + BUDGETS.copyTotalMs).toISOString(),
        reused: false,
      }

      if (dbClient) {
        const saved = await updateBrandDocumentVersioned(
          input.brandId,
          (doc) => {
            const started = markCopyJobStartedInBrand(doc, postId, {
              jobId: candidateJobId,
              requestId,
              inputHash,
              ownerFacts: input.post.ownerFacts,
              operationalAlerts: input.post.operationalAlerts,
              offerSelection: input.post.offerSelection,
            })
            startInfo = {
              jobId: started.jobId,
              deadlineAt: started.deadlineAt,
              reused: started.reused,
              missing: started.missing,
            }
            return started.next
          },
          dbClient,
        )
        if (startInfo.missing) {
          return Response.json({ success: false, error: 'Post not found.' }, { status: 404 })
        }
        if (!saved.ok) {
          return Response.json({ success: false, error: COULD_NOT_FINISH_MESSAGE }, { status: 500 })
        }
        if (startInfo.reused) {
          return Response.json(
            { success: true, status: 'running', jobId: startInfo.jobId, deadlineAt: startInfo.deadlineAt, reused: true },
            { status: 202 },
          )
        }
      }

      const jobId = startInfo.jobId
      const deadlineAt = startInfo.deadlineAt
      const initialOuterCaption = input.post.outerCaption
      const devKey = `${input.brandId}:${postId}`

      if (!dbClient && process.env.NODE_ENV === 'development') {
        devJobStore().set(devKey, {
          status: 'running',
          jobId,
          deadlineAt,
          post: {
            ...input.post,
            stage1Approved: true,
            productionStatus: 'producing',
            copyJobId: jobId,
            copyJobStatus: 'running',
            copyJobDeadlineAt: deadlineAt,
          },
        })
      }

      scheduleBackground(async () => {
        const execute = async () => {
          const run = await runWithBudget(
            produceStage2PostAction({
              ...input,
              interactive: Boolean(input.interactive),
            }),
            BUDGETS.copyTotalMs,
          )
          if (run.timedOut) {
            if (dbClient) {
              await updateBrandDocumentVersioned(
                input.brandId,
                (doc) => applyCopyResultToBrand(doc, postId, jobId, { kind: 'failed', error: COULD_NOT_FINISH_MESSAGE }),
                dbClient,
              )
            } else if (process.env.NODE_ENV === 'development') {
              devJobStore().set(devKey, { status: 'failed', jobId, error: COULD_NOT_FINISH_MESSAGE })
            }
            return
          }
          const result = run.value
          const outcome =
            'questions' in result && result.questions?.length
              ? { kind: 'questions' as const, questions: result.questions, missingFacts: result.missingFacts }
              : result.success && result.data
                ? { kind: 'ready' as const, data: result.data }
                : { kind: 'failed' as const, error: result.error || COULD_NOT_FINISH_MESSAGE }

          if (dbClient) {
            await updateBrandDocumentVersioned(
              input.brandId,
              (doc) =>
                applyCopyResultToBrand(doc, postId, jobId, outcome, {
                  revisionInstruction: input.revisionInstruction,
                  initialOuterCaption,
                }),
              dbClient,
            )
          } else if (process.env.NODE_ENV === 'development') {
            const applied = applyCopyResultToBrand(
              { id: input.brandId, calendar: [input.post] } as import('@/stores/brand').BrandData,
              postId,
              jobId,
              outcome,
              { revisionInstruction: input.revisionInstruction, initialOuterCaption },
            )
            const nextPost = applied?.calendar?.[0]
            devJobStore().set(devKey, {
              status: outcome.kind === 'ready' ? 'done' : outcome.kind === 'questions' ? 'questions' : 'failed',
              jobId,
              post: nextPost,
              questions: outcome.kind === 'questions' ? outcome.questions : undefined,
              missingFacts: outcome.kind === 'questions' ? outcome.missingFacts : undefined,
              error: outcome.kind === 'failed' ? COULD_NOT_FINISH_MESSAGE : undefined,
            })
          }
        }

        try {
          if (auth) {
            await runAsSystem(auth.supabase, auth.user.id, execute)
          } else {
            await execute()
          }
        } catch {
          if (dbClient) {
            await updateBrandDocumentVersioned(
              input.brandId,
              (doc) => applyCopyResultToBrand(doc, postId, jobId, { kind: 'failed', error: COULD_NOT_FINISH_MESSAGE }),
              dbClient,
            ).catch(() => {})
          } else if (process.env.NODE_ENV === 'development') {
            devJobStore().set(devKey, { status: 'failed', jobId, error: COULD_NOT_FINISH_MESSAGE })
          }
        }
      })

      return Response.json(
        { success: true, status: 'running', jobId, deadlineAt },
        { status: 202 },
      )
    }

    if (body.step === 'copy_poll') {
      const { brandId, postId, jobId } = body.input
      if (!postId) {
        return Response.json({ success: false, error: 'Choose a post first.' }, { status: 400 })
      }
      const auth = await requireUser().catch(() => null)
      const dbClient = getAdmin() || auth?.supabase || null
      if (!dbClient && process.env.NODE_ENV === 'development') {
        const rec = devJobStore().get(`${brandId}:${postId}`)
        if (!rec) {
          return Response.json({ success: true, status: 'idle', jobId })
        }
        if (rec.status === 'failed') {
          return Response.json({ success: false, status: 'failed', jobId: rec.jobId, error: rec.error || COULD_NOT_FINISH_MESSAGE, post: rec.post })
        }
        return Response.json({
          success: true,
          status: rec.status,
          jobId: rec.jobId,
          deadlineAt: rec.deadlineAt,
          post: rec.post,
          questions: rec.questions,
          missingFacts: rec.missingFacts,
        })
      }
      const snap = await readBrandDocument(brandId, dbClient)
      if (!snap) {
        return Response.json({ success: false, status: 'missing', error: 'Brand not found.' }, { status: 404 })
      }
      const post = (snap.data.calendar || []).find(p => p.id === postId)
      if (!post) {
        return Response.json({ success: false, status: 'missing', error: 'Post not found.' }, { status: 404 })
      }

      if (isCopyJobExpired(post)) {
        const expired = await updateBrandDocumentVersioned(
          brandId,
          (doc) => expireCopyJobInBrand(doc, postId, jobId),
          dbClient,
        )
        const updatedPost = (expired.data?.calendar || []).find(p => p.id === postId) || {
          ...post,
          productionStatus: 'failed' as const,
          productionError: COULD_NOT_FINISH_MESSAGE,
          copyJobStatus: 'failed' as const,
          copyJobDeadlineAt: undefined,
        }
        return Response.json({
          success: false,
          status: 'failed',
          jobId: updatedPost.copyJobId,
          version: expired.version ?? snap.version,
          error: COULD_NOT_FINISH_MESSAGE,
          post: updatedPost,
        })
      }

      if (hasActiveCopyJob(post)) {
        return Response.json({
          success: true,
          status: 'running',
          jobId: post.copyJobId,
          deadlineAt: post.copyJobDeadlineAt,
          version: snap.version,
        })
      }

      if (post.copyJobStatus === 'questions' || post.pendingQuestions?.length) {
        return Response.json({
          success: true,
          status: 'questions',
          jobId: post.copyJobId,
          version: snap.version,
          questions: post.pendingQuestions || [],
          missingFacts: post.pendingQuestionFields,
          post,
        })
      }

      if (post.copyJobStatus === 'failed' || post.productionStatus === 'failed') {
        return Response.json({
          success: false,
          status: 'failed',
          jobId: post.copyJobId,
          version: snap.version,
          error: post.productionError || COULD_NOT_FINISH_MESSAGE,
          post,
        })
      }

      if (post.copyJobStatus === 'ready' || (post.stage2Ready && post.productionStatus === 'ready')) {
        return Response.json({
          success: true,
          status: 'done',
          jobId: post.copyJobId,
          version: snap.version,
          post,
        })
      }

      return Response.json({
        success: true,
        status: 'idle',
        jobId: post.copyJobId,
        version: snap.version,
        post,
      })
    }

    const result = body.step === 'copy'
      ? await produceStage2PostAction({ ...body.input, interactive: false })
      : await generateFalVisualAction(body.input)
    return Response.json(result)
  } catch {
    return Response.json({ success: false, error: COULD_NOT_FINISH_MESSAGE }, { status: 500 })
  }
})
