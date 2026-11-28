'use client'

import React, { useState } from 'react'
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
} from 'lucide-react'
import type { StrategySlideDeck } from '@/actions/agencySuite'
import { InlineAIEditBox } from './InlineAIEditBox'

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
  onDiscussSlide: (slideTitle: string) => void
  onApproveAndBuildCalendar: () => void
  onOpenCalendar: () => void
}

const SLIDES = [
  { id: 0, num: '01', title: 'Positioning & North Star', icon: Sparkles },
  { id: 1, num: '02', title: 'Target ICPs & Triggers', icon: Target },
  { id: 2, num: '03', title: 'Narrative & Market Edge', icon: Swords },
  { id: 3, num: '04', title: 'Voice & Anti-Slop Rules', icon: Volume2 },
  { id: 4, num: '05', title: 'Channels & Pillars', icon: Layers },
  { id: 5, num: '06', title: 'Sign-Off & Launch', icon: Rocket },
] as const

type AIEditField =
  | 'northStar'
  | 'missionVision'
  | 'narrativeAngle'
  | 'sampleGoodLine'
  | null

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
  onDiscussSlide,
  onApproveAndBuildCalendar,
  onOpenCalendar,
}: StrategyDeckPresenterProps) {
  const [viewMode, setViewMode] = useState<'slides' | 'document'>('slides')
  const [slideIdx, setSlideIdx] = useState(0)
  const [editing, setEditing] = useState(false)
  const [draftDeck, setDraftDeck] = useState<StrategySlideDeck>(deck)
  const [aiField, setAiField] = useState<AIEditField>(null)

  const openEditor = () => {
    setDraftDeck(JSON.parse(JSON.stringify(deck)))
    setEditing(true)
  }

  const saveEdit = () => {
    onUpdateDeck(draftDeck, `Updated Slide ${SLIDES[slideIdx].num}: ${SLIDES[slideIdx].title}`)
    setEditing(false)
  }

  const applyAIField = (field: NonNullable<AIEditField>, value: string, label: string) => {
    const nextDeck: StrategySlideDeck = { ...deck, [field]: value }
    onUpdateDeck(nextDeck, `Refined ${label} with BLANC`)
  }

  const currentSlide = SLIDES[slideIdx]

  return (
    <div className="max-w-5xl mx-auto py-6 px-5 sm:px-8 space-y-5">
      {/* Top Deck Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
            <span>Strategy Presentation ({sectorLabel})</span>
            {approved && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium normal-case tracking-normal bg-emerald-50 text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="w-3 h-3" /> Approved
              </span>
            )}
          </div>
          <h1 className="text-xl font-semibold tracking-tight mt-0.5">{brandName}: {deck.brandTagline}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Presentation vs Document toggle */}
          <div className="inline-flex rounded-xl border p-0.5" style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}>
            <button
              type="button"
              onClick={() => setViewMode('slides')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium"
              style={viewMode === 'slides' ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' } : { color: 'var(--studio-ink-muted)' }}
            >
              <Presentation className="w-3.5 h-3.5" /> Deck
            </button>
            <button
              type="button"
              onClick={() => setViewMode('document')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium"
              style={viewMode === 'document' ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' } : { color: 'var(--studio-ink-muted)' }}
            >
              <FileText className="w-3.5 h-3.5" /> Document
            </button>
          </div>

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
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
            >
              Open 2-Week Calendar <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onApproveAndBuildCalendar}
              disabled={isBuildingCalendar}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium disabled:opacity-50"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {isBuildingCalendar ? 'Building Calendar...' : approved ? 'Build 2-Week Calendar' : 'Approve & Build Calendar'}
            </button>
          )}
        </div>
      </div>

      {/* FULL DOCUMENT VIEW (Clean scannable executive brief with inline Edit with AI) */}
      {viewMode === 'document' ? (
        <div
          className="rounded-3xl border p-7 sm:p-10 space-y-8 shadow-sm"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
        >
          {/* Section 1: North Star */}
          <section className="space-y-2.5 pb-6 border-b" style={{ borderColor: 'var(--studio-border)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
                01. Strategic North Star
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAiField(aiField === 'northStar' ? null : 'northStar')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium hover:opacity-80"
                  style={{ borderColor: 'var(--studio-ink)', backgroundColor: 'var(--studio-bg)' }}
                >
                  <Sparkles className="w-3 h-3" /> Edit with AI
                </button>
                <button
                  type="button"
                  onClick={() => { setSlideIdx(0); openEditor() }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium"
                  style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }}
                >
                  <Pencil className="w-3 h-3" /> Edit
                </button>
              </div>
            </div>
            <h2 className="text-2xl font-semibold tracking-tight leading-snug">{deck.northStar}</h2>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>{deck.missionVision}</p>
            {aiField === 'northStar' && (
              <InlineAIEditBox
                brandId={brandId}
                brandName={brandName}
                industry={industry}
                sectionLabel="Strategic North Star"
                currentContent={deck.northStar}
                contextSummary={deck.missionVision}
                onApply={(v) => applyAIField('northStar', v, 'Strategic North Star')}
                onClose={() => setAiField(null)}
              />
            )}
          </section>

          {/* Section 2: ICPs */}
          <section className="space-y-3 pb-6 border-b" style={{ borderColor: 'var(--studio-border)' }}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
                02. Target ICPs & Buying Triggers
              </span>
              <button
                type="button"
                onClick={() => { setSlideIdx(1); openEditor() }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium"
                style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }}
              >
                <Pencil className="w-3 h-3" /> Edit ICPs
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {deck.coreIcps.map((icp, i) => (
                <div key={i} className="rounded-2xl border p-4 space-y-1.5" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}>
                  <div className="text-sm font-semibold">{icp.name}</div>
                  <div className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}><strong>Pain:</strong> {icp.pain}</div>
                  <div className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}><strong>Trigger:</strong> {icp.trigger}</div>
                </div>
              ))}
            </div>
          </section>

          {/* Section 3: Narrative */}
          <section className="space-y-3 pb-6 border-b" style={{ borderColor: 'var(--studio-border)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
                03. Core Narrative & Competitive Edge
              </span>
              <button
                type="button"
                onClick={() => setAiField(aiField === 'narrativeAngle' ? null : 'narrativeAngle')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium"
                style={{ borderColor: 'var(--studio-ink)', backgroundColor: 'var(--studio-bg)' }}
              >
                <Sparkles className="w-3 h-3" /> Edit with AI
              </button>
            </div>
            <p className="text-base font-medium leading-relaxed">{deck.narrativeAngle}</p>
            {aiField === 'narrativeAngle' && (
              <InlineAIEditBox
                brandId={brandId}
                brandName={brandName}
                industry={industry}
                sectionLabel="Core Narrative & Category Enemy"
                currentContent={deck.narrativeAngle}
                contextSummary={deck.northStar}
                onApply={(v) => applyAIField('narrativeAngle', v, 'Core Narrative')}
                onClose={() => setAiField(null)}
              />
            )}
          </section>

          {/* Section 4: Voice */}
          <section className="space-y-3 pb-6 border-b" style={{ borderColor: 'var(--studio-border)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
                04. Voice & Anti-Slop Guardrails
              </span>
              <button
                type="button"
                onClick={() => setAiField(aiField === 'sampleGoodLine' ? null : 'sampleGoodLine')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium"
                style={{ borderColor: 'var(--studio-ink)', backgroundColor: 'var(--studio-bg)' }}
              >
                <Sparkles className="w-3 h-3" /> Edit Sample Line with AI
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {deck.toneTraits.map((t) => (
                <span key={t} className="px-3 py-1 rounded-full text-xs font-medium border" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}>
                  {t}
                </span>
              ))}
            </div>
            <p className="text-sm font-medium">&ldquo;{deck.sampleGoodLine}&rdquo;</p>
            {aiField === 'sampleGoodLine' && (
              <InlineAIEditBox
                brandId={brandId}
                brandName={brandName}
                industry={industry}
                sectionLabel="Sample Brand Line"
                currentContent={deck.sampleGoodLine}
                contextSummary={deck.toneTraits.join(', ')}
                onApply={(v) => applyAIField('sampleGoodLine', v, 'Sample Brand Line')}
                onClose={() => setAiField(null)}
              />
            )}
          </section>

          {/* Section 5: Channels & Pillars */}
          <section className="space-y-3">
            <span className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
              05. Channels & Content Pillars
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {deck.pillars.map((p, i) => (
                <div key={i} className="rounded-xl border p-4 space-y-1" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}>
                  <div className="flex justify-between text-xs font-semibold">
                    <span>{p.title}</span>
                    <span className="font-mono">{p.ratio}</span>
                  </div>
                  <p className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>{p.summary}</p>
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
                  onClick={() => { setSlideIdx(s.id); setAiField(null) }}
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

          {/* DESIGNED PRESENTATION SLIDE CANVAS */}
          <div
            className="rounded-3xl border p-7 sm:p-10 min-h-[440px] flex flex-col justify-between shadow-sm"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
          >
            {/* Slide Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-5 border-b" style={{ borderColor: 'var(--studio-border)' }}>
              <div className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--studio-ink-muted)' }}>
                <currentSlide.icon className="w-4 h-4" />
                <span>SLIDE {currentSlide.num} OF 06</span>
                <span>/</span>
                <span style={{ color: 'var(--studio-ink)' }}>{currentSlide.title}</span>
              </div>

              <button
                type="button"
                onClick={openEditor}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium hover:opacity-85"
                style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
              >
                <Pencil className="w-3 h-3" /> Edit Slide Manually
              </button>
            </div>

            {/* SLIDE CONTENT */}
            <div className="py-7 flex-1 flex flex-col justify-center">
              {/* SLIDE 1: Positioning & North Star */}
              {slideIdx === 0 && (
                <div className="space-y-6">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
                        Strategic North Star
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setAiField(aiField === 'northStar' ? null : 'northStar')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium hover:opacity-85"
                          style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-ink)' }}
                        >
                          <Sparkles className="w-3.5 h-3.5" /> Edit North Star with AI
                        </button>
                        <button
                          type="button"
                          onClick={() => setAiField(aiField === 'missionVision' ? null : 'missionVision')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium hover:opacity-85"
                          style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                        >
                          <Sparkles className="w-3.5 h-3.5" /> Edit Mission with AI
                        </button>
                      </div>
                    </div>

                    <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight leading-tight">
                      {deck.northStar}
                    </h2>

                    {aiField === 'northStar' && (
                      <InlineAIEditBox
                        brandId={brandId}
                        brandName={brandName}
                        industry={industry}
                        sectionLabel="Strategic North Star"
                        currentContent={deck.northStar}
                        contextSummary={deck.missionVision}
                        onApply={(v) => applyAIField('northStar', v, 'Strategic North Star')}
                        onClose={() => setAiField(null)}
                      />
                    )}

                    <p className="text-base leading-relaxed max-w-3xl" style={{ color: 'var(--studio-ink-muted)' }}>
                      {deck.missionVision}
                    </p>

                    {aiField === 'missionVision' && (
                      <InlineAIEditBox
                        brandId={brandId}
                        brandName={brandName}
                        industry={industry}
                        sectionLabel="Mission & Core Truth"
                        currentContent={deck.missionVision}
                        contextSummary={deck.northStar}
                        onApply={(v) => applyAIField('missionVision', v, 'Mission & Core Truth')}
                        onClose={() => setAiField(null)}
                      />
                    )}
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

              {/* SLIDE 2: Target ICPs & Buying Triggers */}
              {slideIdx === 1 && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {deck.coreIcps.map((icp, i) => (
                      <div
                        key={i}
                        className="rounded-2xl border p-5 space-y-3"
                        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                      >
                        <div className="text-xs font-mono uppercase" style={{ color: 'var(--studio-ink-muted)' }}>
                          Core ICP 0{i + 1}
                        </div>
                        <h3 className="text-lg font-semibold">{icp.name}</h3>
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
                    className="rounded-2xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{ backgroundColor: 'var(--studio-accent-soft)', borderColor: 'var(--studio-border-strong)' }}
                  >
                    <div className="space-y-1">
                      <div className="text-xs font-semibold uppercase tracking-wider">Test ICP Bet (25% of Sprint)</div>
                      <div className="text-sm font-semibold">{deck.testIcp.name}</div>
                      <div className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                        {deck.testIcp.hypothesis}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* SLIDE 3: Narrative & Market Edge */}
              {slideIdx === 2 && (
                <div className="space-y-6">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                        Core Narrative & Category Enemy
                      </div>
                      <button
                        type="button"
                        onClick={() => setAiField(aiField === 'narrativeAngle' ? null : 'narrativeAngle')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium"
                        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-ink)' }}
                      >
                        <Sparkles className="w-3.5 h-3.5" /> Edit Narrative with AI
                      </button>
                    </div>
                    <p className="text-lg sm:text-xl font-medium leading-relaxed">{deck.narrativeAngle}</p>
                    {aiField === 'narrativeAngle' && (
                      <InlineAIEditBox
                        brandId={brandId}
                        brandName={brandName}
                        industry={industry}
                        sectionLabel="Core Narrative & Category Enemy"
                        currentContent={deck.narrativeAngle}
                        contextSummary={deck.northStar}
                        onApply={(v) => applyAIField('narrativeAngle', v, 'Core Narrative')}
                        onClose={() => setAiField(null)}
                      />
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div
                      className="rounded-2xl border p-5 space-y-3"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                    >
                      <div className="text-xs font-semibold uppercase tracking-wider text-rose-600">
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
                      <div className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                        How {brandName} Wins
                      </div>
                      <ul className="space-y-2 text-xs leading-relaxed">
                        {deck.weDo.map((w, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="text-emerald-600 font-bold">+</span>
                            <span>{w}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {/* SLIDE 4: Voice & Anti-Slop Guardrails */}
              {slideIdx === 3 && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-2">
                      {deck.toneTraits.map((t) => (
                        <span
                          key={t}
                          className="px-3.5 py-1.5 rounded-full text-xs font-semibold border"
                          style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)', borderColor: 'var(--studio-accent)' }}
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setAiField(aiField === 'sampleGoodLine' ? null : 'sampleGoodLine')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-ink)' }}
                    >
                      <Sparkles className="w-3.5 h-3.5" /> Edit Sample Hook with AI
                    </button>
                  </div>

                  {aiField === 'sampleGoodLine' && (
                    <InlineAIEditBox
                      brandId={brandId}
                      brandName={brandName}
                      industry={industry}
                      sectionLabel="Sample On-Brand Hook"
                      currentContent={deck.sampleGoodLine}
                      contextSummary={deck.toneTraits.join(', ')}
                      onApply={(v) => applyAIField('sampleGoodLine', v, 'Sample On-Brand Hook')}
                      onClose={() => setAiField(null)}
                    />
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-2xl border p-5 space-y-2" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}>
                      <div className="text-xs font-semibold text-emerald-700 uppercase tracking-wider">Sounds Like {brandName}</div>
                      <p className="text-sm font-medium leading-relaxed">&ldquo;{deck.sampleGoodLine}&rdquo;</p>
                    </div>

                    <div className="rounded-2xl border p-5 space-y-2" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}>
                      <div className="text-xs font-semibold text-rose-600 uppercase tracking-wider">Strictly Rejected AI Slop</div>
                      <p className="text-sm line-through opacity-70 leading-relaxed">&ldquo;{deck.sampleBadLine}&rdquo;</p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-medium uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--studio-ink-muted)' }}>
                      <ShieldCheck className="w-3.5 h-3.5" /> Hard-Banned Words (+ Zero Long Dashes)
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

              {/* SLIDE 5: Social Channels & Pillars */}
              {slideIdx === 4 && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {deck.platforms.map((pl, i) => (
                      <div
                        key={i}
                        className="rounded-2xl border p-5 space-y-2.5"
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
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {pl.formats.map((f) => (
                            <span key={f} className="text-[11px] px-2 py-0.5 rounded-md border" style={{ borderColor: 'var(--studio-border)' }}>
                              {f}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {deck.pillars.map((p, i) => (
                      <div
                        key={i}
                        className="rounded-xl border p-4 space-y-1.5"
                        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                      >
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span>{p.title}</span>
                          <span className="font-mono">{p.ratio}</span>
                        </div>
                        <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                          {p.summary}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* SLIDE 6: Sign-Off & Launch */}
              {slideIdx === 5 && (
                <div className="text-center max-w-xl mx-auto space-y-6">
                  <div className="space-y-2">
                    <div className="text-xs uppercase tracking-[0.16em]" style={{ color: 'var(--studio-ink-muted)' }}>
                      {approved ? 'Strategy Locked Into Brand Brain' : 'Ready For Execution'}
                    </div>
                    <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                      {approved && hasCalendar
                        ? 'Your strategy is approved and your 2-week sprint is live.'
                        : 'Approve this presentation to launch your first 2-week social sprint.'}
                    </h2>
                    <p className="text-sm leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                      {approved && hasCalendar
                        ? 'Open the 2-Week Calendar to review every post in tabular view, draft copy, generate visuals, and approve.'
                        : 'BLANC will lock these positioning rules into your Brand Brain and immediately brief the Planner to build 8 concrete posts across your channels.'}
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

                    {approved && hasCalendar ? (
                      <button
                        type="button"
                        onClick={onOpenCalendar}
                        className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-medium hover:opacity-90"
                        style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
                      >
                        Open 2-Week Calendar <ArrowRight className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onApproveAndBuildCalendar}
                        disabled={isBuildingCalendar}
                        className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-medium hover:opacity-90 disabled:opacity-50"
                        style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {isBuildingCalendar ? 'Building 2-Week Calendar...' : 'Approve Presentation & Build 2-Week Calendar'}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Slide Footer Navigation */}
            <div className="pt-5 border-t flex items-center justify-between gap-3" style={{ borderColor: 'var(--studio-border)' }}>
              <button
                type="button"
                onClick={() => { setSlideIdx((i) => Math.max(0, i - 1)); setAiField(null) }}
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
                    onClick={() => { setSlideIdx(s.id); setAiField(null) }}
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
                  onClick={() => { setSlideIdx((i) => Math.min(SLIDES.length - 1, i + 1)); setAiField(null) }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium"
                  style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
                >
                  Next Slide <ChevronRight className="w-4 h-4" />
                </button>
              ) : approved && hasCalendar ? (
                <button
                  type="button"
                  onClick={onOpenCalendar}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium"
                  style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
                >
                  Open Calendar <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onApproveAndBuildCalendar}
                  disabled={isBuildingCalendar}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium disabled:opacity-50"
                  style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Approve & Build Calendar
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {/* CLEAN FOCUSED EDIT MODAL (Only opens when user clicks "Edit Slide Manually") */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-[2px] p-4">
          <div
            className="max-w-xl w-full rounded-2xl border p-6 space-y-4 shadow-2xl max-h-[85vh] overflow-y-auto"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
          >
            <div className="flex items-center justify-between pb-3 border-b" style={{ borderColor: 'var(--studio-border)' }}>
              <h3 className="text-base font-semibold">Edit Slide {currentSlide.num}: {currentSlide.title}</h3>
              <button type="button" onClick={() => setEditing(false)} className="p-1 rounded-lg border" style={{ borderColor: 'var(--studio-border)' }}>
                <X className="w-4 h-4" />
              </button>
            </div>

            {slideIdx === 0 && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium">Strategic North Star</label>
                  <textarea
                    rows={2}
                    value={draftDeck.northStar}
                    onChange={(e) => setDraftDeck({ ...draftDeck, northStar: e.target.value })}
                    className="w-full rounded-xl border p-2.5 text-xs"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Mission & Core Truth</label>
                  <textarea
                    rows={3}
                    value={draftDeck.missionVision}
                    onChange={(e) => setDraftDeck({ ...draftDeck, missionVision: e.target.value })}
                    className="w-full rounded-xl border p-2.5 text-xs"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Verified Products (comma separated)</label>
                  <input
                    type="text"
                    value={draftDeck.coreProducts.join(', ')}
                    onChange={(e) =>
                      setDraftDeck({
                        ...draftDeck,
                        coreProducts: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                      })
                    }
                    className="w-full rounded-xl border p-2.5 text-xs"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                  />
                </div>
              </div>
            )}

            {slideIdx === 1 && (
              <div className="space-y-3">
                {draftDeck.coreIcps.map((icp, i) => (
                  <div key={i} className="p-3 rounded-xl border space-y-2" style={{ borderColor: 'var(--studio-border)' }}>
                    <input
                      type="text"
                      value={icp.name}
                      onChange={(e) => {
                        const next = [...draftDeck.coreIcps]
                        next[i] = { ...next[i], name: e.target.value }
                        setDraftDeck({ ...draftDeck, coreIcps: next })
                      }}
                      className="w-full rounded-lg border px-2.5 py-1.5 text-xs font-semibold"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                    />
                    <textarea
                      rows={2}
                      value={icp.pain}
                      onChange={(e) => {
                        const next = [...draftDeck.coreIcps]
                        next[i] = { ...next[i], pain: e.target.value }
                        setDraftDeck({ ...draftDeck, coreIcps: next })
                      }}
                      className="w-full rounded-lg border p-2 text-xs"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                    />
                    <input
                      type="text"
                      value={icp.trigger}
                      onChange={(e) => {
                        const next = [...draftDeck.coreIcps]
                        next[i] = { ...next[i], trigger: e.target.value }
                        setDraftDeck({ ...draftDeck, coreIcps: next })
                      }}
                      className="w-full rounded-lg border px-2.5 py-1.5 text-xs"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                    />
                  </div>
                ))}
              </div>
            )}

            {slideIdx === 2 && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium">Narrative Angle</label>
                  <textarea
                    rows={3}
                    value={draftDeck.narrativeAngle}
                    onChange={(e) => setDraftDeck({ ...draftDeck, narrativeAngle: e.target.value })}
                    className="w-full rounded-xl border p-2.5 text-xs"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">How We Win (one per line)</label>
                  <textarea
                    rows={3}
                    value={draftDeck.weDo.join('\n')}
                    onChange={(e) => setDraftDeck({ ...draftDeck, weDo: e.target.value.split('\n').filter(Boolean) })}
                    className="w-full rounded-xl border p-2.5 text-xs"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                  />
                </div>
              </div>
            )}

            {slideIdx === 3 && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium">Sample On-Brand Line</label>
                  <textarea
                    rows={2}
                    value={draftDeck.sampleGoodLine}
                    onChange={(e) => setDraftDeck({ ...draftDeck, sampleGoodLine: e.target.value })}
                    className="w-full rounded-xl border p-2.5 text-xs"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Banned Words (comma separated)</label>
                  <input
                    type="text"
                    value={draftDeck.bannedWords.join(', ')}
                    onChange={(e) =>
                      setDraftDeck({
                        ...draftDeck,
                        bannedWords: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                      })
                    }
                    className="w-full rounded-xl border p-2.5 text-xs"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                  />
                </div>
              </div>
            )}

            {(slideIdx === 4 || slideIdx === 5) && (
              <div className="space-y-2">
                <label className="text-xs font-medium">Deck Tagline</label>
                <input
                  type="text"
                  value={draftDeck.brandTagline}
                  onChange={(e) => setDraftDeck({ ...draftDeck, brandTagline: e.target.value })}
                  className="w-full rounded-xl border p-2.5 text-xs"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t" style={{ borderColor: 'var(--studio-border)' }}>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-4 py-2 rounded-xl border text-xs font-medium"
                style={{ borderColor: 'var(--studio-border)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveEdit}
                className="px-4 py-2 rounded-xl text-xs font-medium"
                style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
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
