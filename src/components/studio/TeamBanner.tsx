'use client'

import React from 'react'
import Link from 'next/link'
import { ArrowLeft, Calendar, BarChart3, Settings, ShieldCheck } from 'lucide-react'
import type { SectorCartridge } from '@/lib/sector-cartridges'
import type { SpecialistRole } from '@/lib/task-lifecycle'

interface TeamBannerProps {
  brandName: string
  cartridge: SectorCartridge
  statuses: Record<SpecialistRole, { state: 'working' | 'review' | 'idle'; label: string }>
  beliefCount: number
  brainPulsing: boolean
  blancMode: boolean
  onOpenBrain: () => void
  onToggleBlanc: () => void
}

const ROLE_ORDER: SpecialistRole[] = ['niks', 'planner', 'copywriter', 'art_director', 'qc_gate']

export function TeamBanner({
  brandName,
  cartridge,
  statuses,
  beliefCount,
  brainPulsing,
  blancMode,
  onOpenBrain,
  onToggleBlanc,
}: TeamBannerProps) {
  const roleName = (role: SpecialistRole): { name: string; sub: string } => {
    switch (role) {
      case 'niks':
        return { name: 'NIKS', sub: 'Creative Director' }
      case 'planner':
        return { name: 'Planner', sub: '2-Week Calendar' }
      case 'copywriter':
        return { name: 'Copywriter', sub: cartridge.label.split(' ')[0] + ' Voice' }
      case 'art_director':
        return { name: 'Art Director', sub: 'Visual Systems' }
      case 'qc_gate':
        return { name: 'QC Gate', sub: 'Slop · Facts · Vision' }
    }
  }

  return (
    <aside
      className="hidden md:flex w-[224px] shrink-0 h-full flex-col border-r select-none"
      style={{
        backgroundColor: 'var(--studio-rail)',
        borderColor: 'var(--studio-border)',
        color: 'var(--studio-ink)',
      }}
    >
      {/* Top Brand Context */}
      <div className="p-4 border-b space-y-3" style={{ borderColor: 'var(--studio-border)' }}>
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-xs transition-opacity hover:opacity-75"
          style={{ color: 'var(--studio-ink-muted)' }}
        >
          <ArrowLeft className="w-3.5 h-3.5" /> All Brands
        </Link>

        <div>
          <div className="text-sm font-semibold tracking-tight truncate">{brandName}</div>
          <div
            className="mt-1 inline-block text-[11px] px-2 py-0.5 rounded-full border truncate max-w-full"
            style={{
              borderColor: 'var(--studio-border-strong)',
              backgroundColor: 'var(--studio-surface)',
              color: 'var(--studio-ink-muted)',
            }}
          >
            {cartridge.label}
          </div>
        </div>
      </div>

      {/* Live Team Roster (Visibility Only — Single Point of Contact = NIKS) */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        <div className="space-y-1.5">
          <div className="px-1.5 flex items-center justify-between text-[11px] uppercase tracking-[0.12em]" style={{ color: 'var(--studio-ink-muted)' }}>
            <span>Your Team</span>
            <span>Live</span>
          </div>

          <div className="space-y-1">
            {ROLE_ORDER.map((role) => {
              const info = roleName(role)
              const st = statuses[role] || { state: 'idle', label: 'Standing by' }
              const isNiks = role === 'niks'
              const dotClass =
                st.state === 'working'
                  ? 'bg-emerald-500 animate-pulse'
                  : st.state === 'review'
                    ? 'bg-amber-500'
                    : 'bg-zinc-400/50'

              return (
                <div
                  key={role}
                  className="px-2.5 py-2 rounded-lg border transition-colors"
                  style={{
                    backgroundColor: isNiks ? 'var(--studio-surface)' : 'transparent',
                    borderColor: isNiks ? 'var(--studio-border-strong)' : 'transparent',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium truncate">
                      {info.name}
                      {isNiks && (
                        <span className="ml-1.5 text-[10px] font-normal px-1.5 py-0.5 rounded bg-zinc-200/70 dark:bg-zinc-800">
                          Lead
                        </span>
                      )}
                    </span>
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotClass}`} />
                  </div>
                  <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--studio-ink-muted)' }}>
                    {st.state === 'idle' ? info.sub : st.label}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Blanc Mode Gear Switch */}
        <div className="pt-2 border-t space-y-1.5" style={{ borderColor: 'var(--studio-border)' }}>
          <button
            onClick={onToggleBlanc}
            className="w-full text-left px-2.5 py-2 rounded-lg border transition-all text-xs"
            style={
              blancMode
                ? {
                    backgroundColor: 'var(--studio-blanc-bg)',
                    borderColor: 'var(--studio-blanc)',
                    color: 'var(--studio-blanc)',
                  }
                : {
                    backgroundColor: 'transparent',
                    borderColor: 'var(--studio-border)',
                    color: 'var(--studio-ink-muted)',
                  }
            }
          >
            <div className="flex items-center justify-between font-medium">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                Blanc Mode
              </span>
              <span className="text-[10px] uppercase">{blancMode ? 'ON' : 'OFF'}</span>
            </div>
            <div className="text-[11px] mt-0.5 opacity-80">
              {blancMode ? 'Diagnosing Brand Brain' : 'Recalibrate if off-track'}
            </div>
          </button>
        </div>

        {/* Quiet Classic Views */}
        <div className="pt-2 border-t space-y-0.5" style={{ borderColor: 'var(--studio-border)' }}>
          <Link
            href="/calendar"
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:opacity-80"
            style={{ color: 'var(--studio-ink-muted)' }}
          >
            <Calendar className="w-3.5 h-3.5" /> Full Calendar View
          </Link>
          <Link
            href="/performance"
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:opacity-80"
            style={{ color: 'var(--studio-ink-muted)' }}
          >
            <BarChart3 className="w-3.5 h-3.5" /> Performance
          </Link>
          <Link
            href="/settings"
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:opacity-80"
            style={{ color: 'var(--studio-ink-muted)' }}
          >
            <Settings className="w-3.5 h-3.5" /> Team & Settings
          </Link>
        </div>
      </div>

      {/* Bottom: Quiet Architectural Brand Brain Trigger */}
      <div className="p-3.5 border-t" style={{ borderColor: 'var(--studio-border)' }}>
        <button
          onClick={onOpenBrain}
          className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border transition-all hover:opacity-90"
          style={{
            backgroundColor: 'var(--studio-surface)',
            borderColor: brainPulsing ? 'var(--studio-ink)' : 'var(--studio-border-strong)',
          }}
        >
          <span className="flex items-center gap-2 text-xs font-medium">
            <span className={`relative flex items-center justify-center w-4 h-4 ${brainPulsing ? 'animate-pulse' : ''}`}>
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
                <circle cx="12" cy="12" r="2.5" />
                <circle cx="5" cy="7" r="1.7" />
                <circle cx="19" cy="7" r="1.7" />
                <circle cx="5" cy="17" r="1.7" />
                <circle cx="19" cy="17" r="1.7" />
                <line x1="9.8" y1="10.7" x2="6.5" y2="8.2" />
                <line x1="14.2" y1="10.7" x2="17.5" y2="8.2" />
                <line x1="9.8" y1="13.3" x2="6.5" y2="15.8" />
                <line x1="14.2" y1="13.3" x2="17.5" y2="15.8" />
              </svg>
            </span>
            Brand Brain
          </span>
          <span
            className="text-[11px] font-mono px-1.5 py-0.5 rounded-md"
            style={{ backgroundColor: 'var(--studio-accent-soft)' }}
          >
            {beliefCount}
          </span>
        </button>
      </div>
    </aside>
  )
}
