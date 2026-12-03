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
  Image as ImageIcon,
  MessageSquare,
  ShieldCheck,
  AlertTriangle,
  Upload,
  FileText,
  ChevronDown,
  ChevronUp,
  Code2,
  Wand2,
} from 'lucide-react'
import { renderEditorialVisualSvgDataUrl, type EditorialLayout } from '@/lib/visual-renderer'
import { classifyDeliverableMode } from '@/lib/qc-gate'
import { buildHybridPhotoOverlayHtml, type ArtboardAspect } from '@/lib/code-visual-utils'
import { FAL_ENGINE_CATALOG, isScreenProductBrand, type FalEngineId } from '@/lib/fal-visual-router'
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
  getVerificationLabel,
  getVerificationStatus,
  hasActionableVerificationIssues,
  markVerificationStale,
} from '@/lib/verification-status'
import { getVisibleCaption } from '@/lib/post-copy'
import type { PublishVisual } from '@/lib/publish-media'
import type { ScheduledPost } from '@/lib/schedule-contract'
import { ItemFeedback } from './ItemFeedback'
import { ReelEditor } from '@/components/studio/ReelEditor'
import { ChannelPostOptions } from './PublishingChannels'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { isChannel } from '@/lib/channels/catalog'
import { PublishSchedule } from '@/components/studio/PublishSchedule'
import { generateBespokeCodeVisualAction, generateFalVisualAction } from '@/actions/agencySuite'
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

const LAYOUT_OPTIONS: Array<{ id: EditorialLayout; label: string }> = [
  { id: 'editorial_proof', label: 'Editorial Proof' },
  { id: 'comparison_split', label: 'Comparison Split' },
  { id: 'carousel_cover', label: 'Carousel Cover' },
  { id: 'metric_receipt', label: 'Metric Receipt' },
]

export function Stage2ProductionModal({
  brandId,
  brandName,
  industry = '',
  visualDirective = '',
  post,
  visualKit,
  claimBank = [],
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
  onChatWithBlanc,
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
  const isPhotoRequired = deliverableMode === 'photo_required' && !post.uploadedPhotoUrl && !post.generatedImageUrl
  const prefersLightTheme = /white space|clean white|clinical|bright|neutral|minimal light|daylight/i.test(
    `${visualDirective} ${visualKit?.externalBrief || ''}`
  )

  const [activeSlideIdx, setActiveSlideIdx] = useState(0)
  const [activePlatformTab, setActivePlatformTab] = useState(platforms[0] || post.platform)
  const [blancEditPrompt, setBlancEditPrompt] = useState('')
  const [autoFixing, setAutoFixing] = useState(false)
  const [autoFixNotice, setAutoFixNotice] = useState<string | null>(null)
  const [showVerificationDetails, setShowVerificationDetails] = useState(true)
  const [pendingFutureConfirm, setPendingFutureConfirm] = useState(false)
  const [newReelUrl, setNewReelUrl] = useState('')
  const [newReelNote, setNewReelNote] = useState('')
  const [addingReelRef, setAddingReelRef] = useState(false)
  const [showTypePlaceholder, setShowTypePlaceholder] = useState(false)

  const verifStatus = getVerificationStatus(post)
  const activePlatformKey = normalizePublishPlatformKey(activePlatformTab)
  const newChannel = isChannel(activePlatformKey)
  const supportsRenderedReel = ['instagram', 'facebook', 'linkedin', 'tiktok', 'youtube', 'pinterest'].includes(normalizePublishPlatformKey(post.platform))
  const canApproveOrPublish = verifStatus === 'passed' && (!isReel || !supportsRenderedReel || Boolean(post.reel &&
    (post.reel.mode === 'template' && !post.reel.aiMade || post.reel.approvedAt)))
  const activePublishEntry = getEffectivePublishEntry(post, activePlatformTab)
  const activePlatformLabel = displayPlatformName(activePlatformTab)
  const issueCount = post.verificationReport?.issues.length || 0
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
    setShowVerificationDetails(false)
    setAutoFixNotice(null)
    setPendingFutureConfirm(false)
  }, [post.id, activePlatformTab])

  // Phase 2: 3-Tier Visual Studio state (Code Artboard | AI Photo fal.ai | Real Photo / Hybrid)
  const [visualTierTab, setVisualTierTab] = useState<'code' | 'fal' | 'photo'>(() =>
    post.codeArtboardHtml ? 'code' : post.generatedImageUrl ? 'fal' : isPhotoRequired || post.uploadedPhotoUrl ? 'photo' : 'code'
  )
  const [codeAspect, setCodeAspect] = useState<ArtboardAspect>(
    post.codeArtboardAspect || (post.platform.toLowerCase().includes('x') ? '16:9' : '4:5')
  )
  const [codeEditPrompt, setCodeEditPrompt] = useState('')
  const [codeGenerating, setCodeGenerating] = useState(false)
  const [codeError, setCodeError] = useState<string | null>(null)

  const [falEngine, setFalEngine] = useState<FalEngineId>('auto')
  const [falPrompt, setFalPrompt] = useState(post.assetBrief || post.topic || '')
  const [falTextFree, setFalTextFree] = useState(true)
  const info = useBrandStore(state => brandId ? state.brands[brandId]?.brandInfo : undefined)
  const offer = offerOnPost(readOffers(info), post)
  const offerSceneKey = `${brandId || ''}:${post.id}:${offer?.id || ''}`
  const [sceneCandidate, setSceneCandidate] = useState<{ key: string; scene: OfferScene } | null>(null)
  const [scenePlacement, setScenePlacement] = useState<'worn' | 'held' | 'in use' | 'in a setting'>('in a setting')
  const [rejectionText, setRejectionText] = useState<string | null>(null)
  const [falGenerating, setFalGenerating] = useState(false)
  const [falError, setFalError] = useState<string | null>(null)
  const [extraFalRefs, setExtraFalRefs] = useState<Array<{ id: string; name: string; dataUrl: string }>>([])

  const screenBrand = isScreenProductBrand(industry)
  const attachedFalRefs = useMemo(() => {
    // keep = a real photo the picture must show exactly; style = a look to learn from, never copied.
    const list: Array<{ id: string; label: string; url: string; kind: 'keep' | 'style' }> = []
    const isRaster = (u?: string) =>
      Boolean(u && (/^https?:\/\//i.test(u) || /^data:image\/(png|jpe?g|webp);base64,/i.test(u)))
    if (isRaster(post.uploadedPhotoUrl)) {
      list.push({ id: 'post_photo', label: 'Post Photo', url: post.uploadedPhotoUrl!, kind: 'keep' })
    }
    for (const ref of extraFalRefs) {
      if (isRaster(ref.dataUrl)) {
        list.push({ id: ref.id, label: ref.name, url: ref.dataUrl, kind: 'style' })
      }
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
  }, [post.uploadedPhotoUrl, extraFalRefs, visualKit, screenBrand])

  const handleAddFalReferenceFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 4)
    if (files.length === 0) return
    const uploaded = await Promise.all(
      files.map(async (file, idx) => ({
        id: `fal_ref_${Date.now()}_${idx}`,
        name: file.name,
        dataUrl: await compressAndUploadBrandImage(file, brandId, 1280),
      }))
    )
    setExtraFalRefs((prev) => [...prev, ...uploaded].slice(0, 4))
  }

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const uploadedUrl = await compressAndUploadBrandImage(file, brandId, 1440)
    onUpdatePost({ uploadedPhotoUrl: uploadedUrl, deliverableMode: 'type_editorial' }, 'Uploaded real brand photo')
    setVisualTierTab('photo')
  }

  const handleGenerateCodeArtboard = async (editInstruction?: string) => {
    if (codeGenerating) return
    setCodeGenerating(true)
    setCodeError(null)
    try {
      const res = await withClientTimeout(
        generateBespokeCodeVisualAction({
          brandId,
          brandName,
          industry,
          platform: post.platform,
          format: post.format,
          pillar: post.pillar,
          topic: post.topic,
          headline: post.innerCopyHeadline || post.topic,
          subcopy: post.innerCopySubcopy || post.conceptSummary || '',
          caption: post.outerCaption || '',
          aspect: codeAspect,
          visualKit,
          claimBank,
          existingHtml: editInstruction ? post.codeArtboardHtml : undefined,
          editInstruction,
        }),
        90000,
        'The design took too long. Please retry.'
      )
      if (!res.success || !res.data) {
        setCodeError(res.error || 'Could not generate bespoke code artboard right now.')
        return
      }
      onUpdatePost(
        {
          codeArtboardHtml: res.data.html,
          codeArtboardAspect: res.data.aspect,
          codeArtboardDesignType: res.data.designType,
        },
        editInstruction ? `Edited bespoke code artboard (${editInstruction.slice(0, 50)})` : `Generated ${res.data.designType} code artboard`
      )
      setCodeEditPrompt('')
      setVisualTierTab('code')
    } catch {
      setCodeError('Could not reach BLANC Design-to-Code specialist. Please retry.')
    } finally {
      setCodeGenerating(false)
    }
  }

  async function requestScene(action: 'generate' | 'approve', sceneId?: string) {
    const response = await fetch('/api/offers/scenes', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brandId, postId: post.id, action, sceneId, prompt: (falPrompt || post.topic).slice(0, 600), placement: scenePlacement,
        model: falEngine === 'gpt-image-2' || falEngine === 'nano-banana-2.1' ? falEngine : undefined }) })
    const result = await response.json() as { scene?: OfferScene; error?: string }
    if (!response.ok || !result.scene) throw new Error(result.error || 'The scene could not be checked.')
    return result.scene
  }
  async function applyScene(scene: OfferScene) {
    await syncBrandsFromServer()
    onUpdatePost({ generatedImageUrl: scene.url, generatedImageModel: scene.model, offerSceneId: scene.id, aiMadeVisual: scene.aiMade,
      hybridOverlayEnabled: false }, scene.aiMade ? 'Applied an approved AI scene' : 'Applied the real photo layout')
    setSceneCandidate(null)
    setVisualTierTab('fal')
  }
  async function approveScene(sceneId: string) {
    setFalGenerating(true)
    setFalError(null)
    try { await applyScene(await requestScene('approve', sceneId)) }
    catch (err) { setFalError(err instanceof Error ? err.message : 'The scene could not be saved.') }
    finally { setFalGenerating(false) }
  }

  const handleGenerateFalVisual = async () => {
    if (falGenerating) return
    setFalGenerating(true)
    setFalError(null)
    try {
      if (offer && brandId) {
        const scene = await requestScene('generate')
        if (scene.approvedAt) await applyScene(scene)
        else setSceneCandidate({ key: offerSceneKey, scene })
        return
      }
      const res = await withClientTimeout(
        generateFalVisualAction({
          brandId,
          brandName,
          industry,
          subjectPrompt: falPrompt.trim() || post.assetBrief || post.topic,
          requestedEngine: falEngine,
          aspect: codeAspect,
          visualKit,
          referenceImageUrls: attachedFalRefs.filter(ref => ref.kind === 'keep').map(ref => ref.url),
          styleReferenceUrls: attachedFalRefs.filter(ref => ref.kind === 'style').map(ref => ref.url),
          post: { platform: post.platform, format: post.format, topic: falPrompt.trim() || post.assetBrief || post.topic,
            caption: post.outerCaption, headline: post.innerCopyHeadline, concept: post.conceptSummary, pillar: post.pillar },
          hasProductPhotos: attachedFalRefs.some(ref => ref.id.startsWith('prod_') && ref.kind === 'keep'),
          preferTextFree: falTextFree,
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
        },
        `Generated visual via ${res.data.engineLabel}`
      )
      setVisualTierTab('fal')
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

  const currentSlide = slides[activeSlideIdx] || slides[0]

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
    const photo = visualTierTab === 'photo' ? post.uploadedPhotoUrl : visualTierTab === 'fal' ? post.generatedImageUrl : undefined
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
      : visualTierTab === 'code' && post.codeArtboardHtml
        ? { html: post.codeArtboardHtml, aspect: post.codeArtboardAspect || codeAspect }
        : { src: renderSlide(0) }
    const rest = isCarousel ? slides.slice(1).map((_, i): PublishVisual => ({ src: renderSlide(i + 1) })) : []
    return [first, ...rest]
  }
  const imageCount = isReel || isTextOnly ? 0 : isCarousel ? Math.max(1, slides.length) : 1

  const activeCaption = getVisibleCaption(post, activePlatformTab)

  const handleCaptionChange = (nextVal: string) => {
    const nextMap = { ...(post.platformCaptions || {}), [activePlatformTab]: nextVal }
    onUpdatePost(
      {
        outerCaption: activePlatformTab === post.platform ? nextVal : post.outerCaption || nextVal,
        platformCaptions: nextMap,
        qcPassed: false,
        verificationReport: markVerificationStale(post.verificationReport),
      },
      'Edited outer caption'
    )
  }

  const handleSlideFieldChange = (field: 'headline' | 'body', value: string) => {
    const nextSlides = slides.map((s, i) => (i === activeSlideIdx ? { ...s, [field]: value } : s))
    onUpdatePost(
      {
        carouselSlides: nextSlides,
        ...(activeSlideIdx === 0 && field === 'headline' ? { innerCopyHeadline: value } : {}),
        ...(activeSlideIdx === 0 && field === 'body' ? { innerCopySubcopy: value } : {}),
        qcPassed: false,
        verificationReport: markVerificationStale(post.verificationReport),
      },
      `Edited Slide ${activeSlideIdx + 1} ${field}`
    )
  }

  const handleRunBlancEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!blancEditPrompt.trim() || isProducing) return
    const instruction = blancEditPrompt
    setBlancEditPrompt('')
    await onProduce(instruction, true)
  }

  const handleRunVerificationCheck = async () => {
    if (isProducing || isVerifying || autoFixing) return
    setAutoFixNotice(null)
    await onVerifyPost()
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
              onClick={() => onChatWithBlanc(post)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium hover:opacity-85"
              style={{ borderColor: 'var(--studio-border-strong)' }}
            >
              <MessageSquare className="w-3.5 h-3.5" /> Chat with BLANC
            </button>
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

        {/* Clean 2-Column Production Body: Left = Asset + Inner Copy | Right = Outer Caption + Edit + Approve */}
        <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* LEFT COLUMN: Visual / Carousel Slides / Reel Shoot Sheet */}
          <div className="lg:col-span-6 space-y-4">
            {brandId && (post.stage2Ready || activeCaption) && <ItemFeedback key={post.id} brandId={brandId} kind="draft" subject={post.id} />}
            {brandId && supportsRenderedReel && <ReelEditor key={brandId + post.id} brandId={brandId} post={post}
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
            ) : isPhotoRequired && !showTypePlaceholder ? (
              /* HONEST PHOTO-REQUIRED CONCEPT (Food, Skincare packaging, Hospitality properties) */
              <div
                className="rounded-2xl border p-5 space-y-4"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--studio-warn-ink)' }}>
                    <ImageIcon className="w-4 h-4" /> Real Brand Photo Required ({post.format})
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowTypePlaceholder(true)}
                    className="text-[11px] underline opacity-75 hover:opacity-100"
                  >
                    Preview Type-Only Placeholder
                  </button>
                </div>
                <div
                  className="rounded-xl border border-dashed p-5 space-y-3"
                  style={{ borderColor: 'var(--studio-warn-border)', backgroundColor: 'var(--studio-warn-bg)' }}
                >
                  <div className="text-[11px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-warn-ink)' }}>
                    Shot / Asset Brief (Do Not Publish a Generic Text Card)
                  </div>
                  <p className="text-xs leading-relaxed">
                    {post.assetBrief ||
                      `Upload an authentic real photograph for ${brandName} (${post.topic}) so this ${post.platform} post showcases real product or venue craft.`}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <label
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                    >
                      <Upload className="w-3.5 h-3.5" /> Upload Real Photo
                      <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setShowTypePlaceholder(true)
                        setVisualTierTab('fal')
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium hover:opacity-85"
                      style={{ borderColor: 'var(--studio-border-strong)' }}
                    >
                      <Wand2 className="w-3.5 h-3.5" /> AI Photo (fal.ai)
                    </button>
                    <button
                      type="button"
                      onClick={() => void onProduce()}
                      disabled={isProducing}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border text-xs font-medium"
                      style={{ borderColor: 'var(--studio-border-strong)' }}
                    >
                      {isProducing ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                      Refresh Brief
                    </button>
                  </div>
                </div>
                {isCarousel && slides.length > 0 && (
                  <div className="space-y-2 pt-2 border-t" style={{ borderColor: 'var(--studio-border)' }}>
                    <div className="text-[11px] font-mono uppercase" style={{ color: 'var(--studio-ink-muted)' }}>
                      Slide Copy Sequence ({slides.length} slides)
                    </div>
                    {slides.map((s) => (
                      <div key={s.slideNum} className="rounded-lg border p-2.5 text-xs space-y-0.5" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}>
                        <div className="font-semibold">Slide {s.slideNum}: {s.headline}</div>
                        <div className="opacity-80">{s.body}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              /* 3-TIER VISUAL STUDIO: Code Artboard | AI Photo (fal.ai) | Real Photo / Hybrid */
              <div
                className="rounded-2xl border p-4 space-y-4"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
              >
                {/* Clean 3-Tier Visual Mode Switcher */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    className="inline-flex rounded-xl border p-0.5 text-[11px]"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  >
                    <button
                      type="button"
                      onClick={() => setVisualTierTab('code')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium"
                      style={
                        visualTierTab === 'code'
                          ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }
                          : { color: 'var(--studio-ink-muted)' }
                      }
                    >
                      <Code2 className="w-3 h-3" /> Code Artboard
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisualTierTab('fal')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium"
                      style={
                        visualTierTab === 'fal'
                          ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }
                          : { color: 'var(--studio-ink-muted)' }
                      }
                    >
                      <Wand2 className="w-3 h-3" /> AI Photo (fal.ai)
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisualTierTab('photo')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium"
                      style={
                        visualTierTab === 'photo'
                          ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }
                          : { color: 'var(--studio-ink-muted)' }
                      }
                    >
                      <Upload className="w-3 h-3" /> Real Photo / Hybrid
                    </button>
                  </div>

                  <select
                    value={codeAspect}
                    onChange={(e) => setCodeAspect(e.target.value as ArtboardAspect)}
                    className="rounded-lg border px-2 py-1 text-[11px] font-mono"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                    aria-label="Aspect ratio"
                  >
                    <option value="4:5">4:5 (1080x1350)</option>
                    <option value="1:1">1:1 (1080x1080)</option>
                    <option value="16:9">16:9 (1200x675)</option>
                    <option value="9:16">9:16 (1080x1920)</option>
                  </select>
                </div>

                {/* TIER 1: BESPOKE CODE-RENDERED GRAPHICS + INSTANT EDITORIAL TEMPLATES */}
                {visualTierTab === 'code' && (
                  <div className="space-y-3.5">
                    {showTypePlaceholder && isPhotoRequired && (
                      <div
                        className="rounded-lg border px-3 py-2 text-[11px] flex items-center justify-between gap-2"
                        style={{
                          borderColor: 'var(--studio-warn-border)',
                          backgroundColor: 'var(--studio-warn-bg)',
                          color: 'var(--studio-warn-ink)',
                        }}
                      >
                        <span>Type-Only Draft Placeholder (real photo recommended before publishing)</span>
                        <button type="button" onClick={() => setShowTypePlaceholder(false)} className="underline">
                          Back to Photo Brief
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={codeGenerating}
                        onClick={() => void handleGenerateCodeArtboard()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                        style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                      >
                        {codeGenerating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Code2 className="w-3.5 h-3.5" />}
                        {codeGenerating
                          ? 'Coding Graphic...'
                          : post.codeArtboardHtml
                            ? 'Regenerate Graphic'
                            : 'Generate Custom Graphic'}
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        {post.codeArtboardHtml && (
                          <button
                            type="button"
                            onClick={() => onUpdatePost({ codeArtboardHtml: undefined })}
                            className="text-[11px] underline opacity-80 hover:opacity-100 whitespace-nowrap"
                          >
                            Simple Card
                          </button>
                        )}
                        <select
                          value={layout}
                          onChange={(e) => onUpdatePost({ visualLayout: e.target.value as EditorialLayout, codeArtboardHtml: undefined })}
                          className="rounded-lg border px-2 py-1 text-[11px]"
                          style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                          aria-label="Simple card layout"
                        >
                          {LAYOUT_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>{opt.label}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {codeError && (
                      <div
                        className="rounded-xl border px-3 py-2 text-xs"
                        style={{
                          borderColor: 'var(--studio-warn-border)',
                          backgroundColor: 'var(--studio-warn-bg)',
                          color: 'var(--studio-warn-ink)',
                        }}
                      >
                        {codeError}
                      </div>
                    )}

                    {post.codeArtboardHtml ? (
                      <div className="space-y-3">
                        <CodeArtboardPreview
                          html={post.codeArtboardHtml}
                          aspect={post.codeArtboardAspect || codeAspect}
                          title={post.topic}
                          designType={post.codeArtboardDesignType}
                        />
                        <form
                          onSubmit={(e) => {
                            e.preventDefault()
                            if (codeEditPrompt.trim()) void handleGenerateCodeArtboard(codeEditPrompt.trim())
                          }}
                          className="flex items-center gap-2"
                        >
                          <input
                            type="text"
                            value={codeEditPrompt}
                            onChange={(e) => setCodeEditPrompt(e.target.value)}
                            placeholder="Edit code layout (e.g. make a 3-column table, light cream bg, larger metric)..."
                            className="flex-1 rounded-xl border px-3 py-1.5 text-xs focus:outline-none"
                            style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                          />
                          <button
                            type="submit"
                            disabled={codeGenerating || !codeEditPrompt.trim()}
                            className="px-3 py-1.5 rounded-xl border text-xs font-medium disabled:opacity-45"
                            style={{ borderColor: 'var(--studio-border-strong)' }}
                          >
                            Update Code
                          </button>
                        </form>
                      </div>
                    ) : (
                      <>
                        {isCarousel && slides.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {slides.map((s, idx) => (
                              <button
                                key={s.slideNum}
                                type="button"
                                onClick={() => setActiveSlideIdx(idx)}
                                className="px-3 py-1 rounded-lg border text-[11px] font-mono font-medium"
                                style={
                                  activeSlideIdx === idx
                                    ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)', borderColor: 'var(--studio-accent)' }
                                    : { backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }
                                }
                              >
                                Slide {idx + 1}
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="rounded-xl overflow-hidden border" style={{ borderColor: 'var(--studio-border-strong)' }}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={renderedVisualUrl} alt={post.topic} className="w-full h-auto block" />
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* TIER 2: FAL.AI 4-ENGINE VISUAL ROUTER */}
                {visualTierTab === 'fal' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        value={falEngine}
                        onChange={(e) => setFalEngine(e.target.value as FalEngineId)}
                        className="rounded-xl border px-3 py-2 text-xs"
                        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                      >
                        <option value="auto">Auto (Creative Director Router)</option>
                        {Object.values(FAL_ENGINE_CATALOG).map((eng) => (
                          <option key={eng.id} value={eng.id}>
                            {eng.label}
                          </option>
                        ))}
                      </select>
                      <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}>
                        <input
                          type="checkbox"
                          checked={falTextFree}
                          onChange={(e) => setFalTextFree(e.target.checked)}
                        />
                        <span>Text-free (for Hybrid Overlay)</span>
                      </label>
                    </div>

                    <textarea
                      rows={2}
                      value={falPrompt}
                      onChange={(e) => setFalPrompt(e.target.value)}
                      placeholder="Describe the exact scene, subject, lighting, or product shot..."
                      className="w-full rounded-xl border px-3 py-2 text-xs focus:outline-none"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                    />

                    {/* Live Reference Images Strip (Sent directly to fal.ai /edit multi-reference endpoints) */}
                    <div
                      className="rounded-xl border p-3 space-y-2"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                          References ({attachedFalRefs.length}/6): photos are kept exact, style pictures are learned from, never copied
                        </span>
                        <label className="inline-flex items-center gap-1 underline cursor-pointer text-[11px] font-medium">
                          <Upload className="w-3 h-3" /> + Attach Reference
                          <input
                            type="file"
                            multiple
                            accept="image/png,image/jpeg,image/webp"
                            onChange={handleAddFalReferenceFiles}
                            className="hidden"
                          />
                        </label>
                      </div>
                      {attachedFalRefs.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-2">
                          {attachedFalRefs.map((ref) => (
                            <div
                              key={ref.id}
                              className="relative group flex items-center gap-1.5 pr-2 rounded-lg border overflow-hidden text-[10px]"
                              style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-surface)' }}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={ref.url} alt={ref.label} className="w-9 h-9 object-cover shrink-0" />
                              <span className="max-w-[96px] truncate">{ref.label}</span>
                              {ref.id.startsWith('fal_ref_') && (
                                <button
                                  type="button"
                                  onClick={() => setExtraFalRefs((prev) => prev.filter((x) => x.id !== ref.id))}
                                  className="opacity-60 hover:opacity-100"
                                  aria-label={`Remove ${ref.label}`}
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                          No references yet. Add product photos and style pictures in Visual Kit, or click &quot;+ Attach Reference&quot;. BLANC learns the look from style pictures and keeps product photos exact.
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={falGenerating}
                        onClick={() => void handleGenerateFalVisual()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
                        style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                      >
                        {falGenerating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                        {falGenerating
                          ? 'Rendering on fal.ai...'
                          : attachedFalRefs.length > 0
                            ? `Generate With ${attachedFalRefs.length} Reference${attachedFalRefs.length === 1 ? '' : 's'}`
                            : 'Generate Visual on fal.ai'}
                      </button>
                    </div>

                    {falError && (
                      <div
                        className="rounded-xl border px-3 py-2.5 text-xs leading-relaxed"
                        style={{
                          borderColor: 'var(--studio-warn-border)',
                          backgroundColor: 'var(--studio-warn-bg)',
                          color: 'var(--studio-warn-ink)',
                        }}
                      >
                        {falError}
                      </div>
                    )}

                    {offer && <label className="block text-xs">Scene placement <select className="bg-transparent underline" value={scenePlacement}
                      onChange={event => setScenePlacement(event.target.value as typeof scenePlacement)}>{['worn', 'held', 'in use', 'in a setting'].map(value => <option key={value}>{value}</option>)}</select></label>}
                    {sceneCandidate?.key === offerSceneKey && <div className="space-y-2">
                      {/* eslint-disable-next-line @next/next/no-img-element -- Checked scene is stored on the brand media host. */}
                      <img alt="AI-made scene that passed the product check" src={sceneCandidate.scene.url} className="max-h-72 w-full object-contain" />
                      <button className="mr-3 text-xs underline" disabled={falGenerating} type="button" onClick={() => void approveScene(sceneCandidate.scene.id)}>Approve and save AI scene</button>
                      <button className="text-xs underline" type="button" onClick={() => setSceneCandidate(null)}>Keep the real photo</button>
                    </div>}
                    {post.generatedImageUrl && (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between text-[11px] font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                          <span>{post.generatedImageModel || 'fal.ai Visual'}{post.aiMadeVisual && ' · AI-made'}</span>
                          <button
                            type="button"
                            onClick={() => {
                              onUpdatePost({ hybridOverlayEnabled: !post.hybridOverlayEnabled })
                            }}
                            className="underline text-emerald-400"
                          >
                            {post.hybridOverlayEnabled ? 'Show Clean Photo' : 'Add Pixel-Exact Code Overlay (Hybrid)'}
                          </button>
                        </div>
                        {post.hybridOverlayEnabled ? (
                          <CodeArtboardPreview
                            html={
                              buildHybridPhotoOverlayHtml({
                                photoUrl: post.generatedImageUrl,
                                brandName,
                                platform: post.platform,
                                format: post.format,
                                pillar: post.pillar,
                                headline: post.innerCopyHeadline || post.topic,
                                subcopy: post.innerCopySubcopy || '',
                                aspect: codeAspect,
                                logoDataUrl: visualKit?.logoDataUrl,
                              }).html
                            }
                            aspect={codeAspect}
                            title={`${post.topic}-hybrid`}
                            designType="Hybrid Photo + Code"
                            showCodeToggle={false}
                          />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={post.generatedImageUrl}
                            alt={post.topic}
                            className="w-full max-h-[420px] object-cover rounded-xl border border-white/15"
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* TIER 3: REAL BRAND PHOTO + PIXEL-EXACT HYBRID CODE OVERLAY */}
                {visualTierTab === 'photo' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                        style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                      >
                        <Upload className="w-3.5 h-3.5" /> {post.uploadedPhotoUrl ? 'Replace Brand Photo' : 'Upload Real Brand Photo'}
                        <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                      </label>
                      {post.uploadedPhotoUrl && (
                        <div className="flex items-center gap-3 text-[11px] font-mono">
                          <button
                            type="button"
                            onClick={() => onUpdatePost({ hybridOverlayEnabled: !post.hybridOverlayEnabled })}
                            className="underline text-emerald-400"
                          >
                            {post.hybridOverlayEnabled ? 'Clean Photo Only' : 'Add Pixel-Exact Code Overlay'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdatePost({ uploadedPhotoUrl: undefined, hybridOverlayEnabled: false })}
                            className="underline opacity-70"
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </div>

                    {post.uploadedPhotoUrl ? (
                      post.hybridOverlayEnabled ? (
                        <CodeArtboardPreview
                          html={
                            buildHybridPhotoOverlayHtml({
                              photoUrl: post.uploadedPhotoUrl,
                              brandName,
                              platform: post.platform,
                              format: post.format,
                              pillar: post.pillar,
                              headline: post.innerCopyHeadline || post.topic,
                              subcopy: post.innerCopySubcopy || '',
                              aspect: codeAspect,
                              logoDataUrl: visualKit?.logoDataUrl,
                            }).html
                          }
                          aspect={codeAspect}
                          title={`${post.topic}-hybrid`}
                          designType="Hybrid Real Photo + Code"
                          showCodeToggle={false}
                        />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={post.uploadedPhotoUrl}
                          alt={post.topic}
                          className="w-full max-h-[380px] object-cover rounded-xl border border-white/15"
                        />
                      )
                    ) : (
                      <div className="rounded-xl border border-dashed p-5 text-xs space-y-1.5" style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }}>
                        <div className="font-semibold" style={{ color: 'var(--studio-ink)' }}>Shot Brief</div>
                        <p className="leading-relaxed">
                          {post.assetBrief || `Upload an authentic photo for ${brandName} (${post.topic}), then toggle Hybrid Code Overlay for pixel-exact typography on top.`}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Inline Inner Copy Editor (Text ON the graphic / Hybrid overlay) */}
                <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: 'var(--studio-border)' }}>
                  <div className="flex items-center justify-between">
                    <div className="text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                      {isCarousel ? `Slide ${activeSlideIdx + 1} Inner Copy (On Image)` : 'Inner Copy (Text On Image)'}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void onProduce()
                      }}
                      disabled={isProducing}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-medium"
                      style={{ borderColor: 'var(--studio-border-strong)' }}
                    >
                      {isProducing ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : <RefreshCw className="w-2.5 h-2.5" />}
                      Refresh Copy
                    </button>
                  </div>
                  <input
                    type="text"
                    value={isCarousel ? currentSlide?.headline || '' : post.innerCopyHeadline || post.topic}
                    onChange={(e) => {
                      if (isCarousel) {
                        handleSlideFieldChange('headline', e.target.value)
                      } else {
                        onUpdatePost(
                          {
                            innerCopyHeadline: e.target.value,
                            qcPassed: false,
                            verificationReport: markVerificationStale(post.verificationReport),
                          },
                          'Edited inner copy headline'
                        )
                      }
                    }}
                    placeholder="Short bold headline on graphic (max 11 words)"
                    className="w-full rounded-xl border px-3 py-2 text-xs font-semibold"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  />
                  <textarea
                    rows={2}
                    value={isCarousel ? currentSlide?.body || '' : post.innerCopySubcopy || ''}
                    onChange={(e) => {
                      if (isCarousel) {
                        handleSlideFieldChange('body', e.target.value)
                      } else {
                        onUpdatePost(
                          {
                            innerCopySubcopy: e.target.value,
                            qcPassed: false,
                            verificationReport: markVerificationStale(post.verificationReport),
                          },
                          'Edited inner copy subcopy'
                        )
                      }
                    }}
                    placeholder="Short supporting line on graphic (max 20 words)"
                    className="w-full rounded-xl border px-3 py-2 text-xs"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* RIGHT COLUMN: ONLY Outer Caption + Edit with BLANC + Approve/Publish */}
          <div className="lg:col-span-6 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              {/* Outer Caption Box */}
              <div
                className="rounded-2xl border p-5 space-y-3"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold">Outer Copy (Caption)</span>
                    {(post.stage2Ready || Boolean(activeCaption) || Boolean(post.verificationReport)) && (
                      <span
                        data-testid="verification-status-badge"
                        data-verification-status={verifStatus}
                        className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full border"
                        style={
                          verifStatus === 'passed'
                            ? {
                                borderColor: 'var(--studio-ok-border)',
                                backgroundColor: 'var(--studio-ok-bg)',
                                color: 'var(--studio-ok-ink)',
                              }
                            : {
                                borderColor: 'var(--studio-warn-border)',
                                backgroundColor: 'var(--studio-warn-bg)',
                                color: 'var(--studio-warn-ink)',
                              }
                        }
                      >
                        {verifStatus === 'passed' ? (
                          <ShieldCheck className="w-3 h-3" />
                        ) : (
                          <AlertTriangle className="w-3 h-3" />
                        )}
                        {getVerificationLabel(verifStatus, issueCount)}
                      </span>
                    )}
                  </div>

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

                {!post.stage2Ready && !activeCaption ? (
                  <div className="py-10 text-center space-y-3">
                    <p className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                      This post has not been produced yet. Generate its Visual, Inner Copy, and Caption in one click.
                    </p>
                    <button
                      type="button"
                      onClick={() => void onProduce()}
                      disabled={isProducing}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold"
                      style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
                    >
                      {isProducing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      {isProducing ? 'Producing Post...' : 'Produce Visual & Caption Now'}
                    </button>
                  </div>
                ) : (
                  <textarea
                    rows={10}
                    value={activeCaption}
                    onChange={(e) => handleCaptionChange(e.target.value)}
                    placeholder="Write or refine your outer caption (Line 1 is your opening hook; hashtags go cleanly at the end)..."
                    className="w-full rounded-xl border px-3.5 py-3 text-xs leading-relaxed focus:outline-none"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  />
                )}
              </div>

              {/* Calm, Scannable 1-Row Verification Bar (Always truthful to getVerificationStatus) */}
              {(post.stage2Ready || Boolean(activeCaption) || Boolean(post.verificationReport)) && verifStatus !== 'passed' && (
                <div
                  className="rounded-2xl border px-4 py-3 space-y-2.5"
                  style={{
                    backgroundColor: 'var(--studio-surface)',
                    borderColor: 'var(--studio-warn-border)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--studio-warn-ink)' }} />
                      <span className="font-medium">
                        {getVerificationLabel(verifStatus, issueCount)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {verifStatus === 'blocked' && hasActionableIssues && (
                        <button
                          type="button"
                          disabled={isProducing || isVerifying || autoFixing}
                          onClick={async () => {
                            setAutoFixing(true)
                            setAutoFixNotice(null)
                            try {
                              const blockerSummary = (post.verificationReport?.issues || [])
                                .filter((i) => i.phrase)
                                .map((i) => `[${i.category}] "${i.phrase}" -> ${i.suggestedFix}`)
                                .join('; ')
                              await onProduce(
                                `AUTO_FIX_VERIFICATION: Remove and rewrite every flagged verification issue cleanly without inventing any new numbers or claims: ${blockerSummary}`
                              )
                            } catch {
                              setAutoFixNotice('Auto-fix could not complete right now. Please retry.')
                            } finally {
                              setAutoFixing(false)
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-semibold hover:opacity-90 disabled:opacity-50"
                          style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
                        >
                          {isProducing || autoFixing ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                          {isProducing || autoFixing ? 'Auto-fixing...' : 'Auto-fix'}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isProducing || isVerifying || autoFixing}
                        onClick={() => void handleRunVerificationCheck()}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-semibold hover:opacity-90 disabled:opacity-50"
                        style={
                          verifStatus === 'blocked' && hasActionableIssues
                            ? { border: '1px solid var(--studio-border-strong)', color: 'var(--studio-ink)' }
                            : { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }
                        }
                      >
                        {isVerifying ? <Loader2 className="w-3 h-3 animate-spin" /> : <ShieldCheck className="w-3 h-3" />}
                        {isVerifying ? 'Checking...' : 'Run check'}
                      </button>

                      {issueCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowVerificationDetails((v) => !v)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] hover:opacity-85"
                          style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }}
                        >
                          {showVerificationDetails ? 'Hide' : `Details (${issueCount})`}
                          {showVerificationDetails ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        </button>
                      )}
                    </div>
                  </div>

                  {autoFixNotice && (
                    <div className="text-[11px] font-mono" style={{ color: 'var(--studio-warn-ink)' }}>
                      {autoFixNotice}
                    </div>
                  )}

                  {showVerificationDetails && post.verificationReport && post.verificationReport.issues.length > 0 && (
                    <div className="pt-2 border-t space-y-1.5" style={{ borderColor: 'var(--studio-border)' }}>
                      {post.verificationReport.issues.map((iss, idx) => (
                        <div
                          key={idx}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs"
                          style={{ backgroundColor: 'var(--studio-bg)' }}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-2">
                              {iss.phrase && <span className="font-medium truncate">&ldquo;{iss.phrase}&rdquo;</span>}
                              <span
                                className="text-[10px] font-mono px-1.5 py-0.5 rounded border shrink-0"
                                style={{
                                  borderColor: 'var(--studio-warn-border)',
                                  color: 'var(--studio-warn-ink)',
                                }}
                              >
                                {iss.category === 'unsupported_claim'
                                  ? 'Unverified'
                                  : iss.category === 'guardrail_violation'
                                    ? 'Guardrail'
                                    : iss.category === 'regulated_risk'
                                      ? 'Compliance'
                                      : 'Check'}
                              </span>
                            </div>
                            <div className="text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                              {explainIssue(iss)}
                            </div>
                          </div>
                          {onVerifyClaimIntoBank && iss.category === 'unsupported_claim' && iss.phrase && (
                            <button
                              type="button"
                              onClick={() => onVerifyClaimIntoBank(iss.phrase)}
                              className="text-[11px] font-medium hover:underline shrink-0"
                              style={{ color: 'var(--studio-ok-ink)' }}
                            >
                              Mark true
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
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
                className="rounded-2xl border p-4 space-y-2.5"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                  <span>Edit This Post With BLANC (Feeds Self-Learning)</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={blancEditPrompt}
                    onChange={(e) => setBlancEditPrompt(e.target.value)}
                    placeholder="e.g. Sharpen the opening hook, tighten caption to 4 lines, or enforce a brand rule..."
                    className="flex-1 rounded-xl border px-3 py-2 text-xs focus:outline-none"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  />
                  <button
                    type="submit"
                    disabled={isProducing || !blancEditPrompt.trim()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold disabled:opacity-45"
                    style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
                  >
                    {isProducing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    Apply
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
                      ? 'Run Check To Approve'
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
