'use client'

import React, { useState } from 'react'
import {
  ArrowLeft,
  Sparkles,
  Image as ImageIcon,
  CheckCircle2,
  ShieldCheck,
  Pencil,
  MessageSquare,
  Copy,
  Check,
  Loader2,
  AlertTriangle,
} from 'lucide-react'
import type { AgencyTask } from '@/lib/task-lifecycle'
import { InlineAIEditBox } from './InlineAIEditBox'

interface StudioPostWorkbenchProps {
  brandId: string
  brandName: string
  industry: string
  task: AgencyTask
  busy: boolean
  busyLabel?: string | null
  error?: string | null
  onBackToCalendar: () => void
  onDraftCopy: (task: AgencyTask) => void
  onGenerateVisual: (task: AgencyTask) => void
  onSaveEdit: (task: AgencyTask, field: string, before: string, after: string) => void
  onAskBlanc: (task: AgencyTask) => void
  onApproveAndNext: (task: AgencyTask) => void
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

export function StudioPostWorkbench({
  brandId,
  brandName,
  industry,
  task,
  busy,
  busyLabel,
  error,
  onBackToCalendar,
  onDraftCopy,
  onGenerateVisual,
  onSaveEdit,
  onAskBlanc,
  onApproveAndNext,
}: StudioPostWorkbenchProps) {
  const p = task.payload || {}
  const hook = str(p.hook)
  const caption = str(p.caption)
  const hashtags = str(p.hashtags)
  const visualDirective = str(p.visualDirective)
  const visuals = Array.isArray(p.generatedVisuals) ? (p.generatedVisuals as string[]) : []
  const latestImg = visuals[0]

  const [editingField, setEditingField] = useState<string | null>(null)
  const [aiEditingField, setAiEditingField] = useState<string | null>(null)
  const [editValue, setEditValue] = useState('')
  const [copied, setCopied] = useState(false)
  const [qcOpen, setQcOpen] = useState(false)

  const beginEdit = (field: string, currentVal: string) => {
    setAiEditingField(null)
    setEditingField(field)
    setEditValue(currentVal)
  }

  const commitEdit = (field: string, before: string) => {
    if (editValue !== before) {
      onSaveEdit(task, field, before, editValue)
    }
    setEditingField(null)
  }

  const copyAll = async () => {
    const combined = [hook, caption, hashtags].filter(Boolean).join('\n\n')
    try {
      await navigator.clipboard.writeText(combined)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // ignore
    }
  }

  return (
    <div className="max-w-6xl mx-auto py-6 px-5 sm:px-8 space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToCalendar}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Calendar
          </button>
          <div>
            <div className="text-xs font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
              {str(p.date)} / {str(p.platform)} / {str(p.format)} / v{task.currentVersion}
            </div>
            <h1 className="text-lg font-semibold tracking-tight">{task.title}</h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onAskBlanc(task)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-medium"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
          >
            <MessageSquare className="w-3.5 h-3.5" /> Discuss with BLANC
          </button>
          <button
            type="button"
            onClick={() => onApproveAndNext(task)}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium disabled:opacity-50"
            style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {task.status === 'approved' ? 'Approved (Next Post)' : 'Approve & Next'}
          </button>
        </div>
      </div>

      {error && (
        <div
          className="rounded-2xl border p-4 flex items-center gap-2.5 text-xs font-medium"
          style={{ backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', color: '#991B1B' }}
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Two-Column Creative Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Visual Preview Mockup */}
        <div
          className="lg:col-span-5 rounded-3xl border p-5 space-y-4 lg:sticky lg:top-6"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">Visual Preview</span>
            <span className="font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
              {str(p.platform)} {str(p.format)}
            </span>
          </div>

          {latestImg ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={latestImg}
              alt={task.title}
              className="w-full aspect-[4/5] object-cover rounded-2xl border"
              style={{ borderColor: 'var(--studio-border)' }}
            />
          ) : (
            <div
              className="aspect-[4/5] rounded-2xl border p-7 flex flex-col justify-between"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
            >
              <div className="flex items-center justify-between text-[11px] uppercase tracking-widest" style={{ color: 'var(--studio-ink-muted)' }}>
                <span>{brandName}</span>
                <span>{str(p.format)}</span>
              </div>
              <div className="space-y-3 my-auto">
                <div className="text-xl font-semibold leading-snug">
                  {hook || task.title}
                </div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                  {visualDirective || str(p.usageStory) || 'Click Draft Copy to write this post, then Generate Visual to render.'}
                </p>
              </div>
              <div className="pt-3 border-t text-[11px] flex justify-between" style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}>
                <span>{str(p.pillar)}</span>
                <span>Preview Concept</span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onDraftCopy(task)}
              disabled={busy}
              className="inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl border text-xs font-medium disabled:opacity-50"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            >
              {busy && busyLabel === 'copy' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              {busy && busyLabel === 'copy' ? 'Drafting...' : caption ? 'Redraft Copy' : 'Draft Copy'}
            </button>
            <button
              type="button"
              onClick={() => onGenerateVisual(task)}
              disabled={busy}
              className="inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-medium disabled:opacity-50"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
            >
              {busy && busyLabel === 'visual' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5" />}
              {busy && busyLabel === 'visual' ? 'Rendering...' : latestImg ? 'New Visual' : 'Generate Visual'}
            </button>
          </div>
        </div>

        {/* Right: 100% Readable Full Post Cards with Manual Edit + Edit with AI */}
        <div className="lg:col-span-7 space-y-4">
          {/* Brief Context Banner */}
          {(str(p.psychTrigger) || str(p.usageStory)) && (
            <div
              className="rounded-2xl border p-4 space-y-1.5 text-xs"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
            >
              <div className="font-semibold uppercase tracking-wider text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                Strategic Brief
              </div>
              {str(p.psychTrigger) && <p><strong>Trigger:</strong> {str(p.psychTrigger)}</p>}
              {str(p.usageStory) && <p style={{ color: 'var(--studio-ink-muted)' }}><strong>Angle:</strong> {str(p.usageStory)}</p>}
            </div>
          )}

          {task.needsRecheck && (
            <div
              className="rounded-2xl border p-4 flex items-start gap-2.5 text-xs"
              style={{ backgroundColor: '#FFFBEB', borderColor: '#FCD34D', color: '#92400E' }}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Brand Brain changed since this draft</div>
                <div className="mt-0.5">{task.recheckReason || 'Review and confirm this post still matches.'}</div>
              </div>
            </div>
          )}

          {task.qcReport && (
            <div
              className="rounded-2xl border p-4 space-y-2 text-xs"
              style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 font-medium">
                  <ShieldCheck className={`w-4 h-4 ${task.qcReport.passed ? 'text-emerald-600' : 'text-amber-600'}`} />
                  {task.qcReport.summary}
                </span>
                <button type="button" onClick={() => setQcOpen((v) => !v)} className="underline text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                  {qcOpen ? 'Hide' : 'QC Details'}
                </button>
              </div>
              {qcOpen && (
                <div className="pt-2 border-t space-y-1" style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}>
                  {task.qcReport.issues.length === 0 ? (
                    <p>Zero AI slop, zero long dashes, verified format compliance.</p>
                  ) : (
                    task.qcReport.issues.map((iss, idx) => (
                      <div key={idx}>
                        <strong>[{iss.severity}]</strong> {iss.message}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {/* Full Readable Post Cards (No truncated boxes!) */}
          {[
            { key: 'hook', label: 'Opening Hook', value: hook, rows: 2 },
            { key: 'caption', label: 'Full Caption / Body Copy', value: caption, rows: 8 },
            { key: 'hashtags', label: 'Hashtags', value: hashtags, rows: 2 },
            { key: 'visualDirective', label: 'Art Direction Brief', value: visualDirective, rows: 4 },
          ].map((sec) => {
            const isEditing = editingField === sec.key
            const isAiEditing = aiEditingField === sec.key
            return (
              <div
                key={sec.key}
                className="rounded-2xl border p-5 space-y-2.5"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                    {sec.label}
                  </span>
                  <div className="flex items-center gap-2">
                    {sec.key === 'caption' && caption && (
                      <button
                        type="button"
                        onClick={copyAll}
                        className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg border"
                        style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
                      >
                        {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                        {copied ? 'Copied' : 'Copy Post'}
                      </button>
                    )}
                    {!isEditing && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingField(null)
                            setAiEditingField(isAiEditing ? null : sec.key)
                          }}
                          className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg border font-medium hover:opacity-80"
                          style={{ borderColor: 'var(--studio-ink)', backgroundColor: 'var(--studio-bg)' }}
                        >
                          <Sparkles className="w-3 h-3" /> Edit with AI
                        </button>
                        <button
                          type="button"
                          onClick={() => beginEdit(sec.key, sec.value)}
                          className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg border hover:opacity-80"
                          style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
                        >
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {isEditing ? (
                  <div className="space-y-2">
                    <textarea
                      rows={sec.rows}
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      autoFocus
                      className="w-full rounded-xl border p-3 text-sm leading-relaxed focus:outline-none"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-ink)' }}
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingField(null)}
                        className="px-3 py-1.5 rounded-lg border text-xs"
                        style={{ borderColor: 'var(--studio-border)' }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => commitEdit(sec.key, sec.value)}
                        className="px-3.5 py-1.5 rounded-lg text-xs font-medium"
                        style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
                      >
                        Save &amp; Teach Brain
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm leading-relaxed whitespace-pre-wrap" style={{ color: sec.value ? 'var(--studio-ink)' : 'var(--studio-ink-muted)' }}>
                    {sec.value || 'Not drafted yet. Click Draft Copy on the left, Edit with AI, or Edit to write your own.'}
                  </p>
                )}

                {isAiEditing && (
                  <InlineAIEditBox
                    brandId={brandId}
                    brandName={brandName}
                    industry={industry}
                    sectionLabel={`${sec.label} (${str(p.platform)} ${str(p.format)})`}
                    currentContent={sec.value || task.title}
                    contextSummary={`Topic: ${task.title}. Trigger: ${str(p.psychTrigger)}`}
                    onApply={(newVal) => onSaveEdit(task, sec.key, sec.value, newVal)}
                    onClose={() => setAiEditingField(null)}
                  />
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
