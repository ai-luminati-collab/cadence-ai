'use client'

import React, { useState } from 'react'
import { ArrowRight, CheckCircle2, FileText, Loader2, Sparkles } from 'lucide-react'

interface StrategyForkStageProps {
  brandName: string
  busy: boolean
  error: string | null
  onBuildFreshStrategy: () => void
  onSubmitExistingStrategy: (rawText: string, mode: 'exact' | 'discuss') => void
}

export function StrategyForkStage({
  brandName,
  busy,
  error,
  onBuildFreshStrategy,
  onSubmitExistingStrategy,
}: StrategyForkStageProps) {
  const [rawStrategy, setRawStrategy] = useState('')
  const [mode, setMode] = useState<'discuss' | 'exact'>('discuss')

  return (
    <div className="max-w-5xl mx-auto py-8 px-5 sm:px-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b" style={{ borderColor: 'var(--studio-border)' }}>
        <div className="space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
            Content Strategy Path
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            Do you already have a content strategy for {brandName}?
          </h1>
          <p className="text-xs max-w-2xl" style={{ color: 'var(--studio-ink-muted)' }}>
            Your verified research is locked into the 3D Brand Brain. Bring your own strategy to discuss or follow word-for-word, or let BLANC brief your team and pitch a 6-slide presentation.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full border text-emerald-500 border-emerald-500/40">
          <CheckCircle2 className="w-3.5 h-3.5" /> Research Locked
        </span>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 text-red-400 px-4 py-3 text-xs">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Path A: Already Have Strategy */}
        <div
          className="rounded-2xl border p-6 flex flex-col justify-between space-y-4"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
        >
          <div className="space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
              Option A / Bring Your Own Strategy
            </div>
            <h2 className="text-lg font-semibold">I already have a content strategy</h2>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
              Paste your strategy deck, positioning, pillars, or buckets. BLANC can either discuss surgical improvements with you or lock it verbatim without changing a word.
            </p>

            <textarea
              rows={5}
              value={rawStrategy}
              onChange={(e) => setRawStrategy(e.target.value)}
              placeholder="Paste your existing strategy, pillars, content buckets, target audience, or tone guidelines here..."
              className="w-full rounded-xl border p-3 text-xs leading-relaxed focus:outline-none"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode('discuss')}
                className="py-2 px-3 rounded-xl border text-xs font-semibold"
                style={
                  mode === 'discuss'
                    ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)', borderColor: 'var(--studio-accent)' }
                    : { borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }
                }
              >
                Suggest &amp; Discuss First
              </button>
              <button
                type="button"
                onClick={() => setMode('exact')}
                className="py-2 px-3 rounded-xl border text-xs font-semibold"
                style={
                  mode === 'exact'
                    ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)', borderColor: 'var(--studio-accent)' }
                    : { borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }
                }
              >
                Use Exactly As Given
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={busy || !rawStrategy.trim()}
            onClick={() => onSubmitExistingStrategy(rawStrategy.trim(), mode)}
            className="w-full py-2.5 px-4 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40"
            style={{ borderColor: 'var(--studio-ink)' }}
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
            {mode === 'exact' ? 'Lock Exact Strategy -> Logo & Visual Kit' : 'Send To BLANC For Review'}
          </button>
        </div>

        {/* Path B: Build Fresh Presentation */}
        <div
          className="rounded-2xl border p-6 flex flex-col justify-between space-y-4"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-ink)' }}
        >
          <div className="space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
              Option B / Agency Pitch
            </div>
            <h2 className="text-lg font-semibold">Build a content strategy presentation for me</h2>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
              BLANC debriefs your calibrated Planner, Copywriter, Art Director, and QC Gate on the approved research and delivers an interactive 6-slide presentation.
            </p>

            <div className="rounded-xl border p-4 space-y-1.5 text-xs" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}>
              <div className="font-semibold">Included across 6 interactive slides:</div>
              <div style={{ color: 'var(--studio-ink-muted)' }}>1. Strategic North Star &amp; Positioning Thesis</div>
              <div style={{ color: 'var(--studio-ink-muted)' }}>2. Core ICPs + 25% Experimental Test ICP Bet</div>
              <div style={{ color: 'var(--studio-ink-muted)' }}>3. Competitive Narrative &amp; Market Edge</div>
              <div style={{ color: 'var(--studio-ink-muted)' }}>4. Brand Voice, Sample Hooks &amp; Anti-Slop Bans</div>
              <div style={{ color: 'var(--studio-ink-muted)' }}>5. Content Pillars &amp; Repeatable Content Buckets</div>
              <div style={{ color: 'var(--studio-ink-muted)' }}>6. Inline Edit with AI on every single slide</div>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onBuildFreshStrategy}
            className="w-full py-3 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-45"
            style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            Brief My Team &amp; Build Presentation <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  )
}
