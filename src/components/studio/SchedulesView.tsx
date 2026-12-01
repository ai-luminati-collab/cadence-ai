'use client'

import React, { useState } from 'react'
import { Bell, CalendarClock, Loader2, Pause, Play } from 'lucide-react'
import { RUNNABLE_ROUTINES } from '@/lib/schedule-contract'
import type { AgencySchedule } from '@/stores/brand'

interface SchedulesViewProps {
  brandId: string
  brandName: string
  schedules: AgencySchedule[]
  runningScheduleId: string | null
  onToggleSchedule: (id: string) => void
  onRunScheduleNow: (schedule: AgencySchedule) => void
}

const muted = { color: 'var(--studio-ink-muted)' }
const quiet = { borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }

export function SchedulesView({ brandId, brandName, schedules, runningScheduleId, onToggleSchedule, onRunScheduleNow }: SchedulesViewProps) {
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)
  // Notes people typed in earlier versions never ran, so they are not shown as routines
  const routines = schedules.filter((s) => RUNNABLE_ROUTINES.has(s.id))

  const previewPing = async () => {
    setBusy(true)
    const res = await fetch('/api/cron/morning-ping', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ brandId }) }).catch(() => null)
    const json = (await res?.json().catch(() => null)) as { previewMessage?: string; error?: string } | null
    setPreview(json?.previewMessage || json?.error || 'Could not load the preview.')
    setBusy(false)
  }

  return (
    <div className="max-w-5xl mx-auto py-6 px-5 sm:px-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b" style={{ borderColor: 'var(--studio-border)' }}>
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Schedules</h1>
          <p className="text-xs max-w-2xl" style={muted}>
            Work BLANC does for {brandName} while you are away. Everything is off until you turn it on, and nothing is ever approved or published by a routine.
          </p>
        </div>
        <button type="button" disabled={busy} onClick={() => void previewPing()} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border disabled:opacity-50" style={quiet}>
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bell className="w-3.5 h-3.5" />} Preview morning message
        </button>
      </div>
      {preview && <p className="rounded-xl border px-4 py-3 text-xs" style={quiet}>{preview}</p>}

      <div className="space-y-3">
        {routines.map((s) => (
          <div key={s.id} className="rounded-2xl border p-5 flex flex-wrap items-center justify-between gap-4" style={{ backgroundColor: 'var(--studio-surface)', borderColor: s.active ? 'var(--studio-border-strong)' : 'var(--studio-border)' }}>
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                <CalendarClock className="w-4 h-4" /> {s.name}
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full border" style={s.active ? { borderColor: 'var(--studio-ok-border)', color: 'var(--studio-ok-ink)' } : { borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}>
                  {s.active ? 'On' : 'Off'}
                </span>
              </div>
              <p className="text-xs" style={muted}>{s.cadence}</p>
              <p className="text-xs">
                {s.lastRunAt ? `Last run ${new Date(s.lastRunAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}: ${s.lastOutput}` : 'Has not run yet.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {s.id !== 'sch_brain_weekly' && (
                <button type="button" disabled={runningScheduleId !== null} onClick={() => onRunScheduleNow(s)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border disabled:opacity-50" style={quiet}>
                  {runningScheduleId === s.id && <Loader2 className="w-3 h-3 animate-spin" />} Run now
                </button>
              )}
              <button type="button" onClick={() => onToggleSchedule(s.id)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border" style={quiet}>
                {s.active ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />} {s.active ? 'Turn off' : 'Turn on'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
