'use client'

import React, { useEffect, useState } from 'react'
import { CheckCircle2, Loader2, AlertTriangle, RefreshCw, Sparkles, ArrowRight } from 'lucide-react'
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
    role: 'Channel Mix, Content Pillars & Content Buckets',
    strategyBrief: 'Translating approved research into 3 Pillars, repeatable Content Buckets, and channel cadence.',
    calendarBrief: 'Mapping real calendar date squares across every Content Bucket without auto-approving a single slot.',
  },
  {
    key: 'copywriter',
    name: 'Copywriter',
    role: 'Voice, Hooks & Zero-Slop Copy',
    strategyBrief: 'Locking tonality guardrails, hard-banned category cliches, and zero long-dash discipline.',
    calendarBrief: 'Preparing sharp scroll-stopping hooks and verified product angles for each post.',
  },
  {
    key: 'art_director',
    name: 'Art Director',
    role: 'Logo Inheritance & Editorial Visual System',
    strategyBrief: 'Calibrating stark visual restraint, mobile safe zones, and brand kit structure.',
    calendarBrief: 'Wiring your Logo, Reference Screenshots, and Visual Bible into every image slot.',
  },
  {
    key: 'qc_gate',
    name: 'QC Gate',
    role: 'Fact Check, Audience Appraisal & Slop Guard',
    strategyBrief: 'Arming verified product anchors, audience tone checks, and anti-hallucination constraints.',
    calendarBrief: 'Standing ready to audit every draft before it reaches your Today & Approvals inbox.',
  },
] as const

const TOOL_HIGHLIGHTS = [
  {
    title: '3D Volumetric Cortical Brand Brain',
    detail: 'Every research fact, strategy rule, Slack @cadence capture, and edit wires straight into your live 3D Brand Brain.',
  },
  {
    title: 'Zero Auto-Approved Posts',
    detail: 'Nothing goes live without your explicit click. Drop a Minor comment for the team or a Major comment for BLANC directly on any post.',
  },
  {
    title: '3-Day Automated Trend & Competitor Radar',
    detail: 'Every 3 days your Researcher scans X, LinkedIn, Meta, and Reddit for working formats and sector shifts tailored to your brand.',
  },
]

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
    }, 1500)
    return () => clearInterval(timer)
  }, [phase, error])

  const stepIdx = error ? 0 : tick

  return (
    <div className="max-w-5xl mx-auto py-8 px-5 sm:px-8 space-y-6">
      <div className="space-y-2 pb-4 border-b" style={{ borderColor: 'var(--studio-border)' }}>
        <div
          className="inline-flex items-center gap-2 px-3 py-1 rounded-full border text-xs font-medium"
          style={{
            borderColor: 'var(--studio-border-strong)',
            backgroundColor: 'var(--studio-surface)',
            color: 'var(--studio-ink-muted)',
          }}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Live Agency War-Room Debrief ({cartridge.label})</span>
        </div>

        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
          {phase === 'strategy'
            ? `BLANC is briefing your team on ${brandName}'s Strategy Presentation`
            : `BLANC is briefing Planner & Art Director on ${brandName}'s Calendar`}
        </h1>
      </div>

      {error && (
        <div
          className="rounded-2xl border p-5 flex flex-wrap items-center justify-between gap-4 border-red-500/40 bg-red-500/10 text-red-400"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold">Briefing hit a snag</div>
              <div className="text-xs mt-0.5">{error}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 text-white"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Retry Now
          </button>
        </div>
      )}

      {/* 2-Column War Room: Left = Live Handoff Transcript, Right = Done / Now / Up Next + While Your Team Works */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
            Live Specialist Handoff Transcript
          </div>

          {BRIEFING_ROLES.map((member, idx) => {
            const briefed = !error && stepIdx > idx
            const active = !error && stepIdx === idx
            return (
              <div
                key={member.key}
                className="rounded-2xl border p-4 space-y-2 transition-all duration-300"
                style={{
                  backgroundColor: 'var(--studio-surface)',
                  borderColor: active
                    ? 'var(--studio-ink)'
                    : briefed
                      ? 'var(--studio-border-strong)'
                      : 'var(--studio-border)',
                  opacity: briefed || active || error ? 1 : 0.5,
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold">{member.name}</div>
                    <div className="text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                      {member.role}
                    </div>
                  </div>
                  {briefed ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-500 border border-emerald-500/40 px-2.5 py-0.5 rounded-full">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Briefed
                    </span>
                  ) : active ? (
                    <span
                      className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-0.5 rounded-full border"
                      style={{ borderColor: 'var(--studio-ink)', color: 'var(--studio-ink)' }}
                    >
                      <Loader2 className="w-3 h-3 animate-spin" /> Receiving Brief
                    </span>
                  ) : (
                    <span className="text-xs font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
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

        {/* Right: Pipeline Status + While Your Team Works */}
        <div className="lg:col-span-5 space-y-4">
          <div
            className="rounded-2xl border p-5 space-y-3"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
          >
            <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
              Debrief Status
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>
                  <strong>Done:</strong> Deep brand research verified &amp; seeded into 3D Brand Brain.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>
                  <strong>Now:</strong>{' '}
                  {phase === 'strategy'
                    ? 'Compiling 6-Slide Strategy Presentation with Content Pillars & Buckets.'
                    : 'Sequencing Calendar Squares using your approved Visual Kit.'}
                </span>
              </div>
              <div className="flex items-center gap-2" style={{ color: 'var(--studio-ink-muted)' }}>
                <ArrowRight className="w-4 h-4 shrink-0" />
                <span>
                  <strong>Up Next:</strong>{' '}
                  {phase === 'strategy'
                    ? 'Review every slide with Edit with AI -> Logo & Visual Kit.'
                    : 'Inspect every date square, drop comments, and approve posts.'}
                </span>
              </div>
            </div>
          </div>

          <div
            className="rounded-2xl border p-5 space-y-3"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
          >
            <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
              While Your Team Works
            </div>
            <div className="space-y-3">
              {TOOL_HIGHLIGHTS.map((h) => (
                <div
                  key={h.title}
                  className="rounded-xl border p-3.5 space-y-1"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                >
                  <div className="text-xs font-semibold">{h.title}</div>
                  <p className="text-[11px] leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                    {h.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
