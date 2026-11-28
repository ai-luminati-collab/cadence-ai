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
  onApproveAndContinue: () => void
  onOpenCalendar: () => void
}

const SLIDES = [
  { id: 0, num: '01', title: 'Positioning & North Star', icon: Sparkles },
  { id: 1, num: '02', title: 'Target ICPs & Triggers', icon: Target },
  { id: 2, num: '03', title: 'Narrative & Market Edge', icon: Swords },
  { id: 3, num: '04', title: 'Voice & Anti-Slop Rules', icon: Volume2 },
  { id: 4, num: '05', title: 'Pillars & Content Buckets', icon: Layers },
  { id: 5, num: '06', title: 'Sign-Off & Visual Kit', icon: Rocket },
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
  onDiscussSlide,
  onApproveAndContinue,
  onOpenCalendar,
}: StrategyDeckPresenterProps) {
  const [viewMode, setViewMode] = useState<'slides' | 'document'>('slides')
  const [slideIdx, setSlideIdx] = useState(0)
  const [editing, setEditing] = useState(false)
  const [draftDeck, setDraftDeck] = useState<StrategySlideDeck>(deck)
  const [aiSlideOpen, setAiSlideOpen] = useState(false)

  const currentSlide = SLIDES[slideIdx]

  const openEditor = () => {
    setDraftDeck(JSON.parse(JSON.stringify(deck)))
    setEditing(true)
  }

  const saveEdit = () => {
    onUpdateDeck(draftDeck, `Updated Slide ${SLIDES[slideIdx].num}: ${SLIDES[slideIdx].title}`)
    setEditing(false)
  }

  // Every single slide (01 to 06) maps cleanly to a structured AI refinement target
  const getSlideAIContext = (idx: number): { label: string; current: string; apply: (v: string) => void } => {
    switch (idx) {
      case 0:
        return {
          label: 'Slide 01: Strategic North Star',
          current: deck.northStar,
          apply: (v) => onUpdateDeck({ ...deck, northStar: v }, 'Refined Slide 01 North Star with AI'),
        }
      case 1:
        return {
          label: 'Slide 02: Target ICPs & Test Bet',
          current: deck.coreIcps.map((c) => `${c.name}: Pain = ${c.pain}. Trigger = ${c.trigger}`).join('\n'),
          apply: (v) => {
            const updatedIcps = deck.coreIcps.map((icp, i) => (i === 0 ? { ...icp, trigger: v } : icp))
            onUpdateDeck({ ...deck, coreIcps: updatedIcps }, 'Refined Slide 02 ICP Trigger with AI')
          },
        }
      case 2:
        return {
          label: 'Slide 03: Core Narrative & Competitive Edge',
          current: deck.narrativeAngle,
          apply: (v) => onUpdateDeck({ ...deck, narrativeAngle: v }, 'Refined Slide 03 Narrative with AI'),
        }
      case 3:
        return {
          label: 'Slide 04: Brand Voice & Sample Hook',
          current: deck.sampleGoodLine,
          apply: (v) => onUpdateDeck({ ...deck, sampleGoodLine: v }, 'Refined Slide 04 Brand Voice with AI'),
        }
      case 4:
        return {
          label: 'Slide 05: Content Pillars & Content Buckets',
          current: deck.pillars
            .map(
              (p) =>
                `${p.title} (${p.ratio}): ${p.summary}. Buckets: ${(p.buckets || []).map((b) => b.name).join(', ')}`
            )
            .join('\n'),
          apply: (v) => {
            const nextPillars = deck.pillars.map((p, i) => (i === 0 ? { ...p, summary: v } : p))
            onUpdateDeck({ ...deck, pillars: nextPillars }, 'Refined Slide 05 Pillars & Buckets with AI')
          },
        }
      default:
        return {
          label: 'Slide 06: Executive Brand Tagline & Launch Brief',
          current: deck.brandTagline,
          apply: (v) => onUpdateDeck({ ...deck, brandTagline: v }, 'Refined Slide 06 Launch Summary with AI'),
        }
    }
  }

  const aiTarget = getSlideAIContext(slideIdx)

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
              02. Target ICPs &amp; Buying Triggers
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

          <section className="space-y-3">
            <div className="text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
              05. Content Pillars &amp; Content Buckets
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {deck.pillars.map((p, i) => (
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
                  {p.buckets && p.buckets.length > 0 && (
                    <div className="pt-2 border-t space-y-1.5" style={{ borderColor: 'var(--studio-border)' }}>
                      <div className="text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                        Content Buckets
                      </div>
                      {p.buckets.map((b, bi) => (
                        <div key={bi} className="text-xs">
                          <span className="font-semibold">{b.name}</span>{' '}
                          <span className="font-mono text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                            ({b.cadence})
                          </span>
                        </div>
                      ))}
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
                  onClick={() => {
                    setSlideIdx(s.id)
                    setAiSlideOpen(false)
                  }}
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
            {/* Unified Slide Header: Edit This Slide with AI present on ALL 6 slides */}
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
                  onClick={() => setAiSlideOpen((v) => !v)}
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

            {aiSlideOpen && (
              <div className="pt-4">
                <InlineAIEditBox
                  brandId={brandId}
                  brandName={brandName}
                  industry={industry}
                  sectionLabel={aiTarget.label}
                  currentContent={aiTarget.current}
                  contextSummary={deck.missionVision}
                  onApply={(val) => {
                    aiTarget.apply(val)
                    setAiSlideOpen(false)
                  }}
                  onClose={() => setAiSlideOpen(false)}
                />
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
                      Core Narrative &amp; Category Enemy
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

              {/* SLIDE 5: CONTENT PILLARS AND CONTENT BUCKETS */}
              {slideIdx === 4 && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {deck.platforms.map((pl, i) => (
                      <div
                        key={i}
                        className="rounded-2xl border p-4 space-y-2"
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

                  <div className="space-y-2">
                    <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                      Content Pillars (Strategic Themes) -&gt; Repeatable Content Buckets (Monthly Formats)
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      {deck.pillars.map((p, i) => {
                        const buckets =
                          p.buckets && p.buckets.length > 0
                            ? p.buckets
                            : [
                                {
                                  name: `${p.title} Teardowns`,
                                  cadence: '3x / month',
                                  formats: ['Carousel', 'Text'],
                                  angle: p.summary,
                                },
                                {
                                  name: `${p.title} Proof Cards`,
                                  cadence: '2x / month',
                                  formats: ['Static'],
                                  angle: `Visual proof tied directly to ${brandName}.`,
                                },
                              ]
                        return (
                          <div
                            key={i}
                            className="rounded-2xl border p-4 space-y-3"
                            style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                          >
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs font-semibold">
                                <span>Pillar 0{i + 1}: {p.title}</span>
                                <span className="font-mono">{p.ratio}</span>
                              </div>
                              <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                                {p.summary}
                              </p>
                            </div>

                            <div className="pt-2.5 border-t space-y-2" style={{ borderColor: 'var(--studio-border)' }}>
                              <div className="text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                                Content Buckets
                              </div>
                              {buckets.map((b, bi) => (
                                <div
                                  key={bi}
                                  className="rounded-xl border p-2.5 space-y-1"
                                  style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
                                >
                                  <div className="flex items-center justify-between gap-1 text-xs font-semibold">
                                    <span>{b.name}</span>
                                    <span className="text-[10px] font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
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
                                        className="text-[10px] px-1.5 py-0.5 rounded border"
                                        style={{ borderColor: 'var(--studio-border)' }}
                                      >
                                        {f}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )
                      })}
                    </div>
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
                onClick={() => {
                  setSlideIdx((i) => Math.max(0, i - 1))
                  setAiSlideOpen(false)
                }}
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
                    onClick={() => {
                      setSlideIdx(s.id)
                      setAiSlideOpen(false)
                    }}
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
                  onClick={() => {
                    setSlideIdx((i) => Math.min(SLIDES.length - 1, i + 1))
                    setAiSlideOpen(false)
                  }}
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

      {/* Manual Slide Editor Modal */}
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
                    <input
                      type="text"
                      value={icp.name}
                      onChange={(e) => {
                        const next = [...draftDeck.coreIcps]
                        next[i] = { ...next[i], name: e.target.value }
                        setDraftDeck({ ...draftDeck, coreIcps: next })
                      }}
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
                      className="w-full rounded-lg border p-2 text-xs"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                    />
                  </div>
                ))}
              </div>
            )}

            {slideIdx === 2 && (
              <label className="block space-y-1 text-xs">
                <span className="font-semibold">Core Narrative</span>
                <textarea
                  rows={4}
                  value={draftDeck.narrativeAngle}
                  onChange={(e) => setDraftDeck({ ...draftDeck, narrativeAngle: e.target.value })}
                  className="w-full rounded-xl border p-3 text-xs"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                />
              </label>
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
