/**
 * Durable server-owned copy job state, Design B step budgets, and reload reconciliation.
 * Pure TypeScript so it runs identically on server routes, client hydration, and `node --test`.
 */

import type { BrandData, CalendarPost } from '@/stores/brand'
import type { Stage2ProducedAsset } from '@/lib/specialist-agents'
import { applyTaskRevision } from '@/lib/task-lifecycle'
import { sanitizeObjectNoDashes } from '@/lib/text-hygiene'

export const COULD_NOT_FINISH_MESSAGE = 'Could not finish. Try again'

/** Design B per-stage budgets (ms). Every network/AI/render step is bounded. */
export const BUDGETS = {
  saveMs: 15_000,
  enqueueMs: 15_000,
  pollMs: 15_000,
  copyTotalMs: 240_000,
  factsMs: 35_000,
  draftMs: 90_000,
  auditMs: 75_000,
  rewriteMs: 60_000,
  layoutMs: 35_000,
  captionOptionsMs: 30_000,
  pictureStartMs: 90_000,
  picturePollMs: 25_000,
  pictureTotalMs: 240_000,
  browserRenderMs: 20_000,
  storedRenderMs: 65_000,
  verifyMs: 120_000,
  overallPostMs: 720_000,
} as const

export type CopyJobOutcome =
  | { kind: 'ready'; data: Stage2ProducedAsset }
  | { kind: 'questions'; questions: string[]; missingFacts?: string[] }
  | { kind: 'failed'; error?: string }

export interface CopyJobStartMeta {
  jobId: string
  requestId?: string
  inputHash: string
  nowIso?: string
  deadlineAt?: string
  ownerFacts?: CalendarPost['ownerFacts']
  operationalAlerts?: CalendarPost['operationalAlerts']
  offerSelection?: CalendarPost['offerSelection']
}

export interface CopyJobApplyMeta {
  revisionInstruction?: string
  initialOuterCaption?: string
  nowIso?: string
}

/** Stable 64-bit hex hash over canonical copy inputs so duplicate requests deduplicate cleanly. */
export function computeCopyInputHash(
  post: Pick<
    CalendarPost,
    'id' | 'topic' | 'format' | 'platform' | 'platforms' | 'conceptSummary' | 'ownerFacts' | 'operationalAlerts' | 'offerSelection'
  >,
  revisionInstruction?: string,
): string {
  const canonical = JSON.stringify({
    id: post.id,
    topic: (post.topic || '').trim(),
    format: post.format || '',
    platform: (post.platform || '').trim().toLowerCase(),
    platforms: (post.platforms || []).map(p => p.trim().toLowerCase()).sort(),
    conceptSummary: (post.conceptSummary || '').trim(),
    ownerFacts: post.ownerFacts || [],
    operationalAlerts: post.operationalAlerts || [],
    offerSelection: post.offerSelection || null,
    revisionInstruction: (revisionInstruction || '').trim(),
  })
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i)
    h1 ^= ch
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= ch + (i & 0xff)
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

/** True ONLY when a server-owned copy job is actively running and has not passed its deadline. */
export function hasActiveCopyJob(post?: Partial<CalendarPost> | null, now = Date.now()): boolean {
  if (!post?.copyJobId) return false
  if (post.copyJobStatus !== 'running' && post.copyJobStatus !== 'queued') return false
  if (!post.copyJobDeadlineAt) return false
  const deadline = Date.parse(post.copyJobDeadlineAt)
  return Number.isFinite(deadline) && deadline > now
}

/** True when a server copy job was recorded as active but its deadline has elapsed. */
export function isCopyJobExpired(post?: Partial<CalendarPost> | null, now = Date.now()): boolean {
  if (!post?.copyJobId) return false
  if (post.copyJobStatus !== 'running' && post.copyJobStatus !== 'queued') return false
  if (!post.copyJobDeadlineAt) return true
  const deadline = Date.parse(post.copyJobDeadlineAt)
  return !Number.isFinite(deadline) || deadline <= now
}

/**
 * Reconcile persisted production flags on hydration/reload so no card says
 * "Making" or "queued" after a reload unless a real server job is running.
 */
export function reconcileStaleProductionPost(
  post: CalendarPost,
  now = Date.now(),
  activeLocalJobIds?: Set<string>,
): CalendarPost {
  const isLocallyRunning = Boolean(activeLocalJobIds?.has(post.id))

  // Unkept ideas should never carry stale queued/producing flags.
  if (!post.stage1Approved) {
    if (post.productionStatus === 'queued' || post.productionStatus === 'producing' || post.pictureStatus === 'making') {
      return {
        ...post,
        productionStatus: undefined,
        pictureStatus: post.pictureStatus === 'making' ? undefined : post.pictureStatus,
      }
    }
    return post
  }

  let next = post
  const hasHold = Boolean(post.pendingQuestions?.length || post.needsDetails)
  const hasCopy = Boolean(post.stage2Ready || post.outerCaption?.trim())

  if (hasActiveCopyJob(post, now)) {
    // Real server job is running — ensure status reflects that.
    if (post.productionStatus !== 'producing') {
      next = { ...next, productionStatus: 'producing', productionError: null }
    }
  } else if (isCopyJobExpired(post, now)) {
    if (hasCopy && post.stage2Ready) {
      next = {
        ...next,
        productionStatus: 'ready',
        productionError: null,
        copyJobStatus: 'ready',
        copyJobDeadlineAt: undefined,
      }
    } else if (!hasHold) {
      next = {
        ...next,
        productionStatus: 'failed',
        productionError: COULD_NOT_FINISH_MESSAGE,
        copyJobStatus: 'failed',
        copyJobDeadlineAt: undefined,
      }
    }
  } else if (!isLocallyRunning && (post.productionStatus === 'producing' || post.productionStatus === 'queued')) {
    if (hasHold) {
      // Question/detail holds stay waiting for the owner's answer, not "Making".
      if (post.productionStatus === 'producing') {
        next = { ...next, productionStatus: 'queued' }
      }
    } else if (hasCopy) {
      next = { ...next, productionStatus: 'ready', productionError: null }
    } else {
      next = {
        ...next,
        productionStatus: 'failed',
        productionError: COULD_NOT_FINISH_MESSAGE,
      }
    }
  }

  // Picture handles live in-tab; after a reload, a lingering 'making' flag has no running worker.
  if (next.pictureStatus === 'making' && !isLocallyRunning) {
    if (next.generatedImageUrl || next.uploadedPhotoUrl) {
      next = { ...next, pictureStatus: 'ready', pictureError: undefined }
    } else {
      next = {
        ...next,
        pictureStatus: undefined,
        pictureError: next.pictureError || COULD_NOT_FINISH_MESSAGE,
      }
    }
  }

  return next
}

export function reconcileStaleBrandPosts(
  brand: BrandData,
  now = Date.now(),
  activeLocalJobIds?: Set<string>,
): BrandData {
  if (!brand.calendar?.length) return brand
  let changed = false
  const calendar = brand.calendar.map(post => {
    const reconciled = reconcileStaleProductionPost(post, now, activeLocalJobIds)
    if (reconciled !== post) changed = true
    return reconciled
  })
  return changed ? { ...brand, calendar } : brand
}

/**
 * Atomically mark a post's copy job as started on the server brand document.
 * Deduplicates by active requestId or active inputHash so duplicate tabs/retries share one job.
 */
export function markCopyJobStartedInBrand(
  doc: BrandData,
  postId: string,
  meta: CopyJobStartMeta,
  now = Date.now(),
): {
  next: BrandData | null
  jobId: string
  deadlineAt: string
  reused: boolean
  missing?: boolean
} {
  const calendar = doc.calendar || []
  const index = calendar.findIndex(p => p.id === postId)
  if (index === -1) {
    return { next: null, jobId: meta.jobId, deadlineAt: meta.deadlineAt || '', reused: false, missing: true }
  }
  const existing = calendar[index]
  if (
    hasActiveCopyJob(existing, now) &&
    existing.copyJobId &&
    existing.copyJobDeadlineAt &&
    ((meta.requestId && existing.copyJobRequestId === meta.requestId) || existing.copyJobInputHash === meta.inputHash)
  ) {
    return {
      next: null,
      jobId: existing.copyJobId,
      deadlineAt: existing.copyJobDeadlineAt,
      reused: true,
    }
  }

  const nowIso = meta.nowIso || new Date(now).toISOString()
  const deadlineAt = meta.deadlineAt || new Date(now + BUDGETS.copyTotalMs).toISOString()
  const updatedPost: CalendarPost = {
    ...existing,
    stage1Approved: true,
    stage1Reviewed: true,
    productionStatus: 'producing',
    productionError: null,
    copyJobId: meta.jobId,
    copyJobStatus: 'running',
    copyJobStartedAt: nowIso,
    copyJobDeadlineAt: deadlineAt,
    copyJobUpdatedAt: nowIso,
    copyJobRequestId: meta.requestId,
    copyJobInputHash: meta.inputHash,
    ...(meta.ownerFacts !== undefined ? { ownerFacts: meta.ownerFacts } : {}),
    ...(meta.operationalAlerts !== undefined ? { operationalAlerts: meta.operationalAlerts } : {}),
    ...(meta.offerSelection !== undefined ? { offerSelection: meta.offerSelection } : {}),
  }
  const nextCalendar = calendar.slice()
  nextCalendar[index] = updatedPost
  return {
    next: { ...doc, calendar: nextCalendar },
    jobId: meta.jobId,
    deadlineAt,
    reused: false,
  }
}

/**
 * Atomically persist a finished, questioned, or failed copy job result onto the server brand document.
 * Returns null if the post was deleted or superseded by a newer copy job.
 */
export function applyCopyResultToBrand(
  doc: BrandData,
  postId: string,
  jobId: string,
  outcome: CopyJobOutcome,
  meta: CopyJobApplyMeta = {},
): BrandData | null {
  const calendar = doc.calendar || []
  const index = calendar.findIndex(p => p.id === postId)
  if (index === -1) return null

  const existing = calendar[index]
  if (existing.copyJobId && existing.copyJobId !== jobId) {
    // A newer job superseded this one; keep the newer state intact.
    return null
  }

  const nowIso = meta.nowIso || new Date().toISOString()
  let updatedPost: CalendarPost

  if (outcome.kind === 'questions') {
    updatedPost = {
      ...existing,
      stage1Approved: true,
      productionStatus: 'queued',
      productionError: null,
      copyJobId: jobId,
      copyJobStatus: 'questions',
      copyJobDeadlineAt: undefined,
      copyJobUpdatedAt: nowIso,
      pendingQuestions: outcome.questions,
      pendingQuestionFields: outcome.missingFacts,
      needsDetails: true,
    }
  } else if (outcome.kind === 'failed') {
    updatedPost = {
      ...existing,
      productionStatus: 'failed',
      productionError: COULD_NOT_FINISH_MESSAGE,
      copyJobId: jobId,
      copyJobStatus: 'failed',
      copyJobDeadlineAt: undefined,
      copyJobUpdatedAt: nowIso,
    }
  } else {
    const produced = outcome.data
    const userEditedCaptionInFlight =
      !meta.revisionInstruction &&
      Boolean(existing.outerCaption) &&
      meta.initialOuterCaption !== undefined &&
      existing.outerCaption !== meta.initialOuterCaption

    updatedPost = {
      ...existing,
      stage1Approved: true,
      stage2Ready: true,
      productionStatus: 'ready',
      productionError: null,
      copyJobId: jobId,
      copyJobStatus: 'ready',
      copyJobDeadlineAt: undefined,
      copyJobUpdatedAt: nowIso,
      pendingQuestions: [],
      pendingQuestionFields: [],
      needsDetails: produced.needsDetails,
      holdReason: produced.holdReason,
      automaticMissingFacts: produced.automaticMissingFacts,
      ...(produced.offerSelection && !existing.offerSelection ? { offerSelection: produced.offerSelection } : {}),
      deliverableMode: produced.deliverableMode,
      assetBrief: produced.assetBrief,
      visualLayout: produced.visualLayout,
      innerCopyHeadline: produced.innerCopyHeadline,
      innerCopySubcopy: produced.innerCopySubcopy,
      carouselSlides: produced.carouselSlides,
      reelShootSheet: produced.reelShootSheet,
      ...(userEditedCaptionInFlight
        ? {}
        : {
            outerCaption: produced.outerCaption,
            platformCaptions: produced.platformCaptions,
            qcScore: produced.qcReport.score,
            qcPassed: produced.qcReport.passed,
            verificationReport: produced.verificationReport,
          }),
    }
  }

  const nextCalendar = calendar.slice()
  nextCalendar[index] = updatedPost

  let nextTasks = doc.agencyTasks
  if (outcome.kind === 'ready' && Array.isArray(doc.agencyTasks)) {
    const produced = outcome.data
    const taskIdx = doc.agencyTasks.findIndex(t => t.payload?.postId === postId || t.id === postId)
    if (taskIdx !== -1) {
      const matchingTask = doc.agencyTasks[taskIdx]
      const normalizedTask = Array.isArray(matchingTask.versions) ? matchingTask : { ...matchingTask, versions: [] }
      const updatedTask = applyTaskRevision(normalizedTask, {
        newPayload: sanitizeObjectNoDashes({
          ...(matchingTask.payload || {}),
          hook: produced.innerCopyHeadline,
          caption: updatedPost.outerCaption || produced.outerCaption,
          visualDirective: produced.innerCopySubcopy,
        }),
        authorRole: 'copywriter',
        changeSummary: meta.revisionInstruction
          ? `BLANC revised post (${meta.revisionInstruction.slice(0, 60)})`
          : `Produced ${produced.format} draft`,
        qcReport: produced.qcReport,
        nextStatus: 'needs_review',
      })
      nextTasks = doc.agencyTasks.slice()
      nextTasks[taskIdx] = updatedTask
    }
  }

  return {
    ...doc,
    calendar: nextCalendar,
    ...(nextTasks !== doc.agencyTasks ? { agencyTasks: nextTasks } : {}),
  }
}

/** Expire an overdue server copy job atomically so polling and reload recover with Retry. */
export function expireCopyJobInBrand(
  doc: BrandData,
  postId: string,
  jobId?: string,
  now = Date.now(),
): BrandData | null {
  const calendar = doc.calendar || []
  const index = calendar.findIndex(p => p.id === postId)
  if (index === -1) return null
  const existing = calendar[index]
  if (jobId && existing.copyJobId && existing.copyJobId !== jobId) return null
  if (!isCopyJobExpired(existing, now)) return null
  const nextCalendar = calendar.slice()
  nextCalendar[index] = {
    ...existing,
    productionStatus: 'failed',
    productionError: COULD_NOT_FINISH_MESSAGE,
    copyJobStatus: 'failed',
    copyJobDeadlineAt: undefined,
    copyJobUpdatedAt: new Date(now).toISOString(),
  }
  return { ...doc, calendar: nextCalendar }
}
