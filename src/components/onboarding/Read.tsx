'use client'
// Keep remote source photos whole, including hosts that aren't on the Next image allowlist.
/* eslint-disable @next/next/no-img-element */
import { useEffect, useState, useRef, useCallback, useMemo } from 'react'
import { question, conflict, type Answers, type Key } from '@/lib/plan/questions'
import { basicUnderstanding, toQuestion, type AskKey, type Understanding } from '@/lib/plan/understanding'
import type { Fact } from '@/lib/plan/reader'
import type { OwnerQuestion } from '@/lib/v1/contract'
import type { CompetitorHandle } from '@/stores/brand'
import type { CompetitorPost } from '@/lib/competitors/data'
import { parallelCallWithOptions } from '@/lib/parallel-call'
import { scanCompetitors, findPages, type CompetitorScan } from './onboarding-api'
import { ask, api, fake, remember, revise } from './owner'
import { Voice } from './Voice'
import { pageLink } from '@/lib/competitors/scan'

export type Reading = {
  neverId?: string
  facts: Fact[]
  answers: Answers
  peers: CompetitorHandle[]
  understanding: Understanding
}
type Props = { id: string; url: string; name: string; done: (r: Reading) => void; onName?: (name: string) => void }

const ORDER: AskKey[] = ['goal', 'audience', 'push', 'proof', 'coming', 'voice', 'never', 'story']
const NOBODY = /^no one|^nobody|^none/i

/** One id per question per run: the same on every render, new each time onboarding runs. */
function questionId(run: string, key: Key) {
  const i = [...ORDER, 'competitor', 'conflict'].indexOf(key)
  return run.slice(0, 34) + i.toString(16).padStart(2, '0')
}

function One({
  q,
  index,
  total,
  onAnswer,
}: {
  q: OwnerQuestion
  index: number
  total: number
  onAnswer: (values: string[] | undefined, beliefId?: string) => void
}) {
  const [chosen, pick] = useState<string[]>([])
  const [text, type] = useState('')
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const own = text.trim()
  const values = [...chosen, ...(own ? [own] : [])]
  async function submit(skip = false) {
    wait(true)
    fail('')
    try {
      const beliefId = await ask(
        q,
        skip ? 'skipped' : 'answered',
        skip ? undefined : { values: chosen, text: own || undefined },
      )
      onAnswer(skip ? undefined : values, beliefId)
    } catch (e) {
      fail(e instanceof Error && e.message !== 'Could not save' ? e.message : 'I couldn’t save that answer.')
      wait(false)
    }
  }
  return (
    <section className="ask">
      <small className="progress">
        Question {index + 1} of {total}
      </small>
      <h2>{q.prompt}</h2>
      {q.why && <p className="why">{q.why}</p>}
      <fieldset disabled={busy}>
        {q.answers.length > 0 && (
          <div className="buttons options">
            {q.answers.map((a) => (
              <button
                key={a.value}
                aria-pressed={chosen.includes(a.value)}
                onClick={() =>
                  pick(
                    q.multi
                      ? chosen.includes(a.value)
                        ? chosen.filter((v) => v !== a.value)
                        : [...chosen, a.value]
                      : chosen[0] === a.value
                        ? []
                        : [a.value],
                  )
                }
              >
                {a.imageUrl && <img className="product" src={a.imageUrl} alt="" />}
                {a.label}
              </button>
            ))}
          </div>
        )}
        {q.allowVoice ? (
          <Voice value={text} onChange={type} />
        ) : (
          q.allowText && (
            <input
              value={text}
              maxLength={600}
              placeholder={q.answers.length ? 'Or add your own' : 'Your answer'}
              aria-label="Add your own"
              onChange={(e) => type(e.target.value)}
            />
          )
        )}
        <div className="buttons">
          <button className="primary" disabled={!values.length} onClick={() => submit()}>
            {busy ? 'Saving…' : error ? 'Try again' : 'Next'}
          </button>
          <button onClick={() => submit(true)}>Skip</button>
          {error && (
            <button className="link" onClick={() => onAnswer(values.length ? values : undefined)}>
              Carry on
            </button>
          )}
        </div>
        {error && (
          <p role="alert">
            {error} You can try again, or carry on and I’ll still use your answer for the first posts.
          </p>
        )}
      </fieldset>
    </section>
  )
}

type Line = { key: 'what' | 'who' | 'why' | 'proof' | 'voice'; label: string; value: string }
function Brief({ brandId, u, change }: { brandId: string; u: Understanding; change: (u: Understanding) => void }) {
  const [editing, edit] = useState<Line['key']>()
  const [draft, type] = useState('')
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const lines: Line[] = (
    [
      { key: 'what', label: 'What you do', value: u.what },
      { key: 'who', label: 'Who it’s for', value: u.who },
      { key: 'why', label: 'Why people pick you', value: u.why },
      { key: 'proof', label: 'What you can say', value: u.proof.join(' · ') },
      { key: 'voice', label: 'How you sound', value: u.voice },
    ] as Line[]
  ).filter((l) => l.value)
  async function keep(line: Line) {
    const value = draft.trim()
    if (!value) return
    wait(true)
    fail('')
    try {
      await remember(brandId, {
        kind: 'fact',
        polarity: 'neutral',
        statement: line.label + ': ' + value,
        scope: { onboarding: 'brief', field: line.key },
      })
      change({ ...u, [line.key]: line.key === 'proof' ? value.split(/\s*[·,;]\s*/).filter(Boolean) : value })
      edit(undefined)
    } catch {
      fail('I couldn’t save that. Try again.')
    } finally {
      wait(false)
    }
  }
  if (!lines.length)
    return (
      <>
        <h2>What I understood</h2>
        <p>I couldn’t read enough of your site to sum you up. Your answers will fill this in.</p>
      </>
    )
  return (
    <>
      <h2>What I understood</h2>
      <dl className="brief">
        {lines.map((line) => (
          <div key={line.key}>
            <dt>{line.label}</dt>
            {editing === line.key ? (
              <dd>
                <input
                  autoFocus
                  value={draft}
                  maxLength={300}
                  aria-label={line.label}
                  onChange={(e) => type(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void keep(line)}
                />
                <div className="buttons">
                  <button disabled={busy || !draft.trim()} onClick={() => keep(line)}>
                    {busy ? 'Saving…' : 'Save'}
                  </button>
                  <button className="link" onClick={() => edit(undefined)}>
                    Cancel
                  </button>
                </div>
                {error && <p role="alert">{error}</p>}
              </dd>
            ) : (
              <dd>
                {line.value}{' '}
                <button
                  className="link"
                  onClick={() => {
                    type(line.value)
                    edit(line.key)
                  }}
                >
                  Not right?
                </button>
              </dd>
            )}
          </div>
        ))}
      </dl>
    </>
  )
}

function samples(url: string): Fact[] {
  const rows: Fact[] = [
    { type: 'Name', value: 'Marlow', source: url },
    { type: 'Industry', value: 'Bakery', source: url },
    { type: 'Voice', value: 'Handmade for our neighbours every morning.', source: url },
    { type: 'Colour', value: '#c8553d', source: url },
    { type: 'Colour', value: '#2d3047', source: url },
    { type: 'Account', platform: 'instagram', value: 'https://www.instagram.com/marlow/', source: url },
  ]
  for (const [i, value] of ['Morning roast', 'Cold brew'].entries())
    rows.push({
      type: 'Product',
      value,
      productId: 'sample' + i,
      source: url,
      image: i ? '/sample/marlow/jar.jpg' : '/sample/marlow/roast.jpg',
    })
  if (url.includes('split.'))
    for (let i = 0; i < 6; i++)
      rows.push({ type: 'Caption', source: 'https://www.instagram.com/p/' + i, value: '20% off today ' + i })
  return rows.map((f) => ({ ...f, id: crypto.randomUUID() }))
}

// Local click tests only: what Claude's reading looks like for the sample bakery.
function sampleUnderstanding(name: string, facts: Fact[]): Understanding {
  const base = basicUnderstanding(name, facts)
  const chips = (labels: string[]) => labels.map((label) => ({ label, value: label }))
  return {
    ...base,
    source: 'claude',
    name: 'Marlow',
    industry: 'Neighbourhood bakery',
    what: 'A small bakery that bakes bread, pastries and coffee every morning.',
    who: 'People who live and work within a few streets.',
    why: 'Everything is baked on site before 7am, in small batches.',
    proof: ['Baked fresh every morning', 'Beans roasted nearby'],
    voice: 'Warm and plain, like a neighbour chatting at the counter.',
    tone: ['Warm', 'Plain', 'Proud'],
    sounds: ['Handmade for our neighbours every morning.'],
    asks: {
      ...base.asks,
      audience: {
        prompt: 'Who should Marlow’s posts reach first?',
        why: 'So I write for the people who walk in.',
        options: chips(['Office workers grabbing breakfast', 'Parents on the school run', 'Weekend regulars']),
      },
      push: {
        prompt: 'What should the first posts show?',
        why: 'I’ll start with these.',
        options: chips(['The 5am bake, start to finish', 'Why our morning roast tastes different', 'Cold brew for warm days']),
      },
    },
  }
}

export function Read({ id, url, name, done, onName }: Props) {
  const [facts, show] = useState<Fact[]>([])
  const [peers, keep] = useState<CompetitorHandle[]>([])
  const [empty, setEmpty] = useState(false)
  const [ready, finish] = useState(false)
  const [u, understand] = useState<Understanding>()
  const [answers, save] = useState<Answers>({})
  const [answered, advance] = useState<Key[]>([])
  const [error, fail] = useState('')
  const [neverId, recordNever] = useState<string>()
  const [pending, wait] = useState(false)
  const [run] = useState(() => crypto.randomUUID())
  const latest = useRef<Fact[]>([])
  useEffect(() => {
    latest.current = facts
  }, [facts])
  const host = useMemo(() => {
    try {
      return new URL(url).hostname.replace(/^www\./, '')
    } catch {
      return url
    }
  }, [url])
  const append = useCallback(
    (items: Fact[]) =>
      show((prev) => [
        ...new Map(
          [...prev, ...items].map((f) => [f.type + '|' + (f.type === 'Caption' ? f.source : f.value), f]),
        ).values(),
      ]),
    [],
  )
  // Read the pages: facts for the side panel and the brain, and the competitor scan.
  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    let active = true
    const stop = () => {
      controller.abort()
      if (active) finish(true)
    }
    const timer = setTimeout(stop, 44000)
    const read = async (part: string, source = url) => {
      const rows = await api<Fact[]>('read', { brandId: id, url: source, part }, signal)
      if (active && !signal.aborted) append(rows)
      return rows
    }
    async function scan() {
      const r: CompetitorScan = fake
        ? await scanCompetitors(id)
        : await parallelCallWithOptions('/api/onboarding/run', 'scanCompetitors', [id], { signal })
      if (!active || signal.aborted) return
      if (r.status === 'none' || r.status === 'failed' || (fake && url.includes('empty.'))) {
        setEmpty(true)
        return
      }
      const found = r.competitors.map((c) => ({
        ...c,
        id: crypto.randomUUID(),
        addedAt: new Date().toISOString(),
      }))
      keep(found)
      if (!fake)
        await Promise.allSettled(
          found
            .filter((c) => c.handles.instagram)
            .slice(0, 3)
            .map(async (c) => {
              const posts = await api<CompetitorPost[]>(
                'read',
                { brandId: id, part: 'peer', url: c.handles.instagram },
                signal,
              )
              if (active && !signal.aborted) keep((old) => old.map((p) => (p.id === c.id ? { ...p, posts } : p)))
            }),
        )
    }
    async function site() {
      const rows = await read('site')
      const profile = rows.find((f) => f.platform === 'instagram')
      if (profile) await read('social', profile.value)
    }
    const jobs: Promise<unknown>[] = [scan()]
    if (fake) append(samples(url))
    else jobs.push(site(), read('style'), read('feed'), read('products'))
    void Promise.allSettled(jobs).then(() => {
      if (active) {
        clearTimeout(timer)
        stop()
      }
    })
    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [id, url, append])
  // Claude reads the same pages and writes what it understood plus the questions to ask.
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 118000)
    void (async () => {
      const result = fake
        ? await new Promise<Understanding>((r) => setTimeout(() => r(sampleUnderstanding(name, latest.current)), 1200))
        : await api<{ understanding?: Understanding }>('understand', { brandId: id, url, name }, controller.signal)
            .then((r) => r.understanding)
            .catch(() => undefined)
      if (!active) return
      const final = result || basicUnderstanding(name, latest.current)
      understand(final)
      onName?.(final.name)
    })()
    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
    // onName only updates the header. Re-reading the site when it changes would waste a call.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, url, name])
  const keys: Key[] = u ? [...ORDER] : []
  if (u && ready && empty) keys.push('competitor')
  if (u && ready && conflict(facts)) keys.push('conflict')
  const field = keys.find((k) => !answered.includes(k))
  function questionFor(key: Key): OwnerQuestion {
    const qid = questionId(run, key)
    return key === 'conflict' ? { ...question(id, 'conflict', facts), id: qid } : toQuestion(id, key, u!, qid)
  }
  async function remove(f: Fact) {
    wait(true)
    try {
      if (f.id) await revise(f.id)
      if (f.productId)
        for (const linked of facts.filter((v) => v !== f && v.productId === f.productId))
          if (linked.id) await revise(linked.id)
      show((prev) => prev.filter((v) => v.id !== f.id && !(f.productId && v.productId === f.productId)))
    } catch {
      fail('I couldn’t remove that. Try again.')
    } finally {
      wait(false)
    }
  }
  async function begin() {
    if (!u) return
    wait(true)
    let competitors = peers
    const named = (answers.competitor || []).filter((who) => !NOBODY.test(who)).slice(0, 3)
    if (named.length)
      competitors = await Promise.all(
        named.map(async (who) => {
          const account = who.startsWith('@') ? pageLink('instagram', who) : null
          const found = account
            ? { name: who, handles: { instagram: account } }
            : await findPages(id, who).catch(() => null)
          return {
            ...found,
            name: who,
            handles: found?.handles || {},
            id: crypto.randomUUID(),
            addedAt: new Date().toISOString(),
          }
        }),
      )
    done({ facts, answers, peers: competitors, neverId, understanding: u })
  }
  const logo = facts.find((f) => f.type === 'Logo' && f.image)
  const colours = [...new Set(facts.filter((f) => f.type === 'Colour').map((f) => f.value))].slice(0, 6)
  const accounts = facts.filter((f) => f.type === 'Account' && f.platform)
  const products = facts.filter((f) => f.type === 'Product').slice(0, 6)
  return (
    <>
      <h1>Getting to know {u?.name || name}.</h1>
      <div className="reading">
        <div>
          {!u ? (
            <section>
              <h2>Reading {host}…</h2>
              <p>
                I’m reading your pages and writing a few questions about your business. This takes up to a minute.
              </p>
            </section>
          ) : field ? (
            <One
              key={field}
              q={questionFor(field)}
              index={answered.length}
              total={keys.length}
              onAnswer={(v, beliefId) => {
                if (field === 'never') recordNever(beliefId)
                if (v?.length) save((prev) => ({ ...prev, [field]: v }))
                advance((prev) => [...prev, field])
              }}
            />
          ) : ready ? (
            <section>
              <h2>Ready for a first look?</h2>
              <p>I’ll write three posts from what you told me. Nothing goes live.</p>
              <button disabled={pending} className="primary" onClick={begin}>
                {pending ? 'One moment…' : 'Show my first posts'}
              </button>
            </section>
          ) : (
            <section>
              <h2>Nearly done.</h2>
              <p>I’m finishing a look at similar brands.</p>
            </section>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
        <aside aria-live="polite">
          {u ? (
            <Brief brandId={id} u={u} change={understand} />
          ) : (
            <>
              <h2>What I’m finding</h2>
              <p>Your logo, colours and pages will show up here.</p>
            </>
          )}
          {(logo || colours.length > 0) && (
            <div className="finding look">
              {logo && <img src={logo.image} alt="Your logo" />}
              {colours.length > 0 && (
                <div className="swatches" aria-label="Your colours">
                  {colours.map((c) => (
                    <span key={c} title={c} style={{ background: c }} />
                  ))}
                </div>
              )}
            </div>
          )}
          {accounts.length > 0 && (
            <div className="finding">
              <div>
                <small>Your pages</small>
                {accounts.map((f) => (
                  <a key={f.id || f.value} target="_blank" rel="noreferrer" href={f.value}>
                    {f.platform}
                  </a>
                ))}
              </div>
            </div>
          )}
          {products.map((f) => (
            <div className="finding" key={f.id || f.value}>
              {f.image && <img src={f.image} alt="" />}
              <div>
                <small>Product</small>
                {f.value}
                <div className="buttons">
                  <button className="link" disabled={pending} onClick={() => remove(f)}>
                    Not right?
                  </button>
                </div>
              </div>
            </div>
          ))}
        </aside>
      </div>
    </>
  )
}
