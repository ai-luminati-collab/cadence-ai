'use client'

import Link from 'next/link'

import { syncBrandsFromServer, useBrandStore } from '@/stores/brand'
import { readOffers, selectPhoto, selectedPrice, type OfferScene } from '@/lib/offers/catalog'
import { hasOfferClaims, offerOnPost, pickOfferQuestion, postOfferText } from '@/lib/offers/checks'
import { explainIssue } from '@/lib/owner-facts'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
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
  FileText,
} from 'lucide-react'
import { renderEditorialVisualSvgDataUrl, type EditorialLayout } from '@/lib/visual-renderer'
import { classifyDeliverableMode } from '@/lib/qc-gate'
import { buildHybridPhotoOverlayHtml, type ArtboardAspect } from '@/lib/code-visual-utils'
import { isScreenProductBrand, type FalEngineId } from '@/lib/fal-visual-router'
import { withClientTimeout } from '@/lib/client-timeout'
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
import { getVisibleCaption } from '@/lib/post-copy'
import type { PublishVisual } from '@/lib/publish-media'
import type { ScheduledPost } from '@/lib/schedule-contract'
import { ReelEditor } from '@/components/studio/ReelEditor'
import { ChannelPostOptions } from './PublishingChannels'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { isChannel } from '@/lib/channels/catalog'
import { PublishSchedule } from '@/components/studio/PublishSchedule'
import { generateCaptionOptionsAction, generateFalVisualAction } from '@/actions/agencySuite'
import { CodeArtboardPreview } from '@/components/studio/CodeArtboardPreview'
import type { CalendarPost, BrandVisualKit, VerifiedClaimItem } from '@/stores/brand'
import type { CarouselSlideItem } from '@/lib/specialist-agents'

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
  isVerifying?: boolean
  isPublishing?: boolean
  publishNotice?: PublishNoticeBanner | null
  learningNotice?: string | null
  savedReelReferences?: Array<{ id: string; url: string; note: string }>
  onClose: () => void
  onProduce: (revisionInstruction?: string, ownerInput?: boolean) => Promise<void>
  onVerifyPost: () => Promise<void>
  onUpdatePost: (patch: Partial<CalendarPost>, editSummary?: string) => void
  onApprovePost: () => void
  onRejectPost?: (reason: string) => void
  onPublishPost: (platform: string, visuals: PublishVisual[]) => Promise<void>
  onConfirmUnknownPublish: (platform: string, isLive: boolean, visuals: PublishVisual[]) => Promise<void>
  schedules?: ScheduledPost[]
  onSyncChannelDraft?: () => Promise<unknown>
  onSchedule?: (platform: string, runAt: string, visuals: PublishVisual[]) => Promise<string | null>
  onCancelSchedule?: (id: string) => Promise<string | null>
  onChatWithBlanc: (post: CalendarPost) => void
  onAddSavedReelRef: (url: string, note: string) => void
  onVerifyClaimIntoBank?: (claim: string) => void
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
  visualDirective = '',
  post,
  visualKit,
  approved,
  isProducing,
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
  onRejectPost,
  onPublishPost,
  onConfirmUnknownPublish,
  schedules = [],
  onSyncChannelDraft,
  onSchedule,
  onCancelSchedule,
  onAddSavedReelRef,
  onVerifyClaimIntoBank,
}: Stage2ProductionModalProps) {
  const isCarousel = post.format === 'Carousel'
  const isReel = post.format === 'Reel'
  const platforms = post.platforms && post.platforms.length > 0 ? post.platforms : [post.platform]
  const deliverableMode =
    post.deliverableMode ||
    classifyDeliverableMode({
      platform: post.platform,
      format: post.format,
      industry,
      hasUploadedPhoto: Boolean(post.uploadedPhotoUrl),
    })
  const isTextOnly = deliverableMode === 'text_only'
  const prefersLightTheme = /white space|clean white|clinical|bright|neutral|minimal light|daylight/i.test(
    `${visualDirective} ${visualKit?.externalBrief || ''}`
  )

  const [activeSlideIdx, setActiveSlideIdx] = useState(0)
  const [activePlatformTab, setActivePlatformTab] = useState(platforms[0] || post.platform)
  const [blancEditPrompt, setBlancEditPrompt] = useState('')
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
  const canApproveOrPublish = verifStatus === 'passed' && (!isReel || !supportsRenderedReel || Boolean(post.reel &&
    (post.reel.mode === 'template' && !post.reel.aiMade || post.reel.approvedAt)))
  const activePublishEntry = getEffectivePublishEntry(post, activePlatformTab)
  const activePlatformLabel = displayPlatformName(activePlatformTab)
  const firstIssue = post.verificationReport?.issues?.[0]
  const hasActionableIssues = hasActionableVerificationIssues(post.verificationReport)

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

  const codeAspect: ArtboardAspect = post.codeArtboardAspect || (post.platform.toLowerCase().includes('x') ? '16:9' : '4:5')
  const aspectRatioCss = codeAspect.replace(':', ' / ')
  const falEngine = 'auto' as FalEngineId
  const falPrompt = post.assetBrief || post.topic || ''
  const finalPhoto = post.generatedImageUrl || post.uploadedPhotoUrl
  const info = useBrandStore(state => brandId ? state.brands[brandId]?.brandInfo : undefined)
  const offer = offerOnPost(readOffers(info), post)
  const scenePlacement = 'in a setting'
  const [rejectionText, setRejectionText] = useState<string | null>(null)
  const [falGenerating, setFalGenerating] = useState(false)
  const [falError, setFalError] = useState<string | null>(null)

  const screenBrand = isScreenProductBrand(industry)
  const attachedFalRefs = useMemo(() => {
    // keep = a real photo the picture must show exactly; style = a look to learn from, never copied.
    const list: Array<{ id: string; label: string; url: string; kind: 'keep' | 'style' }> = []
    const isRaster = (u?: string) =>
      Boolean(u && (/^https?:\/\//i.test(u) || /^data:image\/(png|jpe?g|webp);base64,/i.test(u)))
    if (isRaster(post.uploadedPhotoUrl)) {
      list.push({ id: 'post_photo', label: 'Post Photo', url: post.uploadedPhotoUrl!, kind: 'keep' })
    }
    for (const shot of visualKit?.styleScreenshots || []) {
      if (isRaster(shot.dataUrl)) {
        list.push({ id: `style_${shot.id}`, label: `Style: ${shot.name}`, url: shot.dataUrl!, kind: 'style' })
      }
    }
    for (const shot of visualKit?.productShots || []) {
      if (isRaster(shot.dataUrl)) {
        // An app's "product shots" are screenshots: learn their look, never paste them in.
        list.push({ id: `prod_${shot.id}`, label: `Product: ${shot.name}`, url: shot.dataUrl!, kind: screenBrand ? 'style' : 'keep' })
      }
    }
    return list.slice(0, 6)
  }, [post.uploadedPhotoUrl, visualKit, screenBrand])

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const uploadedUrl = await compressAndUploadBrandImage(file, brandId, 1440)
    onUpdatePost({ uploadedPhotoUrl: uploadedUrl, generatedImageUrl: undefined, hybridOverlayEnabled: false, deliverableMode: 'type_editorial' }, 'Uploaded real brand photo')
  }

  async function requestScene(action: 'generate' | 'approve', sceneId?: string, prompt?: string) {
    const response = await fetch('/api/offers/scenes', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brandId, postId: post.id, action, sceneId, prompt: (prompt || falPrompt || post.topic).slice(0, 600), placement: scenePlacement,
        model: falEngine === 'gpt-image-2' || falEngine === 'nano-banana-2.1' ? falEngine : undefined }) })
    const result = await response.json() as { scene?: OfferScene; error?: string }
    if (!response.ok || !result.scene) throw new Error(result.error || 'The scene could not be checked.')
    return result.scene
  }
  async function applyScene(scene: OfferScene) {
    await syncBrandsFromServer()
    onUpdatePost({ generatedImageUrl: scene.url, generatedImageModel: scene.model, offerSceneId: scene.id, aiMadeVisual: scene.aiMade,
      hybridOverlayEnabled: false }, scene.aiMade ? 'Applied an approved AI scene' : 'Applied the real photo layout')
  }


  /** Makes the post's picture. `direction` is what the owner asked for in the edit box. */
  const handleGenerateFalVisual = async (direction?: string) => {
    if (falGenerating) return
    setFalGenerating(true)
    setFalError(null)
    const subject = `${falPrompt}${direction ? `\nThe owner asked for: ${direction}` : ''}`
    try {
      if (offer && brandId) {
        // The product check runs on the server; a scene that passes is used without asking the owner.
        const scene = await requestScene('generate', undefined, subject)
        await applyScene(scene.approvedAt ? scene : await requestScene('approve', scene.id))
        return
      }
      const res = await withClientTimeout(
        generateFalVisualAction({
          brandId,
          brandName,
          industry,
          subjectPrompt: subject,
          requestedEngine: falEngine,
          aspect: codeAspect,
          visualKit,
          referenceImageUrls: attachedFalRefs.filter(ref => ref.kind === 'keep').map(ref => ref.url),
          styleReferenceUrls: attachedFalRefs.filter(ref => ref.kind === 'style').map(ref => ref.url),
          post: { platform: post.platform, format: post.format, topic: falPrompt,
            caption: post.outerCaption, headline: post.innerCopyHeadline, concept: post.conceptSummary, pillar: post.pillar },
          hasProductPhotos: attachedFalRefs.some(ref => ref.id.startsWith('prod_') && ref.kind === 'keep'),
          preferTextFree: true,
        }),
        110000,
        'The picture took too long. Please retry.'
      )
      if (!res.success || !res.data) {
        setFalError(res.error || 'Could not generate fal.ai visual right now.')
        return
      }
      onUpdatePost(
        {
          generatedImageUrl: res.data.imageUrl,
          generatedImageModel: res.data.engineLabel,
          hybridOverlayEnabled: false,
        },
        `Generated visual via ${res.data.engineLabel}`
      )
    } catch (err) {
      setFalError(err instanceof Error ? err.message : 'Could not reach fal.ai right now. Please retry.')
    } finally {
      setFalGenerating(false)
    }
  }

  const layout: EditorialLayout = post.visualLayout || (isCarousel ? 'carousel_cover' : 'editorial_proof')
  const slides: CarouselSlideItem[] = useMemo(() => {
    if (post.carouselSlides && post.carouselSlides.length > 0) return post.carouselSlides
    if (!isCarousel) return []
    return [
      {
        slideNum: 1,
        headline: post.innerCopyHeadline || post.topic,
        body: post.innerCopySubcopy || post.conceptSummary || 'Swipe to see the full breakdown.',
        visualNote: 'High-contrast cover slide',
      },
    ]
  }, [post.carouselSlides, isCarousel, post.innerCopyHeadline, post.topic, post.innerCopySubcopy, post.conceptSummary])


  const renderSlide = useCallback(
    (idx: number) => {
      const slide = isCarousel ? slides[idx] || slides[0] : undefined
      return renderEditorialVisualSvgDataUrl({
        brandName,
        platform: activePlatformTab,
        format: isCarousel ? `Slide ${idx + 1}/${Math.max(1, slides.length)}` : post.format,
        slide: isCarousel ? { number: idx + 1, total: Math.max(1, slides.length) } : undefined,
        pillar: post.pillar,
        bucketName: post.bucketName,
        headline: (slide ? slide.headline : post.innerCopyHeadline || post.topic).slice(0, 110),
        subcopy: (slide ? slide.body : post.innerCopySubcopy || post.conceptSummary || '').slice(0, 175),
        logoDataUrl: visualKit?.logoDataUrl,
        logoName: visualKit?.logoName,
        layout: isCarousel && idx > 0 ? 'editorial_proof' : layout,
        aspect: activePlatformKey === 'pinterest' ? '9:16' : activePlatformKey === 'instagram' ? '4:5' : '1:1',
        theme: prefersLightTheme ? 'white' : 'black',
      })
    },
    [
      isCarousel, slides, brandName, activePlatformTab, activePlatformKey, post.format, post.pillar, post.bucketName, post.innerCopyHeadline,
      post.topic, post.innerCopySubcopy, post.conceptSummary, visualKit?.logoDataUrl, visualKit?.logoName, layout, prefersLightTheme,
    ]
  )
  const renderedVisualUrl = useMemo(() => renderSlide(activeSlideIdx), [renderSlide, activeSlideIdx])

  /** Exactly the pictures this screen shows, in order. The first is the open tab's visual. */
  const publishVisuals = (): PublishVisual[] => {
    if (isReel || isTextOnly) return []
    const photo = finalPhoto
    if (offer && photo && /^https:\/\//i.test(photo)) return [{ src: photo, useOriginal: true }]
    const first: PublishVisual = photo
      ? post.hybridOverlayEnabled
        ? {
            html: buildHybridPhotoOverlayHtml({
              photoUrl: photo, brandName, platform: post.platform, format: post.format, pillar: post.pillar,
              headline: post.innerCopyHeadline || post.topic, subcopy: post.innerCopySubcopy || '', aspect: codeAspect, logoDataUrl: visualKit?.logoDataUrl,
            }).html,
            aspect: codeAspect,
          }
        : { src: photo }
      : post.codeArtboardHtml
        ? { html: post.codeArtboardHtml, aspect: post.codeArtboardAspect || codeAspect }
        : { src: renderSlide(0) }
    const rest = isCarousel ? slides.slice(1).map((_, i): PublishVisual => ({ src: renderSlide(i + 1) })) : []
    return [first, ...rest]
  }
  const imageCount = isReel || isTextOnly ? 0 : isCarousel ? Math.max(1, slides.length) : 1

  const activeCaption = getVisibleCaption(post, activePlatformTab)
  const produced = Boolean(post.stage2Ready || activeCaption)
  const textKey = `${post.id}:${computePostTextFingerprint(post)}`
  const checkingNow = isVerifying || autoFixing || (isProducing && produced) ||
    ((verifStatus === 'stale' || verifStatus === 'unavailable') && !autoStarted.has(`check:${textKey}`))

  // 1. Opening a post that is not made yet makes it.
  useEffect(() => {
    if (produced || isProducing || post.pendingQuestions?.length || post.productionStatus === 'producing' || post.productionStatus === 'failed') return
    if (startOnce(`produce:${post.id}`)) void onProduce()
  }, [produced, isProducing, post.pendingQuestions, post.productionStatus, post.id, onProduce])

  // 2. A made post gets its picture without anyone asking.
  useEffect(() => {
    if (!produced || isReel || isTextOnly || finalPhoto || post.codeArtboardHtml || falGenerating || isProducing) return
    if (startOnce(`picture:${post.id}`)) void handleGenerateFalVisual()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per post; the handler reads the latest post itself
  }, [produced, isReel, isTextOnly, finalPhoto, post.codeArtboardHtml, falGenerating, isProducing, post.id])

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
      generateCaptionOptionsAction({ brandId, brandName, industry, tone: info?.tone, platform: activePlatformTab, format: post.format,
        topic: post.topic, caption: activeCaption })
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

  /** Swaps in another version; the current caption becomes one of the options, so nothing is lost. */
  function pickCaptionOption(idx: number) {
    const options = [...(post.captionOptions || [])]
    const chosen = options[idx]
    if (!chosen) return
    options[idx] = activeCaption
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



  const handleRunBlancEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!blancEditPrompt.trim() || isProducing) return
    const instruction = blancEditPrompt.trim()
    setBlancEditPrompt('')
    // One box steers everything: picture requests remake the picture, everything else rewrites the copy.
    const aboutPicture = !isReel && !isTextOnly && PICTURE_WORDS.test(instruction)
    if (aboutPicture) {
      await handleGenerateFalVisual(instruction)
      if (!COPY_WORDS.test(instruction)) return
    }
    onUpdatePost({ captionOptions: [] })
    await onProduce(instruction, true)
  }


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
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/80 backdrop-blur-sm"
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
        <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* LEFT COLUMN: Visual / Carousel Slides / Reel Shoot Sheet */}
          <div className="lg:col-span-6 space-y-4">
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
                      No verified Reel link saved yet. Run Growth Intelligence or click &quot;Save a Reel link you like&quot; above. BLANC never invents fake links.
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
                        {post.reelShootSheet.shots.map((shot, idx) => (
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
                        <div><strong>Setup:</strong> {post.reelShootSheet.shootSpecs.locationAndLighting}</div>
                        <div><strong>Framing:</strong> {post.reelShootSheet.shootSpecs.framingAndMovement}</div>
                        <div><strong>Pacing:</strong> {post.reelShootSheet.shootSpecs.editingPace}</div>
                      </div>
                      <div className="rounded-xl border p-3 space-y-1" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}>
                        <div className="font-mono text-[10px] uppercase opacity-60">Audio &amp; Music</div>
                        <div><strong>Voice:</strong> {post.reelShootSheet.audioDirection.voiceoverStyle}</div>
                        <div><strong>Music:</strong> {post.reelShootSheet.audioDirection.musicVibe}</div>
                        <div><strong>Mix:</strong> {post.reelShootSheet.audioDirection.balanceNote}</div>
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
                      {isProducing ? 'Producing Reel Sheet...' : 'Generate Reel Sheet & Caption'}
                    </button>
                  </div>
                )}
              </div>
            ) : isTextOnly ? (
              /* TEXT-ONLY DELIVERABLE (X Thread or LinkedIn Text Post, no forced graphic card) */
              <div
                className="rounded-2xl border p-5 space-y-4"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold">
                    <FileText className="w-4 h-4" /> Native {post.platform} {post.format} Preview
                  </div>
                  <button
                    type="button"
                    onClick={() => void onProduce()}
                    disabled={isProducing}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium"
                    style={{ borderColor: 'var(--studio-border-strong)' }}
                  >
                    {isProducing ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                    {post.stage2Ready ? 'Regenerate' : 'Generate'}
                  </button>
                </div>
                <div className="rounded-xl border p-4 space-y-2.5" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}>
                  <div className="flex items-center justify-between text-[11px] font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                    <span>{brandName} · {post.platform}</span>
                    <span>Text-Only Format (No Graphic Required)</span>
                  </div>
                  <div className="text-xs leading-relaxed whitespace-pre-wrap">
                    {activeCaption || 'Click Generate to write this text-native post.'}
                  </div>
                </div>
                {post.cta && (
                  <div className="text-[11px] font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                    Target CTA: {post.cta}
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
                  {activeSlideIdx > 0 ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={renderedVisualUrl} alt={post.topic} className="w-full h-auto block" />
                  ) : finalPhoto ? (
                    post.hybridOverlayEnabled ? (
                      <CodeArtboardPreview
                        html={buildHybridPhotoOverlayHtml({
                          photoUrl: finalPhoto, brandName, platform: post.platform, format: post.format, pillar: post.pillar,
                          headline: post.innerCopyHeadline || post.topic, subcopy: post.innerCopySubcopy || '', aspect: codeAspect,
                          logoDataUrl: visualKit?.logoDataUrl,
                        }).html}
                        aspect={codeAspect}
                        title={post.topic}
                        showCodeToggle={false}
                      />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={finalPhoto} alt={post.topic} className="w-full h-auto block" />
                    )
                  ) : post.codeArtboardHtml ? (
                    <CodeArtboardPreview html={post.codeArtboardHtml} aspect={post.codeArtboardAspect || codeAspect} title={post.topic} showCodeToggle={false} />
                  ) : falGenerating || isProducing ? (
                    <div className="flex flex-col items-center justify-center gap-2 text-xs" style={{ aspectRatio: aspectRatioCss, color: 'var(--studio-ink-muted)' }}>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      {isProducing ? 'BLANC is writing the post...' : 'BLANC is making the picture...'}
                    </div>
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={renderedVisualUrl} alt={post.topic} className="w-full h-auto block" />
                  )}
                  {falGenerating && activeSlideIdx === 0 && (finalPhoto || post.codeArtboardHtml) && (
                    <div className="absolute inset-0 flex items-center justify-center gap-2 text-xs bg-black/55 text-white">
                      <Loader2 className="w-4 h-4 animate-spin" /> Making a new picture...
                    </div>
                  )}
                </div>

                {isCarousel && slides.length > 1 && (
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {slides.map((s, idx) => (
                      <button
                        key={s.slideNum}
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

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                  <button
                    type="button"
                    disabled={falGenerating || isProducing}
                    onClick={() => void handleGenerateFalVisual()}
                    className="inline-flex items-center gap-1 underline disabled:opacity-50"
                  >
                    <RefreshCw className="w-3 h-3" /> New picture
                  </button>
                  <label className="inline-flex items-center gap-1 underline cursor-pointer">
                    <Upload className="w-3 h-3" /> Use my own photo
                    <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                  </label>
                </div>
                {falError && <p className="text-xs" style={{ color: 'var(--studio-warn-ink)' }}>{falError}</p>}
              </div>
            )}
          </div>

          {/* RIGHT COLUMN: ONLY Outer Caption + Edit with BLANC + Approve/Publish */}
          <div className="lg:col-span-6 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div
                className="rounded-2xl border p-5 space-y-3"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Caption</span>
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
                    {isProducing ? (
                      <p className="inline-flex items-center gap-2 text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> BLANC is writing the post...
                      </p>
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
                  <textarea
                    rows={10}
                    value={activeCaption}
                    onChange={(e) => handleCaptionChange(e.target.value)}
                    className="w-full rounded-xl border px-3.5 py-3 text-xs leading-relaxed focus:outline-none"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  />
                )}

                {produced && activeCaption && (optionsLoading || (post.captionOptions?.length || 0) > 0) && (
                  <div className="space-y-1.5 pt-2 border-t" style={{ borderColor: 'var(--studio-border)' }}>
                    <div className="inline-flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                      {optionsLoading && <Loader2 className="w-3 h-3 animate-spin" />}
                      {optionsLoading ? 'Writing other versions...' : 'Other versions. Click one to use it.'}
                    </div>
                    {(post.captionOptions || []).map((option, idx) => (
                      <button
                        key={`${idx}:${option.slice(0, 24)}`}
                        type="button"
                        onClick={() => pickCaptionOption(idx)}
                        className="block w-full text-left rounded-xl border px-3 py-2 text-xs leading-relaxed hover:opacity-85"
                        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                      >
                        <span className="line-clamp-3 whitespace-pre-wrap">{option}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {produced && verifStatus !== 'passed' && (
                <div className="text-xs space-y-1.5" style={{ color: 'var(--studio-ink-muted)' }}>
                  {checkingNow ? (
                    <p className="inline-flex items-center gap-1.5"><Loader2 className="w-3 h-3 animate-spin" /> BLANC is checking the post before it can go out.</p>
                  ) : verifStatus === 'blocked' && firstIssue ? (
                    <p>
                      BLANC could not fix this on its own: {explainIssue(firstIssue)} Tell it what to change below.
                      {onVerifyClaimIntoBank && firstIssue.category === 'unsupported_claim' && firstIssue.phrase && (
                        <button type="button" className="ml-1.5 underline" style={{ color: 'var(--studio-ok-ink)' }}
                          onClick={() => onVerifyClaimIntoBank(firstIssue.phrase)}>It is true</button>
                      )}
                    </p>
                  ) : verifStatus !== 'blocked' ? (
                    <p>
                      The check could not run.
                      <button type="button" className="ml-1.5 underline" onClick={() => void onVerifyPost()}>Try again</button>
                    </p>
                  ) : null}
                </div>
              )}

              {post.holdReason && <p>I held the original request. {post.holdReason} {verifStatus === 'passed' ? 'This draft is a replacement.' : 'This draft is still on hold.'}</p>}
              {(!post.offerSelection && (activePlatformKey === 'pinterest' || activePlatformKey === 'google_business_profile' || post.pendingQuestions?.includes(pickOfferQuestion) || post.verificationReport?.mediaHasOfferClaims || hasOfferClaims(postOfferText(post)) || isReel && readOffers(info).length > 0)) && (
                <label className="block text-sm">
                  {pickOfferQuestion}
                  <select className="ml-2 rounded border p-1" value="" onChange={event => {
                    const option = readOffers(info).find(item => item.id === event.target.value)
                    if (!option) return
                    const photo = selectPhoto(option)
                    onUpdatePost({ offerSelection: { offerId: option.id, photoId: photo?.id, price: selectedPrice(option) },
                      uploadedPhotoUrl: photo?.url, pendingQuestions: [], stage1Approved: false, verificationReport: undefined })
                  }}>
                    <option value="">Select an offer</option>
                    {readOffers(info).filter(item => item.confirmedAt && !item.removedAt).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                  {!readOffers(info).some(item => item.confirmedAt && !item.removedAt) && <Link href="/offers" className="ml-2 underline">Add an Offer card</Link>}
                </label>
              )}
              {post.pendingQuestions?.length && !post.pendingQuestions.includes(pickOfferQuestion) ? (
                <p role="status">BLANC: {post.pendingQuestions.join(' ')} Reply below or type “skip”.</p>
              ) : post.needsDetails ? <p>{post.automaticMissingFacts?.length ? 'Missing: ' + post.automaticMissingFacts.join(', ') : 'Needs details'}</p> : null}
              <form
                onSubmit={handleRunBlancEdit}
                className="rounded-2xl border p-4 space-y-2"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
              >
                <div className="text-xs font-semibold">Tell BLANC what to change</div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={blancEditPrompt}
                    onChange={(e) => setBlancEditPrompt(e.target.value)}
                    placeholder="e.g. shorter caption, a warmer picture, a softer first line"
                    className="flex-1 rounded-xl border px-3 py-2 text-xs focus:outline-none"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  />
                  <button
                    type="submit"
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
              {newChannel && brandId && onSyncChannelDraft && <ChannelPostOptions key={post.id + ':' + activePlatformKey}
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

              {onSchedule && onCancelSchedule && activeCaption && activePublishEntry?.status !== 'published' && (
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
                  ? post.reel ? `Publishes to ${activePlatformLabel} with the checked video.` : 'Render and check the reel before publishing.'
                  : imageCount === 0
                    ? `Publishes to ${activePlatformLabel} as text.`
                    : `Publishes to ${activePlatformLabel} with ${imageCount} ${imageCount === 1 ? 'image' : 'images'}, as shown here.`}
              </p>

              {onRejectPost && !approved && activePublishEntry?.status !== 'published' && post.stage2Ready && <div className="space-y-2">
                {rejectionText === null ? <button type="button" className="text-xs underline" onClick={() => setRejectionText('')}>Reject with a reason</button>
                  : <><label className="block text-xs">Why are you rejecting this draft?<textarea className="mt-1 block w-full rounded border bg-transparent p-2" value={rejectionText}
                      maxLength={400} onChange={event => setRejectionText(event.target.value)} /></label>
                    <button type="button" className="mr-3 text-xs underline" disabled={!rejectionText.trim()} onClick={() => { onRejectPost(rejectionText); setRejectionText(null) }}>Save rejection</button>
                    <button type="button" className="text-xs underline" onClick={() => setRejectionText(null)}>Cancel</button></>}
              </div>}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t" style={{ borderColor: 'var(--studio-border)' }}>
                <button
                  type="button"
                  data-testid="stage2-approve-btn"
                  disabled={!canApproveOrPublish || (approved && canApproveOrPublish)}
                  onClick={onApprovePost}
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
                    ? 'Approved for Publishing'
                    : !canApproveOrPublish
                      ? checkingNow ? 'Checking...' : 'Approve'
                      : 'Approve This Post'}
                </button>

                {activeCaption && (
                  <div className="flex items-center gap-2">
                    {activePublishEntry?.status === 'published' ? (
                      <>
                        <button
                          type="button"
                          data-testid="stage2-publish-btn"
                          disabled
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs font-semibold opacity-80 cursor-default"
                          style={{
                            borderColor: 'var(--studio-ok-border)',
                            backgroundColor: 'var(--studio-ok-bg)',
                            color: 'var(--studio-ok-ink)',
                          }}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Published to {activePlatformLabel}
                        </button>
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
                      <button
                        type="button"
                        data-testid="stage2-publish-btn"
                        disabled
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs font-semibold opacity-60 cursor-wait"
                        style={{ borderColor: 'var(--studio-border-strong)' }}
                      >
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Publishing...
                      </button>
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
                        Publish to {activePlatformLabel}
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
