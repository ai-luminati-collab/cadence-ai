'use client'

import React, { useMemo, useState } from 'react'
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
  Layers,
  Image as ImageIcon,
  MessageSquare,
  ShieldCheck,
  AlertTriangle,
  Upload,
  FileText,
} from 'lucide-react'
import { renderEditorialVisualSvgDataUrl, type EditorialLayout } from '@/lib/visual-renderer'
import { classifyDeliverableMode } from '@/lib/qc-gate'
import type { CalendarPost, BrandVisualKit } from '@/stores/brand'
import type { CarouselSlideItem } from '@/lib/specialist-agents'

interface Stage2ProductionModalProps {
  brandName: string
  industry?: string
  visualDirective?: string
  post: CalendarPost
  visualKit?: BrandVisualKit
  approved: boolean
  isProducing: boolean
  isPublishing?: boolean
  publishNotice?: string | null
  learningNotice?: string | null
  savedReelReferences?: Array<{ id: string; url: string; note: string }>
  onClose: () => void
  onProduce: (revisionInstruction?: string) => Promise<void>
  onUpdatePost: (patch: Partial<CalendarPost>, editSummary?: string) => void
  onApprovePost: () => void
  onPublishPost: (platform: string, caption: string, imageUrl?: string) => Promise<void>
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
  brandName,
  industry = '',
  visualDirective = '',
  post,
  visualKit,
  approved,
  isProducing,
  isPublishing = false,
  publishNotice = null,
  learningNotice = null,
  savedReelReferences = [],
  onClose,
  onProduce,
  onUpdatePost,
  onApprovePost,
  onPublishPost,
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
  const isPhotoRequired = deliverableMode === 'photo_required' && !post.uploadedPhotoUrl
  const prefersLightTheme = /white space|clean white|clinical|bright|neutral|minimal light|daylight/i.test(
    `${visualDirective} ${visualKit?.externalBrief || ''}`
  )

  const [activeSlideIdx, setActiveSlideIdx] = useState(0)
  const [activePlatformTab, setActivePlatformTab] = useState(platforms[0] || post.platform)
  const [blancEditPrompt, setBlancEditPrompt] = useState('')
  const [autoFixing, setAutoFixing] = useState(false)
  const [autoFixNotice, setAutoFixNotice] = useState<string | null>(null)
  const [newReelUrl, setNewReelUrl] = useState('')
  const [newReelNote, setNewReelNote] = useState('')
  const [addingReelRef, setAddingReelRef] = useState(false)
  const [showTypePlaceholder, setShowTypePlaceholder] = useState(false)

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdatePost({ uploadedPhotoUrl: reader.result, deliverableMode: 'type_editorial' }, 'Uploaded real brand photo')
      }
    }
    reader.readAsDataURL(file)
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

  const renderedVisualUrl = useMemo(() => {
    const headline = isCarousel && currentSlide
      ? currentSlide.headline
      : post.innerCopyHeadline || post.topic
    const subcopy = isCarousel && currentSlide
      ? currentSlide.body
      : post.innerCopySubcopy || post.conceptSummary || ''
    return renderEditorialVisualSvgDataUrl({
      brandName,
      platform: activePlatformTab,
      format: isCarousel ? `Slide ${activeSlideIdx + 1}/${Math.max(1, slides.length)}` : post.format,
      pillar: post.pillar,
      bucketName: post.bucketName,
      headline: headline.slice(0, 110),
      subcopy: subcopy.slice(0, 175),
      logoDataUrl: visualKit?.logoDataUrl,
      logoName: visualKit?.logoName,
      layout: isCarousel && activeSlideIdx > 0 ? 'editorial_proof' : layout,
      aspect: activePlatformTab.toLowerCase().includes('instagram') ? '4:5' : '1:1',
      theme: prefersLightTheme ? 'white' : 'black',
    })
  }, [
    isCarousel,
    currentSlide,
    post.innerCopyHeadline,
    post.topic,
    post.innerCopySubcopy,
    post.conceptSummary,
    post.format,
    post.pillar,
    post.bucketName,
    brandName,
    activePlatformTab,
    activeSlideIdx,
    slides.length,
    visualKit?.logoDataUrl,
    visualKit?.logoName,
    layout,
    prefersLightTheme,
  ])

  const activeCaption =
    (post.platformCaptions && post.platformCaptions[activePlatformTab]) ||
    post.outerCaption ||
    ''

  const handleCaptionChange = (nextVal: string) => {
    const nextMap = { ...(post.platformCaptions || {}), [activePlatformTab]: nextVal }
    onUpdatePost(
      {
        outerCaption: activePlatformTab === post.platform ? nextVal : post.outerCaption || nextVal,
        platformCaptions: nextMap,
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
      },
      `Edited Slide ${activeSlideIdx + 1} ${field}`
    )
  }

  const handleRunBlancEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!blancEditPrompt.trim() || isProducing) return
    const instruction = blancEditPrompt.trim()
    setBlancEditPrompt('')
    await onProduce(instruction)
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
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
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
                <div className="rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 p-5 space-y-3">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-amber-300">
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
              /* STATIC OR CAROUSEL VISUAL + INNER COPY (or Founder Uploaded Real Photo) */
              <div
                className="rounded-2xl border p-4 space-y-4"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
              >
                {post.uploadedPhotoUrl && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-mono text-emerald-400">
                      <span>Real Uploaded Brand Photo Attached</span>
                      <button
                        type="button"
                        onClick={() => onUpdatePost({ uploadedPhotoUrl: undefined })}
                        className="underline text-white/70"
                      >
                        Remove Photo
                      </button>
                    </div>
                    <img
                      src={post.uploadedPhotoUrl}
                      alt={post.topic}
                      className="w-full max-h-[340px] object-cover rounded-xl border border-white/15"
                    />
                  </div>
                )}
                {showTypePlaceholder && isPhotoRequired && (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300 flex items-center justify-between gap-2">
                    <span>Type-Only Draft Placeholder (real photo recommended before publishing)</span>
                    <button type="button" onClick={() => setShowTypePlaceholder(false)} className="underline">
                      Back to Photo Brief
                    </button>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold">
                    {isCarousel ? <Layers className="w-4 h-4" /> : <ImageIcon className="w-4 h-4" />}
                    {isCarousel ? `Carousel Slides (${slides.length})` : 'Visual & Inner Copy'}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <select
                      value={layout}
                      onChange={(e) => onUpdatePost({ visualLayout: e.target.value as EditorialLayout })}
                      className="rounded-lg border px-2 py-1 text-[11px]"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                    >
                      {LAYOUT_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>{opt.label}</option>
                      ))}
                    </select>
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
                </div>

                {/* Carousel Slide 1..5 Switcher */}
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

                {/* Live Rendered Card Preview */}
                <div className="rounded-xl overflow-hidden border" style={{ borderColor: 'var(--studio-border-strong)' }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={renderedVisualUrl}
                    alt={post.topic}
                    className="w-full h-auto block"
                  />
                </div>

                {/* Inline Inner Copy Editor (Text ON the graphic) */}
                <div className="space-y-2.5 pt-1">
                  <div className="text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                    {isCarousel ? `Slide ${activeSlideIdx + 1} Inner Copy (On Image)` : 'Inner Copy (Text On Image)'}
                  </div>
                  <input
                    type="text"
                    value={isCarousel ? currentSlide?.headline || '' : post.innerCopyHeadline || post.topic}
                    onChange={(e) =>
                      isCarousel
                        ? handleSlideFieldChange('headline', e.target.value)
                        : onUpdatePost({ innerCopyHeadline: e.target.value }, 'Edited inner copy headline')
                    }
                    placeholder="Short bold headline on graphic (max 11 words)"
                    className="w-full rounded-xl border px-3 py-2 text-xs font-semibold"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  />
                  <textarea
                    rows={2}
                    value={isCarousel ? currentSlide?.body || '' : post.innerCopySubcopy || ''}
                    onChange={(e) =>
                      isCarousel
                        ? handleSlideFieldChange('body', e.target.value)
                        : onUpdatePost({ innerCopySubcopy: e.target.value }, 'Edited inner copy subcopy')
                    }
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
                    {post.verificationReport ? (
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                          post.verificationReport.passed
                            ? 'border-emerald-500/40 text-emerald-400'
                            : 'border-red-500/50 bg-red-500/10 text-red-300'
                        }`}
                      >
                        {post.verificationReport.passed ? (
                          <ShieldCheck className="w-3 h-3" />
                        ) : (
                          <AlertTriangle className="w-3 h-3" />
                        )}
                        {post.verificationReport.passed
                          ? `Verified (${post.qcScore ?? 10}/10)`
                          : `Blocked (${post.verificationReport.issues.filter((i) => i.severity === 'blocker').length} Claim/Guardrail Issue)`}
                      </span>
                    ) : typeof post.qcScore === 'number' ? (
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                          post.qcPassed
                            ? 'border-emerald-500/40 text-emerald-400'
                            : 'border-amber-500/40 text-amber-400'
                        }`}
                      >
                        <ShieldCheck className="w-3 h-3" /> QC {post.qcScore}/10
                      </span>
                    ) : null}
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
                              ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }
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
                      style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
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

              {/* Honest Multi-Check Adversarial Verification Breakdown */}
              {post.verificationReport && (
                <div
                  className="rounded-2xl border p-4 space-y-2.5"
                  style={{
                    backgroundColor: 'var(--studio-surface)',
                    borderColor: post.verificationReport.passed ? 'var(--studio-border)' : 'rgba(239,68,68,0.45)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                    <span className="uppercase tracking-wider font-semibold" style={{ color: 'var(--studio-ink-muted)' }}>
                      Adversarial Verification Gate
                    </span>
                    <div className="flex items-center gap-2">
                      <span className={post.verificationReport.factualPassed ? 'text-emerald-400' : 'text-red-400'}>
                        Claims: {post.verificationReport.factualPassed ? 'OK' : 'Flagged'}
                      </span>
                      <span className={post.verificationReport.guardrailPassed ? 'text-emerald-400' : 'text-red-400'}>
                        Guardrails: {post.verificationReport.guardrailPassed ? 'OK' : 'Violated'}
                      </span>
                      <span className={post.verificationReport.formatPassed ? 'text-emerald-400' : 'text-amber-400'}>
                        Format: {post.verificationReport.formatPassed ? 'OK' : 'Check'}
                      </span>
                    </div>
                  </div>
                  {post.verificationReport.issues.length > 0 && (
                    <div className="space-y-2">
                      {post.verificationReport.issues.map((iss, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-xs space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="font-mono text-[10px] uppercase text-red-300 font-semibold">
                              [{iss.severity}] {iss.category.replace('_', ' ')} · &ldquo;{iss.phrase}&rdquo;
                            </span>
                            {onVerifyClaimIntoBank && iss.category === 'unsupported_claim' && iss.phrase && (
                              <button
                                type="button"
                                onClick={() => onVerifyClaimIntoBank(iss.phrase)}
                                className="text-[10px] underline text-emerald-300 hover:text-emerald-200"
                              >
                                Actually True -&gt; Add to Claim Bank
                              </button>
                            )}
                          </div>
                          <div className="text-[11px] text-white/80">{iss.reason}</div>
                          <div className="text-[11px] text-amber-200/80">Fix: {iss.suggestedFix}</div>
                        </div>
                      ))}
                      <button
                        type="button"
                        disabled={isProducing || autoFixing}
                        onClick={async () => {
                          setAutoFixing(true)
                          setAutoFixNotice(null)
                          try {
                            const blockerSummary = (post.verificationReport?.issues || [])
                              .map((i) => `[${i.category}] "${i.phrase}" -> ${i.suggestedFix}`)
                              .join('; ')
                            await onProduce(
                              `AUTO_FIX_VERIFICATION: Remove and rewrite every flagged verification issue cleanly without inventing any new numbers or claims: ${blockerSummary}`
                            )
                            setAutoFixNotice('Auto-fix pass completed and re-verified.')
                          } catch {
                            setAutoFixNotice('Auto-fix could not complete right now. Please retry.')
                          } finally {
                            setAutoFixing(false)
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/20 border border-red-500/40 text-red-200 text-[11px] font-semibold hover:bg-red-500/30 disabled:opacity-50"
                      >
                        {isProducing || autoFixing ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                        {isProducing || autoFixing ? 'Auto-Fixing & Re-Verifying...' : 'Auto-Fix Flagged Issues With BLANC'}
                      </button>
                      {autoFixNotice && (
                        <div className="text-[11px] font-mono text-emerald-300">{autoFixNotice}</div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Single Edit with BLANC Box */}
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
                    style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                  >
                    {isProducing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    Apply
                  </button>
                </div>
                {learningNotice && (
                  <div className="text-[11px] font-mono text-emerald-400">{learningNotice}</div>
                )}
              </form>
            </div>

            {/* Bottom Action Bar: Approve + Publish */}
            <div className="space-y-2.5">
              {publishNotice && (
                <div className="rounded-xl border px-3.5 py-2.5 text-xs border-emerald-500/40 bg-emerald-500/10 text-emerald-400">
                  {publishNotice}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t" style={{ borderColor: 'var(--studio-border)' }}>
                <button
                  type="button"
                  disabled={!approved && Boolean(post.verificationReport && !post.verificationReport.passed)}
                  onClick={onApprovePost}
                  className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-semibold disabled:opacity-45 ${
                    approved ? 'border border-emerald-500/50 bg-emerald-500/15 text-emerald-400' : ''
                  }`}
                  style={approved ? undefined : { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {approved
                    ? 'Approved for Publishing'
                    : post.verificationReport && !post.verificationReport.passed
                    ? 'Fix Verification Blockers To Approve'
                    : 'Approve This Post'}
                </button>

                {approved && (
                  <button
                    type="button"
                    disabled={isPublishing || !activeCaption}
                    onClick={() =>
                      void onPublishPost(
                        activePlatformTab,
                        activeCaption,
                        isReel || isTextOnly ? undefined : post.uploadedPhotoUrl || renderedVisualUrl
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs font-semibold hover:opacity-85 disabled:opacity-45"
                    style={{ borderColor: 'var(--studio-border-strong)' }}
                  >
                    {isPublishing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    {isPublishing ? 'Publishing...' : `Publish to ${activePlatformTab}`}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
