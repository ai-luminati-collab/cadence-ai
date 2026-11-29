'use client'

import React, { useState } from 'react'
import { CalendarClock, Play, Pause, Plus, Loader2, CheckCircle2, Bell } from 'lucide-react'
import type { AgencySchedule } from '@/stores/brand'

interface SchedulesViewProps {
  brandName: string
  pendingCount?: number
  schedules: AgencySchedule[]
  runningScheduleId: string | null
  onToggleSchedule: (id: string) => void
  onRunScheduleNow: (schedule: AgencySchedule) => void
  onAddSchedule: (schedule: AgencySchedule) => void
}

export function SchedulesView({
  brandName,
  pendingCount = 3,
  schedules,
  runningScheduleId,
  onToggleSchedule,
  onRunScheduleNow,
  onAddSchedule,
}: SchedulesViewProps) {
  const [showAdd, setShowAdd] = useState(false)
  const [name, setName] = useState('')
  const [cadence, setCadence] = useState('Every Monday at 9:00 AM')
  const [owner, setOwner] = useState('BLANC + Researcher')
  const [pipeline, setPipeline] = useState('Scan market signals -> propose angles -> notify Today & Approvals')
  const [pingLoading, setPingLoading] = useState(false)
  const [pingResult, setPingResult] = useState<string | null>(null)

  const handleTestMorningPing = async () => {
    setPingLoading(true)
    setPingResult(null)
    try {
      const res = await fetch('/api/cron/morning-ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandName, pendingCount: Math.max(1, pendingCount) }),
      })
      const json = await res.json()
      if (json.ok) {
        setPingResult(
          json.sent
            ? `Delivered live via ${json.channelsDelivered.join(', ')}: "${json.previewMessage}"`
            : `Preview Ready: "${json.previewMessage}" (${json.setupHint || 'Cron active daily at 9:30 AM.'})`
        )
      }
    } catch {
      setPingResult('Could not trigger morning ping preview right now.')
    } finally {
      setPingLoading(false)
    }
  }

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    onAddSchedule({
      id: `sch_${Date.now()}`,
      name: name.trim(),
      cadence: cadence.trim() || 'Every 3 days',
      owner: owner.trim() || 'BLANC',
      nextRun: 'Scheduled (next cycle)',
      active: true,
      pipeline: pipeline.trim() || 'Run workflow -> deliver summary in BLANC',
      lastOutput: 'Newly created standing schedule.',
    })
    setName('')
    setShowAdd(false)
  }

  return (
    <div className="max-w-5xl mx-auto py-6 px-5 sm:px-8 space-y-6">
      <div
        className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b"
        style={{ borderColor: 'var(--studio-border)' }}
      >
        <div className="space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
            Autonomous Agency Schedule &amp; Standing Rituals
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Schedules</h1>
          <p className="text-xs max-w-2xl" style={{ color: 'var(--studio-ink-muted)' }}>
            Automated rituals running in the background for {brandName}: 20th-of-month calendar generation, 3-day industry and trend scans (X, LinkedIn, Meta, Reddit), 3-day competitor audits, and post-calendar handoffs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleTestMorningPing()}
            disabled={pingLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-medium disabled:opacity-50"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
          >
            {pingLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bell className="w-3.5 h-3.5" />}
            Test Morning Ping
          </button>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold"
            style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
          >
            <Plus className="w-3.5 h-3.5" /> Add Custom Schedule
          </button>
        </div>
      </div>

      {pingResult && (
        <div
          className="rounded-2xl border p-4 text-xs flex items-center justify-between gap-3"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: '#22c55e' }}
        >
          <span>{pingResult}</span>
          <button type="button" onClick={() => setPingResult(null)} className="underline text-[11px] shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={handleCreate}
          className="rounded-2xl border p-5 space-y-3"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-ink)' }}
        >
          <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
            New Autonomous Schedule
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Schedule title (e.g. Friday Founder Clip Brief)"
              className="rounded-xl border px-3 py-2 text-xs focus:outline-none"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            />
            <input
              type="text"
              value={cadence}
              onChange={(e) => setCadence(e.target.value)}
              placeholder="Schedule (e.g. Every 3 days)"
              className="rounded-xl border px-3 py-2 text-xs focus:outline-none"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            />
            <input
              type="text"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              placeholder="Owner (e.g. Researcher + BLANC)"
              className="rounded-xl border px-3 py-2 text-xs focus:outline-none"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            />
          </div>
          <input
            type="text"
            value={pipeline}
            onChange={(e) => setPipeline(e.target.value)}
            placeholder="Chained next steps (e.g. Calendar ready -> Drop comments -> Minor to Team / Major to BLANC -> Schedule via API)"
            className="w-full rounded-xl border px-3 py-2 text-xs focus:outline-none"
            style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-3 py-1.5 rounded-lg border text-xs"
              style={{ borderColor: 'var(--studio-border-strong)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="px-4 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-40"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
            >
              Save Schedule
            </button>
          </div>
        </form>
      )}

      <div className="space-y-3">
        {schedules.map((sch) => {
          const isRunning = runningScheduleId === sch.id
          return (
            <div
              key={sch.id}
              className="rounded-2xl border p-5 space-y-3 transition-opacity"
              style={{
                backgroundColor: 'var(--studio-surface)',
                borderColor: sch.active ? 'var(--studio-border-strong)' : 'var(--studio-border)',
                opacity: sch.active ? 1 : 0.6,
              }}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <CalendarClock className="w-4 h-4 shrink-0" />
                    <span className="text-sm font-semibold">{sch.name}</span>
                    <span
                      className="text-[11px] font-mono px-2 py-0.5 rounded-full border"
                      style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }}
                    >
                      {sch.cadence}
                    </span>
                    <span
                      className="text-[11px] font-mono px-2 py-0.5 rounded-full border"
                      style={{
                        borderColor: sch.active ? '#22c55e' : 'var(--studio-border)',
                        color: sch.active ? '#22c55e' : 'var(--studio-ink-muted)',
                      }}
                    >
                      {sch.active ? 'Active' : 'Paused'}
                    </span>
                  </div>
                  <div className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                    <strong>Owner:</strong> {sch.owner} · <strong>Next Run:</strong> {sch.nextRun}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onRunScheduleNow(sch)}
                    disabled={isRunning}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold disabled:opacity-45"
                    style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                  >
                    {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3 h-3" />}
                    {isRunning ? 'Running...' : 'Run Now'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleSchedule(sch.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-medium"
                    style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }}
                  >
                    {sch.active ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    {sch.active ? 'Pause' : 'Resume'}
                  </button>
                </div>
              </div>

              <div
                className="rounded-xl border px-3.5 py-2.5 text-xs space-y-1"
                style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
              >
                <div>
                  <span className="font-semibold">Workflow Chain: </span>
                  <span style={{ color: 'var(--studio-ink-muted)' }}>{sch.pipeline}</span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>Last Output: {sch.lastOutput}</span>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
