'use client'

import React, { useMemo, useState } from 'react'
import {
  Calendar as CalendarIcon,
  ArrowRight,
  RefreshCw,
  CheckCircle2,
  Sparkles,
  AlertTriangle,
  Table2,
  LayoutGrid,
  MessageSquare,
  ShieldCheck,
  CalendarPlus,
} from 'lucide-react'
import type { AgencyTask } from '@/lib/task-lifecycle'

interface StudioCalendarViewProps {
  brandName: string
  postTasks: AgencyTask[]
  isGenerating: boolean
  isExpandingMonth?: boolean
  expandedToMonth?: boolean
  onboardingMode?: boolean
  error: string | null
  onOpenPost: (taskId: string) => void
  onGenerateCalendar: () => void
  onExpandFullMonth?: () => void
  onApproveCalendarLaunch?: () => void
  onDiscussCalendar: () => void
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function buildMonthGrid(tasks: AgencyTask[]) {
  const firstDateStr = typeof tasks[0]?.payload?.date === 'string' ? tasks[0].payload.date : ''
  const parsed = firstDateStr ? new Date(`${firstDateStr}T00:00:00`) : new Date()
  const baseDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed
  const year = baseDate.getFullYear()
  const month = baseDate.getMonth()
  const monthLabel = baseDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })

  const firstOfMonth = new Date(year, month, 1)
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  // Monday = 0 ... Sunday = 6
  const startOffset = (firstOfMonth.getDay() + 6) % 7

  const byDay = new Map<number, AgencyTask[]>()
  tasks.forEach((t, idx) => {
    const dStr = typeof t.payload?.date === 'string' ? t.payload.date : ''
    const dObj = dStr ? new Date(`${dStr}T00:00:00`) : null
    const dayNum =
      dObj && !Number.isNaN(dObj.getTime()) && dObj.getMonth() === month
        ? dObj.getDate()
        : ((idx * 2 + 1) % daysInMonth) + 1
    const arr = byDay.get(dayNum) || []
    arr.push(t)
    byDay.set(dayNum, arr)
  })

  const cells: Array<{ day: number | null; tasks: AgencyTask[] }> = []
  for (let i = 0; i < startOffset; i++) cells.push({ day: null, tasks: [] })
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ day: d, tasks: byDay.get(d) || [] })
  }
  while (cells.length % 7 !== 0) cells.push({ day: null, tasks: [] })

  return { monthLabel, cells }
}

export function StudioCalendarView({
  brandName,
  postTasks,
  isGenerating,
  isExpandingMonth = false,
  expandedToMonth = false,
  onboardingMode = false,
  error,
  onOpenPost,
  onGenerateCalendar,
  onExpandFullMonth,
  onApproveCalendarLaunch,
  onDiscussCalendar,
}: StudioCalendarViewProps) {
  // Default view is real Mon-Sun Calendar Squares (with optional Table toggle)
  const [viewMode, setViewMode] = useState<'squares' | 'table'>('squares')
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved'>('all')

  const approvedCount = postTasks.filter((t) => t.status === 'approved').length
  const filteredTasks = useMemo(
    () =>
      postTasks.filter((t) => {
        if (filter === 'approved') return t.status === 'approved'
        if (filter === 'pending') return t.status !== 'approved'
        return true
      }),
    [postTasks, filter]
  )

  const monthGrid = useMemo(() => buildMonthGrid(filteredTasks), [filteredTasks])

  return (
    <div className="max-w-6xl mx-auto py-6 px-5 sm:px-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
            {expandedToMonth ? 'Complete Full-Month Calendar' : 'Calendar Squares (Zero Auto-Approved Posts)'}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight mt-0.5">
            {brandName} Content Calendar ({monthGrid.monthLabel})
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {postTasks.length > 0 && (
            <>
              <div
                className="inline-flex rounded-xl border p-0.5"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
              >
                <button
                  type="button"
                  onClick={() => setViewMode('squares')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium"
                  style={
                    viewMode === 'squares'
                      ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }
                      : { color: 'var(--studio-ink-muted)' }
                  }
                >
                  <LayoutGrid className="w-3.5 h-3.5" /> Squares
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium"
                  style={
                    viewMode === 'table'
                      ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }
                      : { color: 'var(--studio-ink-muted)' }
                  }
                >
                  <Table2 className="w-3.5 h-3.5" /> Table
                </button>
              </div>

              <button
                type="button"
                onClick={onDiscussCalendar}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-medium"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
              >
                <MessageSquare className="w-3.5 h-3.5" /> Ask BLANC
              </button>

              {onExpandFullMonth && !expandedToMonth && (
                <button
                  type="button"
                  onClick={onExpandFullMonth}
                  disabled={isExpandingMonth}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold disabled:opacity-50"
                  style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-ink)' }}
                >
                  <CalendarPlus className="w-3.5 h-3.5" />
                  {isExpandingMonth ? 'Building Full Month...' : 'Complete Full-Month Calendar'}
                </button>
              )}
            </>
          )}

          {onboardingMode && onApproveCalendarLaunch && postTasks.length > 0 ? (
            <button
              type="button"
              onClick={onApproveCalendarLaunch}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Approve Calendar &amp; Launch Workspace
            </button>
          ) : (
            <button
              type="button"
              onClick={onGenerateCalendar}
              disabled={isGenerating}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
              {postTasks.length > 0 ? 'Rebuild Sprint' : 'Generate Calendar'}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-500/40 bg-red-500/10 text-red-400 p-4 flex items-center justify-between gap-3 text-xs">
          <span className="inline-flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
          </span>
          <button
            type="button"
            onClick={onGenerateCalendar}
            className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-medium"
          >
            Retry
          </button>
        </div>
      )}

      {/* Filter Bar */}
      {postTasks.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            {([
              ['all', `All Posts (${postTasks.length})`],
              ['pending', `Awaiting Sign-Off (${postTasks.length - approvedCount})`],
              ['approved', `Approved By You (${approvedCount})`],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className="px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors"
                style={
                  filter === key
                    ? { backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-ink)', color: 'var(--studio-ink)' }
                    : { borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }
                }
              >
                {label}
              </button>
            ))}
          </div>
          <span className="text-xs font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
            Approved By You: {approvedCount}/{postTasks.length} (Click any square to comment or approve)
          </span>
        </div>
      )}

      {postTasks.length === 0 ? (
        <div
          className="rounded-3xl border border-dashed p-12 text-center space-y-4"
          style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-surface)' }}
        >
          <CalendarIcon className="w-8 h-8 mx-auto opacity-50" />
          <div className="space-y-1">
            <h2 className="text-lg font-semibold">No posts scheduled yet</h2>
            <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--studio-ink-muted)' }}>
              Planner maps your Strategy Pillars &amp; Content Buckets into date squares ready for your comments and approval.
            </p>
          </div>
          <button
            type="button"
            onClick={onGenerateCalendar}
            disabled={isGenerating}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold"
            style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
          >
            <Sparkles className="w-3.5 h-3.5" /> Build Content Calendar
          </button>
        </div>
      ) : viewMode === 'squares' ? (
        /* REAL MON-SUN CALENDAR SQUARES / CUBES */
        <div
          className="rounded-2xl border overflow-hidden"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
        >
          <div
            className="grid grid-cols-7 border-b text-center text-[11px] font-mono uppercase tracking-wider"
            style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink-muted)' }}
          >
            {WEEKDAYS.map((d) => (
              <div key={d} className="py-2.5 border-r last:border-r-0" style={{ borderColor: 'var(--studio-border)' }}>
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {monthGrid.cells.map((cell, idx) => (
              <div
                key={idx}
                className="min-h-[126px] p-2 border-r border-b flex flex-col gap-1.5"
                style={{
                  borderColor: 'var(--studio-border)',
                  backgroundColor: cell.day === null ? 'var(--studio-rail)' : 'var(--studio-surface)',
                }}
              >
                {cell.day !== null && (
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span style={{ color: cell.tasks.length ? 'var(--studio-ink)' : 'var(--studio-ink-muted)' }}>
                      {String(cell.day).padStart(2, '0')}
                    </span>
                    {cell.tasks.length > 0 && (
                      <span className="text-[10px]" style={{ color: 'var(--studio-ink-muted)' }}>
                        {cell.tasks.length} slot{cell.tasks.length > 1 ? 's' : ''}
                      </span>
                    )}
                  </div>
                )}

                {cell.tasks.map((task) => {
                  const p = task.payload || {}
                  const isApproved = task.status === 'approved'
                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => onOpenPost(task.id)}
                      className="w-full text-left rounded-lg border p-2 space-y-1 transition-all hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--studio-bg)',
                        borderColor: isApproved ? '#22c55e' : 'var(--studio-border-strong)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
                        <span className="truncate font-semibold">{String(p.platform || 'Social')}</span>
                        <span className="shrink-0" style={{ color: isApproved ? '#22c55e' : 'var(--studio-ink-muted)' }}>
                          {isApproved ? 'OK' : String(p.format || 'Post')}
                        </span>
                      </div>
                      <div className="text-[11px] font-medium leading-snug line-clamp-2">{task.title}</div>
                      {typeof p.bucketName === 'string' && p.bucketName && (
                        <div className="text-[10px] truncate" style={{ color: 'var(--studio-ink-muted)' }}>
                          {p.bucketName}
                        </div>
                      )}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* OPTIONAL TABULAR VIEW */
        <div
          className="rounded-2xl border overflow-hidden"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr
                  className="border-b text-[11px] uppercase tracking-wider"
                  style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink-muted)' }}
                >
                  <th className="py-3 px-4 font-semibold">Date</th>
                  <th className="py-3 px-4 font-semibold">Channel &amp; Format</th>
                  <th className="py-3 px-4 font-semibold">Post Concept &amp; Bucket</th>
                  <th className="py-3 px-4 font-semibold">Status &amp; QC</th>
                  <th className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredTasks.map((task) => {
                  const p = task.payload || {}
                  return (
                    <tr
                      key={task.id}
                      onClick={() => onOpenPost(task.id)}
                      className="cursor-pointer border-t first:border-t-0"
                      style={{ borderColor: 'var(--studio-border)' }}
                    >
                      <td className="py-4 px-4 align-top whitespace-nowrap text-xs font-mono">
                        {String(p.date || '')}
                      </td>
                      <td className="py-4 px-4 align-top whitespace-nowrap">
                        <div className="text-xs font-semibold">{String(p.platform || 'Social')}</div>
                        <span
                          className="inline-block mt-1 px-2 py-0.5 rounded border text-[11px]"
                          style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
                        >
                          {String(p.format || 'Post')}
                        </span>
                      </td>
                      <td className="py-4 px-4 align-top max-w-md">
                        <div className="text-sm font-semibold leading-snug">{task.title}</div>
                        <div className="text-[11px] mt-1" style={{ color: 'var(--studio-ink-muted)' }}>
                          {typeof p.pillar === 'string' && p.pillar ? `Pillar: ${p.pillar}` : ''}
                          {typeof p.bucketName === 'string' && p.bucketName ? ` · Bucket: ${p.bucketName}` : ''}
                        </div>
                      </td>
                      <td className="py-4 px-4 align-top whitespace-nowrap">
                        {task.status === 'approved' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border border-emerald-500/40 text-emerald-500">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Approved
                          </span>
                        ) : (
                          <span className="text-xs font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                            Pending Sign-Off
                          </span>
                        )}
                        {task.qcReport && (
                          <div className="flex items-center gap-1 text-[11px] mt-1" style={{ color: 'var(--studio-ink-muted)' }}>
                            <ShieldCheck className={`w-3.5 h-3.5 ${task.qcReport.passed ? 'text-emerald-500' : 'text-amber-500'}`} />
                            <span>QC {task.qcReport.score}/10</span>
                          </div>
                        )}
                      </td>
                      <td className="py-4 px-4 align-top text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onOpenPost(task.id)
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-medium"
                          style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                        >
                          Open <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
