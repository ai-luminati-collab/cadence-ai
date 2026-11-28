'use client'

import React, { useEffect, useState } from 'react'
import { CheckCircle2, Loader2, AlertTriangle, RefreshCw, Sparkles } from 'lucide-react'
import type { SectorCartridge } from '@/lib/sector-cartridges'

interface TeamBriefingStageProps {
  brandName: string
  cartridge: SectorCartridge
  phase: 'strategy' | 'calendar'
  error: string | null
  onRetry: () => void
}

const BRIEFING_ROLES = [
  {
    key: 'planner',
    name: 'Planner',
    role: 'Channel Mix & 2-Week Cadence',
    strategyBrief: 'Mapping platform roles, pillar weights, and high-signal posting rhythm.',
    calendarBrief: 'Sequencing 8 concrete posts across Week 1 and Week 2 with Core and Test ICPs.',
  },
  {
    key: 'copywriter',
    name: 'Copywriter',
    role: 'Voice, Hooks & Zero-Slop Copy',
    strategyBrief: 'Locking tonality guardrails, banned cliches, and zero long-dash discipline.',
    calendarBrief: 'Preparing sharp scroll-stopping angles and verified product hooks.',
  },
  {
    key: 'art_director',
    name: 'Art Director',
    role: 'Visual Systems & Layouts',
    strategyBrief: 'Calibrating color mood, mobile safe zones, and editorial visual grammar.',
    calendarBrief: 'Pairing each calendar slot with a clean visual direction and layout brief.',
  },
  {
    key: 'qc_gate',
    name: 'QC Gate',
    role: 'Fact Check, Audience Appraisal & Slop Guard',
    strategyBrief: 'Arming verified product anchors, audience tone checks, and anti-hallucination constraints.',
    calendarBrief: 'Standing ready to verify zero slop, zero long dashes, and audience alignment.',
  },
] as const

export function TeamBriefingStage({
  brandName,
  cartridge,
  phase,
  error,
  onRetry,
}: TeamBriefingStageProps) {
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (error) return
    const timer = setInterval(() => {
      setTick((prev) => (prev < BRIEFING_ROLES.length ? prev + 1 : prev))
    }, 1700)
    return () => clearInterval(timer)
  }, [phase, error])

  const stepIdx = error ? 0 : tick

  return (
    <div className="max-w-3xl mx-auto py-10 px-6 space-y-8">
      {/* BLANC Briefing Header */}
      <div className="text-center space-y-3">
        <div
          className="inline-flex items-center gap-2 px-3 py-1 rounded-full border text-xs font-medium"
          style={{
            borderColor: 'var(--studio-border-strong)',
            backgroundColor: 'var(--studio-surface)',
            color: 'var(--studio-ink-muted)',
          }}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>BLANC is briefing your {cartridge.label} team</span>
        </div>

        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
          {phase === 'strategy'
            ? `Preparing ${brandName}'s Strategy Presentation`
            : `Building ${brandName}'s First 2-Week Social Calendar`}
        </h1>

        <p className="text-sm max-w-xl mx-auto leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
          {phase === 'strategy'
            ? 'Your verified research is locked into the Brand Brain. BLANC is aligning every specialist before presenting your strategy deck.'
            : 'Your Strategy Presentation is approved. BLANC is handing the finalized rules to your Planner and specialist team.'}
        </p>
      </div>

      {/* Error Recovery Card */}
      {error && (
        <div
          className="rounded-2xl border p-5 flex flex-wrap items-center justify-between gap-4"
          style={{ backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', color: '#991B1B' }}
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold">Briefing hit a snag</div>
              <div className="text-xs mt-0.5">{error}</div>
            </div>
          </div>
          <button
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium bg-red-700 text-white hover:bg-red-800"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Retry Now
          </button>
        </div>
      )}

      {/* Visual Specialist Handoff Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {BRIEFING_ROLES.map((member, idx) => {
          const briefed = !error && stepIdx > idx
          const active = !error && stepIdx === idx
          return (
            <div
              key={member.key}
              className="rounded-2xl border p-5 space-y-3 transition-all duration-500"
              style={{
                backgroundColor: 'var(--studio-surface)',
                borderColor: active
                  ? 'var(--studio-ink)'
                  : briefed
                    ? 'var(--studio-border-strong)'
                    : 'var(--studio-border)',
                opacity: briefed || active || error ? 1 : 0.55,
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold">{member.name}</div>
                  <div className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                    {member.role}
                  </div>
                </div>
                {briefed ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Briefed
                  </span>
                ) : active ? (
                  <span
                    className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-0.5 rounded-full border"
                    style={{ borderColor: 'var(--studio-ink)', color: 'var(--studio-ink)' }}
                  >
                    <Loader2 className="w-3 h-3 animate-spin" /> Syncing
                  </span>
                ) : (
                  <span className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                    Queued
                  </span>
                )}
              </div>

              <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                {phase === 'strategy' ? member.strategyBrief : member.calendarBrief}
              </p>
            </div>
          )
        })}
      </div>
    </div>
  )
}
