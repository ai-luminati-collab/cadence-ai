import { manualChatDelivery } from '@/lib/brand-chat/manual-delivery'
import { after } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { produceStage2PostAction } from '@/actions/agencySuite'
import { finishSavedPostPictures } from '@/lib/server/store-post-pictures'
import { usesPostPicture } from '@/lib/post-design'
import { getAdmin } from '@/lib/server/admin'
import { readBrandDocument } from '@/lib/server/brand-document'
import { getConnection } from '@/lib/server/connections'
import { claimPublish, finishPublish } from '@/lib/server/ledger'
import { executePublishRequest } from '@/lib/publish-service'
import { mergeCalendarPublishResult } from '@/lib/publish-contract'
import { chatJobDecision } from '@/lib/brand-chat/job-state'
import { copyFailureMessage, logChatFailure, terminalChatFailure } from '@/lib/brand-chat/chat-failure'
import { getPublishText } from '@/lib/post-copy'
import { BUDGETS } from '@/lib/copy-jobs'
import type { BrandData, CalendarPost } from '@/stores/brand'
import { normalizeProducedPostForFormat } from './formats'
import {
  claimPostJob,
  completePostJob,
  computeJobInputHash,
  enqueuePostJob,
  failPostJob,
  JOB_DEADLINE_MS,
} from './jobs'
import { createOwnerQuestion } from './questions'
import { getPostRow, updatePostRowVersioned } from './store'
import { calendarPostFromRow, type PostJobRow, type PostRow } from './types'

async function runWithTimeout<T>(task: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Job timed out past its deadline.')), timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export interface JobRunnerDeps {
  db?: SupabaseClient | null
  produceCopy?: typeof produceStage2PostAction
  finishPictures?: typeof finishSavedPostPictures
}

/**
 * Execute one durable `post_jobs` row.
 * Claims it atomically, runs the step within its budget, writes results to the single `posts` row
 * (and `owner_questions` if questions are needed), and marks the job `done` or retries/fails cleanly.
 */
export async function runPostJob(
  jobId: string,
  deps: JobRunnerDeps = {},
): Promise<{ ok: boolean; status: 'done' | 'queued' | 'failed' | 'skipped'; error?: string }> {
  const db = deps.db ?? getAdmin()
  if (!db) return { ok: false, status: 'skipped', error: 'Database is not available.' }

  const claimed = await claimPostJob(jobId, db)
  if (!claimed) return { ok: true, status: 'skipped' }

  try {
    if (claimed.kind === 'copy' && claimed.brand_id.startsWith('brand_chat_')) {
      const lookup = await getPostRow(claimed.brand_id, claimed.post_id, db)
      const post = lookup.row && calendarPostFromRow(lookup.row)
      if (!post) throw Error('Post not found.')
      if (chatJobDecision(claimed.brand_id, post) === 'skip') {
        await completePostJob(claimed.id, { skipped: true, reason: 'legacy_plan_for_chat_brand' }, db)
        return { ok: true, status: 'skipped' }
      }
      const brand = await readBrandDocument(claimed.brand_id, db)
      if (!brand) throw new Error('Brand details are unavailable.')
      const { writeChatMonthPost } = await import('@/lib/brand-chat/month-runtime')
      const written = await writeChatMonthPost(db, brand.data, post)
      const updated = await updatePostRowVersioned(claimed.brand_id, post.id, row => {
        if (row.version !== lookup.row?.version) return null
        return { content: written }
      }, db)
      if (!updated.ok || updated.version !== (lookup.row?.version ?? 0) + 1) throw new Error('The post changed while its caption was being written.')
      if (written.chatMonth?.held) {
        const question = await createOwnerQuestion({
          brandId: claimed.brand_id, postId: post.id, source: 'post',
          prompt: written.chatMonth.held.question, why: 'This post needs one fact before I can use it.',
        }, db)
        if (!question.ok) throw new Error('Could not save the post’s missing-fact question.')
      }
      if (!written.chatMonth?.held && usesPostPicture(written)) {
        const picture = await enqueuePostJob({
          postId: post.id, brandId: claimed.brand_id, kind: 'picture', lane: claimed.lane,
          inputHash: computeJobInputHash(post.id, 'picture', { copyVersion: updated.version }),
        }, db)
        if (!picture.ok) throw new Error(picture.error)
        if (claimed.lane === 'now' && picture.job.status === 'queued') dispatchPostJob(picture.job.id, { db })
      }
      await completePostJob(claimed.id, { outcome: written.chatMonth?.held ? 'questions' : 'ready' }, db)
      return { ok: true, status: 'done' }
    }
    if (claimed.kind === 'copy') {
      await executeCopyJob(claimed, db, deps.produceCopy ?? produceStage2PostAction)
      return { ok: true, status: 'done' }
    }
    if (claimed.kind === 'picture' || claimed.kind === 'slides') {
      await executePictureJob(claimed, db, deps.finishPictures ?? finishSavedPostPictures)
      return { ok: true, status: 'done' }
    }
    if (claimed.kind === 'reel') {
      await executeReelJob(claimed, db)
      return { ok: true, status: 'done' }
    }
    if (claimed.kind === 'publish') {
      await executePublishJob(claimed, db)
      return { ok: true, status: 'done' }
    }
    await completePostJob(claimed.id, { skipped: true }, db)
    return { ok: true, status: 'done' }
  } catch (error) {
    const inChat = claimed.brand_id.startsWith('brand_chat_')
    if (inChat) logChatFailure('post_' + claimed.kind, error, { id: claimed.id, brandId: claimed.brand_id, attempt: claimed.attempt })
    const failed = await failPostJob(claimed.id, error, db, { terminal: inChat && terminalChatFailure(error) })
    if (inChat && failed?.status === 'failed') {
      if (claimed.kind === 'copy') await updatePostRowVersioned(claimed.brand_id, claimed.post_id, row =>
        !row.content.chatMonth || row.content.stage2Ready || row.approved_at ? null
          : { content: { ...row.content, productionStatus: 'failed', productionError: copyFailureMessage(error) } }, db)
      if (claimed.kind === 'picture' || claimed.kind === 'slides') {
        await updatePostRowVersioned(claimed.brand_id, claimed.post_id, row =>
          row.content.finishedPictures || row.approved_at ? null : { content: { ...row.content, pictureStatus: undefined,
            pictureError: 'I couldn’t finish this design. You can ask me to try again.' } }, db)
      }
    }
    return {
      ok: false,
      status: failed?.status ?? 'failed',
      error: failed?.plainError,
    }
  }
}

async function executeCopyJob(
  job: PostJobRow,
  db: SupabaseClient,
  produceCopy: typeof produceStage2PostAction,
): Promise<void> {
  const [postLookup, brandSnap] = await Promise.all([
    getPostRow(job.brand_id, job.post_id, db),
    readBrandDocument(job.brand_id, db),
  ])
  if (!postLookup.row) throw new Error('Post not found.')
  const brand: BrandData = brandSnap?.data || ({ id: job.brand_id, brandInfo: { name: 'Your brand' } } as BrandData)
  const post: CalendarPost = calendarPostFromRow(postLookup.row)
  const payload = (job.result?.input || {}) as {
    revisionInstruction?: string
    interactive?: boolean
  }

  const brandInfo = brand.brandInfo || {
    name: 'Your brand',
    industry: 'General',
    primaryAudiences: [],
    primaryGoals: [],
    tone: [],
    communicationStyle: 'Clear and direct',
    platforms: ['Instagram'],
    referenceUrls: [],
  }

  const produced = await runWithTimeout(
    produceCopy({
      brandId: job.brand_id,
      brandInfo,
      strategy: brand.strategy,
      visualKit: brand.visualKit,
      claimBank: brand.claimBank,
      post,
      revisionInstruction: payload.revisionInstruction,
      interactive: Boolean(payload.interactive),
    }),
    Math.min(BUDGETS.copyTotalMs, JOB_DEADLINE_MS.copy),
  )

  if ('questions' in produced && produced.questions?.length) {
    const fields = produced.missingFacts || []
    for (let i = 0; i < produced.questions.length; i++) {
      const prompt = produced.questions[i]
      if (!prompt?.trim()) continue
      await createOwnerQuestion(
        {
          brandId: job.brand_id,
          postId: job.post_id,
          kind: 'question',
          source: 'post',
          prompt,
          answers: [],
          multi: false,
          allowText: true,
          allowVoice: true,
          savesTo: fields[i] ? { postField: fields[i] } : undefined,
        },
        db,
      )
    }
    await completePostJob(job.id, { outcome: 'questions', count: produced.questions.length }, db)
    return
  }

  if (!produced.success || !produced.data) {
    throw new Error(produced.error || "I couldn't finish writing this post.")
  }

  const asset = produced.data
  const nextContent = normalizeProducedPostForFormat({
    ...post,
    stage1Approved: true,
    stage1Reviewed: true,
    stage2Ready: true,
    productionStatus: 'ready',
    productionError: null,
    pendingQuestions: [],
    pendingQuestionFields: [],
    automaticMissingFacts: [],
    needsDetails: false,
    holdReason: undefined,
    deliverableMode: asset.deliverableMode,
    assetBrief: asset.assetBrief,
    visualLayout: asset.visualLayout,
    innerCopyHeadline: asset.innerCopyHeadline,
    innerCopySubcopy: asset.innerCopySubcopy,
    carouselSlides: asset.carouselSlides,
    reelShootSheet: asset.reelShootSheet,
    outerCaption: asset.outerCaption,
    platformCaptions: asset.platformCaptions,
    qcScore: asset.qcReport?.score ?? 0,
    qcPassed: Boolean(asset.qcReport?.passed),
    verificationReport: asset.verificationReport,
  })

  await updatePostRowVersioned(
    job.brand_id,
    job.post_id,
    () => ({ content: nextContent }),
    db,
  )

  // Queue the picture before closing this job, so the post never looks finished while its picture is still coming.
  await queueSamplePicture(job, postLookup.row, nextContent, db)
  await completePostJob(job.id, { outcome: 'ready', format: nextContent.format }, db)
}

/**
 * Onboarding samples are the owner's first look at BLANC, so each gets a finished picture, not only words.
 * Picture jobs use the normal retry budget and can be resumed by the job recovery pass.
 */
async function queueSamplePicture(job: PostJobRow, row: PostRow, content: CalendarPost, db: SupabaseClient) {
  if (row.source !== 'onboarding' || content.finishedPictures?.author === 'claude' || !usesPostPicture(content)) return
  try {
    const picture = await enqueuePostJob(
      {
        brandId: job.brand_id,
        postId: job.post_id,
        kind: 'picture',
        lane: 'now',
        inputHash: computeJobInputHash(job.post_id, 'picture', { sample: true }),
        payload: { aspect: row.format === 'reel' ? '9:16' : '4:5' },
      },
      db,
    )
    if (picture.ok && !picture.reused) dispatchPostJob(picture.job.id, { db })
  } catch (error) {
    console.warn('[posts] sample picture not queued', error instanceof Error ? error.message : error)
  }
}

async function executePictureJob(
  job: PostJobRow,
  db: SupabaseClient,
  finishPictures: typeof finishSavedPostPictures,
): Promise<void> {
  const [postLookup, brandSnap] = await Promise.all([
    getPostRow(job.brand_id, job.post_id, db),
    readBrandDocument(job.brand_id, db),
  ])
  if (!postLookup.row) throw new Error('Post not found.')
  if (!brandSnap?.data) throw new Error('Brand details not found.')
  const post = calendarPostFromRow(postLookup.row)
  if (chatJobDecision(job.brand_id, post) === 'skip') {
    await completePostJob(job.id, { skipped: true, reason: 'legacy_plan_for_chat_brand' }, db)
    return
  }
  const input = job.result?.input as { userFeedback?: string } | undefined
  const result = await runWithTimeout(
    finishPictures(db, { ...brandSnap.data, id: job.brand_id }, post, input?.userFeedback),
    JOB_DEADLINE_MS[job.kind],
  )
  await completePostJob(job.id, { imageUrl: result.urls[0], pictures: result.urls }, db)
}

async function executeReelJob(job: PostJobRow, db: SupabaseClient): Promise<void> {
  const postLookup = await getPostRow(job.brand_id, job.post_id, db)
  if (!postLookup.row) throw new Error('Post not found.')
  const post = calendarPostFromRow(postLookup.row)

  // Check if a rendered reel already landed in `reel_jobs` (own-clips or photo template).
  const { data: reelRow } = await db
    .from('reel_jobs')
    .select('id, status, artifact, note')
    .eq('brand_id', job.brand_id)
    .eq('post_id', job.post_id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (reelRow?.status === 'ready' && reelRow.artifact) {
    await updatePostRowVersioned(
      job.brand_id,
      job.post_id,
      (row) => ({
        content: normalizeProducedPostForFormat({
          ...row.content,
          reel: reelRow.artifact as CalendarPost['reel'],
          stage2Ready: true,
        }),
      }),
      db,
    )
    await completePostJob(job.id, { reelJobId: reelRow.id, status: 'ready' }, db)
    return
  }

  if (reelRow?.status === 'failed') {
    throw new Error(reelRow.note || "I couldn't finish rendering this reel.")
  }

  // Ensure the reel post always has a complete photo/template shoot sheet ready.
  const ensured = normalizeProducedPostForFormat({ ...post, stage2Ready: true })
  await updatePostRowVersioned(job.brand_id, job.post_id, () => ({ content: ensured }), db)
  await completePostJob(job.id, { mode: post.reel ? 'rendered' : 'template_ready' }, db)
}

async function executePublishJob(job: PostJobRow, db: SupabaseClient): Promise<void> {
  const postLookup = await getPostRow(job.brand_id, job.post_id, db)
  if (!postLookup.row) throw new Error('Post not found.')
  const post = calendarPostFromRow(postLookup.row)
  if (manualChatDelivery(job.brand_id, Boolean(post.chatMonth))) {
    await completePostJob(job.id, { skipped: true, reason: 'share_only' }, db)
    return
  }
  const payload = (job.result?.input || {}) as {
    platform?: string
    imageUrls?: string[]
    userId?: string | null
  }
  const platform = payload.platform || postLookup.row.platform
  const caption = getPublishText(post, platform)
  const { body } = await executePublishRequest(
    {
      brandId: job.brand_id,
      postId: job.post_id,
      platform,
      caption,
      imageUrls: payload.imageUrls || [],
    },
    {
      authenticate: async () => ({ userId: payload.userId ?? null }),
      readBrandCookie: (provider, brandId) => getConnection(brandId, provider),
      claim: claimPublish,
      finish: finishPublish,
    },
  )

  if ('error' in body) {
    throw new Error(body.error)
  }
  if (body.status === 'published') {
    const nowIso = new Date().toISOString()
    await updatePostRowVersioned(
      job.brand_id,
      job.post_id,
      (row) => ({
        published_at: nowIso,
        published_url: body.url || row.published_url,
        content: {
          ...row.content,
          ...mergeCalendarPublishResult(row.content, platform, {
            status: 'published',
            at: nowIso,
            externalId: body.externalId,
            url: body.url,
          }),
        },
      }),
      db,
    )
    await completePostJob(job.id, { url: body.url, externalId: body.externalId }, db)
    return
  }

  throw new Error(body.message || "I couldn't post this right now. Try again in a minute.")
}

/**
 * Schedule a job to run right after the current HTTP response via Next.js `after()`.
 * Falls back cleanly outside a request context (e.g. unit tests / scripts).
 */
export function dispatchPostJob(jobId: string, deps?: JobRunnerDeps): void {
  const task = async () => {
    await runPostJob(jobId, deps).catch(() => {})
  }
  try {
    after(task)
  } catch {
    void task()
  }
}
