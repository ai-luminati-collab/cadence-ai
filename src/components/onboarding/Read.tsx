'use client'
// Keep remote source photos whole, including hosts that aren't on the Next image allowlist.
/* eslint-disable @next/next/no-img-element */
import { useEffect, useState, useRef, useCallback } from 'react'
import { question, conflict, type Answers, type Key } from '@/lib/plan/questions'
import type { Fact } from '@/lib/plan/reader'
import type { CompetitorHandle } from '@/stores/brand'
import type { CompetitorPost } from '@/lib/competitors/data'
import { parallelCallWithOptions } from '@/lib/parallel-call'
import { scanCompetitors, findPages, type CompetitorScan } from './onboarding-api'
import { ask, api, fake, revise } from './owner'
import { Voice } from './Voice'
import { Connect } from '@/components/plan/Connect'
import { pageLink } from '@/lib/competitors/scan'

export type Reading = { neverId?: string; facts: Fact[]; answers: Answers; peers: CompetitorHandle[] }
type Props = { id: string; url: string; name: string; done: (r: Reading) => void }
function One({
  id,
  field,
  facts,
  answer,
}: {
  id: string
  field: Key
  facts: Fact[]
  answer: (v?: string[], beliefId?: string) => void
}) {
  const [q] = useState(() => question(id, field, facts))
  const [chosen, pick] = useState<string[]>([])
  const [text, type] = useState('')
  const [error, fail] = useState(false)
  const [busy, wait] = useState(false)
  const opening = useRef<Promise<string | undefined> | null>(null)
  useEffect(() => {
    opening.current ??= ask(q, 'open')
    void opening.current.catch(() => fail(true))
  }, [q])
  async function submit(skip = false) {
    wait(true)
    try {
      if (error) opening.current = ask(q, 'open')
      await opening.current
      const extra = text.trim()
      const valid = chosen.filter(
        (v) =>
          field !== 'push' ||
          !q.answers.find((a) => a.value === v)?.imageUrl ||
          facts.some(
            (f) =>
              (f.type === 'Product' && f.value.split(' · ')[0] === v) ||
              (f.type === 'Caption' && f.value.slice(0, 70) === v),
          ),
      )
      const beliefId = await ask(
        q,
        skip ? 'skipped' : 'answered',
        skip ? undefined : { values: valid, text: extra || undefined },
      )
      answer(skip ? undefined : [...valid, ...(extra ? [extra] : [])], beliefId)
    } catch {
      fail(true)
      wait(false)
    }
  }
  return (
    <section>
      <h2>{q.prompt}</h2>
      <fieldset disabled={busy}>
        <div className="buttons">
          {q.answers
            .filter((a) => field !== 'push' || !a.imageUrl || facts.some((f) => f.image === a.imageUrl))
            .map((a) => (
              <button
                key={a.value}
                aria-pressed={chosen.includes(a.value)}
                onClick={() => {
                  pick(
                    q.multi
                      ? chosen.includes(a.value)
                        ? chosen.filter((v) => v !== a.value)
                        : [...chosen, a.value]
                      : [a.value],
                  )
                  if (!q.multi) type('')
                }}
              >
                {a.imageUrl && <img className="product" src={a.imageUrl} alt="" />}
                {a.label}
              </button>
            ))}
        </div>
        {q.allowVoice ? (
          <Voice
            value={text}
            onChange={(s) => {
              pick([])
              type(s)
            }}
          />
        ) : (
          q.allowText && (
            <input
              value={text}
              maxLength={400}
              placeholder="Add your own"
              aria-label="Add your own"
              onChange={(e) => {
                if (!q.multi) pick([])
                type(e.target.value)
              }}
            />
          )
        )}
        <div className="buttons">
          <button className="primary" disabled={!chosen.length && !text.trim()} onClick={() => submit()}>
            {busy ? 'Saving…' : 'Next'}
          </button>
          <button onClick={() => submit(true)}>Skip</button>
        </div>
        {error && <p role="alert">I couldn’t save the question. Try again.</p>}
      </fieldset>
    </section>
  )
}
function samples(url: string): Fact[] {
  const rows: Fact[] = [
    { type: 'Name', value: 'Marlow', source: url },
    { type: 'Industry', value: 'Bakery', source: url },
    { type: 'Voice', value: 'Handmade for our neighbours every morning.', source: url },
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
export function Read({ id, url, name, done }: Props) {
  const [facts, show] = useState<Fact[]>([])
  const [peers, keep] = useState<CompetitorHandle[]>([])
  const [empty, setEmpty] = useState(false)
  const [ready, finish] = useState(false)
  const [products, loaded] = useState(false)
  const [answers, save] = useState<Answers>({})
  const [answered, advance] = useState<Key[]>([])
  const [error, fail] = useState('')
  const [neverId, recordNever] = useState<string>()
  const [pending, wait] = useState(false)
  const connectedProfile = useRef('')
  const ig = pageLink('instagram', url)
  const append = useCallback(
    (items: Fact[]) =>
      show((prev) => [
        ...new Map(
          [...prev, ...items].map((f) => [f.type + '|' + (f.type === 'Caption' ? f.source : f.value), f]),
        ).values(),
      ]),
    [],
  )
  const linked = useCallback(
    (profile: string) => {
      if (connectedProfile.current === profile) return
      connectedProfile.current = profile
      if (!fake)
        void api<Fact[]>('read', { brandId: id, part: 'social', url: profile })
          .then(append)
          .catch(() => fail('I couldn’t read Instagram. Check the link.'))
    },
    [id, append],
  )
  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    let active = true
    const stop = () => {
      controller.abort()
      if (active) {
        finish(true)
        loaded(true)
      }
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
      if (r.status === 'none' || (fake && url.includes('empty.'))) {
        setEmpty(true)
        return
      }
      if (r.status === 'failed') {
        fail('I couldn’t check similar brands. You can add them to your plan.')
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
    if (fake) {
      append(samples(url))
      loaded(true)
    } else if (ig) jobs.push(read('social', ig).finally(() => loaded(true)))
    else
      jobs.push(
        site(),
        read('style'),
        Promise.allSettled(
          ['feed', 'products'].map(async (part) => {
            const rows = await read(part)
            if (rows.length && active) loaded(true)
          }),
        ).finally(() => {
          if (active) loaded(true)
        }),
      )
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
  }, [id, url, ig, append])
  const keys: Key[] = ['goal', 'push', 'never', 'story']
  if (ready && empty) keys.push('competitor')
  if (ready && conflict(facts)) keys.push('conflict')
  const field = keys.find((k) => !answered.includes(k))
  async function remove(f: Fact) {
    wait(true)
    try {
      if (f.id) await revise(f.id)
      if (f.productId)
        for (const linked of facts.filter((v) => v !== f && v.productId === f.productId))
          if (linked.id) await revise(linked.id)
      show((prev) => prev.filter((v) => v.id !== f.id && !(f.productId && v.productId === f.productId)))
      if (f.productId) save({ ...answers, push: answers.push?.filter((v) => v !== f.value.split(' · ')[0]) })
    } catch {
      fail('I couldn’t remove that. Try again.')
    } finally {
      wait(false)
    }
  }
  async function begin() {
    wait(true)
    const who = answers.competitor?.[0]
    let competitors = peers
    if (who && !['Local shops', 'Online stores', 'No one in particular'].includes(who)) {
      const account = who.startsWith('@') ? pageLink('instagram', who) : null
      const found = account
        ? { name: who, handles: { instagram: account } }
        : await findPages(id, who).catch(() => null)
      competitors = [
        {
          ...found,
          name: who,
          handles: found?.handles || {},
          id: crypto.randomUUID(),
          addedAt: new Date().toISOString(),
        },
      ]
    }
    done({ facts, answers, peers: competitors, neverId })
  }
  return (
    <>
      <h1>Getting to know {facts.find((f) => f.type === 'Name')?.value || name}.</h1>
      {ig && <Connect platform="instagram" brandId={id} onLinked={linked} />}
      <div className="reading">
        <div>
          {field && (field !== 'push' || products) ? (
            <One
              key={field}
              id={id}
              field={field}
              facts={facts}
              answer={(v, beliefId) => {
                if (field === 'never') recordNever(beliefId)
                if (v) save({ ...answers, [field]: v })
                advance([...answered, field])
              }}
            />
          ) : ready ? (
            <section>
              <h2>Ready for a first look?</h2>
              <button disabled={pending} className="primary" onClick={begin}>
                Show my posts
              </button>
            </section>
          ) : (
            <p>I’m reading your pages. This takes up to 45 seconds.</p>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
        <aside aria-live="polite">
          <h2>What I found</h2>
          {!ready && <p>I’ll spend up to 45 seconds on this.</p>}
          {ready && !facts.length && <p>I couldn’t read those pages. You can still start with your answers.</p>}
          {facts
            .filter((f) => f.type !== 'Photo')
            .map((f) => (
              <div className="finding" key={f.id}>
                {f.image && <img src={f.image} alt={f.type} />}
                <div>
                  <small>{f.type}</small>
                  {f.type !== 'Logo' && f.value}
                  <div className="buttons">
                    <a target="_blank" rel="noreferrer" href={f.source}>
                      Source
                    </a>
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
