'use client'

import React, { useState } from 'react'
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
} from 'lucide-react'
import type { AgencyTask } from '@/lib/task-lifecycle'

interface StudioCalendarViewProps {
  brandName: string
  postTasks: AgencyTask[]
  isGenerating: boolean
  error: string | null
  onOpenPost: (taskId: string) => void
  onGenerateCalendar: () => void
  onDiscussCalendar: () => void
}

export function StudioCalendarView({
  brandName,
  postTasks,
  isGenerating,
  error,
  onOpenPost,
  onGenerateCalendar,
  onDiscussCalendar,
}: StudioCalendarViewProps) {
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table')
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved'>('all')

  const approvedCount = postTasks.filter((t) => t.status === 'approved').length
  const filteredTasks = postTasks.filter((t) => {
    if (filter === 'approved') return t.status === 'approved'
    if (filter === 'pending') return t.status !== 'approved'
    return true
  })

  return (
    <div className="max-w-6xl mx-auto py-6 px-5 sm:px-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
            2-Week Social Sprint (Click Any Post To Open &amp; Edit)
          </div>
          <h1 className="text-2xl font-semibold tracking-tight mt-0.5">
            {brandName} Content Calendar
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {postTasks.length > 0 && (
            <>
              <div className="inline-flex rounded-xl border p-0.5" style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium"
                  style={viewMode === 'table' ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' } : { color: 'var(--studio-ink-muted)' }}
                >
                  <Table2 className="w-3.5 h-3.5" /> Table
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('cards')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium"
                  style={viewMode === 'cards' ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' } : { color: 'var(--studio-ink-muted)' }}
                >
                  <LayoutGrid className="w-3.5 h-3.5" /> Cards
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
            </>
          )}

          <button
            type="button"
            onClick={onGenerateCalendar}
            disabled={isGenerating}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium disabled:opacity-50"
            style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
            {postTasks.length > 0 ? 'Rebuild 2-Week Sprint' : 'Generate 2-Week Calendar'}
          </button>
        </div>
      </div>

      {error && (
        <div
          className="rounded-2xl border p-4 flex items-center justify-between gap-3 text-xs"
          style={{ backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', color: '#991B1B' }}
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
          </span>
          <button
            type="button"
            onClick={onGenerateCalendar}
            className="px-3 py-1.5 rounded-lg bg-red-700 text-white font-medium"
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
              ['pending', `In Progress (${postTasks.length - approvedCount})`],
              ['approved', `Approved (${approvedCount})`],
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
            {approvedCount}/{postTasks.length} posts approved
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
            <h2 className="text-lg font-semibold">No 2-week sprint scheduled yet</h2>
            <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--studio-ink-muted)' }}>
              Once your Strategy Presentation is ready, Planner sequences 8 platform-native posts across Week 1 and Week 2.
            </p>
          </div>
          <button
            type="button"
            onClick={onGenerateCalendar}
            disabled={isGenerating}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-medium"
            style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
          >
            <Sparkles className="w-3.5 h-3.5" /> Build First 2-Week Sprint
          </button>
        </div>
      ) : viewMode === 'table' ? (
        /* CLEAN FULL-WIDTH TABULAR CALENDAR VIEW */
        <div
          className="rounded-2xl border overflow-hidden shadow-sm"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr
                  className="border-b text-[11px] uppercase tracking-wider"
                  style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink-muted)' }}
                >
                  <th className="py-3 px-4 font-semibold">Week / Date</th>
                  <th className="py-3 px-4 font-semibold">Channel &amp; Format</th>
                  <th className="py-3 px-4 font-semibold">Post Concept &amp; Strategic Angle</th>
                  <th className="py-3 px-4 font-semibold">Status &amp; QC</th>
                  <th className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredTasks.map((task, idx) => {
                  const p = task.payload || {}
                  const hasCopy = typeof p.caption === 'string' && p.caption.trim().length > 0
                  const hasImage = Array.isArray(p.generatedVisuals) && p.generatedVisuals.length > 0
                  const weekLabel = idx < 4 ? 'Week 1' : 'Week 2'
                  return (
                    <tr
                      key={task.id}
                      onClick={() => onOpenPost(task.id)}
                      className="cursor-pointer transition-colors hover:bg-black/[0.02] border-t first:border-t-0"
                      style={{ borderColor: 'var(--studio-border)' }}
                    >
                      <td className="py-4 px-4 align-top whitespace-nowrap">
                        <div className="text-xs font-semibold">{String(p.date || '')}</div>
                        <div className="text-[11px] mt-0.5" style={{ color: 'var(--studio-ink-muted)' }}>{weekLabel}</div>
                      </td>

                      <td className="py-4 px-4 align-top whitespace-nowrap">
                        <div className="text-xs font-medium">{String(p.platform || 'Social')}</div>
                        <span
                          className="inline-block mt-1 px-2 py-0.5 rounded-md border text-[11px]"
                          style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
                        >
                          {String(p.format || 'Post')}
                        </span>
                      </td>

                      <td className="py-4 px-4 align-top max-w-md">
                        <div className="text-sm font-semibold leading-snug">{task.title}</div>
                        {typeof p.pillar === 'string' && p.pillar && (
                          <div className="text-[11px] font-medium mt-1" style={{ color: 'var(--studio-ink-muted)' }}>
                            Pillar: {p.pillar}
                          </div>
                        )}
                        {typeof p.psychTrigger === 'string' && p.psychTrigger && (
                          <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                            {p.psychTrigger}
                          </p>
                        )}
                      </td>

                      <td className="py-4 px-4 align-top whitespace-nowrap">
                        <div className="space-y-1.5">
                          {task.status === 'approved' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Approved
                            </span>
                          ) : hasImage ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border" style={{ borderColor: 'var(--studio-ink)' }}>
                              Copy + Visual Ready
                            </span>
                          ) : hasCopy ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border" style={{ borderColor: 'var(--studio-border-strong)' }}>
                              Copy Drafted
                            </span>
                          ) : (
                            <span className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                              Ready to Draft
                            </span>
                          )}

                          {task.qcReport && (
                            <div className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                              <ShieldCheck className={`w-3.5 h-3.5 ${task.qcReport.passed ? 'text-emerald-600' : 'text-amber-600'}`} />
                              <span>QC {task.qcReport.score}/10</span>
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="py-4 px-4 align-top text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onOpenPost(task.id)
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-medium hover:opacity-85"
                          style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                        >
                          Open Post <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* OPTIONAL CARD GRID VIEW */
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredTasks.map((task) => {
            const p = task.payload || {}
            const hasCopy = typeof p.caption === 'string' && p.caption.trim().length > 0
            const hasImage = Array.isArray(p.generatedVisuals) && p.generatedVisuals.length > 0
            return (
              <button
                key={task.id}
                type="button"
                onClick={() => onOpenPost(task.id)}
                className="text-left rounded-2xl border p-5 space-y-3 transition-all hover:shadow-md group"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                    {String(p.date || '')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-full border text-[11px]" style={{ borderColor: 'var(--studio-border)' }}>
                      {String(p.platform || 'Social')}
                    </span>
                    <span className="px-2 py-0.5 rounded-full border text-[11px]" style={{ borderColor: 'var(--studio-border)' }}>
                      {String(p.format || 'Post')}
                    </span>
                  </div>
                </div>

                <div>
                  <div className="text-sm font-semibold leading-snug">{task.title}</div>
                  {typeof p.psychTrigger === 'string' && p.psychTrigger && (
                    <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                      {p.psychTrigger}
                    </p>
                  )}
                </div>

                <div
                  className="pt-3 border-t flex items-center justify-between text-xs"
                  style={{ borderColor: 'var(--studio-border)' }}
                >
                  <div>
                    {task.status === 'approved' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approved
                      </span>
                    ) : (
                      <span style={{ color: 'var(--studio-ink-muted)' }}>
                        {hasImage ? 'Copy + Visual ready' : hasCopy ? 'Copy drafted' : 'Ready to draft'}
                      </span>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 font-medium group-hover:translate-x-0.5 transition-transform">
                    Open Post <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
