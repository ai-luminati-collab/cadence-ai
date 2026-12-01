'use client'

import React, { useState } from 'react'
import { CheckCircle2, ShieldCheck, BarChart3, ArrowUpRight, ExternalLink, Sparkles } from 'lucide-react'
import { needsFreshCheck } from '@/lib/agent-calendar-merge'
import { getVerificationLabel, getVerificationStatus } from '@/lib/verification-status'
import type { BrandData, CalendarPost } from '@/stores/brand'
import type { AgencyTask } from '@/lib/task-lifecycle'

interface StudioPerformanceViewProps {
  brand: BrandData
  postTasks: AgencyTask[]
  onOpenPost: (taskId: string) => void
  onMarkPublished: (postId: string, url: string) => void
  onOpenCalendar: () => void
}

export function StudioPerformanceView({
  brand,
  postTasks,
  onOpenPost,
  onMarkPublished,
  onOpenCalendar,
}: StudioPerformanceViewProps) {
  const [urlInputs, setUrlInputs] = useState<Record<string, string>>({})

  const totalPosts = postTasks.length
  const draftedCount = postTasks.filter(
    (t) => typeof t.payload?.caption === 'string' && t.payload.caption.trim().length > 0
  ).length
  const approvedCount = postTasks.filter((t) => t.status === 'approved').length
  const auditedTasks = postTasks.filter((t) => Boolean(t.qcReport))
  const passedQcCount = auditedTasks.filter((t) => t.qcReport?.passed).length

  const calendarById = new Map<string, CalendarPost>()
  for (const p of brand.calendar || []) {
    calendarById.set(p.id, p)
  }

  const publishedCount = (brand.calendar || []).filter((p) => p.publishStatus === 'published' || p.publishStatus === 'tracking').length

  const platformCounts: Record<string, number> = {}
  for (const t of postTasks) {
    const plat = typeof t.payload?.platform === 'string' ? t.payload.platform : 'Social'
    platformCounts[plat] = (platformCounts[plat] || 0) + 1
  }

  return (
    <div className="max-w-6xl mx-auto py-6 px-5 sm:px-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
            Results &amp; Quality
          </div>
          <h1 className="text-2xl font-semibold tracking-tight mt-0.5">
            {brand.brandInfo?.name || 'Brand'} Performance
          </h1>
        </div>
        <button
          type="button"
          onClick={onOpenCalendar}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border text-xs font-medium"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
        >
          Open 2-Week Calendar <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Sprint Posts Planned', value: `${totalPosts}`, sub: `${draftedCount} drafted` },
          { label: 'Approved Ready', value: `${approvedCount}/${totalPosts || 0}`, sub: 'Locked for publishing' },
          { label: 'Published Live', value: `${publishedCount}`, sub: 'Tracked in sprint' },
          { label: 'QC Gate Passed', value: auditedTasks.length > 0 ? `${passedQcCount}/${auditedTasks.length}` : 'Pending', sub: `${auditedTasks.length} posts audited` },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-2xl border p-5 space-y-1"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
          >
            <div className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>{card.label}</div>
            <div className="text-2xl font-semibold tracking-tight">{card.value}</div>
            <div className="text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>{card.sub}</div>
          </div>
        ))}
      </div>

      {/* Platform Distribution */}
      {Object.keys(platformCounts).length > 0 && (
        <div
          className="rounded-2xl border p-5 space-y-3"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
        >
          <div className="text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--studio-ink-muted)' }}>
            <BarChart3 className="w-3.5 h-3.5" /> Channel Mix In Current Sprint
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {Object.entries(platformCounts).map(([plat, count]) => (
              <div key={plat} className="rounded-xl border p-3.5 flex items-center justify-between" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}>
                <span className="text-xs font-medium">{plat}</span>
                <span className="text-xs font-mono font-semibold">{count} posts</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Publishing Tracker Table */}
      <div
        className="rounded-2xl border overflow-hidden"
        style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
      >
        <div className="px-5 py-4 border-b flex items-center justify-between" style={{ borderColor: 'var(--studio-border)' }}>
          <div>
            <h2 className="text-sm font-semibold">Sprint Publishing Log</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--studio-ink-muted)' }}>
              Mark posts as published once live so BLANC can track real outcomes over time.
            </p>
          </div>
        </div>

        {postTasks.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Sparkles className="w-6 h-6 mx-auto opacity-45" />
            <div className="text-sm font-medium">No posts in sprint yet</div>
            <p className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
              Approve your Strategy Presentation to generate your first 2-week sprint.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b text-[11px] uppercase tracking-wider" style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink-muted)' }}>
                  <th className="py-3 px-4 font-semibold">Date</th>
                  <th className="py-3 px-4 font-semibold">Post</th>
                  <th className="py-3 px-4 font-semibold">QC</th>
                  <th className="py-3 px-4 font-semibold">Live Status</th>
                </tr>
              </thead>
              <tbody>
                {postTasks.map((task) => {
                  const postId = task.linkedPostId || String(task.payload?.postId || '')
                  const calPost = postId ? calendarById.get(postId) : undefined
                  const isPublished = calPost?.publishStatus === 'published' || calPost?.publishStatus === 'tracking'
                  // The same status Stage 2 shows, never the older style-only score
                  const checkStatus = calPost && needsFreshCheck(calPost) ? getVerificationStatus(calPost) : null
                  return (
                    <tr key={task.id} className="border-t first:border-t-0" style={{ borderColor: 'var(--studio-border)' }}>
                      <td className="py-3.5 px-4 text-xs font-mono whitespace-nowrap" style={{ color: 'var(--studio-ink-muted)' }}>
                        {String(task.payload?.date || '')}
                      </td>
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => onOpenPost(task.id)}
                          className="text-left hover:underline"
                        >
                          <div className="text-xs font-semibold">{task.title}</div>
                          <div className="text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                            {String(task.payload?.platform || '')} / {String(task.payload?.format || '')}
                            {calPost?.performanceMetrics
                              ? ` · ${calPost.performanceMetrics.likes} likes, ${calPost.performanceMetrics.comments} comments${calPost.performanceMetrics.reach ? `, ${calPost.performanceMetrics.reach} reached` : ''}`
                              : ''}
                          </div>
                        </button>
                      </td>
                      <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                        {calPost && checkStatus ? (
                          <span className="inline-flex items-center gap-1 font-medium" style={{ color: checkStatus === 'passed' ? 'var(--studio-ok-ink)' : 'var(--studio-warn-ink)' }}>
                            <ShieldCheck className="w-3.5 h-3.5" />
                            {getVerificationLabel(checkStatus, calPost.verificationReport?.issues.length || 0)}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--studio-ink-muted)' }}>Pending</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {isPublished ? (
                          <div className="flex items-center gap-2 text-xs text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Published</span>
                            {calPost?.publishedUrl && (
                              <a
                                href={calPost.publishedUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-0.5 underline text-[11px]"
                              >
                                View <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={urlInputs[postId] || ''}
                              onChange={(e) => setUrlInputs((prev) => ({ ...prev, [postId]: e.target.value }))}
                              placeholder="Optional live post URL..."
                              className="rounded-lg border px-2.5 py-1 text-xs w-44 focus:outline-none"
                              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                            />
                            <button
                              type="button"
                              onClick={() => postId && onMarkPublished(postId, urlInputs[postId] || '')}
                              className="px-2.5 py-1 rounded-lg border text-xs font-medium whitespace-nowrap hover:opacity-85"
                              style={{ borderColor: 'var(--studio-border-strong)' }}
                            >
                              Mark Published
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
