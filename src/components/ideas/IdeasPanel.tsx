'use client'

import { useCallback, useEffect, useId, useState } from 'react'
import type { OwnerQuestion, Platform, PostFormat, PostView } from '@/lib/v1/contract'
import {
  actOnOwnerItem,
  checkIdeaPostStatus,
  listOpenIdeasAndNotes,
  retryIdeaPost,
  type ActOnItemResult,
  type IdeasErrorResult,
  type IdeasFeedResult,
} from '@/lib/ideas/actions'
import { extractUrlsFromQuestion, formatHonestEta } from '@/lib/ideas/voice'
import './ideas.css'

export interface IdeasPanelProps {
  brandId: string
  initialItems?: OwnerQuestion[]
  initialPosts?: Record<string, PostView>
  includeQuestions?: boolean
  pollIntervalMs?: number
  onLoad?: (brandId: string, includeQuestions: boolean) => Promise<IdeasFeedResult | IdeasErrorResult>
  onAct?: (input: {
    brandId: string
    questionId: string
    values: string[]
    text?: string
  }) => Promise<ActOnItemResult>
  onCheckPost?: (
    brandId: string,
    postId: string,
  ) => Promise<{ ok: true; view: PostView } | { ok: false; error: string }>
  onRetryPost?: (
    brandId: string,
    postId: string,
  ) => Promise<{ ok: true; view: PostView } | { ok: false; error: string }>
  onOpenPost?: (postId: string) => void
}

const PLATFORM_NAMES: Record<Platform, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  linkedin: 'LinkedIn',
  x: 'X',
}

const FORMAT_NAMES: Record<PostFormat, string> = {
  static: 'static post',
  carousel: 'carousel',
  reel: 'reel',
  text: 'text post',
}

function sourceBadgeLabel(item: OwnerQuestion): string {
  if (item.kind === 'note') return 'What I learned'
  if (item.kind === 'question') return item.source === 'monthly' ? 'Monthly check-in' : 'Quick check'
  return item.source === 'competitor' ? 'Competitor watch' : 'Trend finder'
}

function cleanReasonWithoutRawUrl(why?: string): string {
  if (!why) return ''
  return why
    .replace(/\s*Source:\s*https:\/\/\S+/gi, '')
    .replace(/https:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function sourceHostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return 'source'
  }
}

function describePostState(view: PostView): string {
  const formatLabel = FORMAT_NAMES[view.format] || view.format
  const platformLabel = PLATFORM_NAMES[view.platform] || view.platform
  switch (view.state) {
    case 'being_made':
      return `Making your ${platformLabel} ${formatLabel} (${formatHonestEta(view.etaSeconds)}).`
    case 'needs_you':
      return `I need one quick answer from you before finishing this ${platformLabel} ${formatLabel}.`
    case 'ready':
      return `Your ${platformLabel} ${formatLabel} is ready for you to review.`
    case 'scheduled':
      return `Your ${platformLabel} ${formatLabel} is approved and scheduled.`
    case 'posted':
      return `Your ${platformLabel} ${formatLabel} is live.`
    case 'couldnt_finish':
      return view.plainError || "I couldn't finish making this post. Try again."
  }
}

export function IdeasPanel({
  brandId,
  initialItems,
  initialPosts,
  includeQuestions = false,
  pollIntervalMs = 900,
  onLoad,
  onAct,
  onCheckPost,
  onRetryPost,
  onOpenPost,
}: IdeasPanelProps) {
  const headingId = useId()
  const [items, setItems] = useState<OwnerQuestion[]>(() => initialItems ?? [])
  const [posts, setPosts] = useState<Record<string, PostView>>(() => initialPosts ?? {})
  const [loading, setLoading] = useState<boolean>(() => initialItems === undefined)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState<string>('')
  const [errorMessage, setErrorMessage] = useState<string>('')
  const [multiDrafts, setMultiDrafts] = useState<Record<string, string[]>>({})
  const [textDrafts, setTextDrafts] = useState<Record<string, string>>({})

  const loadFeed = useCallback(async () => {
    if (!brandId) {
      setItems([])
      setLoading(false)
      return
    }
    setLoading(true)
    setErrorMessage('')
    try {
      const loader = onLoad ?? ((id: string, inc: boolean) => listOpenIdeasAndNotes(id, { includeQuestions: inc }))
      const res = await loader(brandId, includeQuestions)
      if (!res.ok) {
        setErrorMessage(res.error)
      } else {
        setItems(res.items)
        setPosts((prev) => ({ ...prev, ...res.posts }))
      }
    } catch {
      setErrorMessage("I couldn't load your ideas right now. Try again in a moment.")
    } finally {
      setLoading(false)
    }
  }, [brandId, includeQuestions, onLoad])

  useEffect(() => {
    if (initialItems !== undefined) return
    void loadFeed()
  }, [initialItems, loadFeed])

  const activeBeingMadeIds = Object.values(posts)
    .filter((view) => view.state === 'being_made')
    .map((view) => view.postId)
    .join(',')

  useEffect(() => {
    if (!activeBeingMadeIds || !brandId) return
    const ids = activeBeingMadeIds.split(',').filter(Boolean)
    const checker = onCheckPost ?? checkIdeaPostStatus
    const timer = setInterval(() => {
      for (const postId of ids) {
        void checker(brandId, postId).then((res) => {
          if (res.ok) {
            setPosts((prev) => ({ ...prev, [postId]: res.view }))
            if (res.view.state === 'ready') {
              setStatusMessage(`Your ${FORMAT_NAMES[res.view.format]} is ready to review.`)
            }
          }
        })
      }
    }, pollIntervalMs)
    return () => clearInterval(timer)
  }, [activeBeingMadeIds, brandId, onCheckPost, pollIntervalMs])

  async function handleAction(item: OwnerQuestion, values: string[], text?: string) {
    setBusyId(item.id)
    setErrorMessage('')
    try {
      const actor = onAct ?? actOnOwnerItem
      const res = await actor({
        brandId,
        questionId: item.id,
        values,
        text: text?.trim() || undefined,
      })
      if (!res.ok) {
        setErrorMessage(res.error || "I couldn't save that choice. Try again.")
        return
      }
      setItems((prev) => prev.filter((entry) => entry.id !== item.id))
      if (res.postId && res.postView) {
        const postId = res.postId
        const view = res.postView
        setPosts((prev) => ({ ...prev, [postId]: view }))
      }
      if (res.message) {
        setStatusMessage(res.message)
      }
    } catch {
      setErrorMessage("I couldn't reach the server. Try again in a moment.")
    } finally {
      setBusyId(null)
    }
  }

  async function handleRetry(postId: string) {
    setBusyId(postId)
    setErrorMessage('')
    try {
      const retrier = onRetryPost ?? retryIdeaPost
      const res = await retrier(brandId, postId)
      if (!res.ok) {
        setErrorMessage(res.error)
        return
      }
      setPosts((prev) => ({ ...prev, [postId]: res.view }))
      setStatusMessage("Trying that post again. It'll be ready in a moment.")
    } catch {
      setErrorMessage("I couldn't restart that post right now. Try again.")
    } finally {
      setBusyId(null)
    }
  }

  function toggleMultiChoice(questionId: string, value: string) {
    setMultiDrafts((prev) => {
      const cur = prev[questionId] || []
      const next = cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value]
      return { ...prev, [questionId]: next }
    })
  }

  const postEntries = Object.values(posts)

  return (
    <section className="ideas-panel" aria-labelledby={headingId}>
      <div className="ideas-panel-header">
        <div>
          <h2 id={headingId}>This week’s ideas and notes</h2>
          <p className="ideas-panel-subtitle">
            {items.length > 0
              ? `${items.length} ${items.length === 1 ? 'item waiting' : 'items waiting'} on your call.`
              : 'Picked from your competitors, trends and recent edits.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadFeed()}
          disabled={loading || busyId !== null}
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <div aria-live="polite" aria-atomic="true">
        {statusMessage ? <p className="ideas-status">{statusMessage}</p> : null}
      </div>

      {errorMessage ? (
        <p role="alert" className="ideas-alert">
          {errorMessage}
        </p>
      ) : null}

      {postEntries.length > 0 ? (
        <div className="ideas-list" style={{ marginBottom: items.length > 0 ? 14 : 0 }}>
          {postEntries.map((view) => {
            const titleId = `post-title-${view.postId}`
            const platformLabel = PLATFORM_NAMES[view.platform] || view.platform
            const formatLabel = FORMAT_NAMES[view.format] || view.format
            return (
              <article key={view.postId} className="ideas-card ideas-card-draft">
                <header>
                  <div className="ideas-meta">
                    <span className="ideas-tag">
                      {view.state === 'being_made'
                        ? 'Being made'
                        : view.state === 'couldnt_finish'
                          ? "Couldn't finish"
                          : view.state === 'needs_you'
                            ? 'Needs you'
                            : 'Ready'}
                    </span>
                    <span>
                      {platformLabel} · {formatLabel}
                    </span>
                  </div>
                  <h3 id={titleId}>{describePostState(view)}</h3>
                </header>
                <footer>
                  <div className="ideas-actions">
                    {view.state === 'couldnt_finish' ? (
                      <button
                        type="button"
                        className="ideas-primary"
                        aria-describedby={titleId}
                        disabled={busyId === view.postId}
                        onClick={() => void handleRetry(view.postId)}
                      >
                        Try again
                      </button>
                    ) : null}
                    {view.state === 'ready' && onOpenPost ? (
                      <button
                        type="button"
                        className="ideas-primary"
                        aria-describedby={titleId}
                        onClick={() => onOpenPost(view.postId)}
                      >
                        Open post
                      </button>
                    ) : null}
                  </div>
                </footer>
              </article>
            )
          })}
        </div>
      ) : null}

      {loading && items.length === 0 ? (
        <p className="ideas-empty">Loading your ideas (takes about a second).</p>
      ) : items.length === 0 && postEntries.length === 0 ? (
        <p className="ideas-empty">
          Nothing waiting on you right now. I’ll drop new ideas here after my next weekly check.
        </p>
      ) : (
        <div className="ideas-list">
          {items.map((item) => {
            const promptId = `idea-prompt-${item.id}`
            const textInputId = `idea-text-${item.id}`
            const urls = extractUrlsFromQuestion(item)
            const sourceUrl = urls[0]
            const cleanWhy = cleanReasonWithoutRawUrl(item.why)
            const planned = item.action?.makePost
            const plannedSummary = planned
              ? `${PLATFORM_NAMES[planned.platform]} ${FORMAT_NAMES[planned.format]}`
              : undefined
            const isBusy = busyId === item.id
            const selectedMulti = multiDrafts[item.id] || []
            const typedText = textDrafts[item.id] || ''

            return (
              <article key={item.id} className="ideas-card">
                <header>
                  <div className="ideas-meta">
                    <span className={`ideas-tag ${item.kind === 'note' ? 'ideas-tag-note' : ''}`}>
                      {sourceBadgeLabel(item)}
                    </span>
                    {plannedSummary ? <span>Fits your plan: {plannedSummary}</span> : null}
                  </div>
                  <h3 id={promptId}>{item.prompt}</h3>
                </header>

                {cleanWhy ? <p>{cleanWhy}</p> : null}

                {item.allowText ? (
                  <div className="ideas-text-entry">
                    <label htmlFor={textInputId} className="ideas-visually-hidden">
                      Add your own note for {item.prompt}
                    </label>
                    <input
                      id={textInputId}
                      type="text"
                      placeholder="Or type a short note"
                      value={typedText}
                      disabled={isBusy}
                      onChange={(e) =>
                        setTextDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                    />
                  </div>
                ) : null}

                <footer>
                  <div className="ideas-actions">
                    {item.multi ? (
                      <>
                        {item.answers.map((ans) => {
                          const pressed = selectedMulti.includes(ans.value)
                          return (
                            <button
                              key={ans.value}
                              type="button"
                              aria-pressed={pressed}
                              aria-describedby={promptId}
                              disabled={isBusy}
                              onClick={() => toggleMultiChoice(item.id, ans.value)}
                            >
                              {ans.label}
                            </button>
                          )
                        })}
                        <button
                          type="button"
                          className="ideas-primary"
                          aria-describedby={promptId}
                          disabled={isBusy || (selectedMulti.length === 0 && !typedText.trim())}
                          onClick={() => void handleAction(item, selectedMulti, typedText)}
                        >
                          Save
                        </button>
                      </>
                    ) : (
                      item.answers.map((ans, index) => {
                        const isPrimary =
                          ans.value === 'make_it' ||
                          (item.kind === 'question' && index === 0)
                        return (
                          <button
                            key={ans.value}
                            type="button"
                            className={isPrimary ? 'ideas-primary' : undefined}
                            aria-describedby={promptId}
                            disabled={isBusy}
                            onClick={() => void handleAction(item, [ans.value], typedText)}
                          >
                            {ans.label}
                          </button>
                        )
                      })
                    )}

                    {item.kind === 'question' && !item.answers.some((a) => a.value === 'skip') ? (
                      <button
                        type="button"
                        aria-describedby={promptId}
                        disabled={isBusy}
                        onClick={() => void handleAction(item, ['skip'])}
                      >
                        Skip
                      </button>
                    ) : null}
                  </div>

                  {sourceUrl ? (
                    <a
                      href={sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ideas-source-link"
                      aria-describedby={promptId}
                    >
                      Source ({sourceHostLabel(sourceUrl)})
                    </a>
                  ) : null}
                </footer>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

export default IdeasPanel
