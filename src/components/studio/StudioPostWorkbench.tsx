'use client'

import { ItemFeedback } from './ItemFeedback'

import React, { useMemo, useState } from 'react'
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
  Send,
  UploadCloud,
  ExternalLink,
} from 'lucide-react'
import type { AgencyTask } from '@/lib/task-lifecycle'
import type { BrandVisualKit, CalendarPost, PostComment } from '@/stores/brand'
import type { LearnedInsightProposal } from '@/actions/agencySuite'
import { verifyAppliedBrainRules, type BrainRuleEntry } from '@/lib/brain-curator'
import {
  renderEditorialVisualSvgDataUrl,
  type EditorialLayout,
  type VisualAspect,
} from '@/lib/visual-renderer'
import {
  displayPlatformName,
  formatPostDateShort,
  getEffectivePublishEntry,
  isFuturePostDate,
  unknownConfirmationMessage,
} from '@/lib/publish-contract'
import type { PublishVisual } from '@/lib/publish-media'
import { getPublishText, getVisibleCaption } from '@/lib/post-copy'
import { getVerificationLabel, getVerificationStatus } from '@/lib/verification-status'
import type { PublishNoticeBanner } from './Stage2ProductionModal'
import { InlineAIEditBox } from './InlineAIEditBox'

interface StudioPostWorkbenchProps {
  brandId: string
  brandName: string
  industry: string
  coreProducts?: string[]
  activeBrainRules?: BrainRuleEntry[]
  theme?: 'black' | 'white'
  task: AgencyTask
  calendarPost?: CalendarPost | null
  visualKit?: BrandVisualKit
  comments?: PostComment[]
  busy: boolean
  busyLabel?: string | null
  isVerifying?: boolean
  isPublishing?: boolean
  publishNotice?: PublishNoticeBanner | null
  error?: string | null
  onBackToCalendar: () => void
  onDraftCopy: (task: AgencyTask) => void
  onGenerateVisual: (task: AgencyTask) => void
  onSaveProgrammaticVisual?: (task: AgencyTask, dataUrl: string) => void
  onSaveEdit: (task: AgencyTask, field: string, before: string, after: string) => void
  onAddComment: (task: AgencyTask, severity: 'minor' | 'major', text: string) => void
  onProposedInsight?: (insight: LearnedInsightProposal, sourceLabel: string) => void
  onAskBlanc: (task: AgencyTask) => void
  onApproveAndNext: (task: AgencyTask) => void
  onVerifyPost?: (postId: string) => Promise<void>
  onPublishPost?: (postId: string, platform: string, visuals: PublishVisual[]) => Promise<void>
  onConfirmUnknownPublish?: (postId: string, platform: string, isLive: boolean, visuals: PublishVisual[]) => Promise<void>
  onDismissPublishNotice?: () => void
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

export function StudioPostWorkbench({
  brandId,
  brandName,
  industry,
  coreProducts = [],
  activeBrainRules = [],
  theme = 'black',
  task,
  calendarPost = null,
  visualKit,
  comments = [],
  busy,
  busyLabel,
  isVerifying = false,
  isPublishing = false,
  publishNotice = null,
  error,
  onBackToCalendar,
  onDraftCopy,
  onGenerateVisual,
  onSaveProgrammaticVisual,
  onSaveEdit,
  onAddComment,
  onProposedInsight,
  onAskBlanc,
  onApproveAndNext,
  onVerifyPost,
  onPublishPost,
  onConfirmUnknownPublish,
  onDismissPublishNotice,
}: StudioPostWorkbenchProps) {
  const p = task.payload || {}
  const calendarPostId = str(p.postId) || task.linkedPostId || calendarPost?.id || ''
  const platform = calendarPost?.platform || str(p.platform) || 'LinkedIn'
  const platformLabel = displayPlatformName(platform)
  const postDate = calendarPost?.date || str(p.date)
  // A linked calendar post is the single source: what is shown here is what is checked and published
  const hook = calendarPost ? calendarPost.innerCopyHeadline || '' : str(p.hook)
  const caption = calendarPost ? getVisibleCaption(calendarPost, platform) : str(p.caption)
  const hashtags = calendarPost ? '' : str(p.hashtags)
  const visualDirective = str(p.visualDirective)
  const visuals = Array.isArray(p.generatedVisuals) ? (p.generatedVisuals as string[]) : []
  const latestImg = visuals[0]
  const publishVisuals: PublishVisual[] = latestImg ? [{ src: latestImg }] : []
  const publishText = calendarPost ? getPublishText(calendarPost, platform) : ''

  const verifStatus = getVerificationStatus(calendarPost)
  const canApproveOrPublish = verifStatus === 'passed'
  const issueCount = calendarPost?.verificationReport?.issues.length || 0
  const publishEntry = calendarPost ? getEffectivePublishEntry(calendarPost, platform) : null

  const [editingField, setEditingField] = useState<string | null>(null)
  const [aiEditingField, setAiEditingField] = useState<string | null>(null)
  const [editValue, setEditValue] = useState('')
  const [copied, setCopied] = useState(false)
  const [qcOpen, setQcOpen] = useState(false)
  const [pendingFutureConfirm, setPendingFutureConfirm] = useState(false)

  // Programmatic Agency-Grade Visual Engine vs. Photorealistic Reference AI
  const [visualEngine, setVisualEngine] = useState<
    'editorial_proof' | 'comparison_split' | 'carousel_cover' | 'metric_receipt' | 'ai_photo'
  >('editorial_proof')
  const [aspectRatio, setAspectRatio] = useState<VisualAspect>('4:5')
  const [optionalRefName, setOptionalRefName] = useState<string | null>(null)

  // Minor vs Major comment routing
  const [commentSeverity, setCommentSeverity] = useState<'minor' | 'major'>('minor')
  const [commentText, setCommentText] = useState('')

  // Deterministically verified Brain proof pills (NEVER self-reported LLM claims!)
  const verifiedProofPills = useMemo(
    () =>
      verifyAppliedBrainRules({
        hook: hook || task.title,
        caption,
        rules: activeBrainRules,
        coreProducts,
      }),
    [hook, caption, task.title, activeBrainRules, coreProducts]
  )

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
    const combined = calendarPost ? publishText : [hook, caption, hashtags].filter(Boolean).join('\n\n')
    try {
      await navigator.clipboard.writeText(combined)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // ignore
    }
  }

  const handleRenderVisual = () => {
    if (visualEngine === 'ai_photo') {
      onGenerateVisual(task)
      return
    }
    const dataUrl = renderEditorialVisualSvgDataUrl({
      brandName,
      platform: str(p.platform) || 'LinkedIn',
      format: str(p.format) || 'Carousel',
      pillar: str(p.pillar),
      bucketName: str(p.bucketName),
      headline: hook || task.title,
      subcopy: caption ? caption.split('\n')[0] : str(p.usageStory) || visualDirective,
      layout: visualEngine as EditorialLayout,
      aspect: aspectRatio,
      theme,
      logoDataUrl: visualKit?.logoDataUrl || null,
      logoName: visualKit?.logoName || null,
    })
    if (onSaveProgrammaticVisual) {
      onSaveProgrammaticVisual(task, dataUrl)
    }
  }

  const triggerPublishNow = async () => {
    if (!calendarPostId || !onPublishPost || !canApproveOrPublish) return
    await onPublishPost(calendarPostId, platform, publishVisuals)
  }

  const handleClickPublishNow = () => {
    if (!calendarPostId || !onPublishPost || !canApproveOrPublish) return
    if (isFuturePostDate(postDate)) {
      setPendingFutureConfirm(true)
      return
    }
    void triggerPublishNow()
  }

  const submitComment = (e: React.FormEvent) => {
    e.preventDefault()
    if (!commentText.trim()) return
    onAddComment(task, commentSeverity, commentText.trim())
    setCommentText('')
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
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
              <span>{postDate} / {platformLabel} / {str(p.format)} / v{task.currentVersion}</span>
              <span
                className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border"
                style={
                  verifStatus === 'passed'
                    ? {
                        borderColor: 'var(--studio-ok-border)',
                        backgroundColor: 'var(--studio-ok-bg)',
                        color: 'var(--studio-ok-ink)',
                      }
                    : {
                        borderColor: 'var(--studio-warn-border)',
                        backgroundColor: 'var(--studio-warn-bg)',
                        color: 'var(--studio-warn-ink)',
                      }
                }
              >
                {verifStatus === 'passed' ? <ShieldCheck className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                {getVerificationLabel(verifStatus, issueCount)}
              </span>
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

          {verifStatus !== 'passed' && onVerifyPost && calendarPostId && (
            <button
              type="button"
              disabled={isVerifying || busy}
              onClick={() => void onVerifyPost(calendarPostId)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold disabled:opacity-45"
              style={{
                borderColor: 'var(--studio-warn-border)',
                backgroundColor: 'var(--studio-warn-bg)',
                color: 'var(--studio-warn-ink)',
              }}
            >
              {isVerifying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              {isVerifying ? 'Checking...' : 'Run check'}
            </button>
          )}

          {calendarPostId && (hook || caption) && <ItemFeedback key={calendarPostId} brandId={brandId} kind="draft" subject={calendarPostId} />}
          {task.status !== 'approved' && (
            <button
              type="button"
              onClick={() => onApproveAndNext(task)}
              disabled={busy || !canApproveOrPublish}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border text-xs font-semibold disabled:opacity-45"
              style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-surface)' }}
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Approve This Post
            </button>
          )}

          {publishEntry?.status === 'published' ? (
            <>
              <button
                type="button"
                disabled
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border text-xs font-semibold opacity-80 cursor-default"
                style={{
                  borderColor: 'var(--studio-ok-border)',
                  backgroundColor: 'var(--studio-ok-bg)',
                  color: 'var(--studio-ok-ink)',
                }}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Published to {platformLabel}
              </button>
              {publishEntry.url && (
                <a
                  href={publishEntry.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border text-xs font-semibold hover:opacity-85"
                  style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink)' }}
                >
                  View <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </>
          ) : publishEntry?.status === 'publishing' || isPublishing ? (
            <button
              type="button"
              disabled
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold opacity-60 cursor-wait"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Publishing...
            </button>
          ) : publishEntry?.status === 'unknown' ? null : (
            <button
              type="button"
              disabled={!canApproveOrPublish || !calendarPostId || !publishText}
              data-testid="workbench-publish-btn"
              onClick={handleClickPublishNow}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-45"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
            >
              <Send className="w-3.5 h-3.5" />
              Publish now
            </button>
          )}
        </div>
      </div>

      {publishEntry?.status === 'unknown' && onConfirmUnknownPublish && calendarPostId && (
        <div
          className="rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
          style={{
            borderColor: 'var(--studio-warn-border)',
            backgroundColor: 'var(--studio-warn-bg)',
            color: 'var(--studio-warn-ink)',
          }}
        >
          <span>{unknownConfirmationMessage(platform)}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isPublishing}
              onClick={() => void onConfirmUnknownPublish(calendarPostId, platform, true, publishVisuals)}
              className="px-3 py-1.5 rounded-lg text-[11px] font-semibold border"
              style={{
                borderColor: 'var(--studio-ok-border)',
                backgroundColor: 'var(--studio-ok-bg)',
                color: 'var(--studio-ok-ink)',
              }}
            >
              It is live
            </button>
            <button
              type="button"
              disabled={isPublishing || !canApproveOrPublish}
              onClick={() => void onConfirmUnknownPublish(calendarPostId, platform, false, publishVisuals)}
              className="px-3 py-1.5 rounded-lg text-[11px] font-semibold border disabled:opacity-45"
              style={{
                borderColor: 'var(--studio-border-strong)',
                backgroundColor: 'var(--studio-surface)',
                color: 'var(--studio-ink)',
              }}
            >
              It is not live, try again
            </button>
          </div>
        </div>
      )}

      {pendingFutureConfirm && (
        <div
          className="rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
          style={{
            borderColor: 'var(--studio-warn-border)',
            backgroundColor: 'var(--studio-warn-bg)',
            color: 'var(--studio-warn-ink)',
          }}
        >
          <span>
            This is planned for {formatPostDateShort(postDate)}. Publish to {platformLabel} now?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isPublishing || !canApproveOrPublish}
              onClick={() => {
                setPendingFutureConfirm(false)
                void triggerPublishNow()
              }}
              className="px-3 py-1.5 rounded-lg text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
            >
              Publish now
            </button>
            <button
              type="button"
              onClick={() => setPendingFutureConfirm(false)}
              className="px-3 py-1.5 rounded-lg text-[11px] font-medium border"
              style={{
                borderColor: 'var(--studio-border-strong)',
                backgroundColor: 'var(--studio-surface)',
                color: 'var(--studio-ink)',
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {publishNotice && !(publishEntry?.status === 'unknown' && publishNotice.tone === 'warn') && (
        <div
          className="rounded-2xl border p-4 flex items-center justify-between gap-2 text-xs"
          style={
            publishNotice.tone === 'published'
              ? {
                  borderColor: 'var(--studio-ok-border)',
                  backgroundColor: 'var(--studio-ok-bg)',
                  color: 'var(--studio-ok-ink)',
                }
              : publishNotice.tone === 'failed'
                ? {
                    borderColor: 'var(--studio-err-border)',
                    backgroundColor: 'var(--studio-err-bg)',
                    color: 'var(--studio-err-ink)',
                  }
                : {
                    borderColor: 'var(--studio-warn-border)',
                    backgroundColor: 'var(--studio-warn-bg)',
                    color: 'var(--studio-warn-ink)',
                  }
          }
        >
          <span>{publishNotice.message}</span>
          {onDismissPublishNotice && (
            <button type="button" onClick={onDismissPublishNotice} className="underline text-[11px]">
              Dismiss
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-red-500/40 bg-red-500/10 text-red-400 p-4 flex items-center gap-2.5 text-xs font-medium">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Two-Column Creative Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Visual Studio */}
        <div
          className="lg:col-span-5 rounded-3xl border p-5 space-y-4 lg:sticky lg:top-6"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold">Visual Studio</span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-emerald-500/40 text-emerald-500 text-[11px] font-mono">
              <CheckCircle2 className="w-3 h-3" />
              {visualKit?.logoName ? `Logo Auto-Applied (${visualKit.logoName})` : 'Brand Kit Inherited'}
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
                <div className="text-xl font-semibold leading-snug">{hook || task.title}</div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                  {visualDirective || str(p.usageStory) || 'Pick a crisp Editorial Card layout below and click Generate Visual to render instantly.'}
                </p>
              </div>
              <div
                className="pt-3 border-t text-[11px] flex justify-between font-mono"
                style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
              >
                <span>{str(p.pillar)}</span>
                <span>{visualKit?.logoName || 'Logo Slot'}</span>
              </div>
            </div>
          )}

          {/* Programmatic Editorial Engine + Photorealistic AI Selector */}
          <div className="grid grid-cols-2 gap-2">
            <select
              value={visualEngine}
              onChange={(e) => setVisualEngine(e.target.value as typeof visualEngine)}
              className="rounded-xl border px-2.5 py-2 text-[11px] focus:outline-none"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            >
              <option value="editorial_proof">Editorial Proof Card (Crisp Text)</option>
              <option value="comparison_split">Comparison Split Card</option>
              <option value="carousel_cover">Carousel Cover Slide</option>
              <option value="metric_receipt">Monospace Receipt Card</option>
              <option value="ai_photo">Photorealistic AI Scene (Ref Lock)</option>
            </select>
            <select
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value as VisualAspect)}
              className="rounded-xl border px-2.5 py-2 text-[11px] focus:outline-none"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            >
              <option value="4:5">4:5 Portrait</option>
              <option value="1:1">1:1 Square</option>
              <option value="16:9">16:9 Landscape</option>
              <option value="9:16">9:16 Story / Reel</option>
            </select>
          </div>

          <label
            className="flex items-center justify-between gap-2 rounded-xl border border-dashed px-3 py-2 cursor-pointer text-[11px]"
            style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
          >
            <span className="inline-flex items-center gap-1.5 truncate" style={{ color: 'var(--studio-ink-muted)' }}>
              <UploadCloud className="w-3.5 h-3.5 shrink-0" />
              {optionalRefName ? `Override Ref: ${optionalRefName}` : 'Optional: Add reference image just for this post'}
            </span>
            <span className="underline shrink-0">Optional</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => setOptionalRefName(e.target.files?.[0]?.name || null)}
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="workbench-draft-btn"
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
              onClick={handleRenderVisual}
              disabled={busy}
              className="inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-semibold disabled:opacity-50"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
            >
              {busy && busyLabel === 'visual' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5" />}
              {busy && busyLabel === 'visual' ? 'Rendering...' : latestImg ? 'Re-Render Visual' : 'Generate Visual'}
            </button>
          </div>
        </div>

        {/* Right: Strategic Execution Brief + Verified Brain Proof + Full Post Cards + Drop Comment */}
        <div className="lg:col-span-7 space-y-4">
          {(str(p.psychTrigger) || str(p.usageStory)) && (
            <div
              className="rounded-2xl border p-4 space-y-1.5 text-xs"
              style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold uppercase tracking-wider text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                  Strategic Brief &amp; Execution Plan
                </span>
                {str(p.bucketName) && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full border" style={{ borderColor: 'var(--studio-border-strong)' }}>
                    Bucket: {str(p.bucketName)}
                  </span>
                )}
              </div>
              {str(p.psychTrigger) && (
                <p className="leading-relaxed">
                  <strong>Target Trigger:</strong> {str(p.psychTrigger)}
                </p>
              )}
              {str(p.usageStory) && (
                <p className="leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                  <strong>Execution Plan:</strong> {str(p.usageStory)}
                </p>
              )}
            </div>
          )}

          {/* Deterministically Verified Brand Brain Proof Pills */}
          {verifiedProofPills.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {verifiedProofPills.map((pill) => (
                <span
                  key={pill.ruleId}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-mono border-emerald-500/40 text-emerald-500"
                >
                  <ShieldCheck className="w-3 h-3" /> {pill.label}
                </span>
              ))}
            </div>
          )}

          {/* An older report must not sit next to text it did not check */}
          {task.qcReport && (!calendarPost || verifStatus === 'passed' || verifStatus === 'blocked') && (
            <div
              className="rounded-2xl border p-4 space-y-2 text-xs"
              style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 font-medium">
                  <ShieldCheck className={`w-4 h-4 ${task.qcReport.passed ? 'text-emerald-500' : 'text-amber-500'}`} />
                  {task.qcReport.summary}
                </span>
                <button
                  type="button"
                  onClick={() => setQcOpen((v) => !v)}
                  className="underline text-[11px]"
                  style={{ color: 'var(--studio-ink-muted)' }}
                >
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

          {[
            { key: 'hook', label: calendarPost ? 'Headline On Image' : 'Opening Hook', value: hook, rows: 2 },
            {
              key: 'caption',
              label: calendarPost ? 'Caption (Exactly What Gets Published)' : 'Full Caption / Body Copy',
              value: caption,
              rows: 7,
            },
            ...(calendarPost ? [] : [{ key: 'hashtags', label: 'Hashtags', value: hashtags, rows: 2 }]),
            { key: 'visualDirective', label: 'Art Direction Brief', value: visualDirective, rows: 3 },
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
                        onClick={() => void copyAll()}
                        className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg border"
                        style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
                      >
                        {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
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
                        className="px-3.5 py-1.5 rounded-lg text-xs font-semibold"
                        style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                      >
                        Save Edit
                      </button>
                    </div>
                  </div>
                ) : (
                  <p
                    className="text-sm leading-relaxed whitespace-pre-wrap"
                    style={{ color: sec.value ? 'var(--studio-ink)' : 'var(--studio-ink-muted)' }}
                  >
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
                    onProposedInsight={onProposedInsight}
                    onClose={() => setAiEditingField(null)}
                  />
                )}
              </div>
            )
          })}

          {/* Drop Comment Routing Panel: Minor -> Specialist Team / Major -> BLANC */}
          <div
            className="rounded-2xl border p-5 space-y-4"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
          >
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                Drop Comment On This Post
              </div>
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--studio-ink-muted)' }}>
                Minor tweaks route to Copywriter / Art Director. Major pivots escalate straight to the BLANC Agent.
              </p>
            </div>

            <form onSubmit={submitComment} className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCommentSeverity('minor')}
                  className="py-1.5 px-3 rounded-xl border text-xs font-semibold"
                  style={
                    commentSeverity === 'minor'
                      ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)', borderColor: 'var(--studio-accent)' }
                      : { borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }
                  }
                >
                  Minor (Route To Specialist Team)
                </button>
                <button
                  type="button"
                  onClick={() => setCommentSeverity('major')}
                  className="py-1.5 px-3 rounded-xl border text-xs font-semibold"
                  style={
                    commentSeverity === 'major'
                      ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)', borderColor: 'var(--studio-accent)' }
                      : { borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }
                  }
                >
                  Major (Escalate To BLANC)
                </button>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder={
                    commentSeverity === 'minor'
                      ? 'e.g. Tighten opening line and keep slide 1 under 9 words...'
                      : 'e.g. Pivot this angle to enterprise security proof instead of consumer speed...'
                  }
                  className="flex-1 rounded-xl border px-3 py-2 text-xs focus:outline-none"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                />
                <button
                  type="submit"
                  disabled={!commentText.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-40"
                  style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                >
                  <Send className="w-3.5 h-3.5" /> Drop
                </button>
              </div>
            </form>

            {comments.length > 0 && (
              <div className="space-y-2 pt-2 border-t" style={{ borderColor: 'var(--studio-border)' }}>
                {comments.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-xl border p-3 text-xs space-y-1"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className="uppercase font-semibold">
                        {c.severity === 'major' ? 'MAJOR -> BLANC' : 'MINOR -> TEAM'}
                      </span>
                      <span style={{ color: 'var(--studio-ink-muted)' }}>Routed to {c.routedTo}</span>
                    </div>
                    <p className="leading-relaxed">{c.text}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
