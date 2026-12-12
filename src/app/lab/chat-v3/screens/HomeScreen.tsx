'use client'

import Image from 'next/image'
import { useRef, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Check,
  ChevronDown,
  MessageCircle,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Send,
  Share2,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react'
import type { ActionReceipt, AskSubject, ChatTurn, HomeScreenProps, PostStatus } from './types'
import s from './screens.module.css'

function statusLabel(status: PostStatus): string {
  switch (status) {
    case 'preparing':
      return 'Preparing'
    case 'needs_review':
      return 'Needs review'
    case 'held':
      return 'Held'
    case 'scheduled':
      return 'Scheduled'
    case 'ready_to_share':
      return 'Ready to share'
    case 'sent_confirmed':
      return 'Sent (confirmed)'
    case 'sent_manual':
      return 'Shared by you'
    case 'failed':
      return 'Failed'
    case 'shelved':
      return 'Shelved'
  }
}

export default function HomeScreen({
  brand,
  live = false,
  whatsNext,
  schedule,
  last30Days,
  topPost,
  quietestPost,
  tasks,
  connectors,
  competitor,
  teamActivity,
  agents,
  chat,
  pauseState,
  onAskAbout,
  onOpenPost,
  onOpenWeek,
  onOpenConnectors,
  onDoneTask,
  onSkipTask,
  onUndo,
  onMakeMoreLikeThis,
  onAddExperiment,
  onCompetitorAction,
  onConnectorAction,
  onRetryJob,
  onToggleAgent,
  onSendMessage,
  onPause,
  onResume,
  onShareNow,
  onMovePost,
}: HomeScreenProps) {
  // Interactive local states mirroring committed done states + Undo
  const [whatsNextDone, setWhatsNextDone] = useState<string | null>(null)
  const [scheduleRetried, setScheduleRetried] = useState(false)
  const [movedPosts, setMovedPosts] = useState<Record<string, string>>({})
  const [sharedPosts, setSharedPosts] = useState<Record<string, boolean>>({})
  const [metricView, setMetricView] = useState(last30Days.activeView)
  const [expandedMetricId, setExpandedMetricId] = useState<string | null>(null)

  const [topIdeaSaved, setTopIdeaSaved] = useState(false)
  const [quietExpSaved, setQuietExpSaved] = useState(false)

  const [taskInputs, setTaskInputs] = useState<Record<string, string>>({})
  const [copiedTask, setCopiedTask] = useState<string>()
  const [resolvedTasks, setResolvedTasks] = useState<Record<string, { action: 'done' | 'skip'; note: string; receiptId: string }>>({})
  const [connectorReceipts, setConnectorReceipts] = useState<Record<string, string>>({})
  const [competitorDecision, setCompetitorDecision] = useState<'make_ours' | 'not_for_us' | null>(null)
  const [retriedJobs, setRetriedJobs] = useState<Record<string, boolean>>({})
  const [agentStates, setAgentStates] = useState<Record<string, boolean>>(
    () => Object.fromEntries(agents.map((a) => [a.id, a.enabled])),
  )
  const [showAgents, setShowAgents] = useState(false)

  const [localPause, setIsPaused] = useState(pauseState.isPaused)
  const isPaused = live ? pauseState.isPaused : localPause
  const [pauseUntilInput, setPauseUntilInput] = useState(pauseState.pausedUntil ?? (live ? '' : '2026-12-22'))
  const [pauseReceipt, setPauseReceipt] = useState<string | null>(null)

  const [chatTurns, setChatTurns] = useState<ChatTurn[]>(chat.turns)
  const [attachedSubject, setAttachedSubject] = useState<AskSubject | null>(null)
  const [chatDraft, setChatDraft] = useState('')
  const [chatError, setChatError] = useState<string | null>(null)
  const [undoneReceipts, setUndoneReceipts] = useState<Record<string, boolean>>({})
  const chatInputRef = useRef<HTMLInputElement>(null)

  function askAboutSection(subject: AskSubject) {
    setAttachedSubject(subject)
    onAskAbout(subject)
    chatInputRef.current?.focus()
  }

  function appendReceiptToChat(receipt: ActionReceipt) {
    setChatTurns((prev) => [
      ...prev,
      {
        id: `turn_${receipt.id}`,
        actor: 'blanc',
        role: 'Strategist',
        body: `${receipt.summary} ${receipt.why}`,
        timestamp: receipt.timestamp,
        receipt,
      },
    ])
  }

  function handleUndoReceipt(receiptId: string, onLocalRevert?: () => void) {
    setUndoneReceipts((prev) => ({ ...prev, [receiptId]: true }))
    onLocalRevert?.()
    onUndo(receiptId)
  }

  function handleTaskAction(taskId: string, action: 'done' | 'skip', answer?: string) {
    const task = tasks.find((t) => t.id === taskId)
    if (!task) return
    if (live) {
      if (action === 'done') onDoneTask(taskId, answer)
      else onSkipTask(taskId)
      return
    }
    const receiptId = `rcpt_${taskId}`
    const note = action === 'done'
      ? `${task.doneLabel}${answer ? ` (“${answer}”)` : ''}. ${task.unlocks}`
      : `Skipped for now. ${task.safeDefault ?? 'We’ll carry on without blocking other posts.'}`
    setResolvedTasks((prev) => ({ ...prev, [taskId]: { action, note, receiptId } }))
    if (action === 'done') onDoneTask(taskId, answer)
    else onSkipTask(taskId)
    appendReceiptToChat({
      id: receiptId,
      summary: action === 'done' ? `Done: ${task.title}.` : `Skipped: ${task.title}.`,
      why: task.unlocks,
      timestamp: 'Just now',
      targetId: task.targetId,
      reversible: true,
    })
  }

  async function sendLiveChat(message: string, subject?: AskSubject) {
    try {
      await onSendMessage(message, subject)
      setChatDraft('')
      setAttachedSubject(null)
      setChatError(null)
    } catch (error) {
      setChatError(error instanceof Error ? error.message : 'Your message is still here. Try sending it again.')
    }
  }

  function handleSendChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = chatDraft.trim()
    if (!trimmed) return
    const subject = attachedSubject ?? undefined
    if (live) { void sendLiveChat(trimmed, subject); return }
    onSendMessage(trimmed, subject)
    if (chat.sendFailed && !chatError) {
      setChatError('Couldn’t reach Blanc just now. Your message is kept below—try sending again.')
      return
    }
    setChatError(null)
    const nowId = `turn_owner_${Date.now()}`
    setChatTurns((prev) => [
      ...prev,
      {
        id: nowId,
        actor: 'owner',
        body: trimmed,
        timestamp: 'Just now',
        subject,
      },
      {
        id: `turn_reply_${Date.now()}`,
        actor: 'blanc',
        role: 'Strategist',
        body: subject
          ? `Got it on ${subject.label}. I’ve logged your note for ${brand.name} and linked it to this item.`
          : `Noted for ${brand.name}. I’ll fold that into your active plan and show you before anything changes.`,
        timestamp: 'Just now',
        subject,
      },
    ])
    setChatDraft('')
    setAttachedSubject(null)
  }

  const visibleTasks = tasks.filter(t => !resolvedTasks[t.id]).slice(0, 3)
  const openPoints = chat.openPoints.filter(point => visibleTasks.some(task => task.id === point.id && task.kind === 'answer'))
  const visibleMetrics = last30Days.metrics.filter((m) => {
    if (metricView === 'All channels') return true
    if (live) return m.label.startsWith(metricView + ' ')
    if (metricView === 'Instagram') return m.label.toLowerCase().includes('instagram') || m.label.toLowerCase().includes('save') || m.label.toLowerCase().includes('click')
    return m.label.toLowerCase().includes('whatsapp') || m.label.toLowerCase().includes('google')
  })

  return (
    <div>
      <div className={s.pageHeader}>
        <div className={s.nameplate}>
          <span className={s.eyebrow}>
            <span className={s.node} data-tone={isPaused ? 'sun' : whatsNext.mode === 'failed' ? 'red' : undefined} aria-hidden="true" />
            {brand.category} · {brand.timeZone.replace('_', ' ')}
          </span>
          <h1 className={s.h1}>Good morning, {brand.name}</h1>
          <p className={s.lead}>
            {isPaused
              ? `Delivery is paused${pauseState.pausedUntil ? ` until ${pauseState.pausedUntil}` : ''}. Nothing goes out until you resume.`
              : visibleTasks.length === 0
                ? live ? 'Nothing urgent is waiting on you.' : 'Everything for this week is lined up. Nothing urgent is waiting on you.'
                : `${visibleTasks.length} quick ${visibleTasks.length === 1 ? 'thing' : 'things'} need your eye—about 2 minutes total.`}
          </p>
        </div>
        <div className={s.actionRow}>
          <button type="button" className={s.secondaryBtn} onClick={onOpenWeek}>
            <Calendar size={16} aria-hidden="true" /> Open full week
          </button>
          <button type="button" className={s.secondaryBtn} onClick={() => onOpenConnectors()}>
            Manage connectors <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className={s.homeGrid}>
        {/* H01 What's next */}
        <section
          className={`${s.section} ${s.span7} ${s.orderPriority1}`}
          data-tone={whatsNext.mode === 'failed' ? 'alert' : whatsNext.mode === 'held' || isPaused ? 'vanilla' : 'softBlue'}
          aria-labelledby="home-whats-next"
        >
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} data-tone={whatsNext.mode === 'failed' ? 'red' : whatsNext.mode === 'held' || isPaused ? 'sun' : undefined} aria-hidden="true" />
              <div>
                <h2 id="home-whats-next" className={s.h2}>What’s next</h2>
                <span className={s.meta}>{whatsNext.dateTime} · {whatsNext.channelLabel}</span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: What’s next"
              onClick={() => askAboutSection({ section: 'What’s next', itemId: whatsNext.postId ?? 'whats_next', label: whatsNext.title })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          <div className={s.mediaSplit}>
            {whatsNext.thumbnail && (
              <Image
                src={whatsNext.thumbnail}
                alt={whatsNext.thumbnailAlt ?? whatsNext.title}
                width={320}
                height={240}
                className={s.mediaThumb}
                unoptimized
              />
            )}
            <div>
              <span className={s.badge} data-status={isPaused ? 'paused' : whatsNext.mode === 'failed' ? 'failed' : whatsNext.mode === 'held' ? 'held' : 'ready_to_share'}>
                {isPaused ? 'Paused' : whatsNext.deliveryModeLabel}
              </span>
              <h3 className={s.h3} style={{ marginTop: 8 }}>{whatsNext.title}</h3>
              <p style={{ margin: '6px 0' }}>{whatsNext.detail}</p>
              {whatsNext.holdOrFailureReason && (
                <p className={s.meta} role="note">
                  <AlertTriangle size={13} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px' }} />{' '}
                  {whatsNext.holdOrFailureReason}
                </p>
              )}

              <div className={s.actionRow}>
                {isPaused ? (
                  <button
                    type="button"
                    className={s.primaryBtn}
                    onClick={() => {
                      setIsPaused(false)
                      setPauseReceipt(pauseState.resumePreview)
                      setWhatsNextDone('Posting resumed. Next eligible post is back in the queue.')
                      onResume()
                    }}
                  >
                    <PlayCircle size={16} aria-hidden="true" /> Resume posting
                  </button>
                ) : whatsNext.mode === 'failed' ? (
                  <>
                    <button
                      type="button"
                      className={s.primaryBtn}
                      onClick={() => {
                        setWhatsNextDone('Opened reconnect flow for Google Business Profile. No duplicate will send.')
                        onConnectorAction('conn_gbp', 'fix')
                      }}
                    >
                      {whatsNext.actionLabel}
                    </button>
                    <button
                      type="button"
                      className={s.secondaryBtn}
                      onClick={() => {
                        if (whatsNext.postId) onShareNow(whatsNext.postId)
                        if (!live) setWhatsNextDone('Marked as shared manually. We’ll check results at the next refresh.')
                      }}
                    >
                      <Share2 size={15} aria-hidden="true" /> {whatsNext.secondaryActionLabel}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className={s.primaryBtn}
                      onClick={() => {
                        if (whatsNext.postId) {
                          if (whatsNext.actionLabel.toLowerCase().includes('share')) {
                            onShareNow(whatsNext.postId)
                            if (!live) {
                              setSharedPosts((p) => ({ ...p, [whatsNext.postId!]: true }))
                              setWhatsNextDone('Marked as shared. BLANC will check engagement on the next daily refresh.')
                            }
                          } else {
                            onOpenPost(whatsNext.postId)
                            setWhatsNextDone(`Opened “${whatsNext.title}” for your review.`)
                          }
                        }
                      }}
                    >
                      {whatsNext.actionLabel}
                    </button>
                    {whatsNext.secondaryActionLabel && whatsNext.postId && (
                      <button
                        type="button"
                        className={s.secondaryBtn}
                        onClick={() => {
                          onOpenPost(whatsNext.postId!)
                          setWhatsNextDone(`Inspecting “${whatsNext.title}”.`)
                        }}
                      >
                        {whatsNext.secondaryActionLabel}
                      </button>
                    )}
                  </>
                )}
              </div>

              {whatsNextDone && (
                <div className={s.receipt} role="status">
                  <div className={s.receiptText}>
                    <strong>Done</strong>
                    <span>{whatsNextDone}</span>
                  </div>
                  <button
                    type="button"
                    className={s.linkBtn}
                    onClick={() => {
                      setWhatsNextDone(null)
                      onUndo('whats_next')
                    }}
                  >
                    <Undo2 size={14} aria-hidden="true" /> Undo
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* H06 Tasks (at most 3) */}
        <section className={`${s.section} ${s.span5} ${s.orderPriority2}`} aria-labelledby="home-tasks">
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} data-tone={visibleTasks.length ? 'sun' : 'green'} aria-hidden="true" />
              <div>
                <h2 id="home-tasks" className={s.h2}>Tasks</h2>
                <span className={s.meta}>At most 3 · each unlocks specific work</span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Tasks"
              onClick={() => askAboutSection({ section: 'Tasks', itemId: 'home_tasks', label: 'Open tasks for this week' })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          {visibleTasks.length === 0 ? (
            <div className={s.receipt} role="status">
              <div className={s.receiptText}>
                <strong>All caught up</strong>
                <span>Nothing is waiting on you right now. Your team will add a task only if a real post or answer needs you.</span>
              </div>
            </div>
          ) : (
            <ul className={s.dividerList}>
              {visibleTasks.map((task) => (
                <li key={task.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                    <strong>{task.title}</strong>
                    <span className={s.meta}>{task.role}</span>
                  </div>
                  <p style={{ margin: '4px 0', fontSize: 14 }}>{task.unlocks}</p>
                  {live && task.copyUrl && <div className={s.actionRow}>
                    <input readOnly value={task.copyUrl} aria-label="Booking link" className={s.input} />
                    <button className={s.secondaryBtn} onClick={() => void navigator.clipboard.writeText(task.copyUrl!).then(() => setCopiedTask(task.id))}>
                      {copiedTask === task.id ? 'Copied' : 'Copy'}
                    </button>
                  </div>}
                  {live && task.kind === 'answer' && <label>Your answer<input id={`answer-${task.id}`} className={s.input} value={taskInputs[task.id] || ''}
                    onChange={event => setTaskInputs(current => ({ ...current, [task.id]: event.target.value }))} /></label>}
                  {task.deadline && (
                    <p className={s.meta}>
                      By {task.deadline}
                      {task.safeDefault ? ` · Otherwise: ${task.safeDefault}` : ''}
                    </p>
                  )}
                  {task.quickAnswers && task.quickAnswers.length > 0 && (
                    <div className={s.actionRow}>
                      {task.quickAnswers.map((ans) => (
                        <button
                          key={ans}
                          type="button"
                          className={s.secondaryBtn}
                          onClick={() => handleTaskAction(task.id, 'done', ans)}
                        >
                          {ans}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className={s.actionRow}>
                    <button
                      type="button"
                      className={s.primaryBtn}
                      aria-label={`Done: ${task.title}`}
                      disabled={live && task.kind === 'answer' && !taskInputs[task.id]?.trim()}
                      onClick={() => handleTaskAction(task.id, 'done', taskInputs[task.id])}
                    >
                      <Check size={15} aria-hidden="true" /> Done
                    </button>
                    {task.canSkip && (
                      <button
                        type="button"
                        className={s.secondaryBtn}
                        aria-label={`Skip: ${task.title}`}
                        onClick={() => handleTaskAction(task.id, 'skip')}
                      >
                        Skip
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {Object.entries(resolvedTasks).length > 0 && (
            <div style={{ marginTop: 10 }}>
              {Object.entries(resolvedTasks).map(([taskId, res]) => (
                <div key={taskId} className={s.receipt} role="status">
                  <div className={s.receiptText}>
                    <strong>{res.action === 'done' ? 'Done' : 'Skipped'}</strong>
                    <span>{res.note}</span>
                  </div>
                  <button
                    type="button"
                    className={s.linkBtn}
                    onClick={() =>
                      handleUndoReceipt(res.receiptId, () => {
                        setResolvedTasks((prev) => {
                          const next = { ...prev }
                          delete next[taskId]
                          return next
                        })
                      })
                    }
                  >
                    <Undo2 size={14} aria-hidden="true" /> Undo
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* H02 This week's schedule */}
        <section className={`${s.section} ${s.span12} ${s.orderPriority3}`} aria-labelledby="home-schedule">
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} aria-hidden="true" />
              <div>
                <h2 id="home-schedule" className={s.h2}>This week’s schedule</h2>
                <span className={s.meta}>{schedule.weekRange} · {schedule.lastChecked}</span>
              </div>
            </div>
            <div className={s.actionRow} style={{ marginTop: 0 }}>
              <button type="button" className={s.linkBtn} onClick={onOpenWeek}>
                Full week view <ArrowRight size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={s.askButton}
                aria-label="Ask about this: This week’s schedule"
                onClick={() => askAboutSection({ section: 'This week’s schedule', itemId: 'home_schedule', label: `Schedule for ${schedule.weekRange}` })}
              >
                <MessageCircle size={14} aria-hidden="true" /> Ask about this
              </button>
            </div>
          </div>

          {schedule.failedToRefresh && !scheduleRetried && (
            <div className={s.receipt} data-tone="alert" role="alert" style={{ marginBottom: 14 }}>
              <div className={s.receiptText}>
                <strong>Schedule refresh paused on Google Business Profile</strong>
                <span>Showing your last confirmed week. Retry once you reconnect, or share Tuesday’s post manually.</span>
              </div>
              <button
                type="button"
                className={s.secondaryBtn}
                onClick={() => {
                  setScheduleRetried(true)
                  onRetryJob('schedule_refresh')
                }}
              >
                <RefreshCw size={14} aria-hidden="true" /> Retry check
              </button>
            </div>
          )}
          {scheduleRetried && (
            <div className={s.receipt} role="status" style={{ marginBottom: 14 }}>
              <div className={s.receiptText}>
                <strong>Recheck queued</strong>
                <span>Schedule refreshed for Instagram and WhatsApp; Google Business Profile waits on reconnect.</span>
              </div>
            </div>
          )}

          <div className={s.weekStrip}>
            {live && !schedule.posts.length && <p>Your next approved posts will appear here.</p>}
            {schedule.posts.map((post) => {
              const movedTo = movedPosts[post.id]
              const effectiveStatus: PostStatus = live ? post.status : sharedPosts[post.id] ? 'sent_manual' : isPaused && post.status !== 'sent_confirmed' ? 'held' : post.status
              return (
                <article
                  key={post.id}
                  className={s.daySlot}
                  data-active={effectiveStatus === 'ready_to_share' || effectiveStatus === 'scheduled'}
                  data-status={effectiveStatus}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                    <strong style={{ fontSize: 13 }}>{post.dayLabel} {post.dateLabel}</strong>
                    <span className={s.meta}>{movedTo ? 'Moved' : post.localTime}</span>
                  </div>
                  <div className={s.thumbWrap}>
                    {post.thumbnail && <Image src={post.thumbnail} alt={post.thumbnailAlt} width={220} height={165} unoptimized />}
                  </div>
                  <span className={s.badge} data-status={effectiveStatus}>{statusLabel(effectiveStatus)}</span>
                  <button
                    type="button"
                    className={s.slotTitleBtn}
                    onClick={() => onOpenPost(post.id)}
                  >
                    {post.title}
                  </button>
                  <span className={s.meta}>{post.platformLabel} · {post.format}</span>
                  {movedTo && <span className={s.meta} role="status">Moved to {movedTo}</span>}
                  {post.holdReason && <span className={s.meta}>{post.holdReason}</span>}
                  {post.failureReason && <span className={s.meta}>{post.failureReason}</span>}

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                    {effectiveStatus === 'ready_to_share' && (
                      <button
                        type="button"
                        className={s.linkBtn}
                        aria-label={`Share now: ${post.title}`}
                        onClick={() => {
                          if (!live) setSharedPosts((prev) => ({ ...prev, [post.id]: true }))
                          onShareNow(post.id)
                        }}
                      >
                        Share now
                      </button>
                    )}
                    {post.canMove && post.nextAvailableSlot && !movedTo && !isPaused && (
                      <button
                        type="button"
                        className={s.linkBtn}
                        aria-label={`Move post: ${post.title}`}
                        onClick={() => {
                          setMovedPosts((prev) => ({ ...prev, [post.id]: post.nextAvailableSlot! }))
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

        {/* H03 The last 30 days */}
        <section className={`${s.section} ${s.span12} ${s.orderPriority6}`} aria-labelledby="home-metrics">
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} data-tone="green" aria-hidden="true" />
              <div>
                <h2 id="home-metrics" className={s.h2}>The last 30 days</h2>
                <span className={s.meta}>{last30Days.periodLabel} · {last30Days.stageNote}</span>
              </div>
            </div>
            <div className={s.actionRow} style={{ marginTop: 0 }}>
              <div role="group" aria-label="Filter metrics by channel" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {last30Days.views.map((view) => (
                  <button
                    key={view}
                    type="button"
                    className={s.secondaryBtn}
                    aria-pressed={metricView === view}
                    style={{ minHeight: 36, padding: '4px 10px', fontSize: 13 }}
                    onClick={() => setMetricView(view)}
                  >
                    {view}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={s.askButton}
                aria-label="Ask about this: The last 30 days"
                onClick={() => askAboutSection({ section: 'The last 30 days', itemId: 'home_metrics', label: last30Days.periodLabel })}
              >
                <MessageCircle size={14} aria-hidden="true" /> Ask about this
              </button>
            </div>
          </div>

          {last30Days.sourceDelayed && last30Days.delayedDetail && (
            <div className={s.receipt} data-tone="vanilla" role="status" style={{ marginBottom: 8 }}>
              <div className={s.receiptText}>
                <strong>One source couldn’t refresh today</strong>
                <span>{last30Days.delayedDetail}</span>
              </div>
              <button
                type="button"
                className={s.secondaryBtn}
                onClick={() => onConnectorAction('conn_gbp', 'fix')}
              >
                Reconnect Google profile
              </button>
            </div>
          )}

          {live && !visibleMetrics.length && <p>I’ll show results here once I can read the account’s numbers.</p>}
          <div className={s.metricsStrip}>
            {(live || visibleMetrics.length ? visibleMetrics : last30Days.metrics).map((metric) => {
              const isOpen = expandedMetricId === metric.id
              return (
                <div key={metric.id} className={s.metricCell}>
                  <span className={s.meta}>{metric.label}</span>
                  <strong className={s.metricValue}>{metric.value}</strong>
                  <span className={s.metricTrend} data-dir={metric.trendDirection}>
                    {metric.trend}
                  </span>
                  <p style={{ margin: '4px 0', fontSize: 14 }}>{metric.meaning}</p>
                  <span className={s.meta}>{metric.source} · {metric.updatedAt}</span>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={s.linkBtn}
                      aria-expanded={isOpen}
                      aria-label={`Source and take for ${metric.label}`}
                      onClick={() => setExpandedMetricId(isOpen ? null : metric.id)}
                    >
                      {isOpen ? 'Hide detail' : 'Source & Blanc’s take'} <ChevronDown size={14} aria-hidden="true" />
                    </button>
                    {metric.connectActionLabel && (
                      <button
                        type="button"
                        className={s.linkBtn}
                        onClick={() => onConnectorAction('conn_gbp', 'fix')}
                      >
                        {metric.connectActionLabel}
                      </button>
                    )}
                  </div>
                  {isOpen && (
                    <div className={s.evidenceBody}>
                      <strong>Period: {metric.period}</strong>
                      <span>{metric.comparison}</span>
                      <span><strong>Blanc’s take:</strong> {metric.blancTake}</span>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </section>

        {/* H04 Top post */}
        <section className={`${s.section} ${s.span6} ${s.orderPriority8}`} data-tone="mint" aria-labelledby="home-top-post">
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} data-tone="green" aria-hidden="true" />
              <div>
                <h2 id="home-top-post" className={s.h2}>Top post</h2>
                <span className={s.meta}>{topPost.platformLabel} · {topPost.publishedAt}</span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Top post"
              onClick={() => askAboutSection({ section: 'Top post', itemId: topPost.postId, label: topPost.title })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          <div className={s.mediaSplit}>
            {topPost.thumbnail && <Image src={topPost.thumbnail} alt={topPost.thumbnailAlt} width={280} height={210} className={s.mediaThumb} unoptimized />}
            <div>
              <h3 className={s.h3}>{topPost.title}</h3>
              <p style={{ margin: '6px 0 4px', fontWeight: 700 }}>
                {topPost.metricValue} <span className={s.meta}>· {topPost.comparisonNote}</span>
              </p>
              {topPost.reason && <p style={{ margin: '4px 0' }}><strong>Likely reason:</strong> {topPost.reason}</p>}
              <span className={s.meta}>{topPost.source}</span>

              {topPost.insufficientData ? (
                <p className={s.meta} style={{ marginTop: 8 }}>
                  Ready to compare: {topPost.whenComparable}
                </p>
              ) : topIdeaSaved ? (
                <div className={s.receipt} role="status">
                  <div className={s.receiptText}>
                    <strong>Added to next month’s brief</strong>
                    <span>Strategist will plan a similar post using this result.</span>
                  </div>
                  <button
                    type="button"
                    className={s.linkBtn}
                    onClick={() => {
                      setTopIdeaSaved(false)
                      onUndo(`top_${topPost.postId}`)
                    }}
                  >
                    <Undo2 size={14} aria-hidden="true" /> Undo
                  </button>
                </div>
              ) : (
                <div className={s.actionRow}>
                  <button
                    type="button"
                    className={s.primaryBtn}
                    onClick={() => {
                      setTopIdeaSaved(true)
                      onMakeMoreLikeThis(topPost.postId)
                    }}
                  >
                    <Sparkles size={15} aria-hidden="true" /> Make more like this
                  </button>
                  <button type="button" className={s.secondaryBtn} onClick={() => onOpenPost(topPost.postId)}>
                    View post
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* H05 Quietest post */}
        <section className={`${s.section} ${s.span6} ${s.orderPriority8}`} data-tone="vanilla" aria-labelledby="home-quietest-post">
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} data-tone="sun" aria-hidden="true" />
              <div>
                <h2 id="home-quietest-post" className={s.h2}>Quietest post</h2>
                <span className={s.meta}>{quietestPost.platformLabel} · {quietestPost.publishedAt}</span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Quietest post"
              onClick={() => askAboutSection({ section: 'Quietest post', itemId: quietestPost.postId, label: quietestPost.title })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          <div className={s.mediaSplit}>
            {quietestPost.thumbnail && <Image src={quietestPost.thumbnail} alt={quietestPost.thumbnailAlt} width={280} height={210} className={s.mediaThumb} unoptimized />}
            <div>
              <h3 className={s.h3}>{quietestPost.title}</h3>
              <p style={{ margin: '6px 0 4px', fontWeight: 700 }}>
                {quietestPost.metricValue} <span className={s.meta}>· {quietestPost.comparisonNote}</span>
              </p>
              {quietestPost.reason && <p style={{ margin: '4px 0' }}><strong>Likely reason:</strong> {quietestPost.reason}</p>}
              <span className={s.meta}>{quietestPost.source}</span>

              {quietestPost.insufficientData ? (
                <p className={s.meta} style={{ marginTop: 8 }}>
                  Ready to compare: {quietestPost.whenComparable}
                </p>
              ) : quietExpSaved ? (
                <div className={s.receipt} role="status">
                  <div className={s.receiptText}>
                    <strong>Experiment saved for next month</strong>
                    <span>We’ll test adding the price and pickup window on this format next month.</span>
                  </div>
                  <button
                    type="button"
                    className={s.linkBtn}
                    onClick={() => {
                      setQuietExpSaved(false)
                      onUndo(`quiet_${quietestPost.postId}`)
                    }}
                  >
                    <Undo2 size={14} aria-hidden="true" /> Undo
                  </button>
                </div>
              ) : (
                <div className={s.actionRow}>
                  <button
                    type="button"
                    className={s.secondaryBtn}
                    onClick={() => {
                      setQuietExpSaved(true)
                      onAddExperiment(quietestPost.postId)
                    }}
                  >
                    Add experiment for next month
                  </button>
                  <button type="button" className={s.linkBtn} onClick={() => onOpenPost(quietestPost.postId)}>
                    Inspect post
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* H10 Chat */}
        <section className={`${s.section} ${s.span7} ${s.orderPriority4}`} aria-labelledby="home-chat">
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} aria-hidden="true" />
              <div>
                <h2 id="home-chat" className={s.h2}>Chat with Blanc</h2>
                <span className={s.meta}>Scoped to {brand.name} · receipts stay linked</span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Chat with Blanc"
              onClick={() => askAboutSection({ section: 'General', itemId: brand.id, label: `${brand.name} plan` })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          {live && openPoints.length > 0 && <ul className={s.dividerList} aria-label="Questions to answer">
            {openPoints.map(point => <li key={point.id}>
              <button type="button" className={s.linkBtn} onClick={() => document.getElementById(`answer-${point.id}`)?.focus()}>
                {point.prompt}
              </button>
              <span className={s.meta}> {point.role}</span>
            </li>)}
          </ul>}

          <div className={s.chatLog} role="log" aria-label="Conversation with Blanc">
            {(live ? chat.turns : chatTurns).map((turn) => (
              <div key={turn.id} className={s.chatTurn} data-owner={turn.actor === 'owner'}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <strong>
                    {turn.actor === 'owner' ? 'You' : 'Blanc'}
                    {turn.role && <span className={s.meta}> · {turn.role}</span>}
                  </strong>
                  <span className={s.meta}>{turn.timestamp}</span>
                </div>
                {turn.subject && (
                  <span className={s.meta} style={{ display: 'block', marginTop: 2 }}>
                    About: {turn.subject.section} — {turn.subject.label}
                  </span>
                )}
                <p style={{ margin: '4px 0 0', whiteSpace: 'pre-line' }}>{turn.body}</p>
                {turn.links?.filter(ref => ref.href.startsWith('/studio?') || ref.href.startsWith('/brand-chat?') || ref.href.startsWith('/lab/chat-v3/proof-map?') ||
                  /^https:\/\/(?:www\.)?instagram\.com\//.test(ref.href)).map(ref =>
                  <a key={ref.href} className={s.linkBtn} href={ref.href}>{ref.label} · {ref.role}</a>)}
                {turn.emailPreview && <details><summary>Email preview</summary><strong>{turn.emailPreview.subject}</strong>
                  <p style={{ whiteSpace: 'pre-line' }}>{turn.emailPreview.body}</p></details>}
                {turn.receipt && turn.receipt.reversible && !undoneReceipts[turn.receipt.id] && (
                  <button
                    type="button"
                    className={s.linkBtn}
                    onClick={() => handleUndoReceipt(turn.receipt!.id)}
                  >
                    <Undo2 size={14} aria-hidden="true" /> Undo change
                  </button>
                )}
                {turn.receipt && undoneReceipts[turn.receipt.id] && (
                  <span className={s.meta} role="status">Undone.</span>
                )}
              </div>
            ))}
          </div>

          {attachedSubject && (
            <div className={s.chatSubjectChip} role="status">
              <span>Asking about: <strong>{attachedSubject.section}</strong> — {attachedSubject.label}</span>
              <button
                type="button"
                className={s.linkBtn}
                style={{ minHeight: 28, padding: 2 }}
                aria-label="Detach attached subject"
                onClick={() => setAttachedSubject(null)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          )}

          {chatError && (
            <div className={s.receipt} data-tone="alert" role="alert" style={{ marginBottom: 8 }}>
              <div className={s.receiptText}>
                <strong>Message not sent</strong>
                <span>{chatError}</span>
              </div>
              <button
                type="button"
                className={s.secondaryBtn}
                onClick={() => {
                  const text = chatDraft.trim() || 'Retry last note'
                  setChatError(null)
                  if (live) { void sendLiveChat(text, attachedSubject ?? undefined); return }
                  onSendMessage(text, attachedSubject ?? undefined)
                  setChatTurns((prev) => [
                    ...prev,
                    { id: `retry_${Date.now()}`, actor: 'owner', body: text, timestamp: 'Just now', subject: attachedSubject ?? undefined },
                    { id: `retry_rep_${Date.now()}`, actor: 'blanc', role: 'Strategist', body: 'Message received. I’ve updated your note.', timestamp: 'Just now' },
                  ])
                  setChatDraft('')
                }}
              >
                Retry send
              </button>
            </div>
          )}

          <form className={s.chatForm} onSubmit={handleSendChat}>
            <label htmlFor="home-chat-input" className={s.visuallyHidden}>
              Message Blanc
            </label>
            <input
              id="home-chat-input"
              ref={chatInputRef}
              className={s.input}
              value={chatDraft}
              onChange={(e) => setChatDraft(e.target.value)}
              placeholder={attachedSubject ? `Ask about ${attachedSubject.label}…` : 'Ask Blanc or change a post…'}
            />
            <button type="submit" className={s.primaryBtn} disabled={!chatDraft.trim()}>
              <Send size={15} aria-hidden="true" /> Send
            </button>
          </form>
        </section>

        {/* H11 Pause and resume */}
        <section
          className={`${s.section} ${s.span5} ${s.orderPriority5}`}
          data-tone={isPaused ? 'vanilla' : undefined}
          aria-labelledby="home-pause"
        >
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} data-tone={isPaused ? 'sun' : 'green'} aria-hidden="true" />
              <div>
                <h2 id="home-pause" className={s.h2}>Pause and resume</h2>
                <span className={s.meta}>Last confirmed {pauseState.lastConfirmedAt}</span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Pause and resume"
              onClick={() => askAboutSection({ section: 'Pause and resume', itemId: 'pause_control', label: isPaused ? 'Paused delivery' : 'Running schedule' })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <span className={s.badge} data-status={isPaused ? 'paused' : 'scheduled'}>
              {isPaused ? `Paused${pauseUntilInput ? ` until ${pauseUntilInput}` : ' manually'}` : 'Running normally'}
            </span>
            {isPaused && <span className={s.meta}>{pauseState.heldCount || 5} posts held</span>}
          </div>

          {isPaused ? (
            <>
              <p style={{ margin: '6px 0' }}>
                Pending deliveries are held before any send. Already-published posts stay live.
              </p>
              <p className={s.meta}><strong>If you resume now:</strong> {pauseState.resumePreview}</p>
              <div className={s.actionRow}>
                <button
                  type="button"
                  className={s.primaryBtn}
                  onClick={() => {
                    setIsPaused(false)
                    setPauseReceipt(pauseState.resumePreview)
                    onResume()
                  }}
                >
                  <PlayCircle size={16} aria-hidden="true" /> Resume posting
                </button>
              </div>
            </>
          ) : (
            <>
              <p style={{ margin: '6px 0' }}>
                Going away or busy with a festival rush? Pause pending sends without losing your approved month.
              </p>
              <div className={s.field} style={{ marginTop: 8 }}>
                <label htmlFor="home-pause-date">Pause until date</label>
                <input
                  id="home-pause-date"
                  type="date"
                  className={s.input}
                  value={pauseUntilInput}
                  onChange={(e) => setPauseUntilInput(e.target.value)}
                />
              </div>
              <div className={s.actionRow}>
                <button
                  type="button"
                  className={s.secondaryBtn}
                  onClick={() => {
                    setIsPaused(true)
                    setPauseReceipt(`Paused until ${pauseUntilInput}. All pending sends are held safely.`)
                    onPause('until_date', pauseUntilInput)
                  }}
                >
                  <PauseCircle size={16} aria-hidden="true" /> Pause until date
                </button>
                <button
                  type="button"
                  className={s.secondaryBtn}
                  onClick={() => {
                    setIsPaused(true)
                    setPauseReceipt('Paused manually. Nothing will publish until you tap Resume.')
                    onPause('manual')
                  }}
                >
                  Pause until I resume
                </button>
              </div>
            </>
          )}

          {pauseReceipt && (
            <div className={s.receipt} role="status">
              <div className={s.receiptText}>
                <strong>{isPaused ? 'Paused' : 'Resumed'}</strong>
                <span>{pauseReceipt}</span>
              </div>
              <button
                type="button"
                className={s.linkBtn}
                onClick={() => {
                  const prevPaused = !isPaused
                  setIsPaused(prevPaused)
                  setPauseReceipt(null)
                  onUndo('pause_state')
                }}
              >
                <Undo2 size={14} aria-hidden="true" /> Undo
              </button>
            </div>
          )}
        </section>

        {/* H07 Connectors */}
        <section className={`${s.section} ${s.span6} ${s.orderPriority7}`} aria-labelledby="home-connectors">
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} aria-hidden="true" />
              <div>
                <h2 id="home-connectors" className={s.h2}>Connectors</h2>
                <span className={s.meta}>Honest read, posting, and sharing status</span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Connectors"
              onClick={() => askAboutSection({ section: 'Connectors', itemId: 'home_connectors', label: 'Channel access and sharing' })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          <ul className={s.dividerList}>
            {connectors.map((conn) => (
              <li key={conn.id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <strong>{conn.label}</strong> <span className={s.meta}>{conn.handle}</span>
                  </div>
                  <span className={s.badge} data-status={conn.postStatus}>
                    {conn.postStatus === 'direct'
                      ? 'Direct posting'
                      : conn.postStatus === 'share_only'
                        ? 'Ready to share'
                        : conn.postStatus === 'needs_fix'
                          ? 'Needs fix'
                          : conn.postStatus === 'private_only'
                            ? 'Private upload'
                            : 'Not connected'}
                  </span>
                </div>
                <p style={{ margin: '4px 0', fontSize: 13 }} className={s.meta}>
                  Read: {conn.readDetail}
                </p>
                <p style={{ margin: '2px 0', fontSize: 13 }}>{conn.postDetail}</p>
                <div className={s.actionRow}>
                  {conn.postStatus === 'needs_fix' && (
                    <button
                      type="button"
                      className={s.primaryBtn}
                      aria-label={`Fix ${conn.label}`}
                      onClick={() => {
                        setConnectorReceipts((p) => ({ ...p, [conn.id]: `${conn.label} reconnect started. Affected posts stay safe.` }))
                        onConnectorAction(conn.id, 'fix')
                      }}
                    >
                      Fix connection
                    </button>
                  )}
                  {conn.canConnect && conn.postStatus !== 'needs_fix' && (
                    <button
                      type="button"
                      className={s.secondaryBtn}
                      aria-label={`Connect ${conn.label}`}
                      onClick={() => {
                        setConnectorReceipts((p) => ({ ...p, [conn.id]: `${conn.label} connected. Next sync queued.` }))
                        onConnectorAction(conn.id, 'connect')
                      }}
                    >
                      Connect
                    </button>
                  )}
                  {(conn.postStatus === 'share_only' || conn.postStatus === 'needs_fix') && (
                    <button
                      type="button"
                      className={s.linkBtn}
                      aria-label={`Share via ${conn.label}`}
                      onClick={() => {
                        setConnectorReceipts((p) => ({ ...p, [conn.id]: `Opened sharing handoff for ${conn.label}.` }))
                        onConnectorAction(conn.id, 'share')
                      }}
                    >
                      Share handoff
                    </button>
                  )}
                </div>
                {connectorReceipts[conn.id] && (
                  <p className={s.meta} role="status" style={{ marginTop: 6, color: 'var(--green)', fontWeight: 600 }}>
                    Done · {connectorReceipts[conn.id]}
                  </p>
                )}
              </li>
            ))}
          </ul>
          <div className={s.actionRow}>
            <button type="button" className={s.linkBtn} onClick={() => onOpenConnectors()}>
              Open all connectors & permissions <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* H08 Competitors this week */}
        <section className={`${s.section} ${s.span6} ${s.orderPriority9}`} aria-labelledby="home-competitors">
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} data-tone={competitor.isQuiet ? 'green' : 'sun'} aria-hidden="true" />
              <div>
                <h2 id="home-competitors" className={s.h2}>Competitors this week</h2>
                <span className={s.meta}>{competitor.sourceLabel}</span>
              </div>
            </div>
            <button
              type="button"
              className={s.askButton}
              aria-label="Ask about this: Competitors this week"
              onClick={() => askAboutSection({ section: 'Competitors this week', itemId: competitor.id, label: competitor.rivalName })}
            >
              <MessageCircle size={14} aria-hidden="true" /> Ask about this
            </button>
          </div>

          {competitor.isQuiet ? (
            <div>
              <h3 className={s.h3}>{competitor.exampleTitle}</h3>
              <p style={{ margin: '6px 0' }}>{competitor.finding}</p>
              <p style={{ margin: '4px 0' }}><strong>Blanc’s take:</strong> {competitor.blancTake}</p>
              <p className={s.meta} style={{ marginTop: 8 }}>
                Checked: {competitor.checkedChannels?.join(', ')} · Next check: {competitor.nextCheck}
              </p>
            </div>
          ) : (
            <div className={s.mediaSplit}>
              {competitor.thumbnail && (
                <Image src={competitor.thumbnail} alt={competitor.thumbnailAlt ?? competitor.rivalName} width={280} height={210} className={s.mediaThumb} unoptimized />
              )}
              <div>
                <strong>{competitor.rivalName}</strong> <span className={s.meta}>· {competitor.platformLabel} · {competitor.observedAt}</span>
                <h3 className={s.h3} style={{ marginTop: 4 }}>{competitor.exampleTitle}</h3>
                {competitor.signal && <p className={s.meta} style={{ marginTop: 2 }}>{competitor.signal}</p>}
                <p style={{ margin: '6px 0' }}>{competitor.finding}</p>
                <p style={{ margin: '4px 0' }}><strong>Blanc’s take:</strong> {competitor.blancTake}</p>
                {competitor.deadline && <p className={s.meta}>{competitor.deadline}</p>}

                {competitorDecision ? (
                  <div className={s.receipt} role="status">
                    <div className={s.receiptText}>
                      <strong>{competitorDecision === 'make_ours' ? 'Drafting our version' : 'Dismissed'}</strong>
                      <span>
                        {competitorDecision === 'make_ours'
                          ? 'Added as a finished proposal for this week’s decision—nothing sends until you approve.'
                          : 'Noted as not for us. Competitor watch will skip similar offers.'}
                      </span>
                    </div>
                    <button
                      type="button"
                      className={s.linkBtn}
                      onClick={() => {
                        setCompetitorDecision(null)
                        onUndo(`comp_${competitor.id}`)
                      }}
                    >
                      <Undo2 size={14} aria-hidden="true" /> Undo
                    </button>
                  </div>
                ) : (
                  <div className={s.actionRow}>
                    <button
                      type="button"
                      className={s.primaryBtn}
                      onClick={() => {
                        setCompetitorDecision('make_ours')
                        onCompetitorAction(competitor.id, 'make_ours')
                      }}
                    >
                      Make our version
                    </button>
                    <button
                      type="button"
                      className={s.secondaryBtn}
                      onClick={() => {
                        setCompetitorDecision('not_for_us')
                        onCompetitorAction(competitor.id, 'not_for_us')
                      }}
                    >
                      Not for us
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* H09 Team this week + H12 Agents */}
        <section className={`${s.section} ${s.span12} ${s.orderPriority10}`} aria-labelledby="home-team">
          <div className={s.sectionHeader}>
            <div className={s.sectionTitleGroup}>
              <span className={s.node} aria-hidden="true" />
              <div>
                <h2 id="home-team" className={s.h2}>What the team did this week</h2>
                <span className={s.meta}>Every finished piece and check credited to the teammate who ran it</span>
              </div>
            </div>
            <div className={s.actionRow} style={{ marginTop: 0 }}>
              <button
                type="button"
                className={s.secondaryBtn}
                aria-expanded={showAgents}
                style={{ minHeight: 36, padding: '4px 10px', fontSize: 13 }}
                onClick={() => setShowAgents((v) => !v)}
              >
                {showAgents ? 'Hide team roles' : 'Team roles & optional jobs'} <ChevronDown size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={s.askButton}
                aria-label="Ask about this: What the team did this week"
                onClick={() => askAboutSection({ section: 'Team this week', itemId: 'home_team', label: 'Team runs and schedule' })}
              >
                <MessageCircle size={14} aria-hidden="true" /> Ask about this
              </button>
            </div>
          </div>

          <ul className={s.dividerList}>
            {teamActivity.map((item) => (
              <li key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <strong>{item.role}</strong> · <span>{item.action}</span>
                  <div className={s.meta}>
                    {item.completedAt}{item.nextRun ? ' · Next: ' + item.nextRun : ''}
                  </div>
                  {item.failed && item.failureDetail && !retriedJobs[item.id] && (
                    <div className={s.meta} style={{ color: 'var(--red)', fontWeight: 600 }}>{item.failureDetail}</div>
                  )}
                  {retriedJobs[item.id] && (
                    <div className={s.meta} role="status" style={{ color: 'var(--green)', fontWeight: 600 }}>
                      Retry queued — Analyst will refresh as soon as Google reconnects.
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  {item.failed && !retriedJobs[item.id] && (
                    <button
                      type="button"
                      className={s.secondaryBtn}
                      aria-label={`Retry ${item.role} job`}
                      onClick={() => {
                        setRetriedJobs((p) => ({ ...p, [item.id]: true }))
                        onRetryJob(item.id)
                      }}
                    >
                      <RefreshCw size={14} aria-hidden="true" /> Retry
                    </button>
                  )}
                  <button
                    type="button"
                    className={s.linkBtn}
                    onClick={() => {
                      if (live && item.outputId.startsWith('/')) window.location.assign(item.outputId)
                      else if (item.outputId === 'week') onOpenWeek()
                      else if (item.outputId === 'metrics') onOpenConnectors('conn_gbp')
                      else onOpenPost(item.outputId)
                    }}
                  >
                    {item.outputLabel} <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {showAgents && (
            <div style={{ marginTop: 16, paddingTop: 14, borderTop: '2px solid var(--line)' }}>
              <h3 className={s.h3} style={{ marginBottom: 8 }}>Team roles & optional jobs</h3>
              <ul className={s.dividerList}>
                {agents.map((agent) => {
                  const isOn = agentStates[agent.id] ?? agent.enabled
                  return (
                    <li key={agent.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                      <div>
                        <strong>{agent.role}</strong> · <span>{agent.summary}</span>
                        <div className={s.meta}>
                          Runs: {agent.cadence} · Last: {agent.lastOutput}
                          {!agent.optional && agent.constraintNote ? ` · ${agent.constraintNote}` : ''}
                        </div>
                      </div>
                      {agent.optional ? (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isOn}
                          aria-label={`${agent.role} optional job`}
                          className={s.secondaryBtn}
                          aria-pressed={isOn}
                          onClick={() => {
                            const next = !isOn
                            setAgentStates((prev) => ({ ...prev, [agent.id]: next }))
                            onToggleAgent(agent.id, next)
                          }}
                        >
                          {isOn ? 'On' : 'Off'}
                        </button>
                      ) : (
                        <span className={s.badge} data-status="active">Always on</span>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
