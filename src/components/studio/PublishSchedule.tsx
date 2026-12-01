'use client'

import React, { useState } from 'react'
import { CalendarClock, Loader2 } from 'lucide-react'
import { displayPlatformName, localIsoDate, normalizePublishPlatformKey } from '@/lib/publish-contract'
import { checkRunAt, type ScheduledPost } from '@/lib/schedule-contract'

/** Choose when BLANC publishes this post, see what is planned, or cancel it. */
export function PublishSchedule(props: {
  platform: string
  defaultDate: string
  schedules: ScheduledPost[]
  disabled: boolean
  onSchedule: (runAt: string) => Promise<string | null>
  onCancel: (id: string) => Promise<string | null>
}) {
  const key = normalizePublishPlatformKey(props.platform)
  const label = displayPlatformName(props.platform)
  const latest = props.schedules.find((s) => normalizePublishPlatformKey(s.platform) === key && s.status !== 'published')
  const [open, setOpen] = useState(false)
  const [when, setWhen] = useState(() => `${props.defaultDate > localIsoDate() ? props.defaultDate : localIsoDate()}T09:00`)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async (work: () => Promise<string | null>) => {
    setBusy(true)
    const problem = await work()
    setError(problem)
    if (!problem) setOpen(false)
    setBusy(false)
  }
  const submit = () => {
    const problem = checkRunAt(when ? new Date(when).toISOString() : '')
    if (problem) return setError(problem)
    void run(() => props.onSchedule(new Date(when).toISOString()))
  }

  const planned = latest && (latest.status === 'scheduled' || latest.status === 'running')
  const trouble = latest && (latest.status === 'needs_attention' || latest.status === 'failed' || latest.status === 'unknown')
  const small = 'px-3 py-1.5 rounded-lg text-[11px] font-semibold border disabled:opacity-45 inline-flex items-center gap-1.5'
  const quiet = { borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-surface)', color: 'var(--studio-ink)' }

  return (
    <div className="rounded-xl border px-3.5 py-3 text-xs space-y-2" style={{ borderColor: trouble ? 'var(--studio-warn-border)' : 'var(--studio-border)' }} data-testid="publish-schedule">
      {planned ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <CalendarClock className="w-3.5 h-3.5" />
            {latest.status === 'running' ? `Publishing to ${label} now.` : `Scheduled for ${label}: ${new Date(latest.run_at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`}
          </span>
          {latest.status === 'scheduled' && (
            <button type="button" disabled={busy} className={small} style={quiet} onClick={() => void run(() => props.onCancel(latest.id))}>
              {busy && <Loader2 className="w-3 h-3 animate-spin" />} Cancel schedule
            </button>
          )}
        </div>
      ) : (
        <>
          {trouble && <p style={{ color: 'var(--studio-warn-ink)' }}>Scheduled post not sent: {latest.note || 'check this post.'}</p>}
          {open ? (
            <div className="flex flex-wrap items-center gap-2">
              <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Publish time" className="rounded-lg border px-2.5 py-1.5 text-xs" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }} />
              <button type="button" disabled={busy || props.disabled} onClick={submit} className={small} style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)', borderColor: 'var(--studio-accent)' }}>
                {busy && <Loader2 className="w-3 h-3 animate-spin" />} Schedule for {label}
              </button>
              <button type="button" disabled={busy} onClick={() => setOpen(false)} className={small} style={quiet}>Close</button>
            </div>
          ) : (
            <button type="button" disabled={props.disabled} onClick={() => setOpen(true)} className={small} style={quiet}>
              <CalendarClock className="w-3 h-3" /> Schedule for later
            </button>
          )}
        </>
      )}
      {error && <p style={{ color: 'var(--studio-err-ink)' }}>{error}</p>}
    </div>
  )
}
