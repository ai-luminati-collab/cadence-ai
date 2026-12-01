'use client'

import React from 'react'
import { CheckCircle2, ArrowRight, Sparkles, Clock, Inbox, X, AlertTriangle } from 'lucide-react'
import type { PendingApproval } from '@/stores/brand'

interface TodayApprovalsViewProps {
  brandName: string
  approvals: PendingApproval[]
  unapprovedPostCount: number
  totalPostCount: number
  onApproveItem: (id: string, resolution?: 'replace' | 'keep_both') => void
  onDismissItem?: (id: string) => void
  onOpenPost?: (postId: string) => void
  onOpenBlanc: () => void
  onOpenCalendar: () => void
}

export function TodayApprovalsView({
  brandName,
  approvals,
  unapprovedPostCount,
  totalPostCount,
  onApproveItem,
  onDismissItem,
  onOpenPost,
  onOpenBlanc,
  onOpenCalendar,
}: TodayApprovalsViewProps) {
  const pending = approvals.filter((a) => !a.resolved)
  const resolved = approvals.filter((a) => a.resolved)

  return (
    <div className="max-w-5xl mx-auto py-6 px-5 sm:px-8 space-y-6">
      <div
        className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b"
        style={{ borderColor: 'var(--studio-border)' }}
      >
        <div className="space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
            Daily 60-Second Action Inbox
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Today &amp; Approvals</h1>
          <p className="text-xs max-w-2xl" style={{ color: 'var(--studio-ink-muted)' }}>
            Every post awaiting sign-off, every Brand Brain rule proposal (with conflict checks), and every 3-day trend slot for {brandName} lands here. Dismissed rules are suppressed so BLANC never re-nags you.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenCalendar}
            className="px-3.5 py-2 rounded-xl border text-xs font-medium hover:opacity-85"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
          >
            Calendar ({totalPostCount - unapprovedPostCount}/{totalPostCount} Approved)
          </button>
          <button
            type="button"
            onClick={onOpenBlanc}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold"
            style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
          >
            <Sparkles className="w-3.5 h-3.5" /> Open BLANC
          </button>
        </div>
      </div>

      {/* Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { label: 'Needs Your Approval Today', value: `${pending.length}`, note: 'Zero auto-approvals enabled' },
          { label: 'Posts Pending Sign-Off', value: `${unapprovedPostCount}`, note: `${totalPostCount} total scheduled slots` },
          { label: 'Resolved Today', value: `${resolved.length}`, note: 'Synced into 3D Brand Brain' },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-2xl border p-4 space-y-1"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
          >
            <div className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
              {stat.label}
            </div>
            <div className="text-2xl font-semibold font-mono">{stat.value}</div>
            <div className="text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
              {stat.note}
            </div>
          </div>
        ))}
      </div>

      {/* Pending Queue */}
      <div className="space-y-3">
        <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
          Waiting On You ({pending.length})
        </span>

        {pending.length === 0 ? (
          <div
            className="rounded-2xl border border-dashed p-10 text-center space-y-2"
            style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-surface)' }}
          >
            <Inbox className="w-7 h-7 mx-auto opacity-50" />
            <div className="text-sm font-semibold">Inbox clear for today</div>
            <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--studio-ink-muted)' }}>
              Nothing is blocked waiting on your sign-off. BLANC stays silent until real posts or high-conviction rules need your review.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {pending.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border p-5 space-y-3"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1.5 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                      <span
                        className="px-2 py-0.5 rounded-full border uppercase"
                        style={{ borderColor: 'var(--studio-ink)', color: 'var(--studio-ink)' }}
                      >
                        {item.kind}
                      </span>
                      {item.scope && (
                        <span
                          className="px-2 py-0.5 rounded-full border uppercase"
                          style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }}
                        >
                          Scope: {item.scope}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1" style={{ color: 'var(--studio-ink-muted)' }}>
                        <Clock className="w-3 h-3" /> Pending sign-off
                      </span>
                    </div>
                    <div className="text-sm font-semibold">{item.title}</div>
                    <p className="text-xs leading-relaxed line-clamp-2" style={{ color: 'var(--studio-ink-muted)' }}>
                      {item.detail}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {item.actionType === 'post' && item.refId && onOpenPost && (
                      <button
                        type="button"
                        onClick={() => onOpenPost(item.refId!)}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border text-xs font-medium hover:opacity-85"
                        style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }}
                      >
                        Inspect Post <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {item.blockedByVerification ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (item.refId && onOpenPost) onOpenPost(item.refId)
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border text-xs font-semibold hover:opacity-90"
                        style={{
                          borderColor: 'var(--studio-warn-border)',
                          backgroundColor: 'var(--studio-warn-bg)',
                          color: 'var(--studio-warn-ink)',
                        }}
                        title="Resolve flagged verification checks before approving this post"
                      >
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Open To Fix
                      </button>
                    ) : item.conflictWithStatement ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onApproveItem(item.id, 'replace')}
                          className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-xs font-semibold"
                          style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                        >
                          Replace Old Rule
                        </button>
                        <button
                          type="button"
                          onClick={() => onApproveItem(item.id, 'keep_both')}
                          className="px-3 py-2 rounded-xl border text-xs font-medium"
                          style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }}
                        >
                          Keep Both (Scoped)
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onApproveItem(item.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold hover:opacity-90"
                        style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {item.actionType === 'belief'
                          ? 'Wire Into 3D Brain'
                          : item.actionType === 'trend_slot'
                            ? 'Add Slot To Calendar'
                            : 'Approve'}
                      </button>
                    )}

                    {onDismissItem && (
                      <button
                        type="button"
                        onClick={() => onDismissItem(item.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border text-xs"
                        style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
                        title="Dismiss (BLANC will remember not to re-propose this)"
                      >
                        <X className="w-3.5 h-3.5" /> Dismiss
                      </button>
                    )}
                  </div>
                </div>

                {item.conflictWithStatement && (
                  <div
                    className="rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: '#F59E0B' }}
                  >
                    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">Potential conflict with existing Brain rule: </span>
                      <span style={{ color: 'var(--studio-ink-muted)' }}>&ldquo;{item.conflictWithStatement}&rdquo;</span>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Resolved History */}
      {resolved.length > 0 && (
        <div className="space-y-2.5 pt-2">
          <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
            Completed Today ({resolved.length})
          </div>
          <div className="space-y-2">
            {resolved.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border px-4 py-3 flex items-center justify-between gap-3 opacity-70"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span className="text-xs font-medium truncate">{item.title}</span>
                </div>
                <span className="text-[11px] font-mono shrink-0" style={{ color: 'var(--studio-ink-muted)' }}>
                  Resolved
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
