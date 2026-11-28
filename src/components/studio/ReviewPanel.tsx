'use client'

import React, { useState } from 'react'
import {
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Sparkles,
  Image as ImageIcon,
  MessageSquare,
  ChevronRight,
  Loader2,
  Copy,
  Check,
  RefreshCw,
} from 'lucide-react'
import type { AgencyTask } from '@/lib/task-lifecycle'

interface ReviewPanelProps {
  tasks: AgencyTask[]
  selectedTaskId: string | null
  busyTaskId: string | null
  onSelectTask: (taskId: string) => void
  onInlineEdit: (task: AgencyTask, field: string, before: string, after: string) => void
  onApproveTask: (task: AgencyTask) => void
  onRequestFeedback: (task: AgencyTask) => void
  onGeneratePostCopy: (task: AgencyTask) => void
  onGeneratePostVisual: (task: AgencyTask) => void
  onRunQC: (task: AgencyTask) => void
}

function asString(v: unknown): string {
  if (typeof v === 'string') return v
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n')
  if (v && typeof v === 'object') return JSON.stringify(v, null, 2)
  return ''
}

export function ReviewPanel({
  tasks,
  selectedTaskId,
  busyTaskId,
  onSelectTask,
  onInlineEdit,
  onApproveTask,
  onRequestFeedback,
  onGeneratePostCopy,
  onGeneratePostVisual,
  onRunQC,
}: ReviewPanelProps) {
  const [filter, setFilter] = useState<'review' | 'all' | 'calendar'>('all')
  const [qcExpanded, setQcExpanded] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const filteredTasks = tasks.filter((t) => {
    if (filter === 'review') return t.status === 'needs_review' || t.needsRecheck
    if (filter === 'calendar') return t.stage === 'copy' || t.stage === 'visual' || t.stage === 'calendar'
    return true
  })

  const selectedTask = tasks.find((t) => t.id === selectedTaskId) || filteredTasks[0] || tasks[0] || null
  const isBusy = selectedTask ? busyTaskId === selectedTask.id : false

  const reviewCount = tasks.filter((t) => t.status === 'needs_review' || t.needsRecheck).length
  const approvedCount = tasks.filter((t) => t.status === 'approved').length

  const copyPostText = async (task: AgencyTask) => {
    const p = task.payload || {}
    const txt = [asString(p.hook), asString(p.caption), asString(p.hashtags)].filter(Boolean).join('\n\n')
    try {
      await navigator.clipboard.writeText(txt)
      setCopiedId(task.id)
      setTimeout(() => setCopiedId(null), 1800)
    } catch {
      // Ignore clipboard failure
    }
  }

  return (
    <section
      className="w-full lg:w-[44%] xl:w-[46%] shrink-0 h-full flex flex-col border-l"
      style={{
        backgroundColor: 'var(--studio-bg)',
        borderColor: 'var(--studio-border)',
        color: 'var(--studio-ink)',
      }}
    >
      {/* Top Queue Bar */}
      <div
        className="px-4 py-3 border-b flex items-center justify-between gap-2"
        style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-surface)' }}
      >
        <div className="flex items-center gap-1.5 text-xs">
          <button
            onClick={() => setFilter('all')}
            className="px-2.5 py-1 rounded-full font-medium transition-colors"
            style={
              filter === 'all'
                ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }
                : { color: 'var(--studio-ink-muted)' }
            }
          >
            Queue ({tasks.length})
          </button>
          <button
            onClick={() => setFilter('review')}
            className="px-2.5 py-1 rounded-full font-medium transition-colors"
            style={
              filter === 'review'
                ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }
                : { color: 'var(--studio-ink-muted)' }
            }
          >
            Review ({reviewCount})
          </button>
          <button
            onClick={() => setFilter('calendar')}
            className="px-2.5 py-1 rounded-full font-medium transition-colors"
            style={
              filter === 'calendar'
                ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }
                : { color: 'var(--studio-ink-muted)' }
            }
          >
            2w Sprint
          </button>
        </div>

        <span className="text-[11px] font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
          {approvedCount}/{tasks.length} approved
        </span>
      </div>

      {/* Compact Horizontal Task Strip */}
      {filteredTasks.length > 0 && (
        <div
          className="px-4 py-2.5 border-b flex gap-2 overflow-x-auto"
          style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-bg)' }}
        >
          {filteredTasks.map((t) => {
            const active = selectedTask?.id === t.id
            return (
              <button
                key={t.id}
                onClick={() => {
                  onSelectTask(t.id)
                  setQcExpanded(false)
                }}
                className="shrink-0 text-left px-3 py-2 rounded-xl border transition-all max-w-[200px]"
                style={{
                  backgroundColor: active ? 'var(--studio-surface)' : 'transparent',
                  borderColor: active ? 'var(--studio-ink)' : 'var(--studio-border)',
                }}
              >
                <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wider">
                  <span style={{ color: 'var(--studio-ink-muted)' }}>{t.stage}</span>
                  <span className="font-mono">
                    {t.status === 'approved' ? (
                      <span className="text-emerald-600">✓</span>
                    ) : t.needsRecheck ? (
                      <span className="text-amber-600">!</span>
                    ) : (
                      `v${t.currentVersion}`
                    )}
                  </span>
                </div>
                <div className="text-xs font-medium truncate mt-0.5">{t.title}</div>
              </button>
            )
          })}
        </div>
      )}

      {/* Selected Deliverable Workbench */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {!selectedTask ? (
          <div
            className="rounded-2xl border border-dashed p-10 text-center space-y-2"
            style={{ borderColor: 'var(--studio-border-strong)' }}
          >
            <p className="text-sm font-medium">No deliverables queued yet</p>
            <p className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
              Chat with NIKS on the left to build your Strategy Deck or 2-week social sprint.
            </p>
          </div>
        ) : (
          <div
            className="rounded-2xl border p-5 space-y-4"
            style={{
              backgroundColor: 'var(--studio-surface)',
              borderColor: 'var(--studio-border)',
            }}
          >
            {/* Card Header */}
            <div className="flex items-start justify-between gap-3 pb-3 border-b" style={{ borderColor: 'var(--studio-border)' }}>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                  <span className="uppercase tracking-wider font-medium">{selectedTask.stage}</span>
                  <span>·</span>
                  <span className="font-mono">v{selectedTask.currentVersion}</span>
                  <span>·</span>
                  <span className="capitalize">{selectedTask.assignedRole.replace('_', ' ')}</span>
                </div>
                <h3 className="text-base font-semibold tracking-tight mt-1">{selectedTask.title}</h3>
                {selectedTask.subtitle && (
                  <p className="text-xs mt-0.5" style={{ color: 'var(--studio-ink-muted)' }}>
                    {selectedTask.subtitle}
                  </p>
                )}
              </div>

              <span
                className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-medium border ${
                  selectedTask.status === 'approved'
                    ? 'text-emerald-700 border-emerald-200 bg-emerald-50 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30'
                    : 'border-[var(--studio-border)]'
                }`}
              >
                {selectedTask.status.replace('_', ' ')}
              </span>
            </div>

            {/* Downstream Blast-Radius Recheck Warning (Loop 3) */}
            {selectedTask.needsRecheck && (
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">Needs re-check — Brand Brain updated</div>
                  <div className="opacity-85 mt-0.5">
                    {selectedTask.recheckReason || 'An upstream belief changed. Verify this task still aligns.'}
                  </div>
                </div>
              </div>
            )}

            {/* Automated QC Gate Strip */}
            {selectedTask.qcReport && (
              <div
                className="rounded-xl border p-3 space-y-2 text-xs"
                style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-bg)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-medium">
                    <ShieldCheck
                      className={`w-4 h-4 ${
                        selectedTask.qcReport.passed ? 'text-emerald-600' : 'text-amber-600'
                      }`}
                    />
                    <span>{selectedTask.qcReport.summary}</span>
                  </div>
                  <button
                    onClick={() => setQcExpanded((v) => !v)}
                    className="underline text-[11px]"
                    style={{ color: 'var(--studio-ink-muted)' }}
                  >
                    {qcExpanded ? 'Hide details' : 'Details'}
                  </button>
                </div>

                {qcExpanded && (
                  <div className="pt-2 border-t space-y-1.5" style={{ borderColor: 'var(--studio-border)' }}>
                    {selectedTask.qcReport.issues.length === 0 ? (
                      <p style={{ color: 'var(--studio-ink-muted)' }}>
                        Zero AI-slop phrases, zero placeholder leaks, format limits verified.
                      </p>
                    ) : (
                      selectedTask.qcReport.issues.map((iss, idx) => (
                        <div key={idx} className="flex items-start gap-2">
                          <span className={iss.severity === 'blocker' ? 'text-rose-600 font-semibold' : 'text-amber-600 font-semibold'}>
                            [{iss.severity}]
                          </span>
                          <span>
                            {iss.message}
                            {iss.suggestedFix ? ` — ${iss.suggestedFix}` : ''}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}

            {/* STAGE-SPECIFIC INLINE EDITABLE CONTENT */}
            {selectedTask.stage === 'research' && (
              <div className="space-y-3">
                {[
                  { key: 'summary', label: 'Executive Summary', rows: 3 },
                  { key: 'uspHypothesis', label: 'Core Differentiator / USP', rows: 2 },
                  { key: 'audienceInsight', label: 'Target ICP & Psychographics', rows: 3 },
                  { key: 'competitorAnalysis', label: 'Competitor Landscape', rows: 3 },
                  { key: 'coreProducts', label: 'Verified Products / Services (anti-hallucination anchor)', rows: 2 },
                  { key: 'visualDirective', label: 'Visual Art Direction', rows: 2 },
                ].map((f) => {
                  const val = asString(selectedTask.payload?.[f.key])
                  return (
                    <div key={f.key} className="space-y-1">
                      <label className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                        {f.label}
                      </label>
                      <textarea
                        rows={f.rows}
                        defaultValue={val}
                        key={`${selectedTask.id}_${selectedTask.currentVersion}_${f.key}`}
                        onBlur={(e) => {
                          if (e.target.value !== val) {
                            onInlineEdit(selectedTask, f.key, val, e.target.value)
                          }
                        }}
                        className="w-full rounded-xl border p-2.5 text-xs leading-relaxed focus:outline-none"
                        style={{
                          backgroundColor: 'var(--studio-bg)',
                          borderColor: 'var(--studio-border)',
                          color: 'var(--studio-ink)',
                        }}
                      />
                    </div>
                  )
                })}
              </div>
            )}

            {selectedTask.stage === 'strategy' && (
              <div className="space-y-3">
                {[
                  { key: 'oneLineStrategy', label: '01 · Strategic North Star', rows: 2 },
                  { key: 'targetAudience', label: '02 · Core & Test ICPs', rows: 3 },
                  { key: 'coreNarratives', label: '03 · Brand Narrative & Enemy', rows: 3 },
                  { key: 'persona', label: '04 · Tonality & Anti-Slop Voice', rows: 3 },
                  { key: 'competitorAnalysis', label: '05 · Competitive Edge', rows: 2 },
                ].map((f) => {
                  const val = asString(selectedTask.payload?.[f.key])
                  return (
                    <div key={f.key} className="space-y-1">
                      <label className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                        {f.label}
                      </label>
                      <textarea
                        rows={f.rows}
                        defaultValue={val}
                        key={`${selectedTask.id}_${selectedTask.currentVersion}_${f.key}`}
                        onBlur={(e) => {
                          if (e.target.value !== val) {
                            onInlineEdit(selectedTask, f.key, val, e.target.value)
                          }
                        }}
                        className="w-full rounded-xl border p-2.5 text-xs leading-relaxed focus:outline-none"
                        style={{
                          backgroundColor: 'var(--studio-bg)',
                          borderColor: 'var(--studio-border)',
                          color: 'var(--studio-ink)',
                        }}
                      />
                    </div>
                  )
                })}
              </div>
            )}

            {selectedTask.stage === 'calendar' && (
              <div className="space-y-2.5">
                {(() => {
                  type CalSlot = { id?: string; date?: string; platform?: string; format?: string; topic?: string }
                  const calPosts = Array.isArray(selectedTask.payload?.posts)
                    ? (selectedTask.payload.posts as CalSlot[])
                    : []
                  return calPosts.length > 0 ? (
                    calPosts.map((post, i) => (
                      <div
                        key={post.id || i}
                        onClick={() => {
                          const match = tasks.find((t) => t.linkedPostId === post.id)
                          if (match) onSelectTask(match.id)
                        }}
                        className="p-3 rounded-xl border cursor-pointer transition-colors hover:opacity-90 flex items-center justify-between gap-3"
                        style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-bg)' }}
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                            {post.date} · {post.platform} · {post.format}
                          </div>
                          <div className="text-xs font-medium truncate mt-0.5">{post.topic}</div>
                        </div>
                        <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--studio-ink-muted)' }} />
                      </div>
                    ))
                  ) : (
                    <p className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                      Approve Strategy first to generate your 2-week social calendar.
                    </p>
                  )
                })()}
              </div>
            )}

            {(selectedTask.stage === 'copy' || selectedTask.stage === 'visual') && (
              <div className="space-y-4">
                {/* Visual Preview Area */}
                {(() => {
                  const visuals = Array.isArray(selectedTask.payload?.generatedVisuals)
                    ? (selectedTask.payload.generatedVisuals as string[])
                    : []
                  const latestImg = visuals[0]
                  return (
                    <div
                      className="rounded-xl border p-3 space-y-2.5"
                      style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-bg)' }}
                    >
                      {latestImg ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={latestImg}
                          alt={selectedTask.title}
                          className="w-full max-h-[280px] object-cover rounded-lg border"
                          style={{ borderColor: 'var(--studio-border)' }}
                        />
                      ) : (
                        <div className="py-8 text-center text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                          No visual rendered yet — click <strong>Generate Visual</strong> once copy looks sharp.
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          onClick={() => onGeneratePostCopy(selectedTask)}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium disabled:opacity-50"
                          style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-surface)' }}
                        >
                          {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                          {asString(selectedTask.payload?.caption) ? 'Redraft Copy' : 'Draft Copy'}
                        </button>

                        <button
                          onClick={() => onGeneratePostVisual(selectedTask)}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium disabled:opacity-50"
                          style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-surface)' }}
                        >
                          <ImageIcon className="w-3.5 h-3.5" />
                          {latestImg ? 'New Visual' : 'Generate Visual'}
                        </button>

                        <button
                          onClick={() => onRunQC(selectedTask)}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs disabled:opacity-50"
                          style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
                        >
                          <RefreshCw className="w-3 h-3" /> Re-check QC
                        </button>

                        <button
                          onClick={() => copyPostText(selectedTask)}
                          className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs"
                          style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
                        >
                          {copiedId === selectedTask.id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                          {copiedId === selectedTask.id ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    </div>
                  )
                })()}

                {/* Inline Editable Copy Fields (edits feed Loop 2 automatically!) */}
                {[
                  { key: 'hook', label: 'Opening Hook (inline edit trains the Brain)', rows: 2 },
                  { key: 'caption', label: 'Caption / Body', rows: 5 },
                  { key: 'hashtags', label: 'Hashtags', rows: 1 },
                  { key: 'visualDirective', label: 'Art Direction / Visual Brief', rows: 2 },
                ].map((f) => {
                  const val = asString(selectedTask.payload?.[f.key])
                  return (
                    <div key={f.key} className="space-y-1">
                      <label className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                        {f.label}
                      </label>
                      <textarea
                        rows={f.rows}
                        defaultValue={val}
                        key={`${selectedTask.id}_${selectedTask.currentVersion}_${f.key}`}
                        onBlur={(e) => {
                          if (e.target.value !== val) {
                            onInlineEdit(selectedTask, f.key, val, e.target.value)
                          }
                        }}
                        placeholder={`Edit ${f.key} directly or ask NIKS on the left…`}
                        className="w-full rounded-xl border p-2.5 text-xs leading-relaxed focus:outline-none"
                        style={{
                          backgroundColor: 'var(--studio-bg)',
                          borderColor: 'var(--studio-border)',
                          color: 'var(--studio-ink)',
                        }}
                      />
                    </div>
                  )
                })}
              </div>
            )}

            {/* Action Footer */}
            <div className="pt-3 border-t flex flex-wrap items-center justify-between gap-2" style={{ borderColor: 'var(--studio-border)' }}>
              <button
                onClick={() => onRequestFeedback(selectedTask)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium hover:opacity-85"
                style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }}
              >
                <MessageSquare className="w-3.5 h-3.5" /> Give Feedback to NIKS
              </button>

              <button
                onClick={() => onApproveTask(selectedTask)}
                disabled={isBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {selectedTask.stage === 'research'
                  ? 'Approve Research → Strategy'
                  : selectedTask.stage === 'strategy'
                    ? 'Approve Strategy → 2w Calendar'
                    : selectedTask.stage === 'calendar'
                      ? 'Approve Calendar → Posts'
                      : 'Approve & Next →'}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
