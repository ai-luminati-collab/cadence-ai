'use client'

import { useState } from 'react'
import s from './review.module.css'

type Brief = { pillar: string; audience: string; hook: string; cta: string; visual: string }
type Slot = { topic: string; date: string; chatMonth: { purpose: string; rationale: string; brief?: Brief } }
type Strategy = { theme: string; channelJobs: string; moments: string[]; pillars: { name: string; why: string; audience: string }[] }
type Result = { caption: string; draft: string; draftSignature: string; checks: string[]; png?: string; photo?: boolean }
type Plan = { packet: string; signature: string; goal: string; slots: Slot[]; checks: string[]; strategy?: Strategy }
const usd = (value: number) => '$' + (value / 1_000_000).toFixed(4)

export function Review({ brandId }: { brandId: string }) {
  const [plan, setPlan] = useState<Plan>()
  const [results, setResults] = useState<Result[]>([])
  const [cost, setCost] = useState({ settled: 0, open: 0 })
  const [working, setWorking] = useState('')
  const [error, setError] = useState('')
  async function call(body: object) {
    const response = await fetch('/api/gist-review', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brandId, ...body }) })
    const data = await response.json()
    setCost(current => ({ settled: current.settled + (data.settled || 0), open: current.open + (data.open || 0) }))
    if (!response.ok) throw Error(data.error || 'The preview could not finish this step.')
    return data
  }
  async function run() {
    if (working || error) return
    try {
      if (!plan) {
        setWorking('Reading Gist and drafting the Brand Kit and calendar…')
        const data = await call({ step: 0 })
        const { posts, kit } = JSON.parse(data.packet)
        setPlan({ packet: data.packet, signature: data.signature, goal: data.goal, slots: posts, strategy: data.strategy,
          checks: kit.sections.flatMap((section: { items: { review: boolean; detail: string }[] }) =>
            section.items.filter(item => item.review).map(item => item.detail)) })
        return
      }
      // Each part runs once. A caption whose picture fails stays on the page and is not retried.
      const step = results.length + 1
      setWorking('Writing and checking post ' + step + ' of 8…')
      const written: Result = await call({ step, stage: 'caption', packet: plan.packet, signature: plan.signature })
      setResults(current => [...current, written])
      setWorking('Designing post ' + step + ' of 8…')
      const picture = await call({ step, stage: 'picture', packet: plan.packet, signature: plan.signature,
        draft: written.draft, draftSignature: written.draftSignature })
      setResults(current => current.map((row, i) => i === step - 1
        ? { ...row, png: picture.png, photo: picture.photo, checks: [...new Set([...row.checks, ...picture.checks])] } : row))
    } catch (issue) {
      setError(issue instanceof Error && issue.name === 'Error' ? issue.message : 'Connection interrupted. Check the usage ledger before retrying.')
    } finally { setWorking('') }
  }
  return <main className={s.page}>
    <small>Gist · Private review · Publishing off</small>
    <h1>{plan ? plan.goal : 'Draft a month for Gist'}</h1>
    <p>Two Instagram stills a week for four weeks. Drafts stay in this tab. Save the images you want before closing it.</p>
    <p>{results.filter(row => row.png).length} of 8 rendered · {usd(cost.settled)} settled · {usd(cost.open)} reserved</p>
    {plan?.strategy && <section>
      <p>{plan.strategy.theme}</p>
      {plan.strategy.pillars.map(pillar => <p key={pillar.name}>{pillar.name}: {pillar.why} For {pillar.audience}.</p>)}
    </section>}
    {plan && plan.checks.length > 0 && <details><summary>{plan.checks.length} Brand Kit details to check</summary>
      {plan.checks.map((check, i) => <p key={i}>{check}</p>)}</details>}
    {!brandId ? <p role="alert">Open this page with the Gist brand ID.</p> : error ? <p role="alert">{error}</p>
      : (working || results.length < 8) && <button type="button" disabled={!!working} onClick={run}>
        {working || (plan ? 'Make post ' + (results.length + 1) : 'Draft the calendar')}
      </button>}
    <section aria-live="polite">
      {plan?.slots.map((slot, i) => {
        const result = results[i]
        const src = result?.png && 'data:image/png;base64,' + result.png
        return <article key={slot.date + i}>
          <small>{slot.date} · {slot.chatMonth.purpose}{slot.chatMonth.brief && ' · ' + slot.chatMonth.brief.pillar}</small>
          <h2>{slot.topic}</h2>
          <p>{slot.chatMonth.rationale}</p>
          {result && <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {src && <img src={src} alt={slot.topic} />}
            <p>{result.caption}</p>
            {src && <small>{result.photo ? 'GPT Image 2 base · Claude design' : 'Claude design'}
              {result.checks.length > 0 && ' · Check ' + result.checks.join(', ')}</small>}
            {src && <a download={'gist-' + slot.date + '.png'} href={src}>Save image</a>}
          </>}
        </article>
      })}
    </section>
  </main>
}
