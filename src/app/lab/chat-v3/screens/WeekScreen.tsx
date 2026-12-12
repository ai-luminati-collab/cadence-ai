'use client'

import Image from 'next/image'
import { useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  Check,
  Clock,
  MessageCircle,
  Share2,
  Target,
  Undo2,
} from 'lucide-react'
import type { PostStatus, WeekScreenProps } from './types'
import s from './screens.module.css'

function statusLabel(status: PostStatus): string {
  switch (status) {
    case 'preparing': return 'Preparing'
    case 'needs_review': return 'Needs review'
    case 'held': return 'Held'
    case 'scheduled': return 'Scheduled'
    case 'ready_to_share': return 'Ready to share'
    case 'sent_confirmed': return 'Sent (confirmed)'
    case 'sent_manual': return 'Shared by you'
    case 'failed': return 'Failed'
    case 'shelved': return 'Shelved'
  }
}

export default function WeekScreen({
  brand,
  weekRange,
  isPaused,
  pausedNotice,
  days,
  weeklyNote,
  decision,
  editLessons: initialLessons,
  resultsAndTargets,
  onOpenPost,
  onMovePost,
  onSharePost,
  onMarkNoteRead,
  onDecisionAction,
  onApplyLessonsBatch,
  onSkipLessonsBatch,
  onUndoLesson,
  onReviseGoal,
  onRunTeam,
  onAskAbout,
}: WeekScreenProps) {
  const [noteRead, setNoteRead] = useState(weeklyNote.read)
  const [decisionState, setDecisionState] = useState<{ choice: 'accept' | 'change' | 'skip'; note?: string } | null>(null)
  const [showChangeBox, setShowChangeBox] = useState(false)
  const [changeNote, setChangeNote] = useState('')

  const [lessons, setLessons] = useState(initialLessons)
  const [lessonBatchDone, setLessonBatchDone] = useState<'applied' | 'skipped' | null>(null)

  const [movedSlots, setMovedSlots] = useState<Record<string, string>>({})
  const [sharedIds, setSharedIds] = useState<Record<string, boolean>>({})

  const [editingGoal, setEditingGoal] = useState(false)
  const [goalDraft, setGoalDraft] = useState(resultsAndTargets.goalName)
  const [goalSaved, setGoalSaved] = useState<string | null>(null)

  const pendingLessonIds = lessons.filter((l) => l.status === 'pending').map((l) => l.id)

  function handleDecisionChangeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!decision || !changeNote.trim()) return
    setDecisionState({ choice: 'change', note: changeNote.trim() })
    setShowChangeBox(false)
    onDecisionAction(decision.id, 'change', changeNote.trim())
  }

  function handleGoalSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = goalDraft.trim()
    if (!next) return
    onReviseGoal(next)
    setGoalSaved(next)
    setEditingGoal(false)
  }

  return (
    <div>
      <div className={s.pageHeader}>
        {onRunTeam && <button type="button" className={s.secondaryBtn} onClick={onRunTeam}>Run the team now</button>}
        <div className={s.nameplate}>
          <span className={s.eyebrow}>
            <span className={s.node} data-tone={isPaused ? 'sun' : undefined} aria-hidden="true" />
            Week · {weekRange}
          </span>
          <h1 className={s.h1}>This week for {brand.name}</h1>
          <p className={s.lead}>
            Seven days of posts, your one-minute weekly note, and at most one decision—with a clear deadline and safe default.
          </p>
        </div>
        <button
          type="button"
          className={s.askButton}
          onClick={() => onAskAbout({ section: 'Week', itemId: `week_${weekRange}`, label: `Week of ${weekRange}` })}
        >
          <MessageCircle size={14} aria-hidden="true" /> Ask about this week
        </button>
      </div>

      {isPaused && pausedNotice && (
        <div className={s.receipt} data-tone="vanilla" role="status" style={{ marginBottom: 16 }}>
          <div className={s.receiptText}>
            <strong>Delivery is paused</strong>
            <span>{pausedNotice}</span>
          </div>
        </div>
      )}

      <div className={s.homeGrid}>
        {/* W01 Seven days */}
        <section className={`${s.section} ${s.span12}`} aria-labelledby="week-seven-days">
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} aria-hidden="true" />
              <div>
                <h2 id="week-seven-days" className={s.h2}>Seven days of posts</h2>
                <span className={s.meta}>{weekRange} · Local times in {brand.location}</span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Seven days of posts"
              onClick={() => onAskAbout({ section: 'Seven days', itemId: 'week_days', label: weekRange })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          <div className={s.weekStrip}>
            {days.map((post) => {
              const effectiveStatus: PostStatus = sharedIds[post.id] ? 'sent_manual' : post.status
              const movedTo = movedSlots[post.id]
              return (
                <article
                  key={post.id}
                  className={s.daySlot}
                  data-active={effectiveStatus === 'scheduled' || effectiveStatus === 'ready_to_share'}
                  data-status={effectiveStatus}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                    <strong style={{ fontSize: 13 }}>{post.dayLabel} {post.dateLabel}</strong>
                    <span className={s.meta}>{movedTo ? 'Moved' : post.localTime}</span>
                  </div>
                  <div className={s.thumbWrap}>
                    <Image src={post.thumbnail} alt={post.thumbnailAlt} width={220} height={165} unoptimized />
                  </div>
                  <span className={s.badge} data-status={effectiveStatus}>{statusLabel(effectiveStatus)}</span>
                  <button type="button" className={s.slotTitleBtn} onClick={() => onOpenPost(post.id)}>
                    {post.title}
                  </button>
                  <span className={s.meta}>{post.platformLabel} · {post.format}</span>
                  {movedTo && <span className={s.meta} role="status">Moved to {movedTo}</span>}
                  {post.holdReason && (
                    <span className={s.meta} style={{ color: '#7c4d00', fontWeight: 600 }}>
                      {post.holdReason}
                    </span>
                  )}
                  {post.failureReason && (
                    <span className={s.meta} style={{ color: 'var(--red)', fontWeight: 600 }}>
                      {post.failureReason}
                    </span>
                  )}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                    <button
                      type="button"
                      className={s.linkBtn}
                      aria-label={`Inspect ${post.title}`}
                      onClick={() => onOpenPost(post.id)}
                    >
                      {effectiveStatus === 'held' || effectiveStatus === 'failed' ? 'Resolve' : 'Inspect'}
                    </button>
                    {effectiveStatus === 'ready_to_share' && (
                      <button
                        type="button"
                        className={s.linkBtn}
                        aria-label={`Share ${post.title}`}
                        onClick={() => {
                          setSharedIds((prev) => ({ ...prev, [post.id]: true }))
                          onSharePost(post.id)
                        }}
                      >
                        <Share2 size={13} aria-hidden="true" /> Share
                      </button>
                    )}
                    {post.canMove && post.nextAvailableSlot && !movedTo && !isPaused && (
                      <button
                        type="button"
                        className={s.linkBtn}
                        aria-label={`Move ${post.title}`}
                        onClick={() => {
                          setMovedSlots((prev) => ({ ...prev, [post.id]: post.nextAvailableSlot! }))
                          onMovePost(post.id, post.nextAvailableSlot!)
                        }}
                      >
                        Move
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        </section>

        {/* W02 Weekly note */}
        <section
          className={`${s.section} ${s.span7}`}
          data-tone={weeklyNote.isQuiet ? 'mint' : 'softBlue'}
          aria-labelledby="week-note-heading"
        >
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} data-tone={weeklyNote.isQuiet ? 'green' : undefined} aria-hidden="true" />
              <div>
                <h2 id="week-note-heading" className={s.h2}>Weekly note</h2>
                <span className={s.meta}>
                  {weeklyNote.dateLabel} · Prepared by {weeklyNote.credits.join(', ')}
                </span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Weekly note"
              onClick={() => onAskAbout({ section: 'Weekly note', itemId: weeklyNote.id, label: weeklyNote.headline })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          <h3 className={s.h3} style={{ fontSize: 20, marginBottom: 6 }}>{weeklyNote.headline}</h3>
          <p style={{ margin: '0 0 12px' }}>{weeklyNote.summary}</p>

          {weeklyNote.delayedInputsNote && (
            <div className={s.receipt} data-tone="vanilla" role="status" style={{ marginBottom: 12 }}>
              <div className={s.receiptText}>
                <strong>Delayed source</strong>
                <span>{weeklyNote.delayedInputsNote}</span>
              </div>
            </div>
          )}

          <ul className={s.dividerList}>
            {weeklyNote.evidencePoints.map((pt) => (
              <li key={pt.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <strong>{pt.label}</strong>
                  <div className={s.meta}>{pt.source}</div>
                </div>
                <strong style={{ color: 'var(--blue)' }}>{pt.value}</strong>
              </li>
            ))}
          </ul>

          <div className={s.actionRow} style={{ marginTop: 14, justifyContent: 'space-between' }}>
            <span className={s.meta}>{weeklyNote.nextCheckLabel}</span>
            {noteRead ? (
              <span className={s.badge} data-status="ready" role="status">
                <Check size={13} aria-hidden="true" /> Read recorded
              </span>
            ) : (
              <button
                type="button"
                className={s.secondaryBtn}
                onClick={() => {
                  setNoteRead(true)
                  onMarkNoteRead(weeklyNote.id)
                }}
              >
                <Check size={15} aria-hidden="true" /> Mark weekly note read
              </button>
            )}
          </div>
        </section>

        {/* W03 Weekly decision (at most one) */}
        <section
          className={`${s.section} ${s.span5}`}
          data-tone={decision ? 'vanilla' : 'mint'}
          aria-labelledby="week-decision-heading"
        >
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} data-tone={decision ? 'sun' : 'green'} aria-hidden="true" />
              <div>
                <h2 id="week-decision-heading" className={s.h2}>This week’s decision</h2>
                <span className={s.meta}>At most one decision · safe default if you’re busy</span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: This week’s decision"
              onClick={() => onAskAbout({ section: 'Weekly decision', itemId: decision?.id ?? 'none', label: decision?.question ?? 'Quiet week' })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          {!decision ? (
            <div className={s.receipt} role="status">
              <div className={s.receiptText}>
                <strong>No decision needed this week</strong>
                <span>Your approved plan stays exactly as scheduled.</span>
              </div>
            </div>
          ) : (
            <div>
              <h3 className={s.h3}>{decision.question}</h3>
              <p style={{ margin: '8px 0 4px' }}>
                <strong>Blanc’s recommendation:</strong> {decision.proposedAnswer}
              </p>
              <p className={s.meta} style={{ margin: '4px 0 8px' }}>{decision.reason}</p>

              <div style={{ padding: '10px 12px', background: 'var(--white)', borderLeft: '3px solid var(--sun)', marginBottom: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13 }}>
                  <Clock size={14} aria-hidden="true" /> Deadline: {decision.deadline}
                </div>
                <p className={s.meta} style={{ margin: '4px 0 0' }}>
                  <strong>Default if you don’t reply:</strong> {decision.safeDefault}
                </p>
              </div>

              {decisionState ? (
                <div className={s.receipt} role="status">
                  <div className={s.receiptText}>
                    <strong>
                      {decisionState.choice === 'accept'
                        ? 'Accepted recommendation'
                        : decisionState.choice === 'change'
                          ? 'Saved your change'
                          : 'Skipped — keeping safe default'}
                    </strong>
                    <span>
                      {decisionState.note ?? (decisionState.choice === 'accept'
                        ? 'Applied once to this week’s schedule.'
                        : decision.safeDefault)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={s.linkBtn}
                    onClick={() => {
                      setDecisionState(null)
                      onDecisionAction(decision.id, 'skip', 'undone')
                    }}
                  >
                    <Undo2 size={14} aria-hidden="true" /> Undo
                  </button>
                </div>
              ) : (
                <>
                  <div className={s.actionRow}>
                    <button
                      type="button"
                      className={s.primaryBtn}
                      onClick={() => {
                        setDecisionState({ choice: 'accept' })
                        onDecisionAction(decision.id, 'accept')
                      }}
                    >
                      <Check size={15} aria-hidden="true" /> Accept
                    </button>
                    <button
                      type="button"
                      className={s.secondaryBtn}
                      onClick={() => setShowChangeBox((v) => !v)}
                    >
                      Change
                    </button>
                    <button
                      type="button"
                      className={s.secondaryBtn}
                      onClick={() => {
                        setDecisionState({ choice: 'skip' })
                        onDecisionAction(decision.id, 'skip')
                      }}
                    >
                      Skip
                    </button>
                  </div>

                  {showChangeBox && (
                    <form className={s.inlineForm} onSubmit={handleDecisionChangeSubmit}>
                      <div className={s.field}>
                        <label htmlFor="week-decision-change">Tell Blanc what to do instead</label>
                        <input
                          id="week-decision-change"
                          className={s.input}
                          required
                          value={changeNote}
                          onChange={(e) => setChangeNote(e.target.value)}
                          placeholder="e.g. Move it to Saturday morning instead"
                        />
                      </div>
                      <div className={s.actionRow}>
                        <button type="submit" className={s.primaryBtn}>Save change</button>
                        <button type="button" className={s.secondaryBtn} onClick={() => setShowChangeBox(false)}>Cancel</button>
                      </div>
                    </form>
                  )}
                </>
              )}
            </div>
          )}
        </section>

        {/* W04 Edit lessons */}
        <section className={`${s.section} ${s.span7}`} aria-labelledby="week-lessons-heading">
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} aria-hidden="true" />
              <div>
                <h2 id="week-lessons-heading" className={s.h2}>Lessons from your edits</h2>
                <span className={s.meta}>Before and after from real edits · applied rules appear in Brand Kit</span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Lessons from your edits"
              onClick={() => onAskAbout({ section: 'Edit lessons', itemId: 'week_lessons', label: 'Proposed Brand Kit rules' })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          {lessons.length === 0 ? (
            <p className={s.meta}>
              No new edit lessons this week. Whenever you change wording on a post, Blanc groups clear patterns here so you can approve them in one tap.
            </p>
          ) : (
            <>
              <ul className={s.dividerList}>
                {lessons.map((lesson) => (
                  <li key={lesson.id}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                      <strong>{lesson.postTitle}</strong>
                      <span className={s.badge} data-status={lesson.status === 'applied' ? 'active' : lesson.status === 'skipped' ? 'shelved' : 'needs_review'}>
                        {lesson.status === 'applied' ? 'Applied to Brand Kit' : lesson.status === 'skipped' ? 'Skipped' : lesson.status === 'undone' ? 'Undone' : 'Proposed rule'}
                      </span>
                    </div>
                    <div className={s.beforeAfter}>
                      <div>
                        <strong className={s.meta}>Before</strong>
                        <p style={{ margin: '4px 0 0', fontSize: 13 }}>{lesson.before}</p>
                      </div>
                      <div>
                        <strong style={{ color: 'var(--blue)' }}>Your edit</strong>
                        <p style={{ margin: '4px 0 0', fontSize: 13 }}>{lesson.after}</p>
                      </div>
                    </div>
                    <p style={{ margin: '8px 0 2px' }}>
                      <strong>Proposed rule:</strong> {lesson.proposedRule}
                    </p>
                    <p className={s.meta}>{lesson.reason} · Edited {lesson.editedAt}</p>
                    {lesson.status === 'applied' && (
                      <div className={s.actionRow}>
                        <button
                          type="button"
                          className={s.linkBtn}
                          onClick={() => {
                            setLessons((prev) => prev.map((l) => (l.id === lesson.id ? { ...l, status: 'undone' } : l)))
                            onUndoLesson(lesson.id)
                          }}
                        >
                          <Undo2 size={14} aria-hidden="true" /> Undo this rule
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>

              {lessonBatchDone ? (
                <div className={s.receipt} role="status">
                  <div className={s.receiptText}>
                    <strong>{lessonBatchDone === 'applied' ? 'Rules added to Brand Kit' : 'Batch skipped'}</strong>
                    <span>
                      {lessonBatchDone === 'applied'
                        ? 'Writer will follow these rules for upcoming posts. Each rule stays reversible.'
                        : 'Your post edits stay saved, and no permanent Brand Kit rule was added.'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={s.linkBtn}
                    onClick={() => {
                      setLessons(initialLessons)
                      setLessonBatchDone(null)
                      onUndoLesson('batch')
                    }}
                  >
                    <Undo2 size={14} aria-hidden="true" /> Undo
                  </button>
                </div>
              ) : (
                pendingLessonIds.length > 0 && (
                  <div className={s.actionRow}>
                    <button
                      type="button"
                      className={s.primaryBtn}
                      onClick={() => {
                        setLessons((prev) => prev.map((l) => ({ ...l, status: 'applied' })))
                        setLessonBatchDone('applied')
                        onApplyLessonsBatch(pendingLessonIds)
                      }}
                    >
                      <Check size={15} aria-hidden="true" /> Apply all {pendingLessonIds.length} lessons to Brand Kit
                    </button>
                    <button
                      type="button"
                      className={s.secondaryBtn}
                      onClick={() => {
                        setLessons((prev) => prev.map((l) => ({ ...l, status: 'skipped' })))
                        setLessonBatchDone('skipped')
                        onSkipLessonsBatch(pendingLessonIds)
                      }}
                    >
                      Skip batch
                    </button>
                  </div>
                )
              )}
            </>
          )}
        </section>

        {/* W05 Results and targets */}
        <section className={`${s.section} ${s.span5}`} aria-labelledby="week-results-heading">
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} data-tone="green" aria-hidden="true" />
              <div>
                <h2 id="week-results-heading" className={s.h2}>Results & targets</h2>
                <span className={s.meta}>{resultsAndTargets.comparisonPeriod}</span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Results and targets"
              onClick={() => onAskAbout({ section: 'Results & targets', itemId: 'week_goal', label: resultsAndTargets.goalName })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
            <Target size={16} aria-hidden="true" style={{ color: 'var(--blue)' }} />
            <strong>{goalSaved ?? resultsAndTargets.goalName}</strong>
          </div>
          <p className={s.meta}>
            Watching: <strong>{resultsAndTargets.signalLabel}</strong>
            {resultsAndTargets.isProxy && ' (interest signal)'}
          </p>
          {resultsAndTargets.proxyNote && (
            <p className={s.meta} style={{ marginTop: 4 }}>{resultsAndTargets.proxyNote}</p>
          )}

          <ul className={s.dividerList} style={{ marginTop: 12 }}>
            <li style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span className={s.meta}>Starting baseline</span>
              <strong>{resultsAndTargets.startingValue}</strong>
            </li>
            <li style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span className={s.meta}>Current</span>
              <strong style={{ color: 'var(--blue)' }}>{resultsAndTargets.currentValue}</strong>
            </li>
            <li style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span className={s.meta}>30-day target</span>
              <strong>{resultsAndTargets.targetValue}</strong>
            </li>
          </ul>

          {resultsAndTargets.pendingReason && (
            <p className={s.meta} style={{ marginTop: 8 }}>
              <AlertTriangle size={13} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px' }} />{' '}
              {resultsAndTargets.pendingReason}
            </p>
          )}

          <p style={{ margin: '10px 0 4px', fontSize: 14 }}>
            <strong>How this shapes next month:</strong> {resultsAndTargets.impactNote}
          </p>
          <span className={s.meta}>Source: {resultsAndTargets.source}</span>

          {editingGoal ? (
            <form className={s.inlineForm} onSubmit={handleGoalSubmit}>
              <div className={s.field}>
                <label htmlFor="week-revise-goal">Updated goal</label>
                <input
                  id="week-revise-goal"
                  className={s.input}
                  required
                  value={goalDraft}
                  onChange={(e) => setGoalDraft(e.target.value)}
                />
              </div>
              <div className={s.actionRow}>
                <button type="submit" className={s.primaryBtn}>Save goal</button>
                <button type="button" className={s.secondaryBtn} onClick={() => setEditingGoal(false)}>Cancel</button>
              </div>
            </form>
          ) : (
            <div className={s.actionRow}>
              <button type="button" className={s.secondaryBtn} onClick={() => setEditingGoal(true)}>
                Revise goal & signal
              </button>
            </div>
          )}

          {goalSaved && (
            <div className={s.receipt} role="status">
              <div className={s.receiptText}>
                <strong>Goal updated</strong>
                <span>Strategist will plan next month around “{goalSaved}”.</span>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
