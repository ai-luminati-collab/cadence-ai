'use client'

import { purposes, postsForReview } from '@/lib/brand-chat/post-purpose'
import Image from 'next/image'
import { useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  Calendar,
  Check,
  Edit3,
  Flag,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react'
import type { MonthScreenProps, PostStatus, ReviewFlagItem } from './types'
import s from './screens.module.css'

function statusLabel(status: PostStatus): string {
  switch (status) {
    case 'preparing': return 'Preparing'
    case 'needs_review': return 'Ready to approve'
    case 'held': return 'Held'
    case 'scheduled': return 'Approved & scheduled'
    case 'ready_to_share': return 'Ready to share'
    case 'sent_confirmed': return 'Sent'
    case 'sent_manual': return 'Shared'
    case 'failed': return 'Needs attention'
    case 'shelved': return 'Shelved'
  }
}

function flagLabelTone(type: ReviewFlagItem['type']): string {
  switch (type) {
    case 'face': return 'Face / consent'
    case 'new_product': return 'New product'
    case 'price': return 'Price'
    case 'claim': return 'Claim'
  }
}

export default function MonthScreen({
  brand,
  live = false,
  monthLabel,
  planSummary,
  posts: initialPosts,
  heldPosts: initialHeld,
  batchApproval,
  rethink,
  nextMonth,
  ideas: initialIdeas,
  onApproveBatch,
  onUndoApproveBatch,
  onResolveFlag,
  onOpenPost,
  onRethinkSubmit,
  onRethinkDecision,
  onIdeaAction,
  onOpenNextMonth,
  onAskAbout,
}: MonthScreenProps) {
  const [purpose, choosePurpose] = useState('')
  const { visible, ready } = postsForReview(initialPosts, purpose)
  const readyCount = live ? ready.length : batchApproval.readyCount
  const [approvedLocally, setBatchApproved] = useState(batchApproval.approved)
  const batchApproved = live ? batchApproval.approved : approvedLocally
  const [approvalPending, setApprovalPending] = useState(false)
  const [approvalError, setApprovalError] = useState('')
  const [flagStatuses, setFlagStatuses] = useState<Record<string, ReviewFlagItem['status']>>({})
  const [fixingFlagId, setFixingFlagId] = useState<string | null>(null)
  const [fixNote, setFixNote] = useState('')
  const [flagReceipt, setFlagReceipt] = useState<string | null>(null)

  const [rethinkOpen, setRethinkOpen] = useState(false)
  const [rethinkReason, setRethinkReason] = useState('')
  const [rethinkStage, setRethinkStage] = useState<'idle' | 'proposal' | 'accepted' | 'kept'>('idle')
  const [remainingRethinks, setRemainingRethinks] = useState(rethink.remainingThisMonth)

  const [ideas, setIdeas] = useState(initialIdeas)
  const [editingIdeaId, setEditingIdeaId] = useState<string | null>(null)
  const [ideaDraft, setIdeaDraft] = useState('')
  const [ideaReceipt, setIdeaReceipt] = useState<string | null>(null)

  const allFlags = [...initialPosts, ...initialHeld].flatMap((p) => p.flags)

  function resolveFlag(flag: ReviewFlagItem, action: 'confirm' | 'fix' | 'leave_held', note?: string) {
    const nextStatus: ReviewFlagItem['status'] =
      action === 'confirm' ? 'confirmed' : action === 'fix' ? 'fixed' : 'left_held'
    setFlagStatuses((prev) => ({ ...prev, [flag.id]: nextStatus }))
    onResolveFlag(flag.id, action, note)
    setFixingFlagId(null)
    setFixNote('')
    setFlagReceipt(
      action === 'confirm'
        ? `Confirmed “${flag.label}” on ${flag.postTitle}.`
        : action === 'fix'
          ? `Sent your fix for “${flag.postTitle}” to Designer. Remaining posts can still be approved now.`
          : `Left “${flag.postTitle}” held individually. Other finished posts stay ready to approve.`,
    )
  }

  function handleRethinkForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const reason = rethinkReason.trim()
    if (!reason) return
    onRethinkSubmit(reason)
    setRethinkStage('proposal')
  }

  function handleIdeaSave(event: FormEvent<HTMLFormElement>, ideaId: string) {
    event.preventDefault()
    if (!ideaDraft.trim()) return
    setIdeas((prev) => prev.map((it) => (it.id === ideaId ? { ...it, note: ideaDraft.trim() } : it)))
    onIdeaAction(ideaId, 'change', ideaDraft.trim())
    setEditingIdeaId(null)
    setIdeaReceipt('Updated brief idea for next month.')
  }

  return (
    <div>
      <div className={s.pageHeader}>
        <div className={s.nameplate}>
          <span className={s.eyebrow}>
            <span className={s.node} data-tone={batchApproved ? 'green' : undefined} aria-hidden="true" />
            Month session · {monthLabel} · {brand.name}
          </span>
          <h1 className={s.h1}>{monthLabel} calendar</h1>
          <p className={s.lead}>
            {initialPosts.length + initialHeld.length} posts · {batchApproval.readyCount} ready for approval · {initialHeld.length} held
          </p>
        </div>
        <button
          type="button"
          className={s.askButton}
          onClick={() => onAskAbout({ section: 'Month', itemId: `month_${monthLabel}`, label: `${monthLabel} plan` })}
        >
          <MessageCircle size={14} aria-hidden="true" /> Ask about this month
        </button>
      </div>

      <div className={s.homeGrid}>
        {/* M01 Month plan: "because X, we're doing Y" */}
        <section className={`${s.section} ${s.span7}`} data-tone="softBlue" aria-labelledby="month-plan-heading">
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} aria-hidden="true" />
              <div>
                <h2 id="month-plan-heading" className={s.h2}>Why this plan</h2>
                <span className={s.meta}>{planSummary.formatMix}</span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Why this plan"
              onClick={() => onAskAbout({ section: 'Month plan', itemId: 'month_plan', label: `${monthLabel} strategy` })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          {planSummary.stageNote && (
            <div className={s.receipt} data-tone="vanilla" role="status" style={{ marginBottom: 12 }}>
              <div className={s.receiptText}>
                <strong>Review note</strong>
                <span>{planSummary.stageNote}</span>
              </div>
            </div>
          )}

          <ul className={s.dividerList}>
            {planSummary.rationales.map((r) => (
              <li key={r.id}>
                <span className={s.badge}>{r.weekTheme}</span>
                <p style={{ margin: '6px 0 3px' }}>
                  <strong>Because</strong> {r.because} — {r.doing}
                </p>
                <span className={s.meta}>Evidence: {r.source}</span>
              </li>
            ))}
          </ul>

          <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
            <strong style={{ fontSize: 13 }}>Key dates baked into {monthLabel}:</strong>
            <p className={s.meta} style={{ margin: '4px 0 0' }}>{planSummary.keyDates.join(' · ')}</p>
          </div>
        </section>

        {/* M04 Single batch approval */}
        <section
          className={`${s.section} ${s.span5}`}
          data-tone={batchApproved ? 'mint' : 'vanilla'}
          aria-labelledby="month-approve-heading"
        >
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} data-tone={batchApproved ? 'green' : 'sun'} aria-hidden="true" />
              <div>
                <h2 id="month-approve-heading" className={s.h2}>Approve this month</h2>
                <span className={s.meta}>
                  {batchApproval.readyCount} ready now
                  {batchApproval.heldCount > 0 ? ` · ${batchApproval.heldCount} held separately` : ''}
                  {batchApproval.redoCount > 0 ? ` · ${batchApproval.redoCount} redo in progress` : ''}
                </span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Approve this month"
              onClick={() => onAskAbout({ section: 'Batch approval', itemId: 'month_approval', label: `${monthLabel} batch` })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          <p style={{ margin: '0 0 8px' }}>{batchApproval.deliverySummary}</p>

          {batchApproval.saveError && (
            <div className={s.receipt} data-tone="alert" role="status" style={{ marginBottom: 10 }}>
              <div className={s.receiptText}>
                <strong>1 post is being redone</strong>
                <span>{batchApproval.saveError}</span>
              </div>
            </div>
          )}

          {batchApproved ? (
            <div className={s.receipt} role="status">
              <div className={s.receiptText}>
                <strong>{initialPosts.length} posts approved for {monthLabel}</strong>
                <span>First up: {batchApproval.firstPostSummary}</span>
              </div>
{!live &&               <button
                type="button"
                className={s.linkBtn}
                onClick={() => {
                  setBatchApproved(false)
                  onUndoApproveBatch()
                }}
              >
                <Undo2 size={14} aria-hidden="true" /> Undo approval
              </button>
}
            </div>
          ) : (
            <div>
              {approvalError && <p role="alert">{approvalError}</p>}
              <p className={s.meta} style={{ marginBottom: 10 }}>
                {live ? (ready.length ? 'First slot · ' + ready[0].dateLabel + ' ' + ready[0].localTime : 'No posts in this view are ready for approval.') : batchApproval.firstPostSummary}
              </p>
              <button
                type="button"
                className={s.primaryBtn}
                disabled={approvalPending || readyCount === 0}
                onClick={async () => {
                  setApprovalPending(true)
                  setApprovalError('')
                  try {
                    await onApproveBatch((live ? ready : initialPosts).map(post => post.id))
                    if (!live) setBatchApproved(true)
                  } catch (issue) {
                    setApprovalError(issue instanceof Error ? issue.message : 'I couldn’t save the approval.')
                  } finally {
                    setApprovalPending(false)
                  }
                }}
              >
                <Check size={16} aria-hidden="true" /> {approvalPending ? 'Saving approval…' : `Approve ${readyCount} ready ${readyCount === 1 ? 'post' : 'posts'}${purpose ? ' · ' + purpose : ''}`}
              </button>
            </div>
          )}

          {/* M07 Rethink trigger */}
          <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div>
                <strong style={{ fontSize: 14 }}>Want a different angle?</strong>
                <div className={s.meta}>{remainingRethinks} rethink left this month</div>
              </div>
              <button
                type="button"
                className={s.secondaryBtn}
                disabled={remainingRethinks === 0 && rethinkStage !== 'proposal'}
                onClick={() => setRethinkOpen((v) => !v)}
              >
                <RefreshCw size={14} aria-hidden="true" /> Rethink this month
              </button>
            </div>
          </div>
        </section>

        {/* M07 Rethink this month drawer/panel */}
        {rethinkOpen && (
          <section className={`${s.section} ${s.span12}`} data-tone="vanilla" aria-labelledby="month-rethink-heading">
            <div className={s.sectionHeader}>
              <div>
                <h2 id="month-rethink-heading" className={s.h2}>Rethink {monthLabel}</h2>
                <span className={s.meta}>
                  Give one line of feedback. Blanc will show 2 sample finished posts before redesigning the rest.
                </span>
              </div>
              <button type="button" className={s.linkBtn} onClick={() => setRethinkOpen(false)}>Close</button>
            </div>

            {rethinkStage === 'idle' && (
              <form className={s.inlineForm} style={{ borderTop: 0, marginTop: 0 }} onSubmit={handleRethinkForm}>
                <div className={s.field}>
                  <label htmlFor="month-rethink-reason">What should feel different this month?</label>
                  <input
                    id="month-rethink-reason"
                    className={s.input}
                    required
                    value={rethinkReason}
                    onChange={(e) => setRethinkReason(e.target.value)}
                    placeholder="e.g. Focus more on gifting boxes and less on studio process"
                  />
                </div>
                <div className={s.actionRow}>
                  <button type="submit" className={s.primaryBtn}>
                    <Sparkles size={15} aria-hidden="true" /> Show proposed direction
                  </button>
                  <button type="button" className={s.secondaryBtn} onClick={() => setRethinkOpen(false)}>
                    Keep current plan
                  </button>
                </div>
              </form>
            )}

            {rethinkStage === 'proposal' && (
              <div>
                <p style={{ margin: '0 0 10px' }}>
                  <strong>Proposed direction:</strong> {rethink.proposedDirection}
                </p>
                <div className={s.connectorGrid}>
                  {rethink.samples.map((sample) => (
                    <article key={sample.id} className={s.productSlot}>
                      <Image src={sample.thumbnail} alt={sample.thumbnailAlt} width={360} height={240} unoptimized />
                      <strong>{sample.title}</strong>
                      <span className={s.meta}>{sample.format}</span>
                      <p style={{ margin: 0, fontSize: 13 }}>{sample.caption}</p>
                    </article>
                  ))}
                </div>
                <div className={s.actionRow}>
                  <button
                    type="button"
                    className={s.primaryBtn}
                    onClick={() => {
                      setRethinkStage('accepted')
                      setRemainingRethinks(0)
                      onRethinkDecision('use_direction')
                    }}
                  >
                    <Check size={15} aria-hidden="true" /> OK, redesign with this direction
                  </button>
                  <button
                    type="button"
                    className={s.secondaryBtn}
                    onClick={() => {
                      setRethinkStage('kept')
                      onRethinkDecision('keep_existing')
                    }}
                  >
                    Keep existing plan
                  </button>
                </div>
              </div>
            )}

            {rethinkStage === 'accepted' && (
              <div className={s.receipt} role="status">
                <div className={s.receiptText}>
                  <strong>Redesign started</strong>
                  <span>Designer is updating the remaining posts in the background, and your feedback was saved as a lesson candidate.</span>
                </div>
              </div>
            )}

            {rethinkStage === 'kept' && (
              <div className={s.receipt} role="status">
                <div className={s.receiptText}>
                  <strong>Kept existing plan</strong>
                  <span>Your finished posts stay ready to approve below.</span>
                </div>
              </div>
            )}
          </section>
        )}

        {/* M03 Review flags (face, new product, price, claim) */}
        <section className={`${s.section} ${s.span12}`} aria-labelledby="month-flags-heading">
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} data-tone="sun" aria-hidden="true" />
              <div>
                <h2 id="month-flags-heading" className={s.h2}>Review flags</h2>
                <span className={s.meta}>
                  Every face, new product, price, or claim is flagged with its proof so nothing slips out unchecked.
                </span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Review flags"
              onClick={() => onAskAbout({ section: 'Review flags', itemId: 'month_flags', label: 'Flagged items in Month' })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          {flagReceipt && (
            <div className={s.receipt} role="status" style={{ marginBottom: 12 }}>
              <div className={s.receiptText}>
                <strong>Flag updated</strong>
                <span>{flagReceipt}</span>
              </div>
              <button type="button" className={s.linkBtn} onClick={() => setFlagReceipt(null)}>Dismiss</button>
            </div>
          )}

          <ul className={s.dividerList}>
            {allFlags.map((flag) => {
              const effectiveStatus = flagStatuses[flag.id] ?? flag.status
              return (
                <li key={flag.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <div>
                      <span className={s.badge} data-status={effectiveStatus === 'confirmed' ? 'ready' : effectiveStatus === 'left_held' ? 'held' : 'needs_review'}>
                        <Flag size={11} aria-hidden="true" /> {flagLabelTone(flag.type)}
                      </span>{' '}
                      <strong>{flag.postTitle}</strong>
                    </div>
                    <span className={s.meta}>
                      {effectiveStatus === 'confirmed'
                        ? 'Confirmed'
                        : effectiveStatus === 'fixed'
                          ? 'Fix requested'
                          : effectiveStatus === 'left_held'
                            ? 'Held individually'
                            : 'Needs check'}
                    </span>
                  </div>
                  <p style={{ margin: '6px 0 2px' }}>{flag.detail}</p>
                  <p className={s.meta}>{flag.proofOrConsent}</p>

                  {fixingFlagId === flag.id ? (
                    <div className={s.actionRow}>
                      <label htmlFor={`flag-fix-${flag.id}`} className={s.visuallyHidden}>Fix note</label>
                      <input
                        id={`flag-fix-${flag.id}`}
                        className={s.input}
                        style={{ maxWidth: 420 }}
                        value={fixNote}
                        onChange={(e) => setFixNote(e.target.value)}
                        placeholder="Tell Designer what to update…"
                      />
                      <button
                        type="button"
                        className={s.primaryBtn}
                        onClick={() => resolveFlag(flag, 'fix', fixNote.trim() || 'Update flagged detail')}
                      >
                        Send fix
                      </button>
                      <button type="button" className={s.secondaryBtn} onClick={() => setFixingFlagId(null)}>Cancel</button>
                    </div>
                  ) : (
                    <div className={s.actionRow}>
                      <button
                        type="button"
                        className={s.primaryBtn}
                        aria-label={`Confirm ${flag.label} on ${flag.postTitle}`}
                        onClick={() => resolveFlag(flag, 'confirm')}
                      >
                        <Check size={14} aria-hidden="true" /> Confirm
                      </button>
                      <button
                        type="button"
                        className={s.secondaryBtn}
                        aria-label={`Fix ${flag.label} on ${flag.postTitle}`}
                        onClick={() => setFixingFlagId(flag.id)}
                      >
                        Fix
                      </button>
                      <button
                        type="button"
                        className={s.secondaryBtn}
                        aria-label={`Leave held: ${flag.postTitle}`}
                        onClick={() => resolveFlag(flag, 'leave_held')}
                      >
                        Leave held
                      </button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>

        {/* M02 Every post as a finished preview */}
        <section className={`${s.section} ${s.span12}`} aria-labelledby="month-previews-heading">
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} aria-hidden="true" />
              <div>
                <h2 id="month-previews-heading" className={s.h2}>Posts by date ({visible.length})</h2>
                {initialPosts.some(post => post.purpose) && <div className={s.actionRow} role="group" aria-label="Filter posts by purpose">
                  {['', ...purposes].map(value => {
                    const count = initialPosts.filter(post => !value || post.purpose === value).length
                    return count > 0 && <button type="button" key={value} aria-pressed={purpose === value}
                      disabled={approvalPending} className={purpose === value ? s.primaryBtn : s.secondaryBtn}
                      onClick={() => choosePurpose(value)}>{value || 'All'} · {count}</button>
                  })}
                </div>}
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Finished post previews"
              onClick={() => onAskAbout({ section: 'Finished previews', itemId: 'month_posts', label: `${monthLabel} posts` })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          <div className={s.monthPostsGrid}>
            {visible.map((post) => {
              const effStatus: PostStatus = batchApproved && post.status === 'needs_review' ? 'scheduled' : post.status
              return (
                <article key={post.id} className={s.productSlot}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <strong style={{ fontSize: 13 }}>{post.dayLabel} {post.dateLabel} · {post.localTime}</strong>
                    <span className={s.badge} data-status={effStatus}>{statusLabel(effStatus)}</span>
                  </div>

                  {/* Finished designed visual preview (real photo + laid-out headline & subline) */}
                  <div className={s.finishedPreview}>
                    {post.thumbnail && <Image src={post.thumbnail} alt={post.thumbnailAlt} width={440} height={330} unoptimized />}
                    {!live && <div className={s.previewOverlay} data-style={post.layoutStyle}>
                      <span className={s.previewHeadline}>{post.headline}</span>
                      <span className={s.previewSubline}>{post.subline}</span>
                    </div>}
                  </div>

                  <div>
                    <strong>{post.title}</strong>
                    <div className={s.meta}>{post.platformLabel} · {post.format}{post.purpose && ' · ' + post.purpose}</div>
                    {post.rationale && <details><summary>Why this post?</summary><p>{post.rationale}</p></details>}
                    <p style={{ margin: '5px 0 0', fontSize: 13, color: 'var(--quiet)' }}>{post.caption}</p>
                  </div>

                  {post.flags.length > 0 && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {post.flags.map((fl) => (
                        <span key={fl.id} className={s.badge} data-status={flagStatuses[fl.id] === 'confirmed' ? 'ready' : 'needs_review'}>
                          {flagLabelTone(fl.type)}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className={s.actionRow}>
                    <button
                      type="button"
                      className={s.secondaryBtn}
                      aria-label={`Inspect finished post: ${post.title}`}
                      onClick={() => onOpenPost(post.id)}
                    >
                      Inspect & edit
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        </section>

        {/* Held posts & redos (separate from ready batch) */}
        <section
          className={`${s.section} ${s.span12}`}
          data-tone={initialHeld.length > 0 ? 'alert' : undefined}
          aria-labelledby="month-held-heading"
        >
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} data-tone={initialHeld.length > 0 ? 'red' : 'green'} aria-hidden="true" />
              <div>
                <h2 id="month-held-heading" className={s.h2}>Held posts ({initialHeld.length})</h2>
                <span className={s.meta}>Held items never block the rest of your month</span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Held posts"
              onClick={() => onAskAbout({ section: 'Held posts', itemId: 'month_held', label: 'Held exceptions' })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          {initialHeld.length === 0 ? (
            <p className={s.meta}>No posts are held right now. Everything ready can be approved together.</p>
          ) : (
            <ul className={s.dividerList}>
              {initialHeld.map((post) => (
                <li key={post.id} className={s.mediaSplit}>
                  {post.thumbnail && <Image src={post.thumbnail} alt={post.thumbnailAlt} width={280} height={210} className={s.mediaThumb} unoptimized />}
                  <div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span className={s.badge} data-status="held">
                        <ShieldAlert size={12} aria-hidden="true" /> {post.status === 'failed' ? 'Failed' : post.isRedo ? 'Designer redoing' : 'Held'}
                      </span>
                      <strong>{post.title}</strong>
                      <span className={s.meta}>{post.dayLabel} {post.dateLabel} · {post.platformLabel}</span>
                    </div>
                    <p style={{ margin: '6px 0 3px' }}>{post.failureReason || post.holdReason}</p>
                    {post.holdDeadline && (
                      <p className={s.meta}>
                        <AlertTriangle size={12} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px' }} />{' '}
                        Cutoff: {post.holdDeadline} · {post.holdFallback}
                      </p>
                    )}
                    <div className={s.actionRow}>
                      <button
                        type="button"
                        className={s.primaryBtn}
                        aria-label={`Resolve held post: ${post.title}`}
                        onClick={() => onOpenPost(post.id)}
                      >
                        Resolve in Post detail
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* M06 Ideas and feedback */}
        <section className={`${s.section} ${s.span7}`} aria-labelledby="month-ideas-heading">
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} aria-hidden="true" />
              <div>
                <h2 id="month-ideas-heading" className={s.h2}>Ideas saved for next month</h2>
                <span className={s.meta}>From your top posts, competitor watch, and chat</span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Ideas saved for next month"
              onClick={() => onAskAbout({ section: 'Brief ideas', itemId: 'month_ideas', label: 'Next month brief inputs' })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          {ideaReceipt && (
            <div className={s.receipt} role="status" style={{ marginBottom: 10 }}>
              <div className={s.receiptText}>
                <strong>Updated</strong>
                <span>{ideaReceipt}</span>
              </div>
              <button type="button" className={s.linkBtn} onClick={() => setIdeaReceipt(null)}>Dismiss</button>
            </div>
          )}

          <ul className={s.dividerList}>
            {ideas.map((idea) => (
              <li key={idea.id}>
                {idea.removed ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span className={s.meta}>Removed “{idea.title}” from {idea.targetMonth}.</span>
                    <button
                      type="button"
                      className={s.linkBtn}
                      onClick={() => {
                        setIdeas((prev) => prev.map((it) => (it.id === idea.id ? { ...it, removed: false } : it)))
                        onIdeaAction(idea.id, 'undo')
                      }}
                    >
                      <Undo2 size={14} aria-hidden="true" /> Undo
                    </button>
                  </div>
                ) : editingIdeaId === idea.id ? (
                  <form className={s.inlineForm} style={{ borderTop: 0, marginTop: 0 }} onSubmit={(e) => handleIdeaSave(e, idea.id)}>
                    <div className={s.field}>
                      <label htmlFor={`idea-edit-${idea.id}`}>Brief note for {idea.targetMonth}</label>
                      <input
                        id={`idea-edit-${idea.id}`}
                        className={s.input}
                        value={ideaDraft}
                        onChange={(e) => setIdeaDraft(e.target.value)}
                      />
                    </div>
                    <div className={s.actionRow}>
                      <button type="submit" className={s.primaryBtn}>Save idea</button>
                      <button type="button" className={s.secondaryBtn} onClick={() => setEditingIdeaId(null)}>Cancel</button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <strong>{idea.title}</strong>
                      <span className={s.badge}>{idea.targetMonth}</span>
                    </div>
                    <p style={{ margin: '4px 0' }}>{idea.note}</p>
                    <span className={s.meta}>{idea.source}</span>
                    <div className={s.actionRow}>
                      <button
                        type="button"
                        className={s.secondaryBtn}
                        style={{ minHeight: 36, padding: '4px 10px', fontSize: 13 }}
                        aria-label={`Change idea: ${idea.title}`}
                        onClick={() => {
                          setEditingIdeaId(idea.id)
                          setIdeaDraft(idea.note)
                        }}
                      >
                        <Edit3 size={13} aria-hidden="true" /> Change
                      </button>
                      <button
                        type="button"
                        className={s.secondaryBtn}
                        style={{ minHeight: 36, padding: '4px 10px', fontSize: 13 }}
                        aria-label={`Remove idea: ${idea.title}`}
                        onClick={() => {
                          setIdeas((prev) => prev.map((it) => (it.id === idea.id ? { ...it, removed: true } : it)))
                          onIdeaAction(idea.id, 'remove')
                        }}
                      >
                        <Trash2 size={13} aria-hidden="true" /> Remove
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>

        {/* M05 Next month's date */}
        <section className={`${s.section} ${s.span5}`} data-tone="mint" aria-labelledby="month-next-heading">
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} data-tone="green" aria-hidden="true" />
              <div>
                <h2 id="month-next-heading" className={s.h2}>Next month · {nextMonth.monthLabel}</h2>
                <span className={s.meta}>Opens {nextMonth.opensOn}</span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Next month"
              onClick={() => onAskAbout({ section: 'Next month', itemId: 'next_month', label: nextMonth.monthLabel })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          <p style={{ margin: '0 0 8px' }}>{nextMonth.prepStep}</p>
          <div style={{ padding: '10px 12px', background: 'var(--white)', borderLeft: '3px solid var(--green)', marginBottom: 10 }}>
            <strong>{nextMonth.unapprovedNotice}</strong>
            {nextMonth.evergreenNote && <p className={s.meta} style={{ margin: '4px 0 0' }}>{nextMonth.evergreenNote}</p>}
          </div>
          <div className={s.actionRow}>
            <button
              type="button"
              className={s.secondaryBtn}
              onClick={onOpenNextMonth}
            >
              <Calendar size={15} aria-hidden="true" /> Preview {nextMonth.monthLabel} timeline
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}
