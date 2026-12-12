'use client'
// Keep remote source photos whole, including hosts that aren't on the Next image allowlist.
/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useRef, useState } from 'react'
import { makeBrief, type Answers } from '@/lib/plan/questions'
import type { Fact } from '@/lib/plan/reader'
import type { Platform, PostRequest } from '@/lib/v1/contract'
import { notes } from '@/lib/plan/model'
import { labelFor, type Understanding } from '@/lib/plan/understanding'
import { isSettled, liveAdapter, previewAdapter, type FirstPostAdapter, type FirstPostRead } from './post-preview'
import { fake, remember } from './owner'
import { Voice } from './Voice'

const FORMATS = ['static', 'carousel', 'reel'] as const
type Format = (typeof FORMATS)[number]
type Draft = { format: Format; req?: PostRequest; postId?: string; read?: FirstPostRead; failed?: string }
const labels = { static: 'Static', carousel: 'Carousel', reel: 'Reel', text: 'Text' }

function eta(seconds?: number) {
  if (!seconds || seconds <= 20) return 'Almost done.'
  if (seconds < 60) return 'About ' + Math.round(seconds / 10) * 10 + ' seconds left.'
  const minutes = Math.round(seconds / 60)
  return 'About ' + minutes + (minutes === 1 ? ' minute' : ' minutes') + ' left.'
}

/** A light brand colour gets dark words, a dark one gets white words. Anything that isn't a hex colour is replaced. */
function paint(colour?: string) {
  const hex = colour && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(colour.trim()) ? colour.trim() : '#244453'
  const full = hex.length === 4 ? '#' + [...hex.slice(1)].map((c) => c + c).join('') : hex
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16))
  const light = 0.299 * r + 0.587 * g + 0.114 * b > 160
  return { background: full, color: light ? '#1d2b33' : '#ffffff' }
}

/** Put a label mid-sentence: "The 5am bake" becomes "the 5am bake", but names like "Gist for Mac" keep their capitals. */
const COMMON = /^(The|A|An|Our|Your|Their|Why|How|What|When|Where|Who|People|Parents|Office|Small|Busy|New|Local|Weekend|Teams|Founders|Students|Families|Anyone|Everyone|Customers|Buyers|Owners|Managers|Developers|Designers|Marketers|Freelancers|Agencies|Companies|Businesses|Behind|Inside|Meet)\b/
function inline(label: string) {
  return COMMON.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label
}

/** Start one sample post and read it once. Errors stay on that card and never stop the others. */
async function begin(adapter: FirstPostAdapter, req: PostRequest, update: (change: Partial<Draft>) => void) {
  update({ req, postId: undefined, read: undefined, failed: undefined })
  try {
    const { postId } = await adapter.request(req)
    update({ postId })
    const first = await adapter.read(postId).catch(() => null)
    if (first) update({ read: first })
  } catch (e) {
    update({ failed: e instanceof Error && e.message ? e.message : 'I couldn’t start this one.' })
  }
}

function Card({
  draft,
  platform,
  brandId,
  logo,
  colour,
  why,
  onRetry,
  onChange,
  onLike,
}: {
  draft: Draft
  platform: Platform
  brandId: string
  logo?: string
  colour?: string
  why: string
  onRetry: () => Promise<void>
  onChange: (note: string) => Promise<void>
  onLike: () => Promise<void>
}) {
  const [mode, set] = useState('')
  const [note, type] = useState('')
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const { format, read, failed, postId, req } = draft
  const view = read?.view
  const making = view?.state === 'being_made'
  const words = Boolean(read?.headline || read?.caption)
  const look = paint(colour)
  async function react(reason: string, avoid = false) {
    if (!postId) return
    wait(true)
    fail('')
    try {
      await remember(brandId, {
        kind: avoid ? 'rule' : 'lesson',
        polarity: avoid ? 'avoid' : 'do',
        statement: labels[format] + ' · ' + (req?.brief.topic || '') + ' · ' + reason,
        scope: { format, caption: read?.caption },
        evidence: [{ sourceType: 'reaction', sourceRef: postId, note: reason }],
      })
      // A liked sample stays on the calendar if onboarding runs again.
      if (!avoid) await onLike().catch(() => undefined)
      set('saved')
    } catch {
      fail('I couldn’t save that. Try again.')
    } finally {
      wait(false)
    }
  }
  async function rewrite() {
    const text = note.trim()
    if (!postId || !text) return
    wait(true)
    fail('')
    try {
      await onChange(text)
      void remember(brandId, {
        kind: 'lesson',
        polarity: 'do',
        statement: labels[format] + ' · ' + (req?.brief.topic || '') + ' · Change requested: ' + text,
        scope: { format },
        evidence: [{ sourceType: 'reaction', sourceRef: postId, note: text }],
      }).catch(() => undefined)
      set('rewriting')
      type('')
    } catch (e) {
      fail(e instanceof Error && e.message ? e.message : 'I couldn’t send that change. Try again.')
    } finally {
      wait(false)
    }
  }
  async function retry() {
    wait(true)
    fail('')
    try {
      await onRetry()
    } catch {
      fail('I couldn’t restart it. Try again in a minute.')
    } finally {
      wait(false)
    }
  }
  return (
    <article>
      <strong>{labels[format]}</strong>
      <p className="note">{notes[platform][format]}</p>
      {failed || view?.state === 'couldnt_finish' ? (
        <>
          <p role="alert">{failed || view?.plainError || 'I couldn’t finish this one.'}</p>
          <button disabled={busy} onClick={retry}>
            Try again
          </button>
          {error && <p role="alert">{error}</p>}
        </>
      ) : !words ? (
        <div className={'creative waiting ' + format} style={look}>
          <span>{making && view?.etaSeconds ? 'Writing this one. ' + eta(view.etaSeconds) : 'Writing this one now.'}</span>
        </div>
      ) : (
        <>
          <div className={'creative ' + format + (read?.image ? ' photo' : '')} style={look}>
            {read?.image && <img className="picture" src={read.image} alt="" />}
            {logo && <img className="logo" src={logo} alt="" />}
            {format === 'carousel' && read?.slides ? <span className="badge">1/{read.slides}</span> : null}
            {format === 'reel' && <span className="badge">Cover</span>}
            {read?.headline && <h3>{read.headline}</h3>}
            {making && (
              <span className="making">{mode === 'rewriting' ? 'Rewriting with your note…' : 'Making the picture…'}</span>
            )}
          </div>
          {read?.caption && <p className="caption">{read.caption}</p>}
          <small>{why}</small>
          <fieldset disabled={busy || making}>
            <div className="buttons">
              <button onClick={() => react("I'd post this")}>I’d post this</button>
              <button onClick={() => set('edit')}>Change something</button>
              <button onClick={() => set('reason')}>Not me</button>
            </div>
            {mode === 'edit' && (
              <>
                <Voice value={note} onChange={type} />
                <button className="primary" disabled={!note.trim()} onClick={rewrite}>
                  Rewrite it
                </button>
              </>
            )}
            {mode === 'reason' && (
              <div className="buttons">
                {['Too salesy', 'Too formal', 'Wrong topic', 'Not our look'].map((r) => (
                  <button key={r} onClick={() => react(r, true)}>
                    {r}
                  </button>
                ))}
              </div>
            )}
            {mode === 'saved' && <p>Got it. I’ll remember that.</p>}
            {error && <p role="alert">{error}</p>}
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
  understanding,
  onReady,
  onDone,
}: {
  brandId: string
  facts: Fact[]
  answers: Answers
  understanding?: Understanding
  onReady: () => void
  onDone: (tone: string[]) => void
}) {
  const [drafts, show] = useState<Draft[]>(() => FORMATS.map((format) => ({ format })))
  const rows = useRef<Draft[]>(FORMATS.map((format) => ({ format })))
  const adapterRef = useRef<FirstPostAdapter | null>(null)
  const started = useRef(false)
  const readyCalled = useRef(false)
  const platform: Platform = facts.find((f) => f.platform)?.platform || 'instagram'
  const patch = useCallback((format: Format, change: Partial<Draft>) => {
    rows.current = rows.current.map((d) => (d.format === format ? { ...d, ...change } : d))
    show(rows.current)
  }, [])
  // Make the three samples once. Re-renders must never start more posts: every post costs a picture.
  useEffect(() => {
    if (started.current) return
    started.current = true
    const adapter = (adapterRef.current ??= fake ? previewAdapter() : liveAdapter(brandId))
    void (async () => {
      // Running onboarding again replaces the earlier samples instead of stacking them on the calendar.
      await adapter.clear().catch(() => undefined)
      await Promise.allSettled(
        FORMATS.map((format) =>
          begin(adapter, makeBrief(brandId, platform, format, facts, answers, understanding), (c) => patch(format, c)),
        ),
      )
    })()
  }, [brandId, platform, facts, answers, understanding, patch])
  // Keep reading posts that are still being written or getting their picture.
  useEffect(() => {
    let polling = false
    const timer = setInterval(async () => {
      const adapter = adapterRef.current
      if (!adapter || polling) return
      const pending = rows.current.filter((d) => d.postId && !d.failed && (!d.read || !isSettled(d.read.view)))
      if (!pending.length) {
        if (!readyCalled.current && rows.current.every((d) => d.failed || (d.read && isSettled(d.read.view)))) {
          readyCalled.current = true
          onReady()
        }
        return
      }
      polling = true
      try {
        const reads = await Promise.all(
          pending.map(async (d) => ({ d, r: await adapter.read(d.postId!).catch(() => null) })),
        )
        for (const { d, r } of reads) if (r) patch(d.format, { read: r })
      } finally {
        polling = false
      }
    }, fake ? 250 : 2000)
    return () => clearInterval(timer)
  }, [onReady, patch])
  // After a retry or a change, show the card as busy straight away so polling picks it up again.
  const making = (d: Draft) => {
    const read = rows.current.find((r) => r.format === d.format)?.read
    if (read) patch(d.format, { read: { ...read, view: { ...read.view, state: 'being_made', plainError: undefined } } })
  }
  async function retry(d: Draft) {
    const adapter = adapterRef.current
    if (!adapter) return
    if (!d.postId) {
      const req = d.req || makeBrief(brandId, platform, d.format, facts, answers, understanding)
      await begin(adapter, req, (c) => patch(d.format, c))
      return
    }
    await adapter.retry(d.postId)
    making(d)
  }
  async function change(d: Draft, note: string) {
    const adapter = adapterRef.current
    if (!adapter || !d.postId) return
    await adapter.change(d.postId, note)
    making(d)
  }
  async function like(d: Draft) {
    if (d.postId) await adapterRef.current?.like(d.postId)
  }
  const written = drafts.every(
    (d) => d.failed || d.read?.headline || d.read?.caption || d.read?.view.state === 'couldnt_finish',
  )
  const usable = drafts.some((d) => d.read?.headline || d.read?.caption)
  const logo = facts.find((f) => f.type === 'Logo' && f.image)?.image
  const colour = facts.find((f) => f.type === 'Colour')?.value
  const audience = labelFor(understanding, 'audience', answers.audience)[0] || understanding?.who
  const voice = labelFor(understanding, 'voice', answers.voice)
  const why = (d: Draft) => {
    const topic = d.req?.brief.topic && inline(d.req.brief.topic)
    const reader = audience && inline(audience)
    if (topic && reader) return 'About ' + topic + ', written for ' + reader + '.'
    if (topic) return 'About ' + topic + '.'
    return ''
  }
  return (
    <>
      <h1>Here’s what I’d post this week.</h1>
      <p>
        Three drafts from what you told me. They sit on your calendar over the next few days. Nothing goes live
        unless you approve it.
      </p>
      <div className="cards" aria-live="polite">
        {drafts.map((d) => (
          <Card
            key={d.format}
            draft={d}
            platform={platform}
            brandId={brandId}
            logo={logo}
            colour={colour}
            why={why(d)}
            onRetry={() => retry(d)}
            onChange={(note) => change(d, note)}
            onLike={() => like(d)}
          />
        ))}
      </div>
      <button
        className="primary"
        disabled={!written || !usable}
        onClick={() => onDone(voice.length ? voice : understanding?.tone || [])}
      >
        {written ? 'Looks good. Next' : 'Writing your posts…'}
      </button>
    </>
  )
}
