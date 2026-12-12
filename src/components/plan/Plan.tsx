'use client'
import { useState, useEffect } from 'react'
import { useBrandStore } from '@/stores/brand'
import {
  type Seed,
  type Limits,
  formats,
  goals,
  names,
  networks,
  notes,
  issue,
  involvement,
  totals,
  suggest,
  recommend,
} from '@/lib/plan/model'
import type { BrandPlan, PlanPlatform, PostFormat } from '@/lib/v1/contract'
import { api, fake, sync, remember, revise } from '@/components/onboarding/owner'
import { findPages } from '@/components/onboarding/onboarding-api'
import { pageLink } from '@/lib/competitors/scan'
import { judgeAccount } from '@/lib/competitors/audit'
import { Connect } from './Connect'
import './plan.css'

type Props = { seed: Seed; finish?: (email: boolean) => Promise<void> }
type Loaded = { plan: BrandPlan | null; limits: Limits }
export function Plan({ seed, finish }: Props) {
  const [data, set] = useState<Loaded>()
  const [failed, fail] = useState(false)
  const id = seed.brandId
  useEffect(() => {
    let active = true
    const load = fake
      ? Promise.resolve({
          plan: JSON.parse(sessionStorage.getItem('plan:' + id) || 'null'),
          limits: { name: 'Starter', channels: 3, reelsPerMonth: 8, email: false },
        })
      : api<Loaded>('plan?brandId=' + encodeURIComponent(id))
    load
      .then((d) => {
        if (active) set(d)
      })
      .catch(() => {
        if (active) fail(true)
      })
    return () => {
      active = false
    }
  }, [id])
  if (!data)
    return failed ? (
      <p role="alert">
        I couldn’t load your plan. <button onClick={() => location.reload()}>Try again</button>
      </p>
    ) : (
      <p>I’m getting your plan. Give me a few seconds.</p>
    )
  return <Editor seed={seed} finish={finish} {...data} />
}
function Stepper({
  n,
  label,
  change,
  min = 0,
  max = 100,
}: {
  n: number
  label: string
  change: (delta: number) => void
  min?: number
  max?: number
}) {
  return (
    <span className="count">
      <button disabled={n <= min} aria-label={'Fewer ' + label} onClick={() => change(-1)}>
        −
      </button>
      <b>{n}</b>
      <button disabled={n >= max} aria-label={'More ' + label} onClick={() => change(1)}>
        +
      </button>
    </span>
  )
}
function Editor({ seed, plan, limits, finish }: Props & Loaded) {
  const [p, set] = useState(() => plan || suggest(seed, limits))
  const [peers, keep] = useState(seed.peers)
  const [editedPeers, mark] = useState(false)
  const [name, type] = useState('')
  const [busy, wait] = useState(false)
  const [message, say] = useState('')
  const t = totals(p.platforms)
  const error = issue(p, limits)
  const patch = (update: Partial<BrandPlan>) => {
    const next = { ...p, ...update }
    const reels = totals(next.platforms).reel / 4
    if (!reels) {
      next.clipsPerWeek = 0
      next.reelSource = 'photos'
    } else next.clipsPerWeek = Math.min(reels, next.clipsPerWeek)
    set(next)
    say('')
  }
  function change(row: PlanPlatform, delta: number, f: PostFormat) {
    patch({
      platforms: p.platforms.map((r) =>
        r === row
          ? { ...r, postsPerWeek: r.postsPerWeek + delta, split: { ...r.split, [f]: r.split[f] + delta } }
          : r,
      ),
    })
  }
  async function add() {
    wait(true)
    try {
      const value = name.trim()
      const instagram = /^@|instagram\.com\//i.test(value) ? pageLink('instagram', value) : null
      const found = instagram ? { name: value, handles: { instagram } } : await findPages(seed.brandId, value)
      mark(true)
      keep([
        ...peers,
        { ...(found || { name: value, handles: {} }), id: crypto.randomUUID(), addedAt: new Date().toISOString() },
      ])
      type('')
    } catch {
      say('I couldn’t find that account. Try its Instagram link.')
    } finally {
      wait(false)
    }
  }
  async function save() {
    if (error) return
    wait(true)
    say('')
    try {
      const { brandId } = p
      let email = false
      if (fake) sessionStorage.setItem('plan:' + brandId, JSON.stringify(p))
      else email = (await api<Loaded>('plan', p)).limits.email
      const store = useBrandStore.getState()
      const info = store.brands[brandId]?.brandInfo
      if (!info) throw Error()
      const now = new Date().toISOString()
      const competitorHandles = peers.map((c) => ({ ...c, approvedAt: c.approvedAt || now }))
      if (finish || editedPeers)
        store.setBrandInfoForBrand(brandId, {
          ...info,
          competitorHandles,
          ...(finish
            ? { platforms: p.platforms.map((r) => names[r.platform]), primaryGoals: [p.goalNote || goals[p.goal]] }
            : {}),
        })
      if (finish || editedPeers) await sync()
      if (seed.involvementId) await revise(seed.involvementId, 'Working together · ' + involvement[p.involvement])
      else if (!plan || p.involvement !== plan.involvement)
        await remember(brandId, {
          kind: 'user_preference',
          statement: involvement[p.involvement],
          scope: { field: 'involvement' },
        })
      if (finish) await finish(email)
      else say('Saved for the coming weeks. Approved posts stay as they are.')
    } catch {
      say('I couldn’t save everything. Try saving again.')
    } finally {
      wait(false)
    }
  }
  return (
    <div className="editor">
      <h1>Your plan.</h1>
      <p>
        {p.goalNote || goals[p.goal]} · {limits.name} · Up to {limits.channels} channels
      </p>
      <section>
        <h2>Who should I watch?</h2>
        <p>I’ll check the accounts you keep each week.</p>
        {peers.map((c) => (
          <div className="line" key={c.id}>
            <div>
              <b>{c.name}</b>
              <small>{c.why || c.website || c.handles.instagram}</small>
              {c.posts?.length ? (
                <small>
                  {c.posts.length} recent posts.{' '}
                  {judgeAccount({ side: 'competitor', name: c.name, platform: 'instagram' }, c.posts, new Date())
                    .tryThis[0] || 'I’ll keep watching for a pattern.'}
                </small>
              ) : null}
              {!Object.keys(c.handles).length && <small>I need a profile link to follow this one.</small>}
            </div>
            <button
              aria-label={'Remove ' + c.name}
              onClick={() => {
                mark(true)
                keep(peers.filter((v) => v !== c))
              }}
            >
              Remove
            </button>
          </div>
        ))}
        <div className="buttons">
          <input
            value={name}
            maxLength={80}
            aria-label="Competitor"
            placeholder="Name or @handle"
            onChange={(e) => type(e.target.value)}
          />
          <button disabled={busy || !name.trim()} onClick={add}>
            Add
          </button>
        </div>
      </section>
      <section>
        <h2>Where should I post?</h2>
        <p>
          {seed.linked.length
            ? 'I started with the accounts I found.'
            : 'I’d try Instagram first to show your work.'}
        </p>
        {networks.map((k) => {
          const row = p.platforms.find((r) => r.platform === k)
          const pick = recommend({ ...seed, goal: p.goal, peers }, k, limits.reelsPerMonth - t.reel)
          return (
            <div key={k}>
              <div className="line">
                <label>
                  <input
                    type="checkbox"
                    checked={!!row}
                    disabled={!row && p.platforms.length >= limits.channels}
                    onChange={() =>
                      patch({ platforms: row ? p.platforms.filter((r) => r !== row) : [...p.platforms, pick.row] })
                    }
                  />
                  {names[k]}
                </label>
                {row && <Connect brandId={p.brandId} platform={k} />}
              </div>
              {row && (
                <div className="mix">
                  <div className="line">
                    <b>Posts a week</b>
                    <Stepper
                      n={row.postsPerWeek}
                      min={1}
                      label={k + ' posts'}
                      change={(d) =>
                        change(row, d, d > 0 ? 'static' : formats.find((f) => row.split[f] > 0) || 'static')
                      }
                    />
                  </div>
                  <p>{pick.reason}</p>
                  {formats
                    .filter((f) => notes[k][f])
                    .map((f) => (
                      <div className="line" key={f}>
                        <div>
                          <b>{f[0].toUpperCase() + f.slice(1)}</b>
                          <small>{notes[k][f]}</small>
                        </div>
                        <Stepper
                          label={k + ' ' + f}
                          n={row.split[f]}
                          min={row.postsPerWeek === 1 ? row.split[f] : 0}
                          max={
                            row.postsPerWeek >= 100 || (f === 'reel' && t.reel + 4 > limits.reelsPerMonth)
                              ? row.split[f]
                              : 100
                          }
                          change={(d) => change(row, d, f)}
                        />
                      </div>
                    ))}
                </div>
              )}
            </div>
          )
        })}
      </section>
      <section>
        <h2>What should I talk about?</h2>
        <p>
          I’ve left room for useful tips alongside {p.pushProducts.length ? 'the topics you picked' : 'your work'}.
          Adjust the shares to add up to 100%.
        </p>
        {p.topicMix.map((v, i) => (
          <div key={i} className="line">
            <input
              aria-label={'Topic ' + (i + 1)}
              value={v.topic}
              onChange={(e) =>
                patch({ topicMix: p.topicMix.map((x) => (x === v ? { ...v, topic: e.target.value } : x)) })
              }
            />
            <label>
              <input
                type="number"
                min={0}
                max={100}
                aria-label={'Share ' + (i + 1)}
                value={v.share}
                onChange={(e) =>
                  patch({
                    topicMix: p.topicMix.map((x) => (x === v ? { ...v, share: Number(e.target.value) } : x)),
                  })
                }
              />
              %
            </label>
          </div>
        ))}
      </section>
      {!!t.reel && (
        <section>
          <h2>Where should the reels come from?</h2>
          <p>I can start with photos you already have.</p>
          <div className="buttons">
            {(['photos', 'own_clips', 'mixed'] as const).map((s, i) => (
              <button
                key={s}
                aria-pressed={p.reelSource === s}
                onClick={() => patch({ reelSource: s, clipsPerWeek: s === 'photos' ? 0 : t.reel / 4 })}
              >
                {['Photos', 'My clips', 'A mix'][i]}
              </button>
            ))}
          </div>
          {p.reelSource !== 'photos' && (
            <div className="line">
              <div>
                How many clips can you film a week?
                <small>10 to 15 seconds each. I’ll use photos for the rest.</small>
              </div>
              <Stepper
                n={p.clipsPerWeek}
                label="clips"
                max={t.reel / 4}
                change={(d) => patch({ clipsPerWeek: p.clipsPerWeek + d })}
              />
            </div>
          )}
        </section>
      )}
      <section>
        <h2>How do you want to work with me?</h2>
        <div className="buttons">
          {(Object.keys(involvement) as BrandPlan['involvement'][]).map((k) => (
            <button key={k} aria-pressed={p.involvement === k} onClick={() => patch({ involvement: k })}>
              {involvement[k]}
            </button>
          ))}
        </div>
      </section>
      <section aria-live="polite">
        <h2>{t.posts} posts in four weeks</h2>
        <p>
          {t.static} statics · {t.carousel} carousels · {t.reel} reels · {t.text} text posts
        </p>
        <p>
          {error ||
            'Fits ' +
              limits.name +
              ' (' +
              p.platforms.length +
              ' of ' +
              limits.channels +
              ' channels, ' +
              t.reel +
              ' of ' +
              limits.reelsPerMonth +
              ' reels a month).'}
        </p>
        <button className="primary" disabled={!!error || busy} onClick={save}>
          {busy ? 'Saving…' : finish ? 'Make my first month' : 'Save for the coming weeks'}
        </button>
        <p role="status">{message}</p>
      </section>
    </div>
  )
}
