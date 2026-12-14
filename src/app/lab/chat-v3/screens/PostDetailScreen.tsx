'use client'

import { chatPhotoAccept } from '@/lib/media-upload'
import Image from 'next/image'
import { useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  MessageCircle,
  Send,
  Share2,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react'
import type { PostDetailScreenProps, PostStatus } from './types'
import s from './screens.module.css'

function statusLabel(status: PostStatus): string {
  switch (status) {
    case 'preparing': return 'Preparing'
    case 'needs_review': return 'Needs review'
    case 'held': return 'Held'
    case 'scheduled': return 'Scheduled'
    case 'ready_to_share': return 'Ready to share'
    case 'sent_confirmed': return 'Sent (confirmed by platform)'
    case 'sent_manual': return 'Shared by you'
    case 'failed': return 'Needs attention'
    case 'shelved': return 'Removed (shelved)'
  }
}

export default function PostDetailScreen({
  brand,
  live = false,
  post,
  onBack,
  onApproveException,
  onOpenMonthApproval,
  onSaveCaption,
  onRequestChange,
  onRetryCopy,
  onRetryPicture,
  onResolveQuestion,
  onSwapPicture,
  onUseMyPhoto,
  onUploadPhoto,
  onMoveSlot,
  onRemovePost,
  onRestorePost,
  onShareNow,
  onCarryLessonForward,
  onUndo,
  onAskAbout,
}: PostDetailScreenProps) {
  const [activePlatformIdx, setActivePlatformIdx] = useState(0)
  const activeVariant = post.variants[activePlatformIdx] ?? post.variants[0]

  const [status, setStatus] = useState<PostStatus>(post.status)
  const [slotLabel, setSlotLabel] = useState(`${post.dateLabel} · ${post.localTime}`)
  const [revision, setRevision] = useState(post.revision)

  // P04 Caption edit + Tell Blanc what to change
  const [captionDraft, setCaptionDraft] = useState(activeVariant.caption)
  const [savedCaptions, setSavedCaptions] = useState<Record<string, string>>({})
  const [changeRequest, setChangeRequest] = useState('')
  const [factAnswer, setFactAnswer] = useState('')
  const [captionReceipt, setCaptionReceipt] = useState<string | null>(null)
  const [requestReceipt, setRequestReceipt] = useState<string | null>(null)

  // P05 Swap picture & P06 Use my photo
  const [selectedImage, setSelectedImage] = useState(activeVariant.image)
  const [selectedAlt, setSelectedAlt] = useState(activeVariant.imageAlt)
  const [selectedAltId, setSelectedAltId] = useState(post.alternatives[0]?.id ?? 'alt_1')
  const [photoConsent, setPhotoConsent] = useState(!live)
  const [customPhotoLabel, setCustomPhotoLabel] = useState('')
  const [ownerFile, setOwnerFile] = useState<File>()
  const [actionError, setActionError] = useState('')
  const [actionPending, setActionPending] = useState(false)
  const [photoReceipt, setPhotoReceipt] = useState<string | null>(null)

  // P07 Move & P08 Remove
  const [moveReceipt, setMoveReceipt] = useState<string | null>(null)
  const [removeReceipt, setRemoveReceipt] = useState<string | null>(null)

  // P09 Share now
  const [copiedState, setCopiedState] = useState<'idle' | 'copied' | 'fallback'>('idle')
  const [downloadNote, setDownloadNote] = useState(false)
  const [liveLinkInput, setLiveLinkInput] = useState(post.shareHandoff.sharedLink ?? '')
  const [sharedConfirmed, setSharedConfirmed] = useState(Boolean(post.shareHandoff.sharedConfirmed))

  // P03 Exception & P10 Published result
  const [exceptionResolved, setExceptionResolved] = useState(false)
  const [lessonCarried, setLessonCarried] = useState(false)

  const currentCaption = savedCaptions[activeVariant.platform] ?? activeVariant.caption

  function switchPlatform(idx: number) {
    setActivePlatformIdx(idx)
    const next = post.variants[idx]
    setCaptionDraft(savedCaptions[next.platform] ?? next.caption)
    setSelectedImage(next.image)
    setSelectedAlt(next.imageAlt)
  }

  async function handleSaveCaption(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = captionDraft.trim()
    if (!trimmed) return
    setActionPending(true)
    setActionError('')
    try {
      await onSaveCaption(post.id, trimmed)
      setSavedCaptions(previous => ({ ...previous, [activeVariant.platform]: trimmed }))
      setCaptionReceipt('Caption checked and saved. I’ve kept the edit for your weekly review.')
    } catch (issue) {
      setActionError(issue instanceof Error ? issue.message : 'I couldn’t save your caption.')
    } finally {
      setActionPending(false)
    }
  }

  async function resolveQuestion(answer?: string) {
    if (!onResolveQuestion) return
    setActionPending(true)
    setActionError('')
    try {
      await onResolveQuestion(answer)
      setFactAnswer('')
    } catch (issue) {
      setActionError(issue instanceof Error ? issue.message : 'I couldn’t save that detail.')
    } finally {
      setActionPending(false)
    }
  }

  function handleRequestChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = changeRequest.trim()
    if (!trimmed) return
    onRequestChange(post.id, trimmed)
    setRequestReceipt(`Sent to Designer & Writer: “${trimmed}”. Your existing revision stays safe until the update is ready.`)
    setChangeRequest('')
  }

  async function handleCopyCaption() {
    try {
      await navigator.clipboard.writeText(currentCaption)
      setCopiedState('copied')
    } catch {
      setCopiedState('fallback')
    }
  }

  const alreadySent = status === 'sent_confirmed' || status === 'sent_manual'

  return (
    <div>
      {actionError && <p role="alert">{actionError}</p>}
      <div className={s.pageHeader}>
        <div className={s.nameplate}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4, flexWrap: 'wrap' }}>
            <button type="button" className={s.linkBtn} style={{ minHeight: 32 }} onClick={onBack}>
              <ArrowLeft size={15} aria-hidden="true" /> Back to calendar
            </button>
            <span className={s.badge} data-status={status}>{statusLabel(status)}</span>
            <span className={s.meta}>{revision}</span>
          </div>
          <h1 className={s.h1}>{post.title}</h1>
          <p className={s.lead}>
            {slotLabel} · {brand.name} · Inspect every platform version, edit copy or swap the photo before it goes out.
          </p>
        </div>
        <button
          type="button"
          className={s.askButton}
          onClick={() => onAskAbout({ section: 'Post detail', itemId: post.id, label: post.title })}
        >
          <MessageCircle size={14} aria-hidden="true" /> Ask about this post
        </button>
      </div>

      {/* Failure or Held exception banner (P03 / E02 / E03) */}
      {live && post.copyFailed && <section className={s.section} role="status">
        <h2 className={s.h2}>Caption unfinished</h2>
        <p>{post.failureNote}</p>
        {actionError && <p role="alert">{actionError}</p>}
        {onRetryCopy && <button type="button" disabled={actionPending} className={s.primaryBtn} onClick={async () => {
          setActionPending(true)
          setActionError('')
          try { await onRetryCopy(post.id) }
          catch (error) { setActionError(error instanceof Error ? error.message : 'Try again in a moment.') }
          finally { setActionPending(false) }
        }}>Retry caption</button>}
      </section>}
      {post.failureNote && (!live || (!post.pictureFailed && !post.copyFailed)) && (
        <section className={s.section} data-tone="alert" style={{ marginBottom: 16 }} aria-labelledby="post-failure-heading">
          <h2 id="post-failure-heading" className={s.h2}>Needs attention before sending</h2>
          <p style={{ margin: '6px 0' }}>{post.failureNote}</p>
          <div className={s.actionRow}>
            <button
              type="button"
              className={s.primaryBtn}
              onClick={() => {
                setSharedConfirmed(true)
                setStatus('sent_manual')
                onShareNow(post.id, liveLinkInput.trim() || undefined)
              }}
            >
              <Share2 size={15} aria-hidden="true" /> Share manually instead
            </button>
            <button
              type="button"
              className={s.secondaryBtn}
              onClick={() => onAskAbout({ section: 'Publish failure', itemId: post.deliveryId, label: post.title })}
            >
              Ask Blanc to check status
            </button>
          </div>
        </section>
      )}

      {post.exceptionFlag && !exceptionResolved && (
        <section className={s.section} data-tone="vanilla" style={{ marginBottom: 16 }} aria-labelledby="post-exception-heading">
          <div className={s.sectionHeader} style={{ marginBottom: 8 }}>
            <div>
              <h2 id="post-exception-heading" className={s.h2}>Held exception · {post.exceptionFlag.label}</h2>
              <span className={s.meta}>{post.exceptionFlag.proofOrConsent}</span>
            </div>
            <button
              type="button"
              className={s.primaryBtn}
              onClick={() => {
                setExceptionResolved(true)
                setStatus('scheduled')
                onApproveException(post.id)
              }}
            >
              <Check size={15} aria-hidden="true" /> Confirm & release this post
            </button>
          </div>
          <p style={{ margin: 0 }}>{post.exceptionFlag.detail}</p>
        </section>
      )}

      {exceptionResolved && (
        <div className={s.receipt} role="status" style={{ marginBottom: 16 }}>
          <div className={s.receiptText}>
            <strong>Exception confirmed — post released</strong>
            <span>This revision is back in its slot ({slotLabel}).</span>
          </div>
          <button
            type="button"
            className={s.linkBtn}
            onClick={() => {
              setExceptionResolved(false)
              setStatus('held')
              onUndo('approve_exception')
            }}
          >
            <Undo2 size={14} aria-hidden="true" /> Undo
          </button>
        </div>
      )}

      <div className={s.detailGrid}>
        {/* Left column: P01 Native preview per platform + P09 Share now + P10 Published result */}
        <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
          {/* P01 Native preview */}
          <section className={s.section} aria-labelledby="post-preview-heading">
            <div className={s.sectionHeader}>
              <div>
                <h2 id="post-preview-heading" className={s.h2}>Native preview</h2>
                <span className={s.meta}>
                  {activeVariant.formatLabel} · {activeVariant.dimensions}
                </span>
              </div>
              <button
                type="button"
                className={s.linkBtn}
                onClick={onOpenMonthApproval}
              >
                Open Month approval
              </button>
            </div>

            <div role="tablist" aria-label="Platform previews" className={s.actionRow} style={{ marginTop: 0, marginBottom: 14 }}>
              {post.variants.map((variant, idx) => (
                <button
                  key={variant.platform}
                  type="button"
                  role="tab"
                  aria-selected={activePlatformIdx === idx}
                  className={s.secondaryBtn}
                  aria-pressed={activePlatformIdx === idx}
                  style={{ minHeight: 38, padding: '5px 12px', fontSize: 13 }}
                  onClick={() => switchPlatform(idx)}
                >
                  {variant.platformLabel}
                </button>
              ))}
            </div>

            {!activeVariant.supported && (
              <div className={s.receipt} data-tone="vanilla" role="status" style={{ marginBottom: 12 }}>
                <div className={s.receiptText}>
                  <strong>Format not supported natively on {activeVariant.platformLabel}</strong>
                  <span>{activeVariant.unsupportedReason}</span>
                </div>
                {activeVariant.fallbackExportLabel && (
                  <button
                    type="button"
                    className={s.secondaryBtn}
                    onClick={() => setDownloadNote(true)}
                  >
                    <Download size={14} aria-hidden="true" /> {activeVariant.fallbackExportLabel}
                  </button>
                )}
              </div>
            )}

            <div className={s.nativeStage}>
              <figure className={s.nativeFrame} data-ratio={activeVariant.aspectRatio} style={{ margin: 0 }}>
                <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 13 }}>{brand.handle}</strong>
                  <span className={s.meta}>{activeVariant.platformLabel}</span>
                </div>
                <div className={s.nativeMedia}>
                  {selectedImage ? <Image src={selectedImage} alt={selectedAlt} width={540} height={675} unoptimized /> : <p>Artwork will appear here when it’s ready.</p>}
                  {!live && <div className={s.previewOverlay}>
                    <span className={s.previewHeadline}>{activeVariant.headline}</span>
                    <span className={s.previewSubline}>{brand.name}</span>
                  </div>}
                </div>
                <figcaption style={{ padding: 12, fontSize: 14 }}>
                  <strong>{brand.handle}</strong> {currentCaption}
                </figcaption>
              </figure>
            </div>
          </section>

          {live && (activeVariant.images?.length || 0) > 1 && <div className={s.actionRow} aria-label="Carousel slides">
            {activeVariant.images?.map((image, i) => <button type="button" className={s.secondaryBtn} key={image} aria-pressed={selectedImage === image}
              onClick={() => { setSelectedImage(image); setSelectedAlt(`Slide ${i + 1}`) }}>Slide {i + 1}</button>)}
          </div>}
          {/* P09 Share now */}
          {(!live || status === 'ready_to_share' || status === 'sent_manual') && <section className={s.section} data-tone="softBlue" aria-labelledby="post-share-heading">
            <div className={s.sectionHeader}>
              <div>
                <h2 id="post-share-heading" className={s.h2}>Share now</h2>
                <span className={s.meta}>{post.shareHandoff.channelLabel} · manual handoff</span>
              </div>
              <button
                type="button"
                className={s.askButton}
                aria-label="Ask about this: Share now"
                onClick={() => onAskAbout({ section: 'Share handoff', itemId: post.deliveryId, label: post.title })}
              >
                <MessageCircle size={14} aria-hidden="true" /> Ask about this
              </button>
            </div>

            <ol style={{ margin: '0 0 12px', paddingLeft: 20, fontSize: 14 }}>
              {post.shareHandoff.instructions.map((step) => (
                <li key={step} style={{ marginBottom: 4 }}>{step}</li>
              ))}
            </ol>

            <div className={s.actionRow}>
              <button type="button" className={s.secondaryBtn} onClick={handleCopyCaption}>
                <Copy size={14} aria-hidden="true" /> {copiedState === 'copied' ? 'Caption copied' : 'Copy caption'}
              </button>
              <button
                type="button"
                className={s.secondaryBtn}
                disabled={live && !selectedImage}
                onClick={async () => {
                  if (!live) { setDownloadNote(true); return }
                  setActionError('')
                  try {
                    const response = await fetch(selectedImage)
                    if (!response.ok) throw new Error()
                    const objectUrl = URL.createObjectURL(await response.blob())
                    const link = document.createElement('a')
                    link.href = objectUrl
                    link.download = post.shareHandoff.assetFilename
                    link.click()
                    setTimeout(() => URL.revokeObjectURL(objectUrl), 30000)
                    setDownloadNote(true)
                  } catch { setActionError('I couldn’t download the picture. Open it and try again.') }
                }}
              >
                <Download size={14} aria-hidden="true" /> Download image ({post.shareHandoff.assetFilename})
              </button>
            </div>

            {copiedState === 'fallback' && (
              <p className={s.meta} role="status" style={{ marginTop: 6 }}>
                Clipboard blocked in preview—select and copy the caption text in the box on the right.
              </p>
            )}
            {downloadNote && (
              <p className={s.meta} role="status" style={{ marginTop: 6, color: 'var(--green)', fontWeight: 600 }}>
                Ready: {post.shareHandoff.assetFilename} prepared with finished layout.
              </p>
            )}

            <div className={s.field} style={{ marginTop: 12 }}>
              <label htmlFor="post-live-link">Live post link (optional, after you share)</label>
              <input
                id="post-live-link"
                className={s.input}
                value={liveLinkInput}
                onChange={(e) => setLiveLinkInput(e.target.value)}
                placeholder="https://instagram.com/p/..."
              />
            </div>

            {sharedConfirmed ? (
              <div className={s.receipt} role="status">
                <div className={s.receiptText}>
                  <strong>Shared by you (confirmed)</strong>
                  <span>
                    Recorded as shared. I’ll stop reminding you about this post.
                  </span>
                </div>
                <button
                  type="button"
                  className={s.linkBtn}
                  onClick={() => {
                    setSharedConfirmed(false)
                    setStatus('ready_to_share')
                    onUndo('share_now')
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
                  disabled={actionPending}
                  onClick={async () => {
                    setActionError('')
                    setActionPending(true)
                    try {
                      await onShareNow(post.id, liveLinkInput.trim() || undefined)
                      setSharedConfirmed(true)
                      setStatus('sent_manual')
                    } catch (issue) {
                      setActionError(issue instanceof Error ? issue.message : 'I couldn’t record the share.')
                    } finally {
                      setActionPending(false)
                    }
                  }}
                >
                  <Check size={15} aria-hidden="true" /> Mark as shared
                </button>
              </div>
            )}
          </section>}

          {/* P10 Published result */}
          {post.publishedResult && (
            <section className={s.section} data-tone="mint" aria-labelledby="post-published-heading">
              <div className={s.sectionHeader}>
                <div>
                  <h2 id="post-published-heading" className={s.h2}>Published result</h2>
                  <span className={s.meta}>
                    {post.publishedResult.confirmedBy === 'provider'
                      ? 'Confirmed by platform'
                      : 'Confirmed shared by owner'}{' '}
                    · {post.publishedResult.publishedAt}
                  </span>
                </div>
                {post.publishedResult.liveUrl && (
                  <a
                    href={post.publishedResult.liveUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={s.linkBtn}
                  >
                    Live link <ExternalLink size={14} aria-hidden="true" />
                  </a>
                )}
              </div>

              {post.publishedResult.delayedNote && (
                <p className={s.meta} style={{ marginBottom: 8 }}>
                  <AlertTriangle size={12} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px' }} />{' '}
                  {post.publishedResult.delayedNote}
                </p>
              )}

              <ul className={s.dividerList}>
                {post.publishedResult.metrics.map((m) => (
                  <li key={m.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                    <div>
                      <strong>{m.label}</strong>
                      <div className={s.meta}>{m.source}</div>
                    </div>
                    <strong style={{ fontSize: 18, color: 'var(--blue)' }}>{m.value}</strong>
                  </li>
                ))}
              </ul>

              <p style={{ margin: '10px 0 4px' }}>
                <strong>Lesson:</strong> {post.publishedResult.lesson}
              </p>
              <span className={s.meta}>Last checked: {post.publishedResult.metricsLastChecked}</span>

              {lessonCarried ? (
                <div className={s.receipt} role="status">
                  <div className={s.receiptText}>
                    <strong>Carried into next month’s brief</strong>
                    <span>Strategist will reuse this angle next month.</span>
                  </div>
                  <button
                    type="button"
                    className={s.linkBtn}
                    onClick={() => {
                      setLessonCarried(false)
                      onUndo('carry_lesson')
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
                      setLessonCarried(true)
                      onCarryLessonForward(post.id)
                    }}
                  >
                    <Sparkles size={14} aria-hidden="true" /> Carry lesson to next month
                  </button>
                </div>
              )}
            </section>
          )}
        </div>

        {/* Right column: P02 Why this post + P04 Change + P05 Swap picture + P06 Use my photo + P07 Move + P08 Remove */}
        <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
          {/* P02 Why this post */}
          <section className={s.section} aria-labelledby="post-why-heading">
            <div className={s.sectionHeader}>
              <div>
                <h2 id="post-why-heading" className={s.h2}>Why this post</h2>
                <span className={s.meta}>Goal, real numbers, and Brand Kit facts used</span>
              </div>
              <button
                type="button"
                className={s.askButton}
                aria-label="Ask about this: Why this post"
                onClick={() => onAskAbout({ section: 'Why this post', itemId: post.id, label: `Different angle for ${post.title}` })}
              >
                <MessageCircle size={14} aria-hidden="true" /> Ask for another angle
              </button>
            </div>

            <p style={{ margin: '0 0 6px' }}><strong>Goal:</strong> {post.whyThisPost.goal}</p>
            <p style={{ margin: '0 0 10px' }}><strong>Backed by:</strong> {post.whyThisPost.observedNumbers}</p>
            {post.whyThisPost.missingProof && (
              <div className={s.receipt} data-tone="vanilla" role="status" style={{ marginBottom: 10 }}>
                <div className={s.receiptText}>
                  <strong>Missing proof</strong>
                  <span>{post.whyThisPost.missingProof}</span>
                </div>
              </div>
            )}
            {onResolveQuestion && <form className={s.actionRow} onSubmit={event => {
              event.preventDefault()
              if (factAnswer.trim()) void resolveQuestion(factAnswer.trim())
            }}>
              <label>Your answer <input className={s.input} value={factAnswer} maxLength={800} onChange={event => setFactAnswer(event.target.value)} /></label>
              <button type="submit" className={s.primaryBtn} disabled={actionPending || !factAnswer.trim()}>Save answer</button>
              <button type="button" className={s.secondaryBtn} disabled={actionPending} onClick={() => void resolveQuestion()}>Leave out this detail</button>
            </form>}
            <strong style={{ fontSize: 13 }}>Brand Kit facts checked:</strong>
            <ul className={s.dividerList} style={{ marginTop: 6 }}>
              {post.whyThisPost.kitFactsUsed.map((fact) => (
                <li key={fact.id} style={{ padding: '6px 0' }}>
                  <strong>{fact.label}</strong>
                  <div className={s.meta}>{fact.source}</div>
                </li>
              ))}
            </ul>
          </section>

          {/* P04 Change caption + Tell Blanc what to change */}
          <section className={s.section} aria-labelledby="post-change-heading">
            <div className={s.sectionHeader}>
              <div>
                <h2 id="post-change-heading" className={s.h2}>Change wording or design</h2>
                <span className={s.meta}>Edit the caption directly, or ask Blanc for a revision</span>
              </div>
            </div>

            <form onSubmit={handleSaveCaption} style={{ display: 'grid', gap: 8 }}>
              <div className={s.field}>
                <label htmlFor="post-caption-editor">Caption for {activeVariant.platformLabel}</label>
                <textarea
                  id="post-caption-editor"
                  className={s.textarea}
                  value={captionDraft}
                  onChange={(e) => setCaptionDraft(e.target.value)}
                />
              </div>
              <div className={s.actionRow} style={{ marginTop: 2 }}>
                <button type="submit" className={s.primaryBtn}>
                  <Check size={15} aria-hidden="true" /> Save caption edit
                </button>
              </div>
            </form>

            {captionReceipt && (
              <div className={s.receipt} role="status">
                <div className={s.receiptText}>
                  <strong>Done</strong>
                  <span>{captionReceipt}</span>
                </div>
                <button
                  type="button"
                  className={s.linkBtn}
                  onClick={() => {
                    setSavedCaptions((prev) => {
                      const next = { ...prev }
                      delete next[activeVariant.platform]
                      return next
                    })
                    setCaptionDraft(activeVariant.caption)
                    setRevision(post.revision)
                    setCaptionReceipt(null)
                    onUndo('save_caption')
                  }}
                >
                  <Undo2 size={14} aria-hidden="true" /> Undo
                </button>
              </div>
            )}

            <form className={s.inlineForm} onSubmit={handleRequestChange}>
              <div className={s.field}>
                <label htmlFor="post-change-request">Tell Blanc what to change</label>
                <input
                  id="post-change-request"
                  className={s.input}
                  value={changeRequest}
                  onChange={(e) => setChangeRequest(e.target.value)}
                  placeholder="e.g. Mention pickup closes at 4 pm, keep the price on the image"
                />
              </div>
              <div className={s.actionRow} style={{ marginTop: 2 }}>
                <button type="submit" className={s.secondaryBtn} disabled={!changeRequest.trim()}>
                  <Send size={14} aria-hidden="true" /> Request change
                </button>
              </div>
            </form>

            {requestReceipt && (
              <div className={s.receipt} role="status">
                <div className={s.receiptText}>
                  <strong>Revision requested</strong>
                  <span>{requestReceipt}</span>
                </div>
              </div>
            )}
          </section>

          {/* P05 Swap picture + P06 Use my photo */}
          <section className={s.section} aria-labelledby="post-picture-heading">
            <div className={s.sectionHeader}>
              <div>
                <h2 id="post-picture-heading" className={s.h2}>Swap picture or use my photo</h2>
                <span className={s.meta}>Real product & studio photos only—Designer re-checks layout before publishing</span>
              </div>
            </div>

            {post.pictureFailed && (
              <div className={s.receipt} data-tone="alert" role="status" style={{ marginBottom: 10 }}>
                <div className={s.receiptText}>
                  <strong>{live ? 'The design needs another try' : 'Last picture check held for label alignment'}</strong>
                  <span>{live ? post.failureNote : 'Pick an approved alternative below or attach your own product photo.'}</span>
                </div>
                {onRetryPicture && <button type="button" className={s.secondaryBtn} onClick={() => onRetryPicture(post.id)}>Retry design</button>}
              </div>
            )}

            <strong style={{ fontSize: 13 }}>Approved alternatives</strong>
            <div className={s.altThumbRow}>
              {post.alternatives.map((alt) => (
                <button
                  key={alt.id}
                  type="button"
                  className={s.altThumbBtn}
                  aria-pressed={selectedAltId === alt.id}
                  onClick={() => {
                    setSelectedAltId(alt.id)
                    setSelectedImage(alt.src)
                    setSelectedAlt(alt.alt)
                    onSwapPicture(post.id, alt.id)
                    setPhotoReceipt(`Swapped picture to “${alt.label}”. Platform sizes will re-render before release.`)
                  }}
                >
                  <Image src={alt.src} alt={alt.alt} width={160} height={120} unoptimized />
                  <strong style={{ fontSize: 12 }}>{alt.label}</strong>
                  <span className={s.meta} style={{ fontSize: 11 }}>{alt.sourceNote}</span>
                </button>
              ))}
            </div>

            <div className={s.inlineForm}>
              <strong style={{ fontSize: 13 }}>Use my photo (Brand Kit library or upload)</strong>
              <div className={s.altThumbRow}>
                {post.productPhotos.map((prod) => (
                  <button
                    key={prod.id}
                    type="button"
                    className={s.altThumbBtn}
                    aria-pressed={selectedAltId === prod.id}
                    onClick={() => {
                      if (live) {
                        if (photoConsent) onUseMyPhoto(post.id, { label: prod.label, src: prod.src, hasConsent: true })
                        else setActionError('Confirm you have permission to use this photo first.')
                        return
                      }
                      setSelectedAltId(prod.id)
                      setSelectedImage(prod.src)
                      setSelectedAlt(prod.alt)
                      onUseMyPhoto(post.id, { label: prod.label, src: prod.src, hasConsent: photoConsent })
                      setPhotoReceipt(`Attached your product photo “${prod.label}”. Labels stay untouched.`)
                    }}
                  >
                    <Image src={prod.src} alt={prod.alt} width={160} height={120} unoptimized />
                    <strong style={{ fontSize: 12 }}>{prod.label}</strong>
                  </button>
                ))}
              </div>

              <div className={s.field}>
                <label htmlFor="post-upload-label">Upload a photo</label>
                {live ? <input id="post-upload-label" type="file" accept={chatPhotoAccept}
                  onChange={event => setOwnerFile(event.currentTarget.files?.[0])} /> : <input id="post-upload-label"
                  className={s.input} value={customPhotoLabel} onChange={event => setCustomPhotoLabel(event.target.value)}
                  placeholder="Short name for your photo" />}
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={photoConsent}
                  onChange={(e) => setPhotoConsent(e.target.checked)}
                />
                I have permission to show any person or customer visible in this photo.
              </label>
              <div className={s.actionRow} style={{ marginTop: 2 }}>
                <button
                  type="button"
                  className={s.secondaryBtn}
                  disabled={live && (!ownerFile || !photoConsent || actionPending)}
                  onClick={async () => {
                    if (live) {
                      if (!ownerFile || !onUploadPhoto) return
                      setActionError('')
                      setActionPending(true)
                      try {
                        const src = await onUploadPhoto(ownerFile)
                        onUseMyPhoto(post.id, { label: ownerFile.name, src, hasConsent: photoConsent })
                      } catch (issue) {
                        setActionError(issue instanceof Error ? issue.message : 'I couldn’t upload the photo.')
                      } finally { setActionPending(false) }
                      return
                    }
                    const label = customPhotoLabel.trim() || 'Owner uploaded photo'
                    const src = post.productPhotos[0]?.src ?? activeVariant.image
                    setSelectedImage(src)
                    setSelectedAlt(label)
                    onUseMyPhoto(post.id, { label, src, hasConsent: photoConsent })
                    setPhotoReceipt(`Attached “${label}”.`)
                    setCustomPhotoLabel('')
                  }}
                >
                  <Upload size={14} aria-hidden="true" /> Attach my photo
                </button>
              </div>
            </div>

            {photoReceipt && (
              <div className={s.receipt} role="status">
                <div className={s.receiptText}>
                  <strong>Picture updated</strong>
                  <span>{photoReceipt}</span>
                </div>
                <button
                  type="button"
                  className={s.linkBtn}
                  onClick={() => {
                    setSelectedImage(activeVariant.image)
                    setSelectedAlt(activeVariant.imageAlt)
                    setSelectedAltId(post.alternatives[0]?.id ?? 'alt_1')
                    setPhotoReceipt(null)
                    onUndo('swap_picture')
                  }}
                >
                  <Undo2 size={14} aria-hidden="true" /> Undo
                </button>
              </div>
            )}
          </section>

          {/* P07 Move & P08 Remove */}
          <section className={s.section} aria-labelledby="post-schedule-actions-heading">
            <div className={s.sectionHeader}>
              <div>
                <h2 id="post-schedule-actions-heading" className={s.h2}>Move or remove</h2>
                <span className={s.meta}>Current slot: {slotLabel}</span>
              </div>
            </div>

            {alreadySent ? (
              <p className={s.meta}>
                This post is already marked <strong>{statusLabel(status)}</strong>, so it can’t be moved or cancelled in the schedule.
              </p>
            ) : (
              <>
                <strong style={{ fontSize: 13 }}>Move to another eligible slot</strong>
                <ul className={s.dividerList} style={{ marginTop: 6 }}>
                  {post.eligibleSlots.map((slot) => (
                    <li key={slot.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div>
                        <strong>{slot.label}</strong>
                        <div className={s.meta}>{slot.note}</div>
                      </div>
                      <button
                        type="button"
                        className={s.secondaryBtn}
                        style={{ minHeight: 36, padding: '4px 10px', fontSize: 13 }}
                        onClick={() => {
                          setSlotLabel(slot.label)
                          setMoveReceipt(`Moved to ${slot.label}. Post and delivery queue agree on one slot.`)
                          onMoveSlot(post.id, slot.id)
                        }}
                      >
                        <Calendar size={13} aria-hidden="true" /> Move here
                      </button>
                    </li>
                  ))}
                </ul>

                {moveReceipt && (
                  <div className={s.receipt} role="status">
                    <div className={s.receiptText}>
                      <strong>Slot updated</strong>
                      <span>{moveReceipt}</span>
                    </div>
                    <button
                      type="button"
                      className={s.linkBtn}
                      onClick={() => {
                        setSlotLabel(`${post.dateLabel} · ${post.localTime}`)
                        setMoveReceipt(null)
                        onUndo('move_slot')
                      }}
                    >
                      <Undo2 size={14} aria-hidden="true" /> Undo
                    </button>
                  </div>
                )}

                <div className={s.inlineForm}>
                  <strong style={{ fontSize: 13 }}>Remove from schedule</strong>
                  <p className={s.meta} style={{ margin: 0 }}>
                    Cancels pending delivery and shelves the draft cleanly. You can restore it anytime before month end.
                  </p>
                  {status === 'shelved' ? (
                    <div className={s.receipt} data-tone="vanilla" role="status">
                      <div className={s.receiptText}>
                        <strong>Removed from schedule</strong>
                        <span>{removeReceipt ?? 'Pending delivery cancelled. Draft kept in shelved history.'}</span>
                      </div>
                      <button
                        type="button"
                        className={s.secondaryBtn}
                        onClick={() => {
                          setStatus(post.status)
                          setRemoveReceipt(null)
                          onRestorePost(post.id)
                        }}
                      >
                        <ImageIcon size={14} aria-hidden="true" /> Restore post
                      </button>
                    </div>
                  ) : (
                    <div className={s.actionRow} style={{ marginTop: 2 }}>
                      <button
                        type="button"
                        className={s.dangerBtn}
                        onClick={() => {
                          setStatus('shelved')
                          setRemoveReceipt('Removed from calendar and pending queue. Your next scheduled post moves up naturally.')
                          onRemovePost(post.id)
                        }}
                      >
                        <Trash2 size={14} aria-hidden="true" /> Remove from schedule
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
