'use client'
// Keep remote source photos whole, including hosts that aren't on the Next image allowlist.
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from 'react'
import { makeBrief, type Answers } from '@/lib/plan/questions'
import type { Fact } from '@/lib/plan/reader'
import type { PostView, Platform, PostRequest } from '@/lib/v1/contract'
import { notes } from '@/lib/plan/model'
import { isSettled, liveAdapter, previewAdapter, type FirstPostAdapter } from './post-preview'
import { fake, remember } from './owner'
import { Voice } from './Voice'

type Draft = { view: PostView; req: PostRequest; caption: string; fallback: string; image?: string }
const labels = { static: 'Static', carousel: 'Carousel', reel: 'Reel', text: 'Text' }
function Card({
  draft,
  onReact,
  onRetry,
}: {
  draft: Draft
  onReact: (s: string) => void
  onRetry: () => Promise<void>
}) {
  const [mode, set] = useState('')
  const [edit, type] = useState('')
  const [busy, wait] = useState(false)
  const [error, fail] = useState(false)
  const { req, view, caption, image } = draft
  async function react(reason: string, avoid = false) {
    wait(true)
    fail(false)
    try {
      await remember(req.brandId, {
        kind: avoid ? 'rule' : 'lesson',
        polarity: avoid ? 'avoid' : 'do',
        statement: labels[view.format] + ' · ' + req.brief.topic + ' · ' + reason,
        scope: { format: view.format, caption },
        evidence: [{ sourceType: 'reaction', sourceRef: view.postId, note: reason }],
      })
      set('saved')
      onReact(reason)
    } catch {
      fail(true)
    } finally {
      wait(false)
    }
  }
  return (
    <article>
      <strong>{labels[view.format]}</strong>
      <p>{notes[view.platform][view.format]}</p>
      {view.state === 'being_made' ? (
        <p>
          {view.etaSeconds
            ? 'About ' + view.etaSeconds + (view.etaSeconds === 1 ? ' second' : ' seconds') + ' left.'
            : 'Writing this one now.'}
        </p>
      ) : view.state === 'couldnt_finish' ? (
        <>
          <p role="alert">{view.plainError || 'I couldn’t finish this one.'}</p>
          <button
            disabled={busy}
            onClick={async () => {
              wait(true)
              fail(false)
              try {
                await onRetry()
              } catch {
                fail(true)
              } finally {
                wait(false)
              }
            }}
          >
            Try again
          </button>
          {error && <p role="alert">I couldn’t restart it. Try again in a minute.</p>}
        </>
      ) : (
        <>
          {image && <img src={image} alt={req.brief.topic} />}
          <h3>{caption}</h3>
          {view.state === 'needs_you' && <p>I have one question about this post. It’s waiting on your calendar.</p>}
          <small>
            I used {req.brief.topic}. {req.brief.angle}
            {req.brief.avoid?.length ? ' · I left out ' + req.brief.avoid.join(', ') : ''}
          </small>
          <fieldset disabled={busy}>
            <div className="buttons">
              <button onClick={() => react("I'd post this")}>I’d post this</button>
              <button onClick={() => set('edit')}>Change something</button>
              <button onClick={() => set('reason')}>Not me</button>
            </div>
            {mode === 'edit' && (
              <>
                <Voice value={edit} onChange={type} />
                <button disabled={!edit.trim()} onClick={() => react('Change requested: ' + edit)}>
                  Save edit request
                </button>
                <p>I can save your note. This sample won’t redraw.</p>
              </>
            )}
            {mode === 'reason' && (
              <div className="buttons">
                {['Too salesy', 'Too formal', 'Wrong product', 'Not our look'].map((r) => (
                  <button key={r} onClick={() => react(r, true)}>
                    {r}
                  </button>
                ))}
              </div>
            )}
            {mode === 'saved' && <p>Got it. I’ll remember that.</p>}
            {error && <p role="alert">I couldn’t save that. Try again.</p>}
          </fieldset>
        </>
      )}
    </article>
  )
}
export function FirstPosts({
  brandId,
  facts,
  answers,
  onReady,
  onDone,
}: {
  brandId: string
  facts: Fact[]
  answers: Answers
  onReady: () => void
  onDone: (tone: string[]) => void
}) {
  const [drafts, show] = useState<Draft[]>([])
  const [round, next] = useState(-1)
  const [tone, choose] = useState<string[]>([])
  const [reactions, add] = useState<string[]>([])
  const [busy, wait] = useState(false)
  const [error, fail] = useState(false)
  const [attempt, retry] = useState(0)
  const adapterRef = useRef<FirstPostAdapter | null>(null)
  const rowsRef = useRef<Draft[]>([])
  useEffect(() => {
    let active = true
    let polling = false
    let readyCalled = false
    const adapter = fake ? previewAdapter() : liveAdapter(brandId)
    adapterRef.current = adapter
    rowsRef.current = []
    const platform: Platform = facts.find((f) => f.platform)?.platform || 'instagram'
    const jobs = (['static', 'carousel', 'reel'] as const).map(async (format) => {
      const req = makeBrief(brandId, platform, format, facts, answers)
      const { postId } = await adapter.request(req)
      const photo =
        facts.find((f) => f.type === 'Caption' && f.image && answers.push?.includes(f.value.slice(0, 70))) ||
        facts.find((f) => f.image && f.productId && req.brief.productIds?.includes(f.productId)) ||
        facts.find((f) => f.image && f.type !== 'Logo')
      const title = req.brief.topic
      const fallback =
        format === 'static'
          ? 'Take a closer look at ' + title + '.'
          : format === 'carousel'
            ? 'A quick guide to ' + title + '.'
            : 'Behind the scenes with ' + title + '.'
      const first = await adapter.read(postId).catch(() => null)
      if (!active) return
      rowsRef.current = [
        ...rowsRef.current,
        {
          view: first?.view || { postId, platform, format, state: 'being_made' },
          req,
          caption: first?.caption || fallback,
          fallback,
          image: photo?.image,
        },
      ]
    })
    const timer = setInterval(async () => {
      if (!active || polling || !rowsRef.current.length) return
      polling = true
      try {
        const pending = rowsRef.current.filter((d) => !isSettled(d.view))
        const updates = await Promise.all(
          pending.map(async (d) => {
            const r = await adapter.read(d.view.postId).catch(() => null)
            return r ? { ...d, view: r.view, caption: r.caption || d.fallback } : d
          }),
        )
        if (!active) return
        rowsRef.current = rowsRef.current.map((d) => updates.find((u) => u.view.postId === d.view.postId) || d)
        show(rowsRef.current)
        if (!readyCalled && rowsRef.current.length === 3 && rowsRef.current.every((d) => isSettled(d.view))) {
          readyCalled = true
          onReady()
        }
      } finally {
        polling = false
      }
    }, adapter.pollMs)
    void Promise.allSettled(jobs).then((results) => {
      if (active && results.some((r) => r.status === 'rejected')) fail(true)
    })
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [answers, facts, brandId, onReady, attempt])
  async function retryDraft(postId: string) {
    const adapter = adapterRef.current
    if (!adapter) return
    await adapter.retry(postId)
    rowsRef.current = rowsRef.current.map((d) =>
      d.view.postId === postId ? { ...d, view: { ...d.view, state: 'being_made', plainError: undefined } } : d,
    )
    show(rowsRef.current)
  }
  const settled = drafts.length === 3 && drafts.every((d) => isSettled(d.view))
  const usable = drafts.filter((d) => d.view.state !== 'couldnt_finish')
  if (round < 0)
    return (
      <>
        <h1>Here’s what I’d post this week.</h1>
        <p>These are sample drafts. Nothing goes live.</p>
        <div className="cards" aria-live="polite">
          {drafts.map((d) => (
            <Card
              draft={d}
              key={d.view.postId}
              onReact={(r) => add((prev) => [...prev, r])}
              onRetry={() => retryDraft(d.view.postId)}
            />
          ))}
        </div>
        {error && (
          <button
            onClick={() => {
              fail(false)
              retry(attempt + 1)
            }}
          >
            Try again
          </button>
        )}
        <button
          className="primary"
          disabled={!settled || !usable.length}
          onClick={() => next(0)}
        >
          Tune the captions
        </button>
      </>
    )
  const { req, view, image } = usable[0] || drafts[0]
  const topic = req.brief.topic
  const pairs = [
    [
      ['Warm', 'We’d love to show you ' + topic + '.'],
      ['Witty', topic + '. We may be a little obsessed.'],
    ],
    [
      ['Bold', 'Meet ' + topic + '. Take a closer look.'],
      ['Calm', 'A quiet moment with ' + topic + '.'],
    ],
    // Ask about length when we already know how hard to sell. Otherwise learn the call to action.
    reactions.some((r) => r === 'Too salesy') || answers.never?.includes('Talk discounts')
      ? [
          ['Short', topic + '.'],
          ['Conversational', 'What would you like to know about ' + topic + '?'],
        ]
      : [
          ['Direct', 'Ask us about ' + topic + '.'],
          ['Curious', 'What goes into ' + topic + '?'],
        ],
  ]
  async function pick(label?: string) {
    wait(true)
    fail(false)
    try {
      const chosen = label ? [...tone, label] : tone
      if (label)
        await remember(brandId, {
          kind: 'lesson',
          statement: 'Use a ' + label.toLowerCase() + ' caption for ' + topic,
          polarity: 'do',
          evidence: [{ sourceType: 'reaction', sourceRef: view.postId, note: label }],
        })
      choose(chosen)
      if (round === 2) onDone(chosen)
      else next(round + 1)
    } catch {
      fail(true)
    } finally {
      wait(false)
    }
  }
  return (
    <section>
      <small>
        {round + 1} of 3 · {labels[view.format]}
      </small>
      <h1>Which sounds like you?</h1>
      {image && <img className="sample" src={image} alt={topic} />}
      <div className="buttons">
        {pairs[round].map(([label, line]) => (
          <button disabled={busy} key={label} onClick={() => pick(label)}>
            <b>{label}</b>
            <small>{line}</small>
          </button>
        ))}
      </div>
      <button disabled={busy} onClick={() => pick()}>
        Skip
      </button>
      {error && <p role="alert">I couldn’t save that. Try again.</p>}
    </section>
  )
}
