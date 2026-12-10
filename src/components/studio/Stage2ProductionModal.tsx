'use client'

import { syncBrandsFromServer, useBrandStore } from '@/stores/brand'
import { readOffers, type Offer } from '@/lib/offers/catalog'
import { applyUploadedPhotoToOffer } from '@/lib/offers/remember'
import { explainIssue } from '@/lib/owner-facts'
import { getOpenPostQuestions, isLegacyOfferCardIssue, resolvePostQuestion } from '@/lib/post-questions'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  X,
  CheckCircle2,
  Loader2,
  Sparkles,
  RefreshCw,
  Send,
  ExternalLink,
  Plus,
  Film,
  Upload,
  Download,
  Copy,
} from 'lucide-react'
import type { OwnerQuestion } from '@/lib/v1/contract'
import {
  formatEtaPlain,
  formatMetricsOneLine,
  postState,
  screenStateLabel,
} from '@/lib/posts/state'
import { normalizeProducedPostForFormat } from '@/lib/posts/formats'
import {
  normalizeFormat,
  normalizePlatform,
  type PostJobKind,
  type PostJobRow,
  type PostRow,
  type ScheduledPostSummary,
} from '@/lib/posts/types'
import { composePostPictures } from '@/lib/post-compositor'
import { channelArtworkUrls, needsSavedArtwork, pictureInputs, postDesign } from '@/lib/post-design'
import { withPhotoCover } from '@/lib/post-layouts'
import type { FinishedPictures } from '@/lib/post-artwork'
import { BUDGETS, COULD_NOT_FINISH_MESSAGE } from '@/lib/copy-jobs'
import { withClientTimeout } from '@/lib/client-timeout'
import { makePostPicture, postPictureAspect, usesPostPicture } from '@/lib/post-pictures'
import { flushBrandSync } from '@/lib/sync/brandSync'
import { compressAndUploadBrandImage } from '@/lib/media-upload'
import {
  displayPlatformName,
  formatPostDateShort,
  getEffectivePublishEntry,
  isFuturePostDate,
  unknownConfirmationMessage,
} from '@/lib/publish-contract'
import {
  getVerificationStatus,
  hasActionableVerificationIssues,
  markVerificationStale,
} from '@/lib/verification-status'
import { computePostTextFingerprint } from '@/lib/verification-status'
import { cleanCaptionOption, getVisibleCaption } from '@/lib/post-copy'
import { downloadPostPictures, type PublishVisual } from '@/lib/publish-media'
import type { ScheduledPost } from '@/lib/schedule-contract'
import { ReelEditor } from '@/components/studio/ReelEditor'
import { ChannelPostOptions } from './PublishingChannels'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { isChannel } from '@/lib/channels/catalog'
import { PublishSchedule } from '@/components/studio/PublishSchedule'
import { generateCaptionOptionsAction } from '@/actions/agencySuite'
import { CodeArtboardPreview } from '@/components/studio/CodeArtboardPreview'
import type { CalendarPost, BrandVisualKit, VerifiedClaimItem } from '@/stores/brand'

export interface PublishNoticeBanner {
  tone: 'published' | 'warn' | 'failed'
  message: string
}

interface Stage2ProductionModalProps {
  brandId?: string
  brandName: string
  industry?: string
  website?: string
  visualDirective?: string
  post: CalendarPost
  visualKit?: BrandVisualKit
  claimBank?: VerifiedClaimItem[]
  approved: boolean
  isProducing: boolean
  hasProductionJob: () => boolean
  isVerifying?: boolean
  isPublishing?: boolean
  publishNotice?: PublishNoticeBanner | null
  learningNotice?: string | null
  savedReelReferences?: Array<{ id: string; url: string; note: string }>
  onClose: () => void
  onProduce: (revisionInstruction?: string, ownerInput?: boolean) => Promise<void>
  onVerifyPost: () => Promise<void>
  onUpdatePost: (patch: Partial<CalendarPost>, editSummary?: string) => void
  /** Approve the finished post; the visuals let BLANC schedule it for its planned day. */
  onApprovePost: (visuals: PublishVisual[]) => void
  onPublishPost: (platform: string, visuals: PublishVisual[]) => Promise<void>
  onConfirmUnknownPublish: (platform: string, isLive: boolean, visuals: PublishVisual[]) => Promise<void>
  schedules?: ScheduledPost[]
  onSyncChannelDraft?: () => Promise<unknown>
  onSchedule?: (platform: string, runAt: string, visuals: PublishVisual[]) => Promise<string | null>
  onCancelSchedule?: (id: string) => Promise<string | null>
  onChatWithBlanc: (post: CalendarPost) => void
  onAddSavedReelRef: (url: string, note: string) => void
  onVerifyClaimIntoBank?: (claim: string) => void
  postRow?: PostRow
  postJobs?: PostJobRow[]
  ownerQuestions?: OwnerQuestion[]
  onAnswerOwnerQuestion?: (questionId: string, answer: { values?: string[]; text?: string }) => Promise<void>
  onRetryJob?: (kind?: PostJobKind) => void
  isPlatformConnected?: boolean
}

// What the owner's edit box is about: the picture, the words, or both.
const PICTURE_WORDS = /\b(picture|image|photo|visual|background|colou?rs?|scene|graphic|lighting|brighter|darker)\b/i
const COPY_WORDS = /\b(caption|copy|text|headline|hook|line|words?|hashtags?|cta|tone|shorter|longer|rewrite)\b/i

// Work BLANC starts on its own, at most once per post (or per text) in this browser session, so nothing repeats or loops.
const autoStarted = new Set<string>()
function startOnce(key: string): boolean {
  if (autoStarted.has(key)) return false
  autoStarted.add(key)
  return true
}
const autoFixCount = new Map<string, number>()

export function Stage2ProductionModal({
  brandId,
  brandName,
  industry = '',
  post,
  visualKit,
  approved,
  isProducing,
  hasProductionJob,
  isVerifying = false,
  isPublishing = false,
  publishNotice = null,
  learningNotice = null,
  savedReelReferences = [],
  onClose,
  onProduce,
  onVerifyPost,
  onUpdatePost,
  onApprovePost,
  onPublishPost,
  onConfirmUnknownPublish,
  schedules = [],
  onSyncChannelDraft,
  onSchedule,
  onCancelSchedule,
  onAddSavedReelRef,
  onVerifyClaimIntoBank,
  postRow,
  postJobs = [],
  ownerQuestions = [],
  onAnswerOwnerQuestion,
  onRetryJob,
  isPlatformConnected,
}: Stage2ProductionModalProps) {
  const isCarousel = post.format === 'Carousel'
  const isReel = post.format === 'Reel'
  const platforms = post.platforms && post.platforms.length > 0 ? post.platforms : [post.platform]
  const isTextOnly = !isReel && !usesPostPicture(post, industry)

  const [activeSlideIdx, setActiveSlideIdx] = useState(0)
  const [activePlatformTab, setActivePlatformTab] = useState(platforms[0] || post.platform)
  const [blancEditPrompt, setBlancEditPrompt] = useState('')
  const [questionAnswers, setQuestionAnswers] = useState<Record<string, string>>({})
  const [savingQuestionId, setSavingQuestionId] = useState<string | null>(null)
  const [autoFixing, setAutoFixing] = useState(false)
  const [optionsLoading, setOptionsLoading] = useState(false)
  const [pendingFutureConfirm, setPendingFutureConfirm] = useState(false)
  const [newReelUrl, setNewReelUrl] = useState('')
  const [newReelNote, setNewReelNote] = useState('')
  const [addingReelRef, setAddingReelRef] = useState(false)

  const verifStatus = getVerificationStatus(post)
  const activePlatformKey = normalizePublishPlatformKey(activePlatformTab)
  const newChannel = isChannel(activePlatformKey)
  const supportsRenderedReel = ['instagram', 'facebook', 'linkedin', 'tiktok', 'youtube', 'pinterest'].includes(normalizePublishPlatformKey(post.platform))
  // Verified Reel shoot sheets can be approved directly without waiting for a separate video render.
  const copyCanApprove = verifStatus === 'passed'
  const activePublishEntry = getEffectivePublishEntry(post, activePlatformTab)
  const activePlatformLabel = displayPlatformName(activePlatformTab)
  const openOwnerQuestions = useMemo(
    () => ownerQuestions.filter((q) => q.status === 'open' && (!q.postId || q.postId === post.id)),
    [ownerQuestions, post.id],
  )
  const openQuestions = useMemo(() => {
    if (openOwnerQuestions.length > 0) {
      return openOwnerQuestions.map((q, idx) => ({
        id: q.id,
        prompt: q.prompt,
        answers: q.answers || [],
        allowText: q.allowText !== false,
        source: 'owner_question' as const,
        index: idx,
      }))
    }
    return getOpenPostQuestions(post).map((q) => ({
      ...q,
      answers: [] as Array<{ label: string; value: string; imageUrl?: string }>,
      allowText: true,
    }))
  }, [openOwnerQuestions, post])

  const computedState = useMemo(() => {
    const activeSchedule: ScheduledPostSummary | null =
      schedules.find((s) => s.status === 'scheduled' || s.status === 'running') || null
    const row = postRow || {
      id: post.id,
      platform: normalizePlatform(post.platform),
      format: normalizeFormat(post.format),
      content: post,
      approved_at: approved ? new Date().toISOString() : null,
      published_at: activePublishEntry?.status === 'published' ? (activePublishEntry.at || new Date().toISOString()) : null,
      published_url: activePublishEntry?.url || null,
    }
    const jobs = postJobs.length > 0
      ? postJobs
      : isProducing
        ? [{
            id: `active_${post.id}`,
            post_id: post.id,
            brand_id: brandId || '',
            kind: 'copy' as const,
            status: 'running' as const,
            lane: 'now' as const,
            attempt: 1,
            max_attempts: 3,
            input_hash: post.id,
            deadline_at: new Date(Date.now() + 60_000).toISOString(),
            error: null,
            error_detail: null,
            result: null,
            started_at: new Date().toISOString(),
            finished_at: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }]
        : []
    return postState({
      post: row,
      jobs,
      openQuestions: openOwnerQuestions,
      scheduled: activeSchedule,
    })
  }, [postRow, post, approved, activePublishEntry, postJobs, isProducing, brandId, openOwnerQuestions, schedules])

  const resultsOneLine = useMemo(
    () => (computedState.state === 'posted' ? formatMetricsOneLine(post.performanceMetrics) : null),
    [computedState.state, post.performanceMetrics],
  )
  const [copiedCaption, setCopiedCaption] = useState(false)
  const realIssues = useMemo(
    () => (post.verificationReport?.issues || []).filter(issue => !isLegacyOfferCardIssue(issue)),
    [post.verificationReport?.issues],
  )
  const hasActionableIssues = hasActionableVerificationIssues(
    post.verificationReport ? { ...post.verificationReport, issues: realIssues } : post.verificationReport,
  )

  // Close Stage 2 modal on Escape key (matching standard keyboard UX)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  // Reset local transient UI state when switching to a different post or platform tab
  useEffect(() => {
    setPendingFutureConfirm(false)
  }, [post.id, activePlatformTab])

  const codeAspect = postPictureAspect(post)
  const finalPhoto = post.generatedImageUrl || post.uploadedPhotoUrl
  const info = useBrandStore(state => brandId ? state.brands[brandId]?.brandInfo : undefined)
  const [ownUploadPhoto, setOwnUploadPhoto] = useState(false)
  const [falGenerating, setFalGenerating] = useState(false)
  const [falError, setFalError] = useState<string | null>(null)
  const [downloading, setDownloading] = useState(false)
  const falAbortRef = useRef<AbortController | null>(null)
  const photoVersionRef = useRef(0)

  useEffect(() => {
    const id = post.id
    return () => {
      if (falAbortRef.current) {
        falAbortRef.current.abort()
        falAbortRef.current = null
        autoStarted.delete(`picture:${id}`)
        setFalGenerating(false)
      }
    }
  }, [post.id])

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    photoVersionRef.current += 1
    falAbortRef.current?.abort()
    falAbortRef.current = null
    setFalGenerating(false)
    const uploadedUrl = await compressAndUploadBrandImage(file, brandId, 1440)
    onUpdatePost(
      { uploadedPhotoUrl: uploadedUrl, generatedImageUrl: undefined, picturePlacement: undefined, deliverableMode: 'type_editorial', designPlan: withPhotoCover(post.designPlan) },
      'Uploaded real brand photo'
    )

    // If this post is linked to an offer, remember the owner's uploaded photo on that offer too.
    const linkedOfferId = post.offerSelection?.offerId
    if (!brandId || !linkedOfferId) return
    const liveBrand = useBrandStore.getState().brands[brandId]
    const currentOffers = readOffers(liveBrand?.brandInfo)
    const linkedOffer = currentOffers.find((item) => item.id === linkedOfferId && !item.removedAt)
    if (!linkedOffer) return

    let graded: { grade: Offer['photos'][number]['grade']; ownPhoto: boolean; reshootTip?: string } | null = null
    try {
      const gradeRes = await fetch('/api/offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandId,
          method: 'photos',
          photos: [{ url: uploadedUrl, own: ownUploadPhoto }],
        }),
      })
      if (gradeRes.ok) {
        const gradeData = (await gradeRes.json().catch(() => null)) as { offers?: Offer[] } | null
        const gradedPhoto = gradeData?.offers?.[0]?.photos?.[0]
        if (gradedPhoto) {
          graded = {
            grade: gradedPhoto.grade,
            ownPhoto: gradedPhoto.ownPhoto,
            reshootTip: gradedPhoto.reshootTip,
          }
        }
      }
    } catch {
      // Grading unavailable; fall back to ownPhotoTicked check below.
    }

    const updated = applyUploadedPhotoToOffer({
      offer: linkedOffer,
      variantId: post.offerSelection?.variantId,
      photoUrl: uploadedUrl,
      ownPhotoTicked: ownUploadPhoto,
      graded,
    })
    if (!updated) return

    const mergedOffers = currentOffers.map((o) => (o.id === updated.offer.id ? updated.offer : o))
    if (liveBrand?.brandInfo) {
      useBrandStore.getState().setBrandInfoForBrand(brandId, { ...liveBrand.brandInfo, offers: mergedOffers })
    }
    if (post.offerSelection) {
      onUpdatePost({
        offerSelection: { ...post.offerSelection, photoId: updated.photo.id },
      })
    }
    // Saves only this photo onto the saved offer; the rest of the card is left as it is on the server.
    void fetch('/api/offers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brandId,
        method: 'remember',
        offerId: updated.offer.id,
        variantId: post.offerSelection?.variantId,
        photo: { id: updated.photo.id, url: updated.photo.url, grade: updated.photo.grade, reshootTip: updated.photo.reshootTip },
      }),
    }).catch(() => {})
  }

  const handleGenerateFalVisual = async (direction?: string) => {
    if (falGenerating || isProducing) return
    falAbortRef.current?.abort()
    const controller = new AbortController()
    falAbortRef.current = controller
    const startVersion = photoVersionRef.current
    const startPostId = post.id
    setFalGenerating(true)
    setFalError(null)
    try {
      const patch = await withClientTimeout(makePostPicture({
        brandId, info: info || { name: brandName, industry }, visualKit, post, direction,
        signal: controller.signal,
        sync: () => flushBrandSync(useBrandStore.getState().brands),
      }), 250_000, 'The picture took too long. Try again.')
      if (controller.signal.aborted || photoVersionRef.current !== startVersion || startPostId !== post.id) return
      if (patch.offerSceneId) await syncBrandsFromServer()
      onUpdatePost({ ...patch, designPlan: withPhotoCover(post.designPlan), pictureError: undefined, pictureStatus: 'ready' }, direction || 'Made a new picture')
    } catch (err) {
      if (controller.signal.aborted) return
      setFalError(err instanceof Error ? err.message : 'Could not make the picture. Try again.')
    } finally {
      if (falAbortRef.current === controller) {
        falAbortRef.current = null
        setFalGenerating(false)
      }
    }
  }

  const normalizedPost = useMemo(() => normalizeProducedPostForFormat(post), [post])
  const needsStored = Boolean(brandId && needsSavedArtwork({ brandInfo: info || null }, normalizedPost))
  const legacy = !needsStored && !finalPhoto && normalizedPost.codeArtboardHtml ? normalizedPost.codeArtboardHtml : undefined
  const design = useMemo(() => postDesign({ brandInfo: info || null, visualKit }, normalizedPost), [
    info, visualKit, normalizedPost,
  ])
  const slides = design.slides
  const safeSlideIdx = activeSlideIdx < slides.length ? activeSlideIdx : 0
  useEffect(() => {
    if (activeSlideIdx >= slides.length && slides.length > 0) {
      setActiveSlideIdx(0)
    }
  }, [activeSlideIdx, slides.length])
  const designBinding = pictureInputs({ brandInfo: info || null, visualKit }, post)
  const canRender = !isTextOnly && !isReel && !legacy && (!needsStored || Boolean(finalPhoto && (post.stage2Ready || post.outerCaption)))
  const [rendered, setRendered] = useState<{ binding: string; urls: string[] }>()
  const [renderError, setRenderError] = useState<{ binding: string; message: string }>()
  const [renderAttempt, setRenderAttempt] = useState(0)
  const postId = post.id
  useEffect(() => {
    if (!canRender) return
    const controller = new AbortController()
    async function render() {
      if (!needsStored || !brandId) {
        // Read the immutable input captured by this effect so a caption-only change does not restart the work.
        const [, snapshot] = JSON.parse(designBinding) as [string, typeof design]
        return composePostPictures(snapshot)
      }
      const key = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(designBinding))),
        byte => byte.toString(16).padStart(2, '0')).join('')
      if (controller.signal.aborted) return []
      if (!await flushBrandSync(useBrandStore.getState().brands)) throw new Error('Could not save the draft. Try again.')
      if (controller.signal.aborted) return []
      const response = await fetch('/api/studio/pictures', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ brandId, postId }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(65_000)]),
      })
      const result = await response.json() as FinishedPictures & { error?: string }
      if (!response.ok || !result.urls?.length) throw new Error(result.error || 'Could not prepare the pictures.')
      if (result.key !== key) throw new Error('The draft changed while the pictures were being made. Try again.')
      const store = useBrandStore.getState()
      const brand = store.brands[brandId]
      const live = brand?.calendar?.find(item => item.id === postId)
      if (live && !controller.signal.aborted && pictureInputs(brand, live) === designBinding) {
        store.updateCalendarPostForBrand(brandId, postId, { finishedPictures: result })
      }
      return result.urls
    }
    render().then(urls => {
      if (!controller.signal.aborted) { setRendered({ binding: designBinding, urls }); setRenderError(undefined) }
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setRenderError({ binding: designBinding,
        message: error instanceof Error ? error.message : 'Could not prepare the pictures.' })
    })
    return () => controller.abort()
  }, [canRender, needsStored, brandId, postId, designBinding, renderAttempt])

  const sources = rendered?.binding === designBinding ? rendered.urls : []
  const failure = renderError?.binding === designBinding ? renderError.message : undefined
  const downloadVisuals = (): PublishVisual[] => {
    if (isReel || isTextOnly) return []
    if (legacy) return [{ html: legacy, aspect: codeAspect }]
    return sources.map(src => ({ src, useOriginal: needsStored }))
  }
  const publishVisuals = (): PublishVisual[] => {
    const visuals = downloadVisuals()
    return channelArtworkUrls(sources, activePlatformKey).length < sources.length ? visuals.slice(0, 1) : visuals
  }
  const imageCount = publishVisuals().length
  const canApproveOrPublish = copyCanApprove && !(post.pictureError && !finalPhoto) && openQuestions.length === 0 && post.pictureStatus !== 'making' && !falGenerating && (isTextOnly || isReel || imageCount > 0)

  async function downloadPictures() {
    setDownloading(true)
    try { await downloadPostPictures(downloadVisuals(), brandName, post.date, activePlatformKey) }
    catch { setFalError('Could not download the pictures. Try again.') }
    finally { setDownloading(false) }
  }

  const activeCaption = getVisibleCaption(post, activePlatformTab)
  const produced = Boolean(post.stage2Ready || activeCaption)
  const textKey = `${post.id}:${computePostTextFingerprint(post)}`
  const checkingNow = isVerifying || autoFixing || (isProducing && produced) ||
    ((verifStatus === 'stale' || verifStatus === 'unavailable') && !autoStarted.has(`check:${textKey}`))

  // 1. Opening a kept post with no copy yet starts writing copy.
  // Opening a post NEVER starts a paid picture: pictures start only from the production queue or "New picture".
  useEffect(() => {
    if (produced || isProducing || openQuestions.length > 0 || post.productionStatus === 'producing' || post.productionStatus === 'failed') return
    if (startOnce(`produce:${post.id}`)) void onProduce()
  }, [produced, isProducing, openQuestions.length, post.productionStatus, post.id, onProduce])
  void hasProductionJob

  // 3. BLANC checks the post itself, and fixes what the check finds (twice at most), once the text stops changing.
  useEffect(() => {
    if (!produced || isProducing || isVerifying || autoFixing || verifStatus === 'passed') return
    const timer = setTimeout(() => {
      if ((verifStatus === 'stale' || verifStatus === 'unavailable') && startOnce(`check:${textKey}`)) {
        void onVerifyPost()
        return
      }
      const fixes = autoFixCount.get(post.id) || 0
      if (verifStatus === 'blocked' && hasActionableIssues && fixes < 2 && startOnce(`fix:${textKey}`)) {
        autoFixCount.set(post.id, fixes + 1)
        void autoFix()
      }
    }, 1500)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the text; autoFix reads the latest report
  }, [produced, isProducing, isVerifying, autoFixing, verifStatus, textKey, hasActionableIssues, post.id])

  // 4. A few other versions of the caption, ready to swap in with one click.
  useEffect(() => {
    if (!brandId || !produced || !activeCaption || isProducing || post.captionOptions?.length) return
    const timer = setTimeout(() => {
      if (!startOnce(`options:${post.id}:${activeCaption.length}:${activeCaption.slice(0, 40)}`)) return
      setOptionsLoading(true)
      withClientTimeout(
        generateCaptionOptionsAction({ brandId, brandName, industry, tone: info?.tone, platform: activePlatformTab, format: post.format,
          topic: post.topic, caption: activeCaption }),
        BUDGETS.captionOptionsMs,
        COULD_NOT_FINISH_MESSAGE,
      )
        .then(res => { if (res.success && res.options?.length) onUpdatePost({ captionOptions: res.options }) })
        .catch(() => undefined)
        .finally(() => setOptionsLoading(false))
    }, 1500)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when there are no options for this caption yet
  }, [brandId, produced, activeCaption, isProducing, post.captionOptions?.length, post.id])

  async function autoFix() {
    setAutoFixing(true)
    try {
      const blockerSummary = (post.verificationReport?.issues || [])
        .filter((i) => i.phrase)
        .map((i) => `[${i.category}] "${i.phrase}" -> ${i.suggestedFix}`)
        .join('; ')
      await onProduce(
        `AUTO_FIX_VERIFICATION: Remove and rewrite every flagged verification issue cleanly without inventing any new numbers or claims: ${blockerSummary}`
      )
    } catch {
      // The status line under the caption tells the owner if it is still not fixed.
    } finally {
      setAutoFixing(false)
    }
  }

  const displayCaptionOptions = useMemo(
    () => (post.captionOptions || []).map(cleanCaptionOption).filter(Boolean).slice(0, 2),
    [post.captionOptions]
  )

  /** Swaps in another version; the current caption becomes one of the options, so nothing is lost. */
  function pickCaptionOption(idx: number) {
    const options = [...displayCaptionOptions]
    const chosen = options[idx]
    if (!chosen) return
    options[idx] = cleanCaptionOption(activeCaption) || activeCaption
    handleCaptionChange(chosen, { captionOptions: options })
  }

  const handleCaptionChange = (nextVal: string, extra: Partial<CalendarPost> = {}) => {
    const nextMap = { ...(post.platformCaptions || {}), [activePlatformTab]: nextVal }
    onUpdatePost(
      {
        ...extra,
        outerCaption: activePlatformTab === post.platform ? nextVal : post.outerCaption || nextVal,
        platformCaptions: nextMap,
        qcPassed: false,
        verificationReport: markVerificationStale(post.verificationReport),
      },
      'Edited outer caption'
    )
  }



  const handleSaveQuestionAnswer = async (questionId: string) => {
    const draftAnswer = (questionAnswers[questionId] || '').trim()
    if (!draftAnswer || isProducing || savingQuestionId) return
    const resolved = resolvePostQuestion(post, questionId, draftAnswer)
    if (!resolved) return
    setSavingQuestionId(questionId)
    setQuestionAnswers(prev => {
      const next = { ...prev }
      delete next[questionId]
      return next
    })
    try {
      onUpdatePost(resolved.patch, 'Answered post question')
      if (resolved.remainingCount === 0) {
        await onProduce(`Use this confirmed answer in the draft: ${resolved.answeredPrompt} ${draftAnswer}`, true)
      }
    } finally {
      setSavingQuestionId(null)
    }
  }

  const handleRunBlancEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!blancEditPrompt.trim() || isProducing) return
    const instruction = blancEditPrompt.trim()
    setBlancEditPrompt('')
    // One box steers everything: picture requests remake the picture, everything else rewrites the copy.
    const aboutPicture = openQuestions.length === 0 && !isReel && !isTextOnly && PICTURE_WORDS.test(instruction)
    if (aboutPicture) {
      await handleGenerateFalVisual(instruction)
      if (!COPY_WORDS.test(instruction)) return
    }
    onUpdatePost({
      captionOptions: [],
      ...(produced ? { holdReason: undefined, needsDetails: false, pendingQuestions: [], automaticMissingFacts: [] } : {}),
    })
    await onProduce(instruction, true)
  }


  const captionVersions = produced && activeCaption && (optionsLoading || displayCaptionOptions.length > 0) && (
                  <div data-testid="caption-versions" className="space-y-2 pt-2 border-t" style={{ borderColor: 'var(--studio-border)' }}>
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-medium" style={{ color: 'var(--studio-ink-muted)' }}>
                      {optionsLoading && <Loader2 className="w-3 h-3 animate-spin" />}
                      {optionsLoading ? 'Writing other versions...' : 'Other versions'}
                    </div>
                    {displayCaptionOptions.map((option, idx) => (
                      <div
                        key={`${idx}:${option.slice(0, 24)}`}
                        data-testid={`caption-version-card-${idx}`}
                        className="rounded-xl border px-3 py-2.5 space-y-2"
                        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                      >
                        <p className="text-xs leading-relaxed whitespace-pre-wrap select-text">
                          {option}
                        </p>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            data-testid={`use-caption-version-${idx}`}
                            onClick={() => pickCaptionOption(idx)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium hover:opacity-85"
                            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
                          >
                            Use this version
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )

  const handleSaveReelRef = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newReelUrl.trim().startsWith('http')) return
    onAddSavedReelRef(newReelUrl.trim(), newReelNote.trim() || 'Founder reference Reel')
    setNewReelUrl('')
    setNewReelNote('')
    setAddingReelRef(false)
  }

  const allReelRefs = useMemo(() => {
    const seen = new Set<string>()
    const combined: Array<{ url: string; label: string }> = []
    for (const r of post.reelShootSheet?.referenceLinks || []) {
      if (r.url && !seen.has(r.url)) {
        seen.add(r.url)
        combined.push({ url: r.url, label: r.label })
      }
    }
    for (const r of savedReelReferences) {
      if (r.url && !seen.has(r.url)) {
        seen.add(r.url)
        combined.push({ url: r.url, label: r.note })
      }
    }
    return combined
  }, [post.reelShootSheet?.referenceLinks, savedReelReferences])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-900/30 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[92vh] overflow-y-auto rounded-3xl border shadow-2xl flex flex-col"
        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Header */}
        <div
          className="px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3 sticky top-0 z-10"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
        >
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
              <span>{post.date}</span>
              <span>·</span>
              <span>{platforms.join(' + ')}</span>
              <span>·</span>
              <span className="px-2 py-0.5 rounded-full border" style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink)' }}>
                {post.platform.toLowerCase().includes('youtube') && post.format === 'Reel' ? 'Short' : post.format}
              </span>
              <span
                role="status"
                data-testid="post-screen-state"
                data-screen-state={computedState.state}
                className="px-2 py-0.5 rounded-full border text-[10px] font-semibold"
                style={
                  computedState.state === 'posted' || computedState.state === 'scheduled'
                    ? { borderColor: 'var(--studio-ok-border)', backgroundColor: 'var(--studio-ok-bg)', color: 'var(--studio-ok-ink)' }
                    : computedState.state === 'needs_you' || computedState.state === 'couldnt_finish'
                      ? { borderColor: 'var(--studio-warn-border)', backgroundColor: 'var(--studio-warn-bg)', color: 'var(--studio-warn-ink)' }
                      : { borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink-muted)' }
                }
              >
                {screenStateLabel(computedState)}
              </span>
              {resultsOneLine && (
                <span
                  data-testid="post-results-line"
                  className="px-2 py-0.5 rounded-full border text-[10px] font-semibold"
                  style={{ borderColor: 'var(--studio-ok-border)', backgroundColor: 'var(--studio-ok-bg)', color: 'var(--studio-ok-ink)' }}
                >
                  {resultsOneLine}
                </span>
              )}
              <span>·</span>
              <span>{post.pillar}{post.bucketName ? ` / ${post.bucketName}` : ''}</span>
            </div>
            <h2 className="text-base sm:text-lg font-semibold tracking-tight truncate">{post.topic}</h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close production view"
              className="p-2 rounded-xl border hover:opacity-80"
              style={{ borderColor: 'var(--studio-border)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Left: the one final picture. Right: caption, other versions, edit box, approve. */}
        <div className={isTextOnly ? "p-6 max-w-2xl mx-auto w-full" : "p-6 grid grid-cols-1 lg:grid-cols-12 gap-6"}>
          {/* LEFT COLUMN: Visual / Carousel Slides / Reel Shoot Sheet */}
          {!isTextOnly && <div data-testid="post-preview-column" className="lg:col-span-6 space-y-4">
            {brandId && isReel && supportsRenderedReel && <ReelEditor key={brandId + post.id} brandId={brandId} post={post}
              linkedOffer={!!post.offerSelection} blocked={Object.values(post.publishResults || {}).some(entry => entry.status !== 'failed') ||
                post.publishStatus === 'published' || post.publishStatus === 'tracking'} onChange={onUpdatePost} />}
            {isReel ? (
              <div
                className="rounded-2xl border p-5 space-y-5"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold">
                    <Film className="w-4 h-4" /> 1-Page Reel Shoot &amp; Edit Sheet
                  </div>
                  <button
                    type="button"
                    onClick={() => void onProduce()}
                    disabled={isProducing}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium"
                    style={{ borderColor: 'var(--studio-border-strong)' }}
                  >
                    {isProducing ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                    {post.reelShootSheet ? 'Regenerate Sheet' : 'Generate Shoot Sheet'}
                  </button>
                </div>

                {/* Verified Reference Links */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                      Verified Reference Reels
                    </span>
                    <button
                      type="button"
                      onClick={() => setAddingReelRef((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] underline"
                    >
                      <Plus className="w-3 h-3" /> Save a Reel link you like
                    </button>
                  </div>

                  {addingReelRef && (
                    <form onSubmit={handleSaveReelRef} className="space-y-2 p-3 rounded-xl border" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}>
                      <input
                        type="url"
                        required
                        value={newReelUrl}
                        onChange={(e) => setNewReelUrl(e.target.value)}
                        placeholder="https://www.instagram.com/reel/..."
                        className="w-full rounded-lg border px-2.5 py-1.5 text-xs"
                        style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
                      />
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={newReelNote}
                          onChange={(e) => setNewReelNote(e.target.value)}
                          placeholder="What vibe/pacing to match (e.g. fast desk cuts)"
                          className="flex-1 rounded-lg border px-2.5 py-1.5 text-xs"
                          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
                        />
                        <button
                          type="submit"
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold"
                          style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                        >
                          Save
                        </button>
                      </div>
                    </form>
                  )}

                  {allReelRefs.length > 0 ? (
                    <div className="space-y-1.5">
                      {allReelRefs.map((ref) => (
                        <a
                          key={ref.url}
                          href={ref.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs hover:opacity-85"
                          style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                        >
                          <span className="truncate">{ref.label}</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-60" />
                        </a>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs px-3 py-2.5 rounded-xl border border-dashed" style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}>
                      No reference Reel link saved yet. Click &quot;Save a Reel link you like&quot; above to add one.
                    </div>
                  )}
                </div>

                {/* Shot-by-Shot Table */}
                {post.reelShootSheet ? (
                  <>
                    <div className="space-y-2">
                      <div className="text-[11px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                        Shot-by-Shot Script
                      </div>
                      <div className="space-y-2">
                        {(post.reelShootSheet.shots || []).map((shot, idx) => (
                          <div key={idx} className="rounded-xl border p-3 space-y-1 text-xs" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}>
                            <div className="font-mono text-[10px] text-emerald-400 uppercase">{shot.timeWindow}</div>
                            <div><strong className="opacity-70">Shoot:</strong> {shot.visualAction}</div>
                            <div><strong className="opacity-70">On-Screen Text:</strong> {shot.onScreenText}</div>
                            <div><strong className="opacity-70">Say:</strong> &ldquo;{shot.spokenLine}&rdquo;</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="rounded-xl border p-3 space-y-1" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}>
                        <div className="font-mono text-[10px] uppercase opacity-60">Shoot &amp; Edit Specs</div>
                        <div><strong>Setup:</strong> {post.reelShootSheet.shootSpecs?.locationAndLighting || 'Clean natural light, steady camera'}</div>
                        <div><strong>Framing:</strong> {post.reelShootSheet.shootSpecs?.framingAndMovement || 'Vertical 9:16, tight subject framing'}</div>
                        <div><strong>Pacing:</strong> {post.reelShootSheet.shootSpecs?.editingPace || 'Crisp cuts every 2 to 4 seconds'}</div>
                      </div>
                      <div className="rounded-xl border p-3 space-y-1" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}>
                        <div className="font-mono text-[10px] uppercase opacity-60">Audio &amp; Music</div>
                        <div><strong>Voice:</strong> {post.reelShootSheet.audioDirection?.voiceoverStyle || 'Direct, natural voiceover'}</div>
                        <div><strong>Music:</strong> {post.reelShootSheet.audioDirection?.musicVibe || 'Subtle low-key instrumental'}</div>
                        <div><strong>Mix:</strong> {post.reelShootSheet.audioDirection?.balanceNote || 'Keep voice clearly ahead of music'}</div>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="py-10 text-center space-y-3">
                    <p className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                      Click below to generate your complete 1-page Reel Shoot &amp; Edit Sheet + Caption.
                    </p>
                    <button
                      type="button"
                      onClick={() => void onProduce()}
                      disabled={isProducing}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold"
                      style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                    >
                      {isProducing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      {isProducing ? 'Producing Reel Sheet...' : post.productionStatus === 'queued' ? 'Waiting in line. Click to make this one next' : 'Generate Reel Sheet & Caption'}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              /* ONE FINAL PICTURE: the AI makes it; the owner only steers it from the box on the right */
              <div
                className="rounded-2xl border p-4 space-y-3"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
              >
                <div className="relative rounded-xl overflow-hidden border" style={{ borderColor: 'var(--studio-border-strong)' }}>
                  {legacy ? (
                    <CodeArtboardPreview html={legacy} aspect={codeAspect} title={post.topic} showCodeToggle={false} />
                  ) : sources[safeSlideIdx] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img data-testid="post-picture" src={sources[safeSlideIdx]} alt={slides[safeSlideIdx]?.headline || post.topic} className="w-full h-auto block" />
                  ) : (
                    <div
                      data-testid="slide-type-preview"
                      className="flex flex-col justify-between p-6 sm:p-8"
                      style={{
                        aspectRatio: codeAspect.replace(':', ' / '),
                        backgroundColor: design.palette.background,
                        color: design.palette.ink,
                        fontFamily: `"${design.font}", sans-serif`,
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono opacity-75">
                        <span style={{ color: design.palette.accent }}>{post.pillar || brandName}</span>
                        {slides.length > 1 && (
                          <span>{String(safeSlideIdx + 1).padStart(2, '0')} / {String(slides.length).padStart(2, '0')}</span>
                        )}
                      </div>
                      <div className="my-auto py-4 space-y-3">
                        <div className="w-10 h-1 rounded-full" style={{ backgroundColor: design.palette.accent }} />
                        <h3 className="text-xl sm:text-2xl font-bold leading-tight tracking-tight">
                          {slides[safeSlideIdx]?.headline || post.topic}
                        </h3>
                        {slides[safeSlideIdx]?.body && (
                          <p className="text-xs sm:text-sm leading-relaxed opacity-80 whitespace-pre-line">
                            {slides[safeSlideIdx].body}
                          </p>
                        )}
                        {failure && (
                          <div className="pt-2 flex items-center gap-2 text-xs">
                            <span>{COULD_NOT_FINISH_MESSAGE}</span>
                            <button type="button" className="underline font-semibold" onClick={() => { setRenderError(undefined); setRenderAttempt(n => n + 1) }}>
                              Retry
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-semibold opacity-80">
                        <span>{brandName}</span>
                        {safeSlideIdx === 0 && slides.length > 1 && (
                          <span style={{ color: design.palette.accent }}>Swipe &rarr;</span>
                        )}
                      </div>
                    </div>
                  )}
                  {safeSlideIdx === 0 && (falGenerating || post.pictureStatus === 'making') && (
                    <div
                      data-testid="picture-pending-badge"
                      className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium bg-white/95 text-slate-900 border border-slate-200 shadow-sm backdrop-blur-sm"
                    >
                      <Loader2 className="w-3 h-3 animate-spin" /> Picture on the way · about a minute
                    </div>
                  )}
                </div>

                {isCarousel && slides.length > 1 && (
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {slides.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        aria-label={`Slide ${idx + 1}`}
                        onClick={() => setActiveSlideIdx(idx)}
                        className="w-7 h-7 rounded-full border text-[11px] font-mono"
                        style={
                          activeSlideIdx === idx
                            ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)', borderColor: 'var(--studio-accent)' }
                            : { backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }
                        }
                      >
                        {idx + 1}
                      </button>
                    ))}
                  </div>
                )}

                <button type="button" data-testid="download-post-pictures" disabled={!imageCount || downloading || post.pictureStatus === 'making' || falGenerating}
                  onClick={() => void downloadPictures()} className="inline-flex items-center gap-1.5 text-xs font-medium disabled:opacity-50">
                  <Download className="w-3.5 h-3.5" /> {downloading ? 'Preparing pictures…' : 'Download all images'}
                </button>
                {captionVersions}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                  <button
                    type="button"
                    disabled={falGenerating || isProducing}
                    onClick={() => void handleGenerateFalVisual()}
                    className="inline-flex items-center gap-1 underline disabled:opacity-50"
                  >
                    <RefreshCw className="w-3 h-3" /> New picture
                  </button>
                  <div className="flex flex-wrap items-center gap-3">
                    {post.offerSelection?.offerId && (
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ownUploadPhoto}
                          onChange={(e) => setOwnUploadPhoto(e.target.checked)}
                          className="w-3.5 h-3.5"
                        />
                        <span>This is my own photo</span>
                      </label>
                    )}
                    <label className="inline-flex items-center gap-1 underline cursor-pointer">
                      <Upload className="w-3 h-3" /> Use my own photo
                      <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                    </label>
                  </div>
                </div>
                {(falError || post.pictureError) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: 'var(--studio-warn-ink)' }}>
                    <span>{COULD_NOT_FINISH_MESSAGE}</span>
                    {!falGenerating && (
                      <button
                        type="button"
                        data-testid="retry-picture-btn"
                        onClick={() => void handleGenerateFalVisual()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-400 text-slate-900 text-[11px] font-semibold hover:opacity-90"
                      >
                        <RefreshCw className="w-3 h-3" /> Try again
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>}

          {/* RIGHT COLUMN: ONLY Outer Caption + Edit with BLANC + Approve/Publish */}
          <div className="lg:col-span-6 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div
                className="rounded-2xl border p-5 space-y-3"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold">{isTextOnly ? 'Post text' : 'Caption'}</span>
                  <span data-testid="verification-status-badge" data-verification-status={verifStatus} className="sr-only">{verifStatus}</span>
                  {platforms.length > 1 && (
                    <div className="inline-flex rounded-lg border p-0.5" style={{ borderColor: 'var(--studio-border)' }}>
                      {platforms.map((pl) => (
                        <button
                          key={pl}
                          type="button"
                          onClick={() => setActivePlatformTab(pl)}
                          className="px-2 py-0.5 rounded text-[10px] font-mono"
                          style={
                            activePlatformTab === pl
                              ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }
                              : { color: 'var(--studio-ink-muted)' }
                          }
                        >
                          {pl}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {!produced ? (
                  <div className="py-10 text-center space-y-3">
                    {isProducing || computedState.state === 'being_made' ? (
                      <p className="inline-flex items-center gap-2 text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Writing this post · {formatEtaPlain(computedState.etaSeconds)}
                      </p>
                    ) : computedState.state === 'couldnt_finish' || post.productionStatus === 'failed' ? (
                      <div className="space-y-2.5" data-testid="post-copy-failed">
                        <p className="text-xs font-medium" style={{ color: 'var(--studio-warn-ink)' }}>
                          {computedState.plainError || COULD_NOT_FINISH_MESSAGE}
                        </p>
                        <div>
                          <button
                            type="button"
                            data-testid="retry-copy-btn"
                            onClick={() => (onRetryJob ? onRetryJob('copy') : void onProduce())}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-400 text-slate-900 text-xs font-semibold hover:opacity-90"
                          >
                            <RefreshCw className="w-3.5 h-3.5" /> Try again
                          </button>
                        </div>
                      </div>
                    ) : postJobs.some((j) => j.status === 'queued') || post.productionStatus === 'queued' ? (
                      <div className="space-y-2.5" data-testid="post-waiting-in-line">
                        <p className="inline-flex items-center gap-2 text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Waiting in line · {formatEtaPlain(computedState.etaSeconds)}
                        </p>
                        <div>
                          <button
                            type="button"
                            onClick={() => void onProduce()}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold"
                            style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
                          >
                            <Sparkles className="w-3.5 h-3.5" /> Make this one next
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void onProduce()}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold"
                        style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
                      >
                        <Sparkles className="w-3.5 h-3.5" /> Make this post
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {(computedState.state === 'couldnt_finish' || post.productionStatus === 'failed') && !isProducing && (
                      <div
                        data-testid="post-copy-failed"
                        className="rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        style={{ borderColor: 'var(--studio-warn-border)', backgroundColor: 'var(--studio-warn-bg)', color: 'var(--studio-warn-ink)' }}
                      >
                        <span>{computedState.plainError || COULD_NOT_FINISH_MESSAGE}</span>
                        <button
                          type="button"
                          data-testid="retry-copy-btn"
                          onClick={() => (onRetryJob ? onRetryJob('copy') : void onProduce())}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-400 text-slate-900 text-[11px] font-semibold hover:opacity-90"
                        >
                          <RefreshCw className="w-3 h-3" /> Try again
                        </button>
                      </div>
                    )}
                    <textarea
                      rows={10}
                      value={activeCaption}
                      onChange={(e) => handleCaptionChange(e.target.value)}
                      className="w-full rounded-xl border px-3.5 py-3 text-xs leading-relaxed focus:outline-none"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                    />
                  </div>
                )}

                {(isTextOnly || isReel) && captionVersions}
              </div>

              {produced && openQuestions.length === 0 && verifStatus !== 'passed' && (
                <div className="text-xs space-y-1.5" style={{ color: 'var(--studio-ink-muted)' }}>
                  {checkingNow ? (
                    <p className="inline-flex items-center gap-1.5"><Loader2 className="w-3 h-3 animate-spin" /> Reviewing the facts · about 15 seconds</p>
                  ) : verifStatus === 'blocked' && realIssues.length > 0 ? (
                    <div className="space-y-1">
                      {realIssues.map((issue, idx) => (
                        <p key={`${issue.category}:${issue.phrase}:${idx}`}>
                          BLANC could not fix this on its own: {explainIssue(issue)} Tell it what to change below.
                          {onVerifyClaimIntoBank && issue.category === 'unsupported_claim' && issue.phrase && (
                            <button type="button" className="ml-1.5 underline" style={{ color: 'var(--studio-ok-ink)' }}
                              onClick={() => onVerifyClaimIntoBank(issue.phrase)}>It is true</button>
                          )}
                        </p>
                      ))}
                    </div>
                  ) : verifStatus !== 'blocked' ? (
                    <p>
                      The check could not run.
                      <button type="button" className="ml-1.5 underline" onClick={() => void onVerifyPost()}>Try again</button>
                    </p>
                  ) : null}
                </div>
              )}

              {openQuestions.length > 0 && (
                <div
                  data-testid="open-questions-panel"
                  className="rounded-2xl border p-4 space-y-3"
                  style={{ borderColor: 'var(--studio-warn-border)', backgroundColor: 'var(--studio-warn-bg)' }}
                >
                  <div className="text-xs font-semibold" style={{ color: 'var(--studio-warn-ink)' }}>
                    {openQuestions.length === 1 ? 'Needs you' : `Needs you (${openQuestions.length})`}
                  </div>
                  <div className="space-y-2.5">
                    {openQuestions.map((q, idx) => {
                      const val = questionAnswers[q.id] ?? ''
                      const isSavingThis = savingQuestionId === q.id
                      return (
                        <div key={q.id} className="space-y-1.5">
                          <label htmlFor={`question-input-${idx}`} className="block text-xs font-medium">
                            {q.prompt}
                          </label>
                          {q.answers && q.answers.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {q.answers.map((opt) => (
                                <button
                                  key={opt.value}
                                  type="button"
                                  disabled={isProducing || isSavingThis}
                                  onClick={async () => {
                                    if (q.source === 'owner_question' && onAnswerOwnerQuestion) {
                                      setSavingQuestionId(q.id)
                                      try {
                                        await onAnswerOwnerQuestion(q.id, { values: [opt.value] })
                                      } finally {
                                        setSavingQuestionId(null)
                                      }
                                    } else {
                                      setQuestionAnswers((prev) => ({ ...prev, [q.id]: opt.label }))
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-lg border text-xs font-medium hover:opacity-85 disabled:opacity-45"
                                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          )}
                          {q.allowText !== false && (
                            <div className="flex items-center gap-2">
                              <input
                                id={`question-input-${idx}`}
                                data-testid={`question-input-${idx}`}
                                type="text"
                                value={val}
                                onChange={(e) => setQuestionAnswers(prev => ({ ...prev, [q.id]: e.target.value }))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault()
                                    if (q.source === 'owner_question' && onAnswerOwnerQuestion && val.trim()) {
                                      setSavingQuestionId(q.id)
                                      void onAnswerOwnerQuestion(q.id, { text: val.trim() }).finally(() => setSavingQuestionId(null))
                                    } else {
                                      void handleSaveQuestionAnswer(q.id)
                                    }
                                  }
                                }}
                                placeholder="Type your answer..."
                                className="flex-1 rounded-xl border px-3 py-2 text-xs focus:outline-none"
                                style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                              />
                              <button
                                type="button"
                                data-testid={`question-save-${idx}`}
                                disabled={!val.trim() || isProducing || isSavingThis}
                                onClick={() => {
                                  if (q.source === 'owner_question' && onAnswerOwnerQuestion && val.trim()) {
                                    setSavingQuestionId(q.id)
                                    void onAnswerOwnerQuestion(q.id, { text: val.trim() }).finally(() => setSavingQuestionId(null))
                                  } else {
                                    void handleSaveQuestionAnswer(q.id)
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold disabled:opacity-45"
                                style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
                              >
                                {isSavingThis ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                                Save
                              </button>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              <form
                onSubmit={handleRunBlancEdit}
                className="rounded-2xl border p-4 space-y-2"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
              >
                <div className="text-xs font-semibold">Tell BLANC what to change</div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    data-testid="blanc-edit-input"
                    value={blancEditPrompt}
                    onChange={(e) => setBlancEditPrompt(e.target.value)}
                    placeholder={isTextOnly ? 'e.g. shorter post, warmer tone, softer first line' : 'e.g. shorter caption, a warmer picture, a softer first line'}
                    className="flex-1 rounded-xl border px-3 py-2 text-xs focus:outline-none"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  />
                  <button
                    type="submit"
                    data-testid="blanc-edit-send"
                    disabled={isProducing || falGenerating || !blancEditPrompt.trim()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold disabled:opacity-45"
                    style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
                  >
                    {isProducing || falGenerating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    Send
                  </button>
                </div>
                {learningNotice && (
                  <div className="text-[11px] font-mono" style={{ color: 'var(--studio-ok-ink)' }}>
                    {learningNotice}
                  </div>
                )}
              </form>
            </div>

            {/* Bottom Action Bar: Approve + Per-Platform Publish */}
            <div className="space-y-2.5">
              {newChannel && (isReel || isTextOnly || imageCount > 0) && brandId && onSyncChannelDraft && <ChannelPostOptions key={post.id + ':' + activePlatformKey}
                brandId={brandId} postId={post.id} channel={activePlatformKey} sync={onSyncChannelDraft} />}
              {publishNotice && (newChannel || !(activePublishEntry?.status === 'unknown' && publishNotice.tone === 'warn')) && (
                <div
                  data-testid="publish-notice"
                  data-notice-tone={publishNotice.tone}
                  className="rounded-xl border px-3.5 py-2.5 text-xs"
                  style={
                    publishNotice.tone === 'published'
                      ? {
                          borderColor: 'var(--studio-ok-border)',
                          backgroundColor: 'var(--studio-ok-bg)',
                          color: 'var(--studio-ok-ink)',
                        }
                      : publishNotice.tone === 'failed'
                        ? {
                            borderColor: 'var(--studio-err-border)',
                            backgroundColor: 'var(--studio-err-bg)',
                            color: 'var(--studio-err-ink)',
                          }
                        : {
                            borderColor: 'var(--studio-warn-border)',
                            backgroundColor: 'var(--studio-warn-bg)',
                            color: 'var(--studio-warn-ink)',
                          }
                  }
                >
                  {publishNotice.message}
                </div>
              )}

              {!newChannel && activePublishEntry?.status === 'unknown' && (
                <div
                  data-testid="publish-unknown-box"
                  className="rounded-xl border px-3.5 py-3 text-xs space-y-2.5"
                  style={{
                    borderColor: 'var(--studio-warn-border)',
                    backgroundColor: 'var(--studio-warn-bg)',
                    color: 'var(--studio-warn-ink)',
                  }}
                >
                  <div>{unknownConfirmationMessage(activePlatformTab)}</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isPublishing}
                      onClick={() =>
                        void onConfirmUnknownPublish(activePlatformTab, true, publishVisuals())
                      }
                      className="px-3 py-1.5 rounded-lg text-[11px] font-semibold border"
                      style={{
                        borderColor: 'var(--studio-ok-border)',
                        backgroundColor: 'var(--studio-ok-bg)',
                        color: 'var(--studio-ok-ink)',
                      }}
                    >
                      It is live
                    </button>
                    <button
                      type="button"
                      disabled={isPublishing || !canApproveOrPublish}
                      onClick={() =>
                        void onConfirmUnknownPublish(activePlatformTab, false, publishVisuals())
                      }
                      className="px-3 py-1.5 rounded-lg text-[11px] font-semibold border disabled:opacity-45"
                      style={{
                        borderColor: 'var(--studio-border-strong)',
                        backgroundColor: 'var(--studio-surface)',
                        color: 'var(--studio-ink)',
                      }}
                    >
                      It is not live, try again
                    </button>
                  </div>
                </div>
              )}

              {pendingFutureConfirm && (
                <div
                  data-testid="future-date-confirm"
                  className="rounded-xl border px-3.5 py-3 text-xs space-y-2.5"
                  style={{
                    borderColor: 'var(--studio-warn-border)',
                    backgroundColor: 'var(--studio-warn-bg)',
                    color: 'var(--studio-warn-ink)',
                  }}
                >
                  <div>
                    This is planned for {formatPostDateShort(post.date)}. Publish to {activePlatformLabel} now?
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isPublishing || !canApproveOrPublish}
                      onClick={() => {
                        setPendingFutureConfirm(false)
                        void onPublishPost(activePlatformTab, publishVisuals())
                      }}
                      className="px-3 py-1.5 rounded-lg text-[11px] font-semibold"
                      style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
                    >
                      Publish now
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingFutureConfirm(false)}
                      className="px-3 py-1.5 rounded-lg text-[11px] font-medium border"
                      style={{
                        borderColor: 'var(--studio-border-strong)',
                        backgroundColor: 'var(--studio-surface)',
                        color: 'var(--studio-ink)',
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {approved && onSchedule && onCancelSchedule && activeCaption && activePublishEntry?.status !== 'published' && (
                <PublishSchedule
                  key={`${post.id}:${activePlatformTab}`}
                  platform={activePlatformTab}
                  defaultDate={post.date}
                  schedules={schedules}
                  disabled={!canApproveOrPublish || isPublishing}
                  onSchedule={(runAt) => onSchedule(activePlatformTab, runAt, publishVisuals())}
                  onCancel={onCancelSchedule}
                />
              )}
              <p className="text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                {isReel
                  ? post.reel ? `Publishes to ${activePlatformLabel} with the checked video.` : 'Approve this shoot sheet to save it for filming.'
                  : isTextOnly
                    ? `Publishes to ${activePlatformLabel} as text.`
                    : imageCount === 0 ? 'Your pictures are being prepared.'
                    : imageCount < sources.length ? `${activePlatformLabel} uses the cover picture. The download includes every slide.`
                    : `Publishes to ${activePlatformLabel} with ${imageCount} ${imageCount === 1 ? 'image' : 'images'}, as shown here.`}
              </p>

              {approved && activePublishEntry?.status !== 'published' && isPlatformConnected === false && (
                <div
                  data-testid="post-it-yourself-banner"
                  className="rounded-xl border px-3.5 py-3 text-xs space-y-2"
                  style={{
                    borderColor: 'var(--studio-ok-border)',
                    backgroundColor: 'var(--studio-ok-bg)',
                    color: 'var(--studio-ok-ink)',
                  }}
                >
                  <div className="font-semibold">Ready. Post it yourself</div>
                  <p className="opacity-85">
                    {activePlatformLabel} isn&apos;t connected yet. Copy the caption and download your files below.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="copy-post-caption-btn"
                      onClick={() => {
                        if (typeof navigator !== 'undefined' && navigator.clipboard && activeCaption) {
                          void navigator.clipboard.writeText(activeCaption)
                          setCopiedCaption(true)
                          setTimeout(() => setCopiedCaption(false), 2000)
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-semibold"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-ok-border)', color: 'var(--studio-ok-ink)' }}
                    >
                      <Copy className="w-3 h-3" /> {copiedCaption ? 'Copied' : 'Copy caption'}
                    </button>
                    {!isTextOnly && !isReel && imageCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void downloadPictures()}
                        disabled={downloading}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-ok-border)', color: 'var(--studio-ok-ink)' }}
                      >
                        <Download className="w-3 h-3" /> Download
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t" style={{ borderColor: 'var(--studio-border)' }}>
                <button
                  type="button"
                  data-testid="stage2-approve-btn"
                  disabled={!canApproveOrPublish || (approved && canApproveOrPublish)}
                  onClick={() => onApprovePost(publishVisuals())}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-semibold disabled:opacity-45 border"
                  style={
                    approved && canApproveOrPublish
                      ? {
                          borderColor: 'var(--studio-ok-border)',
                          backgroundColor: 'var(--studio-ok-bg)',
                          color: 'var(--studio-ok-ink)',
                        }
                      : {
                          backgroundColor: 'var(--studio-accent)',
                          color: 'var(--studio-accent-ink)',
                          borderColor: 'var(--studio-accent)',
                        }
                  }
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {approved && canApproveOrPublish
                    ? 'Approved'
                    : !produced ? 'Approve' : checkingNow ? 'Reviewing...' : 'Approve'}
                </button>

                {activeCaption && (
                  <div className="flex items-center gap-2">
                    {activePublishEntry?.status === 'published' ? (
                      <>
                        <span
                          role="status"
                          data-testid="stage2-publish-btn"
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs font-semibold opacity-80"
                          style={{
                            borderColor: 'var(--studio-ok-border)',
                            backgroundColor: 'var(--studio-ok-bg)',
                            color: 'var(--studio-ok-ink)',
                          }}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Posted on {activePlatformLabel}
                        </span>
                        {activePublishEntry.url && (
                          <a
                            href={activePublishEntry.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl border text-xs font-semibold hover:opacity-85"
                            style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink)' }}
                          >
                            View <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </>
                    ) : activePublishEntry?.status === 'publishing' || isPublishing ? (
                      <span
                        role="status"
                        data-testid="stage2-publish-btn"
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs font-semibold opacity-60"
                        style={{ borderColor: 'var(--studio-border-strong)' }}
                      >
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Posting...
                      </span>
                    ) : activePublishEntry?.status === 'unknown' ? null : (
                      <button
                        type="button"
                        data-testid="stage2-publish-btn"
                        disabled={!canApproveOrPublish || !activeCaption}
                        onClick={() => {
                          if (!canApproveOrPublish) return
                          if (isFuturePostDate(post.date)) {
                            setPendingFutureConfirm(true)
                            return
                          }
                          void onPublishPost(activePlatformTab, publishVisuals())
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs font-semibold hover:opacity-85 disabled:opacity-45"
                        style={{ borderColor: 'var(--studio-border-strong)' }}
                      >
                        <Send className="w-3.5 h-3.5" />
                        Post on {activePlatformLabel} now
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
