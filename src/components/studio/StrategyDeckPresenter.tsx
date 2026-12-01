'use client'

import React, { useMemo, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Pencil,
  MessageSquare,
  CheckCircle2,
  X,
  Sparkles,
  ShieldCheck,
  Target,
  Swords,
  Volume2,
  Layers,
  Rocket,
  FileText,
  Presentation,
  ArrowRight,
  Plus,
  Trash2,
  Loader2,
  Check,
  RotateCcw,
  Download,
  ExternalLink,
} from 'lucide-react'
import {
  editStrategySlideWithAIAction,
  propagateGlobalStrategyCorrectionAction,
  type LearnedInsightProposal,
  type StrategySlideDeck,
} from '@/actions/agencySuite'
import { convertStrategyDeckToCustomDeck } from '@/lib/presentation-agent'
import { reconcilePillarWeights } from '@/lib/qc-gate'
import {
  generateCustomPresentationPptxBuffer,
  generateCustomPresentationPdfBytes,
} from '@/lib/pptx-exporter'

interface StrategyDeckPresenterProps {
  brandId: string
  brandName: string
  industry: string
  sectorLabel: string
  deck: StrategySlideDeck
  approved: boolean
  hasCalendar: boolean
  isBuildingCalendar: boolean
  onUpdateDeck: (nextDeck: StrategySlideDeck, summary: string) => void
  onProposedInsight?: (insight: LearnedInsightProposal, sourceLabel: string) => void
  onDiscussSlide: (slideTitle: string) => void
  onApproveAndContinue: () => void
  onOpenCalendar: () => void
}

const SLIDES = [
  { id: 0, num: '01', title: 'Positioning', icon: Sparkles },
  { id: 1, num: '02', title: 'Target ICPs', icon: Target },
  { id: 2, num: '03', title: 'Narrative & Edge', icon: Swords },
  { id: 3, num: '04', title: 'Voice & Rules', icon: Volume2 },
  { id: 4, num: '05', title: 'Pillars & Buckets', icon: Layers },
  { id: 5, num: '06', title: 'Sign-Off & Kit', icon: Rocket },
] as const

export function StrategyDeckPresenter({
  brandId,
  brandName,
  industry,
  sectorLabel,
  deck,
  approved,
  hasCalendar,
  isBuildingCalendar,
  onUpdateDeck,
  onProposedInsight,
  onDiscussSlide,
  onApproveAndContinue,
  onOpenCalendar,
}: StrategyDeckPresenterProps) {
  const [viewMode, setViewMode] = useState<'slides' | 'document'>('slides')
  const [slideIdx, setSlideIdx] = useState(0)
  const [editing, setEditing] = useState(false)
  const [draftDeck, setDraftDeck] = useState<StrategySlideDeck>(deck)
  const [exportingFormat, setExportingFormat] = useState<'pptx' | 'pdf' | 'slides' | null>(null)
  const [exportNotice, setExportNotice] = useState<string | null>(null)

  const triggerDownload = (bytes: Uint8Array, mime: string, ext: string) => {
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    const blob = new Blob([copy.buffer], { type: mime })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const slug = (brandName || 'blanc').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'blanc'
    a.href = url
    a.download = `${slug}-strategy-presentation.${ext}`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 2500)
  }

  const handleExportDeck = async (format: 'pptx' | 'pdf' | 'slides') => {
    if (exportingFormat) return
    setExportingFormat(format)
    setExportNotice(null)
    // Open Google Slides synchronously inside the click gesture so Chrome's popup blocker never blocks it
    const slidesPopup =
      format === 'slides' ? window.open('https://docs.google.com/presentation/u/0/create', '_blank') : null
    try {
      const customDeck = convertStrategyDeckToCustomDeck({
        brandName,
        industry,
        sectorLabel,
        deck,
        theme: 'white',
      })
      if (format === 'pdf') {
        const bytes = generateCustomPresentationPdfBytes(customDeck)
        triggerDownload(bytes, 'application/pdf', 'pdf')
        setExportNotice(`Exported 7-slide PDF (clean light editorial layout, Craft Score ${customDeck.audit.score}/10).`)
      } else {
        const bytes = await generateCustomPresentationPptxBuffer(customDeck)
        triggerDownload(
          bytes,
          'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          'pptx'
        )
        if (format === 'slides') {
          setExportNotice(
            slidesPopup
              ? 'Downloaded your .pptx file and opened Google Slides in a new tab. Inside Google Slides, click File -> Import slides -> Upload and select the downloaded .pptx.'
              : 'Downloaded your .pptx file. Open slides.new and click File -> Import slides -> Upload to edit in Google Slides.'
          )
        } else {
          setExportNotice(`Exported 7-slide editable PowerPoint (.pptx, Craft Score ${customDeck.audit.score}/10).`)
        }
      }
    } finally {
      setExportingFormat(null)
    }
  }

  // Structured full-slide & global 6-slide AI editor state
  const [aiSlideOpen, setAiSlideOpen] = useState(false)
  const [aiScope, setAiScope] = useState<'slide' | 'global'>('slide')
  const [aiPrompt, setAiPrompt] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
  const [aiError, setAiError] = useState<string | null>(null)
  const [aiPreview, setAiPreview] = useState<{
    scope: 'slide' | 'global'
    updatedDeck: StrategySlideDeck
    explanation: string
    previewHighlights: string[]
    learnedInsight: LearnedInsightProposal | null
  } | null>(null)

  const currentSlide = SLIDES[slideIdx]

  const openEditor = () => {
    setDraftDeck(JSON.parse(JSON.stringify(deck)))
    setEditing(true)
  }

  const saveEdit = () => {
    onUpdateDeck(draftDeck, `Updated Slide ${SLIDES[slideIdx].num}: ${SLIDES[slideIdx].title}`)
    setEditing(false)
  }

  const handleRunSlideAI = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!aiPrompt.trim() || aiLoading) return
    setAiLoading(true)
    setAiError(null)
    try {
      if (aiScope === 'global') {
        const res = await propagateGlobalStrategyCorrectionAction({
          brandName,
          correction: aiPrompt.trim(),
          deck: aiPreview?.updatedDeck || deck,
        })
        if (res.success && res.data) {
          setAiPreview({
            scope: 'global',
            updatedDeck: res.data.updatedDeck,
            explanation: `Propagated global correction across all 6 slides and reconciled pillar weights to 100%.`,
            previewHighlights:
              res.data.changeList.length > 0
                ? res.data.changeList
                : ['Swept all 6 strategy sections in lockstep.'],
            learnedInsight: {
              kind: 'fact',
              polarity: 'avoid',
              statement: aiPrompt.trim(),
            },
          })
          setAiPrompt('')
        } else {
          setAiError(res.error || 'Could not propagate this global correction right now.')
        }
      } else {
        const res = await editStrategySlideWithAIAction({
          brandId,
          brandName,
          industry,
          slideIdx,
          deck: aiPreview?.updatedDeck || deck,
          userSuggestion: aiPrompt.trim(),
        })
        if (res.success && res.data) {
          setAiPreview({ ...res.data, scope: 'slide' })
          setAiPrompt('')
        } else {
          setAiError(res.error || 'Could not update this slide right now.')
        }
      }
    } catch {
      setAiError('Could not reach BLANC right now. Please try again.')
    } finally {
      setAiLoading(false)
    }
  }

  const handleApplySlideAI = () => {
    if (!aiPreview) return
    const summaryLabel =
      aiPreview.scope === 'global'
        ? `Applied global correction across all 6 slides: ${aiPreview.previewHighlights.slice(0, 2).join('; ')}`
        : `Refined Slide ${currentSlide.num} (${currentSlide.title}) with AI: ${aiPreview.explanation}`
    onUpdateDeck(aiPreview.updatedDeck, summaryLabel)
    if (aiPreview.learnedInsight && onProposedInsight) {
      onProposedInsight(
        aiPreview.learnedInsight,
        aiPreview.scope === 'global'
          ? 'Global Strategy Correction'
          : `Slide ${currentSlide.num}: ${currentSlide.title}`
      )
    }
    setAiPreview(null)
    setAiSlideOpen(false)
  }

  const displayPillars = useMemo(() => reconcilePillarWeights(deck.pillars || []), [deck.pillars])

  // Interactive Slide 05 Pillar & Bucket toggle handlers (zero typing needed!)
  const togglePillarSelected = (pillarIndex: number) => {
    const nextPillars = reconcilePillarWeights(
      displayPillars.map((p, idx) =>
        idx === pillarIndex ? { ...p, selected: p.selected === false ? true : false } : p
      )
    )
    onUpdateDeck({ ...deck, pillars: nextPillars }, 'Updated selected Content Pillars')
  }

  const toggleBucketSelected = (pillarIndex: number, bucketIndex: number) => {
    const nextPillars = displayPillars.map((p, pIdx) => {
      if (pIdx !== pillarIndex) return p
      const buckets = (p.buckets || []).map((b, bIdx) =>
        bIdx === bucketIndex ? { ...b, selected: b.selected === false ? true : false } : b
      )
      return { ...p, buckets }
    })
    onUpdateDeck({ ...deck, pillars: nextPillars }, 'Updated selected Content Buckets')
  }

  const selectedPillarCount = displayPillars.filter((p) => p.selected !== false).length
  const selectedBucketCount = displayPillars
    .filter((p) => p.selected !== false)
    .reduce((acc, p) => acc + (p.buckets || []).filter((b) => b.selected !== false).length, 0)

  const switchSlide = (nextIdx: number) => {
    setSlideIdx(nextIdx)
    setAiSlideOpen(false)
    setAiPreview(null)
    setAiError(null)
  }

  return (
    <div className="max-w-5xl mx-auto py-6 px-5 sm:px-8 space-y-5">
      {/* Top Deck Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
            <span>Strategy Presentation ({sectorLabel})</span>
            {approved && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium normal-case tracking-normal border border-emerald-500/40 text-emerald-500">
                <CheckCircle2 className="w-3 h-3" /> Approved
              </span>
            )}
          </div>
          <h1 className="text-xl font-semibold tracking-tight mt-0.5">
            {brandName}: {deck.brandTagline}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-xl border p-0.5"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
          >
            <button
              type="button"
              onClick={() => setViewMode('slides')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium"
              style={
                viewMode === 'slides'
                  ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }
                  : { color: 'var(--studio-ink-muted)' }
              }
            >
              <Presentation className="w-3.5 h-3.5" /> Deck
            </button>
            <button
              type="button"
              onClick={() => setViewMode('document')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium"
              style={
                viewMode === 'document'
                  ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }
                  : { color: 'var(--studio-ink-muted)' }
              }
            >
              <FileText className="w-3.5 h-3.5" /> Document
            </button>
          </div>

          <div
            className="inline-flex items-center rounded-xl border p-0.5 gap-0.5"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
          >
            <button
              type="button"
              onClick={() => void handleExportDeck('pptx')}
              disabled={exportingFormat !== null}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium hover:opacity-85 disabled:opacity-50"
              title="Download agency-grade 7-slide editable PowerPoint (.pptx)"
            >
              {exportingFormat === 'pptx' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              PPTX
            </button>
            <button
              type="button"
              onClick={() => void handleExportDeck('pdf')}
              disabled={exportingFormat !== null}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium hover:opacity-85 disabled:opacity-50"
              title="Download 16:9 vector PDF presentation"
            >
              {exportingFormat === 'pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
              PDF
            </button>
            <button
              type="button"
              onClick={() => void handleExportDeck('slides')}
              disabled={exportingFormat !== null}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium hover:opacity-85 disabled:opacity-50"
              title="Download .pptx and open Google Slides for instant import"
            >
              {exportingFormat === 'slides' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ExternalLink className="w-3.5 h-3.5" />}
              Google Slides
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setAiScope('global')
              setAiPreview(null)
              setAiError(null)
              setAiSlideOpen(true)
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-medium hover:opacity-85"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
            title="Propagate a factual or positioning correction across all 6 strategy sections in lockstep"
          >
            <Sparkles className="w-3.5 h-3.5" /> Global Correction
          </button>

          <button
            type="button"
            onClick={() => onDiscussSlide(viewMode === 'slides' ? currentSlide.title : 'Full Strategy Document')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-medium hover:opacity-85"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
          >
            <MessageSquare className="w-3.5 h-3.5" /> Ask BLANC
          </button>

          {approved && hasCalendar ? (
            <button
              type="button"
              onClick={onOpenCalendar}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
            >
              Open Calendar <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onApproveAndContinue}
              disabled={isBuildingCalendar}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {isBuildingCalendar ? 'Saving...' : 'Approve & Set Up Logo + Visual Kit'}
            </button>
          )}
        </div>
      </div>

      {exportNotice && (
        <div className="rounded-xl border px-4 py-2.5 text-xs flex items-center justify-between gap-3 border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
          <span>{exportNotice}</span>
          <button type="button" onClick={() => setExportNotice(null)} className="underline text-[11px]">
            Dismiss
          </button>
        </div>
      )}

      {/* GLOBAL / SLIDE AI CORRECTION PANEL WHEN IN DOCUMENT VIEW */}
      {viewMode === 'document' && aiSlideOpen && (
        <div
          className="rounded-2xl border p-4 space-y-3"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-ink)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Global Correction Across All 6 Strategy Sections</span>
            </div>
            <button type="button" onClick={() => setAiSlideOpen(false)} aria-label="Close global correction editor">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {aiPreview && (
            <div
              className="rounded-xl border p-3.5 space-y-2.5"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            >
              <div className="text-[11px] uppercase tracking-wider font-semibold text-emerald-500">
                Proposed Global Update (All 6 Slides Reconciled)
              </div>
              <p className="text-xs font-medium leading-relaxed">{aiPreview.explanation}</p>
              <ul className="space-y-1 text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                {aiPreview.previewHighlights.map((h, idx) => (
                  <li key={idx}>• {h}</li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAiPreview(null)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-medium"
                  style={{ borderColor: 'var(--studio-border-strong)' }}
                >
                  <RotateCcw className="w-3 h-3" /> Discard
                </button>
                <button
                  type="button"
                  onClick={handleApplySlideAI}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold"
                  style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                >
                  <Check className="w-3.5 h-3.5" /> Apply To All 6 Slides
                </button>
              </div>
            </div>
          )}

          {aiError && (
            <div className="text-xs px-3 py-2 rounded-lg border border-red-500/40 bg-red-500/10 text-red-400">
              {aiError}
            </div>
          )}

          <form onSubmit={(e) => void handleRunSlideAI(e)} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder='e.g. "We do not have a mobile app and never promise clinical efficacy. Sweep all 6 sections."'
              className="flex-1 rounded-xl border px-3.5 py-2 text-xs focus:outline-none"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
              autoFocus
            />
            <button
              type="submit"
              disabled={aiLoading || !aiPrompt.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-45 shrink-0"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
            >
              {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              {aiLoading ? 'Sweeping 6 Slides...' : 'Preview 6-Slide Sweep'}
            </button>
          </form>
        </div>
      )}

      {/* DOCUMENT VIEW */}
      {viewMode === 'document' ? (
        <div
          className="rounded-3xl border p-7 sm:p-10 space-y-8"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
        >
          <section className="space-y-2 pb-6 border-b" style={{ borderColor: 'var(--studio-border)' }}>
            <div className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
              01. Strategic North Star
            </div>
            <h2 className="text-2xl font-semibold tracking-tight leading-snug">{deck.northStar}</h2>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
              {deck.missionVision}
            </p>
          </section>

          <section className="space-y-3 pb-6 border-b" style={{ borderColor: 'var(--studio-border)' }}>
            <div className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
              02. Target ICPs &amp; Buying Triggers ({deck.coreIcps.length} Core ICPs)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {deck.coreIcps.map((icp, i) => (
                <div
                  key={i}
                  className="rounded-2xl border p-4 space-y-1.5"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                >
                  <div className="text-sm font-semibold">{icp.name}</div>
                  <div className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                    <strong>Pain:</strong> {icp.pain}
                  </div>
                  <div className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                    <strong>Trigger:</strong> {icp.trigger}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-2 pb-6 border-b" style={{ borderColor: 'var(--studio-border)' }}>
            <div className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
              03. Core Narrative &amp; Market Edge
            </div>
            <p className="text-base font-medium leading-relaxed">{deck.narrativeAngle}</p>
          </section>

          <section className="space-y-3 pb-6 border-b" style={{ borderColor: 'var(--studio-border)' }}>
            <div className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
              04. Voice &amp; Anti-Slop Guardrails
            </div>
            <div className="flex flex-wrap gap-2">
              {deck.toneTraits.map((t) => (
                <span
                  key={t}
                  className="px-3 py-1 rounded-full text-xs font-medium border"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                >
                  {t}
                </span>
              ))}
            </div>
            <p className="text-sm font-medium">&ldquo;{deck.sampleGoodLine}&rdquo;</p>
          </section>

          <section className="space-y-3 pb-6 border-b" style={{ borderColor: 'var(--studio-border)' }}>
            <div className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
              05. Active Content Pillars ({selectedPillarCount} active · 100% total) &amp; Content Buckets ({selectedBucketCount})
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {displayPillars
                .filter((p) => p.selected !== false)
                .map((p, i) => (
                  <div
                    key={i}
                    className="rounded-xl border p-4 space-y-2.5"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                  >
                    <div className="flex justify-between text-xs font-semibold">
                      <span>{p.title}</span>
                      <span className="font-mono">{p.ratio}</span>
                    </div>
                    <p className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                      {p.summary}
                    </p>
                    {(p.buckets || []).filter((b) => b.selected !== false).length > 0 && (
                      <div className="pt-2 border-t space-y-1.5" style={{ borderColor: 'var(--studio-border)' }}>
                        <div className="text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                          Active Buckets
                        </div>
                        {(p.buckets || [])
                          .filter((b) => b.selected !== false)
                          .map((b, bi) => (
                            <div key={bi} className="text-xs">
                              <span className="font-semibold">{b.name}</span>{' '}
                              <span className="font-mono text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                                ({b.formats.join(', ')})
                              </span>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                ))}
            </div>
          </section>

          <section className="space-y-3">
            <div className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
              06. Sign-Off, Channels &amp; Posting Schedule
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(deck.platforms || []).map((pl, idx) => (
                <div
                  key={`${pl.name}_${idx}`}
                  className="rounded-xl border p-3.5 space-y-1"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                >
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span>{pl.name}</span>
                    <span className="font-mono text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                      {pl.cadence}
                    </span>
                  </div>
                  <p className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                    {pl.role}
                  </p>
                  {pl.formats?.length > 0 && (
                    <div className="text-[11px] font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                      Formats: {pl.formats.join(', ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : (
        <>
          {/* Interactive Slide Navigator Pills */}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {SLIDES.map((s) => {
              const active = s.id === slideIdx
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => switchSlide(s.id)}
                  className="text-left px-3 py-2.5 rounded-xl border transition-all"
                  style={{
                    backgroundColor: active ? 'var(--studio-surface)' : 'transparent',
                    borderColor: active ? 'var(--studio-ink)' : 'var(--studio-border)',
                  }}
                >
                  <div className="text-[11px] font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                    {s.num}
                  </div>
                  <div className="text-xs font-medium truncate mt-0.5">{s.title}</div>
                </button>
              )
            })}
          </div>

          {/* PRESENTATION SLIDE CANVAS */}
          <div
            className="rounded-3xl border p-7 sm:p-10 min-h-[460px] flex flex-col justify-between"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
          >
            {/* Unified Slide Header: Structured Full-Slide AI Edit on ALL 6 slides */}
            <div
              className="flex flex-wrap items-center justify-between gap-2 pb-5 border-b"
              style={{ borderColor: 'var(--studio-border)' }}
            >
              <div className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--studio-ink-muted)' }}>
                <currentSlide.icon className="w-4 h-4" />
                <span>SLIDE {currentSlide.num} OF 06</span>
                <span>/</span>
                <span style={{ color: 'var(--studio-ink)' }}>{currentSlide.title}</span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (aiSlideOpen && aiScope === 'slide') {
                      setAiSlideOpen(false)
                    } else {
                      setAiScope('slide')
                      setAiPreview(null)
                      setAiSlideOpen(true)
                    }
                    setAiError(null)
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold hover:opacity-85"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-ink)' }}
                >
                  <Sparkles className="w-3.5 h-3.5" /> Edit This Slide with AI
                </button>
                <button
                  type="button"
                  onClick={openEditor}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium hover:opacity-85"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                >
                  <Pencil className="w-3 h-3" /> Edit Manually
                </button>
              </div>
            </div>

            {/* FULL-SLIDE OR GLOBAL 6-SLIDE AI EDITOR */}
            {aiSlideOpen && (
              <div
                className="mt-4 rounded-2xl border p-4 space-y-3"
                style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-ink)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {aiScope === 'global'
                        ? 'Global Correction (Sweep All 6 Slides)'
                        : `Edit Slide ${currentSlide.num}: ${currentSlide.title}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div
                      className="inline-flex rounded-lg border p-0.5 text-[11px]"
                      style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setAiScope('slide')
                          setAiPreview(null)
                        }}
                        className="px-2 py-0.5 rounded-md font-medium"
                        style={
                          aiScope === 'slide'
                            ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }
                            : { color: 'var(--studio-ink-muted)' }
                        }
                      >
                        This Slide
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAiScope('global')
                          setAiPreview(null)
                        }}
                        className="px-2 py-0.5 rounded-md font-medium"
                        style={
                          aiScope === 'global'
                            ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }
                            : { color: 'var(--studio-ink-muted)' }
                        }
                      >
                        All 6 Slides
                      </button>
                    </div>
                    <button type="button" onClick={() => setAiSlideOpen(false)} aria-label="Close AI slide editor">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {aiPreview && (
                  <div
                    className="rounded-xl border p-3.5 space-y-2.5"
                    style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
                  >
                    <div className="text-[11px] uppercase tracking-wider font-semibold text-emerald-500">
                      {aiPreview.scope === 'global'
                        ? 'Proposed Global Update Across All 6 Slides'
                        : 'Proposed Full-Slide Update'}
                    </div>
                    <p className="text-xs font-medium leading-relaxed">{aiPreview.explanation}</p>
                    <ul className="space-y-1 text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                      {aiPreview.previewHighlights.map((h, idx) => (
                        <li key={idx}>• {h}</li>
                      ))}
                    </ul>
                    {aiPreview.learnedInsight && (
                      <div
                        className="rounded-lg border px-3 py-2 text-[11px]"
                        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
                      >
                        <strong style={{ color: 'var(--studio-ink)' }}>Brand Brain Insight Queued:</strong>{' '}
                        {aiPreview.learnedInsight.statement} (confirm in Today &amp; Approvals)
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setAiPreview(null)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-medium"
                        style={{ borderColor: 'var(--studio-border-strong)' }}
                      >
                        <RotateCcw className="w-3 h-3" /> Discard
                      </button>
                      <button
                        type="button"
                        onClick={handleApplySlideAI}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold"
                        style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                      >
                        <Check className="w-3.5 h-3.5" />
                        {aiPreview.scope === 'global' ? 'Apply To All 6 Slides' : 'Apply To Slide'}
                      </button>
                    </div>
                  </div>
                )}

                {aiError && (
                  <div className="text-xs px-3 py-2 rounded-lg border border-red-500/40 bg-red-500/10 text-red-400">
                    {aiError}
                  </div>
                )}

                <form onSubmit={(e) => void handleRunSlideAI(e)} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder={
                      aiScope === 'global'
                        ? 'e.g. We do not have a mobile app and never promise clinical efficacy. Sweep all 6 sections...'
                        : slideIdx === 1
                          ? 'e.g. Make 3 ICPs instead of 2: add enterprise legal teams...'
                          : slideIdx === 2
                            ? 'e.g. Shift our narrative to focus on privacy and update Competitors Do + How We Win...'
                            : 'Tell BLANC how to edit this entire slide...'
                    }
                    className="flex-1 rounded-xl border px-3.5 py-2 text-xs focus:outline-none"
                    style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
                    autoFocus
                  />
                  <button
                    type="submit"
                    disabled={aiLoading || !aiPrompt.trim()}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-45 shrink-0"
                    style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                  >
                    {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    {aiLoading
                      ? aiScope === 'global'
                        ? 'Sweeping 6 Slides...'
                        : 'Updating Slide...'
                      : aiPreview
                        ? 'Refine Further'
                        : aiScope === 'global'
                          ? 'Preview 6-Slide Sweep'
                          : 'Preview Slide Update'}
                  </button>
                </form>
              </div>
            )}

            {/* SLIDE BODY */}
            <div className="py-7 flex-1 flex flex-col justify-center">
              {slideIdx === 0 && (
                <div className="space-y-6">
                  <div className="space-y-3">
                    <div className="text-xs uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
                      Strategic North Star
                    </div>
                    <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight leading-tight">
                      {deck.northStar}
                    </h2>
                    <p className="text-base leading-relaxed max-w-3xl" style={{ color: 'var(--studio-ink-muted)' }}>
                      {deck.missionVision}
                    </p>
                  </div>

                  <div className="pt-4 border-t space-y-2.5" style={{ borderColor: 'var(--studio-border)' }}>
                    <div className="text-xs font-medium uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                      Verified Product Anchors (Locked Against Hallucination)
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {deck.coreProducts.map((prod) => (
                        <span
                          key={prod}
                          className="px-3.5 py-1.5 rounded-full border text-xs font-medium"
                          style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                        >
                          {prod}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {slideIdx === 1 && (
                <div className="space-y-5">
                  <div className={`grid grid-cols-1 ${deck.coreIcps.length >= 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-4`}>
                    {deck.coreIcps.map((icp, i) => (
                      <div
                        key={i}
                        className="rounded-2xl border p-5 space-y-3"
                        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                      >
                        <div className="text-xs font-mono uppercase" style={{ color: 'var(--studio-ink-muted)' }}>
                          Core ICP 0{i + 1}
                        </div>
                        <h3 className="text-base font-semibold">{icp.name}</h3>
                        <div className="space-y-2 text-xs leading-relaxed">
                          <div>
                            <span className="font-semibold">Daily Pain: </span>
                            <span style={{ color: 'var(--studio-ink-muted)' }}>{icp.pain}</span>
                          </div>
                          <div>
                            <span className="font-semibold">Scroll-Stop Trigger: </span>
                            <span style={{ color: 'var(--studio-ink-muted)' }}>{icp.trigger}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div
                    className="rounded-2xl border p-5 space-y-1"
                    style={{ backgroundColor: 'var(--studio-accent-soft)', borderColor: 'var(--studio-border-strong)' }}
                  >
                    <div className="text-xs font-semibold uppercase tracking-wider">Test ICP Bet (25% of Sprint)</div>
                    <div className="text-sm font-semibold">{deck.testIcp.name}</div>
                    <div className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                      {deck.testIcp.hypothesis}
                    </div>
                  </div>
                </div>
              )}

              {slideIdx === 2 && (
                <div className="space-y-6">
                  <div className="space-y-2">
                    <div className="text-xs uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                      Core Narrative &amp; Market Edge
                    </div>
                    <p className="text-lg sm:text-xl font-medium leading-relaxed">{deck.narrativeAngle}</p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div
                      className="rounded-2xl border p-5 space-y-3"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                    >
                      <div className="text-xs font-semibold uppercase tracking-wider text-rose-500">
                        What Competitors Do
                      </div>
                      <ul className="space-y-2 text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                        {deck.competitorsDo.map((c, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="text-rose-500 font-bold">x</span>
                            <span>{c}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div
                      className="rounded-2xl border p-5 space-y-3"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                    >
                      <div className="text-xs font-semibold uppercase tracking-wider text-emerald-500">
                        How {brandName} Wins
                      </div>
                      <ul className="space-y-2 text-xs leading-relaxed">
                        {deck.weDo.map((w, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="text-emerald-500 font-bold">+</span>
                            <span>{w}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {slideIdx === 3 && (
                <div className="space-y-6">
                  <div className="flex flex-wrap gap-2">
                    {deck.toneTraits.map((t) => (
                      <span
                        key={t}
                        className="px-3.5 py-1.5 rounded-full text-xs font-semibold border"
                        style={{
                          backgroundColor: 'var(--studio-accent)',
                          color: 'var(--studio-bg)',
                          borderColor: 'var(--studio-accent)',
                        }}
                      >
                        {t}
                      </span>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div
                      className="rounded-2xl border p-5 space-y-2"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                    >
                      <div className="text-xs font-semibold text-emerald-500 uppercase tracking-wider">
                        Sounds Like {brandName}
                      </div>
                      <p className="text-sm font-medium leading-relaxed">&ldquo;{deck.sampleGoodLine}&rdquo;</p>
                    </div>

                    <div
                      className="rounded-2xl border p-5 space-y-2"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                    >
                      <div className="text-xs font-semibold text-rose-500 uppercase tracking-wider">
                        Strictly Rejected AI Slop
                      </div>
                      <p className="text-sm line-through opacity-70 leading-relaxed">&ldquo;{deck.sampleBadLine}&rdquo;</p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-medium uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--studio-ink-muted)' }}>
                      <ShieldCheck className="w-3.5 h-3.5" /> Hard-Banned Words &amp; AI Rhythm Tells (+ Zero Long Dashes)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {deck.bannedWords.map((w) => (
                        <span
                          key={w}
                          className="px-2.5 py-1 rounded-lg border text-xs"
                          style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
                        >
                          {w}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* SLIDE 5: INTERACTIVE PILLARS & CONTENT BUCKETS PICKER */}
              {slideIdx === 4 && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {deck.platforms.map((pl, i) => (
                      <div
                        key={i}
                        className="rounded-2xl border p-4 space-y-1.5"
                        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold">{pl.name}</span>
                          <span className="text-xs font-mono px-2 py-0.5 rounded-full border" style={{ borderColor: 'var(--studio-border-strong)' }}>
                            {pl.cadence}
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                          {pl.role}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Interactive Curated Picker Header */}
                  <div
                    className="rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-2"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  >
                    <div className="text-xs">
                      <span className="font-semibold">Pick Your Content Pillars &amp; Content Buckets:</span>{' '}
                      <span style={{ color: 'var(--studio-ink-muted)' }}>
                        Click any pillar or bucket below to toggle it ON/OFF. Only active selections go into your calendar.
                      </span>
                    </div>
                    <span className="text-[11px] font-mono px-2.5 py-1 rounded-full border" style={{ borderColor: 'var(--studio-ink)' }}>
                      {selectedPillarCount} Pillars (Ideal: 3 to 5) · {selectedBucketCount} Buckets (Ideal: 4 to 8)
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {displayPillars.map((p, i) => {
                      const isPillarOn = p.selected !== false
                      const buckets =
                        p.buckets && p.buckets.length > 0
                          ? p.buckets
                          : [
                              {
                                name: `${p.title} Walkthroughs`,
                                cadence: '3x / month',
                                formats: ['Screen Recording', 'Carousel'],
                                angle: p.summary,
                                selected: true,
                              },
                              {
                                name: `${p.title} Proof Cards`,
                                cadence: '2x / month',
                                formats: ['Static Proof Card', 'Text Post'],
                                angle: `Real example tied directly to ${brandName}.`,
                                selected: true,
                              },
                            ]
                      return (
                        <div
                          key={i}
                          className="rounded-2xl border p-4 space-y-3 transition-all"
                          style={{
                            backgroundColor: 'var(--studio-bg)',
                            borderColor: isPillarOn ? 'var(--studio-ink)' : 'var(--studio-border)',
                            opacity: isPillarOn ? 1 : 0.62,
                          }}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 text-xs font-semibold">
                                <span>{p.title}</span>
                                <span className="font-mono text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                                  {p.ratio}
                                </span>
                              </div>
                              <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                                {p.summary}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => togglePillarSelected(i)}
                              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold"
                              style={
                                isPillarOn
                                  ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)', borderColor: 'var(--studio-accent)' }
                                  : { borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink)' }
                              }
                            >
                              {isPillarOn ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                              {isPillarOn ? 'Active' : 'Select'}
                            </button>
                          </div>

                          {isPillarOn && (
                            <div className="pt-2.5 border-t space-y-2" style={{ borderColor: 'var(--studio-border)' }}>
                              <div className="text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                                Content Buckets (Click To Toggle)
                              </div>
                              {buckets.map((b, bi) => {
                                const isBucketOn = b.selected !== false
                                return (
                                  <button
                                    key={bi}
                                    type="button"
                                    onClick={() => toggleBucketSelected(i, bi)}
                                    className="w-full text-left rounded-xl border p-2.5 space-y-1.5 transition-all"
                                    style={{
                                      backgroundColor: 'var(--studio-surface)',
                                      borderColor: isBucketOn ? 'var(--studio-border-strong)' : 'var(--studio-border)',
                                      opacity: isBucketOn ? 1 : 0.5,
                                    }}
                                  >
                                    <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                                      <span className="inline-flex items-center gap-1.5">
                                        <span
                                          className="w-3.5 h-3.5 rounded border inline-flex items-center justify-center shrink-0"
                                          style={
                                            isBucketOn
                                              ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)', borderColor: 'var(--studio-accent)' }
                                              : { borderColor: 'var(--studio-border-strong)' }
                                          }
                                        >
                                          {isBucketOn && <Check className="w-2.5 h-2.5" />}
                                        </span>
                                        {b.name}
                                      </span>
                                      <span className="text-[10px] font-mono shrink-0" style={{ color: 'var(--studio-ink-muted)' }}>
                                        {b.cadence}
                                      </span>
                                    </div>
                                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                                      {b.angle}
                                    </p>
                                    <div className="flex flex-wrap gap-1 pt-0.5">
                                      {b.formats.map((f) => (
                                        <span
                                          key={f}
                                          className="text-[10px] px-1.5 py-0.5 rounded border font-mono"
                                          style={{ borderColor: 'var(--studio-border-strong)' }}
                                        >
                                          {f}
                                        </span>
                                      ))}
                                    </div>
                                  </button>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {slideIdx === 5 && (
                <div className="text-center max-w-xl mx-auto space-y-6">
                  <div className="space-y-2">
                    <div className="text-xs uppercase tracking-[0.16em]" style={{ color: 'var(--studio-ink-muted)' }}>
                      {approved ? 'Strategy Locked Into 3D Brand Brain' : 'Next Step: Logo & Visual Kit'}
                    </div>
                    <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                      {approved && hasCalendar
                        ? 'Your strategy is approved and your calendar is ready.'
                        : 'Approve this presentation to configure your Logo & Visual Direction.'}
                    </h2>
                    <p className="text-sm leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                      {approved && hasCalendar
                        ? 'Open the Calendar Squares view to inspect posts, drop comments, or expand to the full month.'
                        : 'Before generating a single image, upload your logo once and choose either the IG/Pinterest Reference Hunt prompt or the 8-Part Visual Bible prompt.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => onDiscussSlide('Full Strategy Presentation')}
                      className="px-4 py-2.5 rounded-xl border text-xs font-medium"
                      style={{ borderColor: 'var(--studio-border-strong)' }}
                    >
                      Discuss Changes with BLANC
                    </button>

                    <button
                      type="button"
                      onClick={onApproveAndContinue}
                      disabled={isBuildingCalendar}
                      className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold hover:opacity-90 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Approve Strategy &amp; Open Logo + Visual Kit
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Slide Footer Navigation */}
            <div
              className="pt-5 border-t flex items-center justify-between gap-3"
              style={{ borderColor: 'var(--studio-border)' }}
            >
              <button
                type="button"
                onClick={() => switchSlide(Math.max(0, slideIdx - 1))}
                disabled={slideIdx === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-medium disabled:opacity-35"
                style={{ borderColor: 'var(--studio-border-strong)' }}
              >
                <ChevronLeft className="w-4 h-4" /> Previous
              </button>

              <div className="flex items-center gap-1.5">
                {SLIDES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => switchSlide(s.id)}
                    aria-label={`Slide ${s.num}`}
                    className="h-2 rounded-full transition-all"
                    style={{
                      width: s.id === slideIdx ? 22 : 8,
                      backgroundColor: s.id === slideIdx ? 'var(--studio-ink)' : 'var(--studio-border-strong)',
                    }}
                  />
                ))}
              </div>

              {slideIdx < SLIDES.length - 1 ? (
                <button
                  type="button"
                  onClick={() => switchSlide(Math.min(SLIDES.length - 1, slideIdx + 1))}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold"
                  style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                >
                  Next Slide <ChevronRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onApproveAndContinue}
                  disabled={isBuildingCalendar}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
                  style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Approve &amp; Continue
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {/* Manual Slide Editor Modal (Full freedom: add/remove ICPs, edit Competitors/Wins, etc.) */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div
            className="w-full max-w-xl rounded-2xl border p-6 space-y-4 max-h-[85vh] overflow-y-auto"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
          >
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold">Edit Slide {currentSlide.num}: {currentSlide.title}</div>
              <button type="button" onClick={() => setEditing(false)} aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>

            {slideIdx === 0 && (
              <div className="space-y-3">
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold">Brand Tagline</span>
                  <input
                    type="text"
                    value={draftDeck.brandTagline}
                    onChange={(e) => setDraftDeck({ ...draftDeck, brandTagline: e.target.value })}
                    className="w-full rounded-xl border px-3 py-2 text-xs"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold">Strategic North Star</span>
                  <textarea
                    rows={3}
                    value={draftDeck.northStar}
                    onChange={(e) => setDraftDeck({ ...draftDeck, northStar: e.target.value })}
                    className="w-full rounded-xl border p-3 text-xs"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold">Mission &amp; Core Truth</span>
                  <textarea
                    rows={3}
                    value={draftDeck.missionVision}
                    onChange={(e) => setDraftDeck({ ...draftDeck, missionVision: e.target.value })}
                    className="w-full rounded-xl border p-3 text-xs"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  />
                </label>
              </div>
            )}

            {slideIdx === 1 && (
              <div className="space-y-3">
                {draftDeck.coreIcps.map((icp, i) => (
                  <div key={i} className="space-y-2 p-3 rounded-xl border" style={{ borderColor: 'var(--studio-border)' }}>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-mono uppercase" style={{ color: 'var(--studio-ink-muted)' }}>
                        Core ICP 0{i + 1}
                      </span>
                      {draftDeck.coreIcps.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraftDeck({
                              ...draftDeck,
                              coreIcps: draftDeck.coreIcps.filter((_, idx) => idx !== i),
                            })
                          }
                          className="inline-flex items-center gap-1 text-[11px] text-rose-500"
                        >
                          <Trash2 className="w-3 h-3" /> Remove
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={icp.name}
                      onChange={(e) => {
                        const next = [...draftDeck.coreIcps]
                        next[i] = { ...next[i], name: e.target.value }
                        setDraftDeck({ ...draftDeck, coreIcps: next })
                      }}
                      placeholder="ICP Name"
                      className="w-full rounded-lg border px-2.5 py-1.5 text-xs font-semibold"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                    />
                    <textarea
                      rows={2}
                      value={icp.pain}
                      onChange={(e) => {
                        const next = [...draftDeck.coreIcps]
                        next[i] = { ...next[i], pain: e.target.value }
                        setDraftDeck({ ...draftDeck, coreIcps: next })
                      }}
                      placeholder="Daily Pain"
                      className="w-full rounded-lg border p-2 text-xs"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                    />
                    <textarea
                      rows={2}
                      value={icp.trigger}
                      onChange={(e) => {
                        const next = [...draftDeck.coreIcps]
                        next[i] = { ...next[i], trigger: e.target.value }
                        setDraftDeck({ ...draftDeck, coreIcps: next })
                      }}
                      placeholder="Scroll-Stop Trigger"
                      className="w-full rounded-lg border p-2 text-xs"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                    />
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    setDraftDeck({
                      ...draftDeck,
                      coreIcps: [
                        ...draftDeck.coreIcps,
                        { name: 'New Target ICP', pain: 'Specific daily friction', trigger: 'Clear proof trigger' },
                      ],
                    })
                  }
                  className="w-full py-2 rounded-xl border border-dashed text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  style={{ borderColor: 'var(--studio-border-strong)' }}
                >
                  <Plus className="w-3.5 h-3.5" /> Add Another ICP
                </button>
              </div>
            )}

            {slideIdx === 2 && (
              <div className="space-y-3">
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold">Core Narrative (Keep to 2 to 3 sentences)</span>
                  <textarea
                    rows={3}
                    value={draftDeck.narrativeAngle}
                    onChange={(e) => setDraftDeck({ ...draftDeck, narrativeAngle: e.target.value })}
                    className="w-full rounded-xl border p-3 text-xs"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold">What Competitors Do (one per line)</span>
                  <textarea
                    rows={3}
                    value={draftDeck.competitorsDo.join('\n')}
                    onChange={(e) =>
                      setDraftDeck({
                        ...draftDeck,
                        competitorsDo: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean),
                      })
                    }
                    className="w-full rounded-xl border p-3 text-xs"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold">How {brandName} Wins (one per line)</span>
                  <textarea
                    rows={3}
                    value={draftDeck.weDo.join('\n')}
                    onChange={(e) =>
                      setDraftDeck({
                        ...draftDeck,
                        weDo: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean),
                      })
                    }
                    className="w-full rounded-xl border p-3 text-xs"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  />
                </label>
              </div>
            )}

            {slideIdx === 3 && (
              <div className="space-y-3">
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold">Sounds Like {brandName}</span>
                  <textarea
                    rows={3}
                    value={draftDeck.sampleGoodLine}
                    onChange={(e) => setDraftDeck({ ...draftDeck, sampleGoodLine: e.target.value })}
                    className="w-full rounded-xl border p-3 text-xs"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold">Hard-Banned Words (comma separated)</span>
                  <input
                    type="text"
                    value={draftDeck.bannedWords.join(', ')}
                    onChange={(e) =>
                      setDraftDeck({
                        ...draftDeck,
                        bannedWords: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                      })
                    }
                    className="w-full rounded-xl border px-3 py-2 text-xs"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  />
                </label>
              </div>
            )}

            {(slideIdx === 4 || slideIdx === 5) && (
              <div className="space-y-3">
                {draftDeck.pillars.map((p, i) => (
                  <div key={i} className="space-y-2 p-3 rounded-xl border" style={{ borderColor: 'var(--studio-border)' }}>
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={p.title}
                        onChange={(e) => {
                          const next = [...draftDeck.pillars]
                          next[i] = { ...next[i], title: e.target.value }
                          setDraftDeck({ ...draftDeck, pillars: next })
                        }}
                        className="col-span-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold"
                        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                      />
                      <input
                        type="text"
                        value={p.ratio}
                        onChange={(e) => {
                          const next = [...draftDeck.pillars]
                          next[i] = { ...next[i], ratio: e.target.value }
                          setDraftDeck({ ...draftDeck, pillars: next })
                        }}
                        className="rounded-lg border px-2.5 py-1.5 text-xs font-mono"
                        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={p.summary}
                      onChange={(e) => {
                        const next = [...draftDeck.pillars]
                        next[i] = { ...next[i], summary: e.target.value }
                        setDraftDeck({ ...draftDeck, pillars: next })
                      }}
                      className="w-full rounded-lg border p-2 text-xs"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-4 py-2 rounded-xl border text-xs"
                style={{ borderColor: 'var(--studio-border-strong)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveEdit}
                className="px-4 py-2 rounded-xl text-xs font-semibold"
                style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
