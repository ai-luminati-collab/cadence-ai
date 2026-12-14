'use client'

import { useEffect, useState } from 'react'
import s from './review.module.css'

type Brief = { pillar: string; audience: string; hook: string; cta: string; visual: string }
type Slot = { topic: string; date: string; chatMonth: { purpose: string; rationale: string; brief?: Brief } }
type Strategy = { theme: string; channelJobs: string; moments: string[]; pillars: { name: string; why: string; audience: string }[] }
type Plan = { packet: string; signature: string; goal: string; slots: Slot[]; checks: string[]; strategy?: Strategy }
// One row per post. A part that worked is never run again; a failed part may be tried once more.
type Row = {
  caption?: string; draft?: string; draftSignature?: string; image?: string; photo?: boolean; checks: string[];
  error?: string; tries: { caption: number; picture: number }
}
const usd = (value: number) => '$' + (value / 1_000_000).toFixed(2)
const message = (issue: unknown) => issue instanceof Error && issue.name === 'Error'
  ? issue.message : 'The connection dropped. This step may still have been charged.'

export function Review({ brandId }: { brandId: string }) {
  const [plan, setPlan] = useState<Plan>()
  const [rows, setRows] = useState<Row[]>([])
  const [cost, setCost] = useState({ settled: 0, open: 0 })
  const [budget, setBudget] = useState<{ room: number; left: number }>()
  const [working, setWorking] = useState('')
  const [error, setError] = useState('')

  // A free check on opening: the right brand, its owner, and the budget left. Nothing is spent.
  useEffect(() => {
    if (!brandId) return
    let live = true
    fetch('/api/gist-review', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brandId, step: 0, check: true }) })
      .then(response => response.json().then(data => ({ ok: response.ok, data })))
      .then(({ ok, data }) => {
        if (!live) return
        if (ok) setBudget({ room: data.room, left: data.left })
        else setError(data.error || 'The review could not open.')
      })
      .catch(() => { if (live) setError('The review could not open. Reload the page.') })
    return () => { live = false }
  }, [brandId])

  async function call(body: object) {
    const response = await fetch('/api/gist-review', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brandId, ...body }) })
    const data = await response.json()
    setCost(current => ({ settled: current.settled + (data.settled || 0), open: current.open + (data.open || 0) }))
    if (typeof data.room === 'number' && typeof data.left === 'number') setBudget({ room: data.room, left: data.left })
    if (!response.ok) throw Error(data.error || 'The preview could not finish this step.')
    return data
  }

  async function draftPlan() {
    if (working) return
    setError('')
    setWorking('Reading Gist and drafting the Brand Kit and calendar…')
    try {
      const data = await call({ step: 0 })
      const { posts, kit } = JSON.parse(data.packet)
      setPlan({ packet: data.packet, signature: data.signature, goal: data.goal, slots: posts, strategy: data.strategy,
        checks: kit.sections.flatMap((section: { items: { review: boolean; detail: string }[] }) =>
          section.items.filter(item => item.review).map(item => item.detail)) })
    } catch (issue) {
      setError(message(issue))
    } finally { setWorking('') }
  }

  async function makePost(step: number, row: Row) {
    if (!plan || working) return
    const update = (change: Partial<Row>) => setRows(current => current.map((item, i) => i === step - 1 ? { ...item, ...change } : item))
    let current: Row = { ...row, error: undefined }
    update({ error: undefined })
    try {
      if (!current.draft) {
        setWorking('Writing and checking post ' + step + ' of 8…')
        const attempt = current.tries.caption
        current = { ...current, tries: { ...current.tries, caption: attempt + 1 } }
        update({ tries: current.tries })
        const written = await call({ step, stage: 'caption', attempt, packet: plan.packet, signature: plan.signature })
        current = { ...current, caption: written.caption, draft: written.draft, draftSignature: written.draftSignature, checks: written.checks }
        update(current)
      }
      setWorking('Designing post ' + step + ' of 8…')
      const attempt = current.tries.picture
      current = { ...current, tries: { ...current.tries, picture: attempt + 1 } }
      update({ tries: current.tries })
      const picture = await call({ step, stage: 'picture', attempt, packet: plan.packet, signature: plan.signature,
        draft: current.draft, draftSignature: current.draftSignature })
      update({ image: picture.image, photo: picture.photo, checks: [...new Set([...current.checks, ...picture.checks])] })
    } catch (issue) {
      update({ error: message(issue) })
    } finally { setWorking('') }
  }

  function nextPost() {
    if (!plan || working || rows.length >= 8) return
    const row: Row = { checks: [], tries: { caption: 0, picture: 0 } }
    setRows(current => [...current, row])
    return makePost(rows.length + 1, row)
  }

  return <main className={s.page}>
    <small>Gist · Private review · Publishing off</small>
    <h1>{plan ? plan.goal : 'Draft a month for Gist'}</h1>
    <p>Two Instagram stills a week for four weeks. Drafts stay in this tab. Save the images you want before closing it.</p>
    <p>{rows.filter(row => row.image).length} of 8 made · {usd(cost.settled)} spent · {usd(cost.open)} held for photos
      {budget && ' · ' + usd(Math.max(0, budget.left)) + ' left of the $13.50 test'}</p>
    {budget && budget.room < budget.left && <p role="alert">
      Your account has {usd(Math.max(0, budget.room))} left of BLANC’s $30 for this month, so the test may stop before the end.</p>}
    {plan?.strategy && <section>
      <p>{plan.strategy.theme}</p>
      {plan.strategy.pillars.map(pillar => <p key={pillar.name}>{pillar.name}: {pillar.why} For {pillar.audience}.</p>)}
      {plan.strategy.moments.length > 0 && <p>Moments: {plan.strategy.moments.join('; ')}</p>}
    </section>}
    {plan && plan.checks.length > 0 && <details><summary>{plan.checks.length} Brand Kit details to check</summary>
      {plan.checks.map((check, i) => <p key={i}>{check}</p>)}</details>}
    {!brandId ? <p role="alert">Open this page with the Gist brand ID.</p> : error && <p role="alert">{error}</p>}
    {working && <p aria-live="polite">{working}</p>}
    {brandId && !plan && budget && <button type="button" disabled={!!working} onClick={draftPlan}>
      {error ? 'Try the calendar again' : 'Draft the calendar'}</button>}
    {plan && rows.length < 8 && <button type="button" disabled={!!working} onClick={nextPost}>Make post {rows.length + 1}</button>}
    <section aria-live="polite">
      {plan?.slots.map((slot, i) => {
        const row = rows[i]
        const retry = row?.error && (row.draft ? row.tries.picture < 2 : row.tries.caption < 2)
        return <article key={slot.date + i}>
          <small>{slot.date} · {slot.chatMonth.purpose}{slot.chatMonth.brief && ' · ' + slot.chatMonth.brief.pillar}</small>
          <h2>{slot.topic}</h2>
          <p>{slot.chatMonth.rationale}</p>
          {row?.image && <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={row.image} alt={slot.topic} />
            <small>{row.photo ? 'GPT Image 2 base · Claude design' : 'Claude design'}
              {row.checks.length > 0 && ' · Check ' + row.checks.join(', ')}</small>
            <a download={'gist-' + slot.date + (row.image.startsWith('data:image/jpeg') ? '.jpg' : '.png')} href={row.image}>Save image</a>
          </>}
          {row?.caption && <p>{row.caption}</p>}
          {row?.error && <p role="alert">{row.error}</p>}
          {retry && <button type="button" disabled={!!working} onClick={() => makePost(i + 1, row)}>
            {row.draft ? 'Try the picture again' : 'Try this post again'}</button>}
        </article>
      })}
    </section>
  </main>
}
