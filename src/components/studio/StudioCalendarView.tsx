'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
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
  CalendarPlus,
  X,
  Loader2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import type { AgencyTask } from '@/lib/task-lifecycle'
import type { CalendarPost } from '@/stores/brand'
import type { OwnerQuestion } from '@/lib/v1/contract'
import { IdeasPanel } from '@/components/ideas/IdeasPanel'
import {
  formatMetricsOneLine,
  postState,
  screenStateLabel,
  type PostStateResult,
} from '@/lib/posts/state'
import {
  normalizeFormat,
  normalizePlatform,
  type PostJobRow,
  type PostRow,
  type ScheduledPostSummary,
} from '@/lib/posts/types'

interface StudioCalendarViewProps {
  /** When set (and not onboarding), shows this week's ideas and learning notes above the calendar. */
  brandId?: string
  brandName: string
  industry?: string
  calendarPosts: CalendarPost[]
  postTasks: AgencyTask[]
  postRowsById?: Record<string, PostRow>
  postJobsByPostId?: Record<string, PostJobRow[]>
  openQuestionsByPostId?: Record<string, OwnerQuestion[]>
  schedulesByPostId?: Record<string, ScheduledPostSummary>
  producingPostIds?: string[]
  isGenerating: boolean
  isProducingBatch?: boolean
  isExpandingMonth?: boolean
  expandedToMonth?: boolean
  onboardingMode?: boolean
  error: string | null
  onUpdatePostSlot: (postId: string, patch: Partial<CalendarPost>) => void
  /** Removes an idea the owner does not want made. */
  onDropIdea?: (postId: string) => void
  onApproveConcept: (postId: string) => void
  onApproveCalendarAndProduce: () => void
  onRetryFailedSlots?: () => void
  onRetryPost?: (postId: string) => void
  isRetryingFailed?: boolean
  onOpenStage2Post: (postId: string) => void
  onChatWithBlancOnPost: (post: CalendarPost) => void
  onGenerateCalendar: () => void
  onExpandFullMonth?: () => void
  onApproveCalendarLaunch?: () => void
  onDiscussCalendar: () => void
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function shortPlatformBadge(platform: string): string {
  const p = platform.toLowerCase()
  if (p.includes('instagram')) return 'IG'
  if (p.includes('linkedin')) return 'LI'
  if (p.includes('youtube')) return 'YT'
  if (p === 'x' || p.includes('twitter')) return 'X'
  return platform.slice(0, 3).toUpperCase()
}

function getTwoLineConcept(post: CalendarPost): string {
  if (post.conceptSummary && post.conceptSummary.trim()) return post.conceptSummary.trim()
  if (post.usageStory && post.usageStory.trim()) {
    const first = post.usageStory.replace(/^Hook:\s*/i, '').split('|')[0]?.trim() || post.usageStory
    return first.length > 170 ? `${first.slice(0, 167)}...` : first
  }
  return post.topic
}

function buildMonthGrid(posts: CalendarPost[]) {
  const firstDateStr = posts[0]?.date || ''
  const parsed = firstDateStr ? new Date(`${firstDateStr}T00:00:00`) : new Date()
  const baseDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed
  const year = baseDate.getFullYear()
  const month = baseDate.getMonth()
  const monthLabel = baseDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })

  const firstOfMonth = new Date(year, month, 1)
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const startOffset = (firstOfMonth.getDay() + 6) % 7

  const byDay = new Map<number, CalendarPost[]>()
  posts.forEach((p, idx) => {
    const dObj = p.date ? new Date(`${p.date}T00:00:00`) : null
    const dayNum =
      dObj && !Number.isNaN(dObj.getTime()) && dObj.getMonth() === month
        ? dObj.getDate()
        : ((idx * 2 + 1) % daysInMonth) + 1
    const arr = byDay.get(dayNum) || []
    arr.push(p)
    byDay.set(dayNum, arr)
  })

  const cells: Array<{ day: number | null; posts: CalendarPost[] }> = []
  for (let i = 0; i < startOffset; i++) cells.push({ day: null, posts: [] })
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ day: d, posts: byDay.get(d) || [] })
  }
  while (cells.length % 7 !== 0) cells.push({ day: null, posts: [] })

  return { monthLabel, cells }
}

export function StudioCalendarView({
  brandName,
  calendarPosts,
  postTasks,
  postRowsById,
  postJobsByPostId,
  openQuestionsByPostId,
  schedulesByPostId,
  producingPostIds = [],
  isGenerating,
  isProducingBatch = false,
  isExpandingMonth = false,
  expandedToMonth = false,
  onboardingMode = false,
  error,
  onUpdatePostSlot,
  onDropIdea,
  onApproveConcept,
  onApproveCalendarAndProduce,
  onRetryFailedSlots,
  onRetryPost,
  isRetryingFailed = false,
  onOpenStage2Post,
  onChatWithBlancOnPost,
  onGenerateCalendar,
  onExpandFullMonth,
  onApproveCalendarLaunch,
  onDiscussCalendar,
  brandId,
}: StudioCalendarViewProps) {
  const [viewMode, setViewMode] = useState<'squares' | 'table'>('squares')
  const [isCompactViewport, setIsCompactViewport] = useState(false)
  const [platformFilter, setPlatformFilter] = useState<string>('All')
  const [formatFilter, setFormatFilter] = useState<string>('All')
  const [stage1ModalPostId, setStage1ModalPostId] = useState<string | null>(null)
  const [showRationale, setShowRationale] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(max-width: 767px)')
    const sync = () => setIsCompactViewport(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  const effectiveViewMode = isCompactViewport ? 'table' : viewMode

  const approvedTaskIds = useMemo(() => {
    const set = new Set<string>()
    for (const t of postTasks) {
      if (t.status === 'approved') {
        const pid = typeof t.payload?.postId === 'string' ? t.payload.postId : t.id
        set.add(pid)
      }
    }
    return set
  }, [postTasks])

  const uniquePlatforms = useMemo(() => {
    const set = new Set<string>()
    calendarPosts.forEach((p) => {
      if (p.platforms?.length) p.platforms.forEach((pl) => set.add(pl))
      else if (p.platform) set.add(p.platform)
    })
    return ['All', ...Array.from(set)]
  }, [calendarPosts])

  const uniqueFormats = useMemo(() => {
    const set = new Set<string>()
    calendarPosts.forEach((p) => {
      if (p.format) set.add(p.format)
    })
    return ['All', ...Array.from(set)]
  }, [calendarPosts])

  const filteredPosts = useMemo(() => {
    return calendarPosts.filter((p) => {
      const plats = p.platforms?.length ? p.platforms : [p.platform]
      if (platformFilter !== 'All' && !plats.includes(platformFilter)) return false
      if (formatFilter !== 'All' && p.format !== formatFilter) return false
      return true
    })
  }, [calendarPosts, platformFilter, formatFilter])

  const monthGrid = useMemo(() => buildMonthGrid(filteredPosts), [filteredPosts])

  const stage1ModalPost = useMemo(
    () => (stage1ModalPostId ? calendarPosts.find((p) => p.id === stage1ModalPostId) || null : null),
    [stage1ModalPostId, calendarPosts]
  )

  // Compute every post's ScreenState strictly from facts via `postState()`.
  const postStateById = useMemo(() => {
    const activeSet = new Set(producingPostIds)
    const map = new Map<string, PostStateResult>()
    for (const post of calendarPosts) {
      const existingRow = postRowsById?.[post.id]
      const publishedEntry = Object.values(post.publishResults || {}).find((r) => r?.status === 'published')
      const syntheticRow: Pick<PostRow, 'id' | 'platform' | 'format' | 'content' | 'approved_at' | 'published_at' | 'published_url'> =
        existingRow || {
          id: post.id,
          platform: normalizePlatform(post.platform),
          format: normalizeFormat(post.format),
          content: post,
          approved_at: approvedTaskIds.has(post.id) ? new Date().toISOString() : null,
          published_at: publishedEntry?.at || (post.publishStatus === 'published' ? new Date().toISOString() : null),
          published_url: publishedEntry?.url || null,
        }

      const realJobs = postJobsByPostId?.[post.id] || []
      const jobs: PostJobRow[] = realJobs.length > 0
        ? realJobs
        : activeSet.has(post.id)
          ? [{
              id: `local_${post.id}`,
              post_id: post.id,
              brand_id: '',
              kind: 'copy',
              status: 'running',
              lane: 'now',
              attempt: 1,
              max_attempts: 3,
              input_hash: post.id,
              deadline_at: null,
              error: null,
              error_detail: null,
              result: null,
              started_at: null,
              finished_at: null,
              created_at: '',
              updated_at: '',
            }]
          : []

      // "Needs you" shows ONLY when an open owner_questions row is attached to this post.
      const openQuestions = openQuestionsByPostId?.[post.id] || []
      const scheduled = schedulesByPostId?.[post.id] || null
      map.set(post.id, postState({ post: syntheticRow, jobs, openQuestions, scheduled }))
    }
    return map
  }, [calendarPosts, postRowsById, postJobsByPostId, openQuestionsByPostId, schedulesByPostId, producingPostIds, approvedTaskIds])

  const keptPosts = calendarPosts.filter((p) => !postStateById.get(p.id)?.isIdea)
  const ideaCount = calendarPosts.length - keptPosts.length
  const readyStage2Count = keptPosts.filter((p) => postStateById.get(p.id)?.state === 'ready').length
  const failedCount = keptPosts.filter((p) => postStateById.get(p.id)?.state === 'couldnt_finish').length
  const scheduledOrPostedCount = keptPosts.filter((p) => {
    const s = postStateById.get(p.id)?.state
    return s === 'scheduled' || s === 'posted'
  }).length

  // Escape key closes Stage 1 concept popup cleanly
  useEffect(() => {
    if (!stage1ModalPostId) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStage1ModalPostId(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [stage1ModalPostId])

  const handleClickSquare = (post: CalendarPost) => {
    if (!post.stage1Approved) {
      if (!post.stage1Reviewed) {
        onUpdatePostSlot(post.id, { stage1Reviewed: true })
      }
      setShowRationale(false)
      setStage1ModalPostId(post.id)
    } else {
      onOpenStage2Post(post.id)
    }
  }

  return (
    <div className="max-w-6xl mx-auto py-6 px-5 sm:px-8 space-y-5">
      {/* Header + 2-Stage Indicator */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight">
            {brandName} · {monthGrid.monthLabel}
          </h1>
          <p className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
            {ideaCount > 0
              ? 'Keep the ideas you like and BLANC makes each one. Then approve or change the finished post.'
              : 'Open a post to approve it or tell BLANC what to change.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {calendarPosts.length > 0 && (
            <>
              <div
                className="hidden md:inline-flex rounded-xl border p-0.5"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
              >
                <button
                  type="button"
                  onClick={() => setViewMode('squares')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium"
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
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium"
                  style={
                    viewMode === 'table'
                      ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }
                      : { color: 'var(--studio-ink-muted)' }
                  }
                >
                  <Table2 className="w-3.5 h-3.5" /> List
                </button>
              </div>

              <Link
                href="/plan"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium hover:opacity-85"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
              >
                Your plan
              </Link>

              <button
                type="button"
                onClick={onDiscussCalendar}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium hover:opacity-85"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
              >
                <MessageSquare className="w-3.5 h-3.5" /> Ask BLANC
              </button>

              {ideaCount > 0 && (
                <button type="button" onClick={onApproveCalendarAndProduce} disabled={isProducingBatch}
                  data-testid="keep-all-ideas"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
                  style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}>
                  <CheckCircle2 className="w-3.5 h-3.5" /> Keep all {ideaCount} ideas
                </button>
              )}
              {!expandedToMonth && onExpandFullMonth && (
                <button
                  type="button"
                  onClick={onExpandFullMonth}
                  disabled={isExpandingMonth}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium disabled:opacity-50"
                  style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
                >
                  <CalendarPlus className={`w-3.5 h-3.5 ${isExpandingMonth ? 'animate-pulse' : ''}`} />
                  {isExpandingMonth ? 'Expanding...' : 'Full Month'}
                </button>
              )}

              {ideaCount === 0 && (
                onboardingMode && onApproveCalendarLaunch && (
                  <button
                    type="button"
                    onClick={onApproveCalendarLaunch}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold"
                    style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                  >
                    Finish setup <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )
              )}
            </>
          )}
        </div>
      </div>

      {/* Phase 3: ideas from trends and competitors, plus weekly learning notes */}
      {brandId && !onboardingMode && (
        <IdeasPanel brandId={brandId} pollIntervalMs={3000} onOpenPost={onOpenStage2Post} />
      )}

      {/* Live Batch Production Progress & Persisted Retry Banner */}
      {isProducingBatch ? (
        <div
          className="rounded-2xl border px-4 py-3.5 flex items-center justify-between gap-3 text-xs"
          style={{
            borderColor: 'var(--studio-ok-border)',
            backgroundColor: 'var(--studio-ok-bg)',
            color: 'var(--studio-ok-ink)',
          }}
        >
          <div className="inline-flex items-center gap-2.5">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>
              I&apos;m making your kept posts now, about a minute each. You can close this tab and come back anytime.
            </span>
          </div>
        </div>
      ) : failedCount > 0 && onRetryFailedSlots ? (
        <div
          className="rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
          style={{
            borderColor: 'var(--studio-warn-border)',
            backgroundColor: 'var(--studio-warn-bg)',
            color: 'var(--studio-warn-ink)',
          }}
        >
          <span>
            {`${readyStage2Count}/${keptPosts.length} ready · ${failedCount} couldn't finish.`}
          </span>
          <button
            type="button"
            disabled={isRetryingFailed}
            onClick={onRetryFailedSlots}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 text-slate-900 text-[11px] font-semibold hover:opacity-90 disabled:opacity-60"
          >
            <RefreshCw className={`w-3 h-3 ${isRetryingFailed ? 'animate-spin' : ''}`} />
            {isRetryingFailed ? 'Trying again...' : 'Try again'}
          </button>
        </div>
      ) : null}

      {/* Platform & Format Filter Pills (Explicitly Labeled) */}
      {calendarPosts.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider mr-0.5" style={{ color: 'var(--studio-ink-muted)' }}>
              Channel:
            </span>
            {uniquePlatforms.map((pl) => (
              <button
                key={pl}
                type="button"
                data-studio-active={platformFilter === pl ? 'true' : undefined}
                onClick={() => setPlatformFilter(pl)}
                className="px-2.5 py-1 rounded-full border text-[11px] font-medium"
                style={
                  platformFilter === pl
                    ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)', borderColor: 'var(--studio-accent)' }
                    : { backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }
                }
              >
                {pl}
              </button>
            ))}
            <span className="mx-1 opacity-30">|</span>
            <span className="text-[10px] font-mono uppercase tracking-wider mr-0.5" style={{ color: 'var(--studio-ink-muted)' }}>
              Format:
            </span>
            {uniqueFormats.map((fmt) => (
              <button
                key={fmt}
                type="button"
                data-studio-active={formatFilter === fmt ? 'true' : undefined}
                onClick={() => setFormatFilter(fmt)}
                className="px-2.5 py-1 rounded-full border text-[11px] font-mono"
                style={
                  formatFilter === fmt
                    ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)', borderColor: 'var(--studio-accent)' }
                    : { backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }
                }
              >
                {fmt}
              </button>
            ))}
          </div>

          <div className="text-[11px] font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
            {`${keptPosts.length}/${calendarPosts.length} kept · ${readyStage2Count} ready for you · ${scheduledOrPostedCount} scheduled or posted`}
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-2xl border p-4 flex items-center justify-between gap-3 border-red-500/40 bg-red-500/10 text-red-400">
          <div className="flex items-center gap-2 text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={onGenerateCalendar}
            className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium"
          >
            Retry
          </button>
        </div>
      )}

      {/* Empty State */}
      {calendarPosts.length === 0 ? (
        <div
          className="rounded-3xl border border-dashed p-12 text-center space-y-4"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
        >
          <CalendarIcon className="w-7 h-7 mx-auto opacity-60" />
          <div className="space-y-1 max-w-md mx-auto">
            <h2 className="text-lg font-semibold">Build your calendar</h2>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
              I&apos;ll lay out your posts across the month from your plan so you can keep the ones you want and drop the rest.
            </p>
          </div>
          <button
            type="button"
            onClick={onGenerateCalendar}
            disabled={isGenerating}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold disabled:opacity-50"
            style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
          >
            {isGenerating ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            {isGenerating ? 'Building your calendar...' : 'Build my calendar'}
          </button>
        </div>
      ) : filteredPosts.length === 0 ? (
        <div
          data-testid="calendar-empty-filter"
          className="rounded-2xl border p-8 text-center space-y-3"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
        >
          <p className="text-sm font-medium">No posts match these filters.</p>
          <button
            type="button"
            onClick={() => {
              setPlatformFilter('All')
              setFormatFilter('All')
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border text-xs font-medium hover:opacity-85"
            style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
          >
            Reset filters
          </button>
        </div>
      ) : effectiveViewMode === 'squares' ? (
        /* MON-SUN CALENDAR SQUARES GRID */
        <div
          className="rounded-3xl border overflow-hidden"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
        >
          <div className="grid grid-cols-7 border-b" style={{ borderColor: 'var(--studio-border)' }}>
            {WEEKDAYS.map((wd) => (
              <div
                key={wd}
                className="px-3 py-2.5 text-[11px] font-mono uppercase tracking-wider text-center border-r last:border-r-0"
                style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
              >
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {monthGrid.cells.map((cell, idx) => (
              <div
                key={idx}
                className="min-h-[136px] p-2 border-r border-b last:border-r-0 flex flex-col gap-1.5"
                style={{
                  borderColor: 'var(--studio-border)',
                  backgroundColor: cell.day === null ? 'var(--studio-bg)' : 'var(--studio-surface)',
                }}
              >
                {cell.day !== null && (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-mono font-semibold" style={{ color: 'var(--studio-ink-muted)' }}>
                        {String(cell.day).padStart(2, '0')}
                      </span>
                      {cell.posts.length > 1 && (
                        <span className="text-[9px] font-mono opacity-60">{cell.posts.length} posts</span>
                      )}
                    </div>

                    <div className="space-y-1.5 flex-1">
                      {cell.posts.map((post) => {
                        const plats = post.platforms?.length ? post.platforms : [post.platform]
                        const computed = postStateById.get(post.id) || { state: 'ready' as const, isIdea: false, approvedWithoutConnection: false }
                        const isBeingMade = computed.state === 'being_made'
                        const isScheduled = computed.state === 'scheduled'
                        const isPublished = computed.state === 'posted'
                        const needsYou = computed.state === 'needs_you'
                        const isFailed = computed.state === 'couldnt_finish'
                        const label = screenStateLabel(computed)
                        const resultsLine = isPublished ? formatMetricsOneLine(post.performanceMetrics) : null

                        return (
                          <div
                            key={post.id}
                            className="w-full text-left rounded-xl border p-2 space-y-1 transition-all"
                            style={{
                              backgroundColor: 'var(--studio-bg)',
                              borderColor:
                                isPublished || isScheduled
                                  ? 'var(--studio-ok-border)'
                                  : needsYou || isFailed
                                    ? 'var(--studio-warn-border)'
                                    : 'var(--studio-border-strong)',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => handleClickSquare(post)}
                              className="w-full text-left space-y-1 hover:opacity-90"
                            >
                              <div className="flex items-center justify-between gap-1 text-[9px] font-mono">
                                <span className="truncate font-semibold">
                                  {plats.map(shortPlatformBadge).join('+')} · {post.platform.toLowerCase().includes('youtube') && post.format === 'Reel' ? 'Short' : post.format}
                                </span>
                                {isBeingMade ? (
                                  <Loader2 className="w-2.5 h-2.5 animate-spin text-emerald-500 shrink-0" />
                                ) : isPublished || isScheduled ? (
                                  <CheckCircle2 className="w-2.5 h-2.5 shrink-0" style={{ color: 'var(--studio-ok-ink)' }} />
                                ) : needsYou || isFailed ? (
                                  <span
                                    className="w-1.5 h-1.5 rounded-full shrink-0"
                                    style={{ backgroundColor: 'var(--studio-warn-border)' }}
                                    title={label}
                                  />
                                ) : computed.state === 'ready' && !computed.isIdea ? (
                                  <span
                                    className="w-1.5 h-1.5 rounded-full shrink-0"
                                    style={{ backgroundColor: 'var(--studio-ok-border)' }}
                                    title={label}
                                  />
                                ) : null}
                              </div>
                              <div className="text-[9px] font-semibold" data-post-stage={computed.isIdea ? 'idea' : computed.state}
                                style={{ color: needsYou || isFailed ? 'var(--studio-warn-ink)' : isScheduled || isPublished ? 'var(--studio-ok-ink)' : 'var(--studio-ink-muted)' }}>
                                {label}
                              </div>
                              {isFailed && computed.plainError && (
                                <div className="text-[9px] leading-snug" style={{ color: 'var(--studio-warn-ink)' }}>
                                  {computed.plainError}
                                </div>
                              )}
                              {resultsLine && (
                                <div className="text-[9px] font-mono" data-testid={`post-metrics-${post.id}`} style={{ color: 'var(--studio-ok-ink)' }}>
                                  {resultsLine}
                                </div>
                              )}

                              <div className="text-[9px] font-mono truncate opacity-60">
                                {post.pillar}{post.bucketName ? ` · ${post.bucketName}` : ''}
                              </div>

                              <div className="text-[11px] font-medium leading-snug line-clamp-2">
                                {post.topic}
                              </div>
                            </button>
                            {computed.isIdea && (
                              <div className="flex items-center gap-1 pt-0.5">
                                <button
                                  type="button"
                                  data-testid={`square-keep-${post.id}`}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    onApproveConcept(post.id)
                                  }}
                                  className="px-2 py-0.5 rounded-md text-[10px] font-semibold"
                                  style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
                                >
                                  Keep
                                </button>
                                {onDropIdea && (
                                  <button
                                    type="button"
                                    data-testid={`square-drop-${post.id}`}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      onDropIdea(post.id)
                                    }}
                                    className="px-2 py-0.5 rounded-md border text-[10px] font-medium"
                                    style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }}
                                  >
                                    Drop
                                  </button>
                                )}
                              </div>
                            )}
                            {isFailed && onRetryPost && (
                              <button
                                type="button"
                                data-testid={`retry-post-${post.id}`}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onRetryPost(post.id)
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-400 text-slate-900 text-[10px] font-semibold hover:opacity-90"
                              >
                                <RefreshCw className="w-2.5 h-2.5" /> Try again
                              </button>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* COMPACT LIST VIEW (also default on phones < 768px so 375px is always readable) */
        <div
          data-testid="calendar-list-view"
          className="rounded-2xl border overflow-hidden"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
        >
          <div className="divide-y" style={{ borderColor: 'var(--studio-border)' }}>
            {filteredPosts.map((post) => {
              const plats = post.platforms?.length ? post.platforms : [post.platform]
              const computed = postStateById.get(post.id) || { state: 'ready' as const, isIdea: false, approvedWithoutConnection: false }
              const isScheduled = computed.state === 'scheduled'
              const isPublished = computed.state === 'posted'
              const isFailed = computed.state === 'couldnt_finish'
              const label = screenStateLabel(computed)
              const resultsLine = isPublished ? formatMetricsOneLine(post.performanceMetrics) : null
              return (
                <div
                  key={post.id}
                  data-post-id={post.id}
                  className="w-full px-3.5 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 hover:opacity-90"
                >
                  <button
                    type="button"
                    onClick={() => handleClickSquare(post)}
                    className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-mono opacity-70 shrink-0">{post.date}</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full border shrink-0" style={{ borderColor: 'var(--studio-border-strong)' }}>
                        {plats.map(shortPlatformBadge).join('+')} · {post.platform.toLowerCase().includes('youtube') && post.format === 'Reel' ? 'Short' : post.format}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm sm:text-xs font-semibold leading-snug break-words sm:truncate">{post.topic}</div>
                      <div className="text-[11px] opacity-65 break-words sm:truncate">
                        {post.pillar}{post.bucketName ? ` / ${post.bucketName}` : ''}
                        {resultsLine ? ` · ${resultsLine}` : ''}
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center justify-between sm:justify-end gap-2 text-[11px] font-mono shrink-0">
                    {isFailed && onRetryPost && (
                      <button
                        type="button"
                        data-testid={`retry-post-list-${post.id}`}
                        onClick={() => onRetryPost(post.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-400 text-slate-900 text-[11px] font-semibold hover:opacity-90"
                      >
                        <RefreshCw className="w-3 h-3" /> Try again
                      </button>
                    )}
                    <button type="button" onClick={() => handleClickSquare(post)} className="inline-flex items-center gap-2">
                      {isPublished ? (
                        <span className="inline-flex items-center gap-1" style={{ color: 'var(--studio-ok-ink)' }}>
                          <CheckCircle2 className="w-3.5 h-3.5" /> Posted
                        </span>
                      ) : isScheduled ? (
                        <span className="inline-flex items-center gap-1" style={{ color: 'var(--studio-ok-ink)' }}>
                          <CheckCircle2 className="w-3.5 h-3.5" /> Scheduled
                        </span>
                      ) : (
                        <span style={{ color: isFailed || computed.state === 'needs_you' ? 'var(--studio-warn-ink)' : undefined }} className={isFailed ? 'font-semibold' : 'opacity-75'}>
                          {label}
                        </span>
                      )}
                      <ArrowRight className="w-3.5 h-3.5 opacity-50" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* GATE 1 IDEA POPUP (Keep or Drop) */}
      {stage1ModalPost && !stage1ModalPost.stage1Approved && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/30 backdrop-blur-sm"
          onClick={() => setStage1ModalPostId(null)}
        >
          <div
            className="w-full max-w-lg rounded-3xl border p-6 space-y-5 shadow-2xl"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                  <span>{stage1ModalPost.date}</span>
                  <span>·</span>
                  <span>{(stage1ModalPost.platforms?.length ? stage1ModalPost.platforms : [stage1ModalPost.platform]).join(' + ')}</span>
                  <span>·</span>
                  <span className="px-2 py-0.5 rounded-full border" style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink)' }}>
                    {stage1ModalPost.format}
                  </span>
                </div>
                <div className="text-[11px] font-mono opacity-70">
                  {stage1ModalPost.pillar}{stage1ModalPost.bucketName ? ` / ${stage1ModalPost.bucketName}` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStage1ModalPostId(null)}
                className="p-1.5 rounded-lg border hover:opacity-80"
                style={{ borderColor: 'var(--studio-border)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Editable Title & Format */}
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-[10px] font-mono uppercase tracking-wider opacity-60">Post Concept Title</label>
                <input
                  type="text"
                  value={stage1ModalPost.topic}
                  onChange={(e) => onUpdatePostSlot(stage1ModalPost.id, { topic: e.target.value })}
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm font-semibold focus:outline-none"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-mono uppercase tracking-wider opacity-60">
                  2-Line Concept (What This Post Covers)
                </label>
                <textarea
                  rows={2}
                  value={getTwoLineConcept(stage1ModalPost)}
                  onChange={(e) => onUpdatePostSlot(stage1ModalPost.id, { conceptSummary: e.target.value })}
                  className="w-full rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed focus:outline-none"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-mono uppercase tracking-wider opacity-60">Date</label>
                  <input
                    type="date"
                    value={stage1ModalPost.date}
                    onChange={(e) => onUpdatePostSlot(stage1ModalPost.id, { date: e.target.value })}
                    className="w-full rounded-xl border px-3 py-2 text-xs font-mono"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-mono uppercase tracking-wider opacity-60">Format</label>
                  <select
                    value={stage1ModalPost.format}
                    onChange={(e) => onUpdatePostSlot(stage1ModalPost.id, { format: e.target.value as CalendarPost['format'] })}
                    className="w-full rounded-xl border px-3 py-2 text-xs"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                  >
                    {['Static', 'Carousel', 'Reel', 'Text', 'Thread'].map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Collapsed "Why this post?" toggle */}
              {(stage1ModalPost.rationale || stage1ModalPost.psychTrigger) && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowRationale((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] opacity-65 hover:opacity-100"
                  >
                    {showRationale ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    Why this post?
                  </button>
                  {showRationale && (
                    <p className="mt-1.5 text-xs leading-relaxed opacity-75">
                      {stage1ModalPost.rationale || stage1ModalPost.psychTrigger}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Clean Action Row */}
            <div className="pt-3 border-t flex flex-wrap items-center justify-between gap-2" style={{ borderColor: 'var(--studio-border)' }}>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = stage1ModalPost
                    setStage1ModalPostId(null)
                    onChatWithBlancOnPost(target)
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium hover:opacity-85"
                  style={{ borderColor: 'var(--studio-border-strong)' }}
                >
                  <MessageSquare className="w-3.5 h-3.5" /> Chat with BLANC
                </button>
{onDropIdea && (
                  <button
                    type="button"
                    data-testid="drop-idea"
                    onClick={() => {
                      const id = stage1ModalPost.id
                      const index = filteredPosts.findIndex(p => p.id === id)
                      const next = [...filteredPosts.slice(index + 1), ...filteredPosts.slice(0, index)].find(p => !p.stage1Approved && p.id !== id)
                      onDropIdea(id)
                      setShowRationale(false)
                      setStage1ModalPostId(next?.id || null)
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium hover:opacity-85"
                    style={{ borderColor: 'var(--studio-border)' }}
                  >
                    <X className="w-3.5 h-3.5" /> Drop this idea
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  onApproveConcept(stage1ModalPost.id)
                  const index = filteredPosts.findIndex(p => p.id === stage1ModalPost.id)
                  const next = [...filteredPosts.slice(index + 1), ...filteredPosts.slice(0, index)].find(p => !p.stage1Approved)
                  if (next) {
                    onUpdatePostSlot(next.id, { stage1Reviewed: true })
                    setShowRationale(false)
                  }
                  setStage1ModalPostId(next?.id || null)
                }}
                data-testid="keep-idea"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold"
                style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Keep and next
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
