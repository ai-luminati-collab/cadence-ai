'use client'

import { useState } from 'react'
import s from './review.module.css'

type Slot = { topic: string; date: string; chatMonth: { purpose: string; rationale: string } }
type Receipt = { settled: number; open: number; photo: boolean }
type Result = Receipt & { caption: string; png: string; checks: string[] }
type Plan = { packet: string; signature: string; goal: string; slots: Slot[]; checks: string[] }
const usd = (value: number) => '$' + (value / 1_000_000).toFixed(4)

export function Review({ brandId }: { brandId: string }) {
  const [plan, setPlan] = useState<Plan>()
  const [results, setResults] = useState<Result[]>([])
  const [cost, setCost] = useState({ settled: 0, open: 0 })
  const [working, setWorking] = useState('')
  const [error, setError] = useState('')
  async function run() {
    if (working || error) return
    const step = plan ? results.length + 1 : 0
    setWorking(step ? 'Writing, checking and designing post ' + step + ' of 8…' : 'Reading Gist and drafting the Brand Kit and calendar…')
    try {
      const response = await fetch('/api/gist-review', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId, step, packet: plan?.packet, signature: plan?.signature }) })
      const data = await response.json()
      setCost(current => ({ settled: current.settled + (data.settled || 0), open: current.open + (data.open || 0) }))
      if (!response.ok) throw Error(data.error || 'The preview could not finish this step.')
      if (step === 0) {
        const { posts, kit } = JSON.parse(data.packet)
        setPlan({ packet: data.packet, signature: data.signature, goal: data.goal, slots: posts,
          checks: kit.sections.flatMap((section: { items: { review: boolean; detail: string }[] }) =>
            section.items.filter(item => item.review).map(item => item.detail)) })
      } else {
        setResults(current => [...current, data])
      }
    } catch (issue) {
      setError(issue instanceof Error && issue.name === 'Error' ? issue.message : 'Connection interrupted. Check the usage ledger before retrying.')
    } finally { setWorking('') }
  }
  return <main className={s.page}>
    <small>Gist · Private review · Publishing off</small>
    <h1>{plan ? plan.goal : 'Draft a month for Gist'}</h1>
    <p>Two Instagram stills a week for four weeks. Drafts stay in this tab. Save the images you want before closing it.</p>
    <p>{results.length} of 8 rendered · {usd(cost.settled)} settled · {usd(cost.open)} reserved</p>
    {plan && plan.checks.length > 0 && <details><summary>{plan.checks.length} Brand Kit details to check</summary>
      {plan.checks.map((check, i) => <p key={i}>{check}</p>)}</details>}
    {!brandId ? <p role="alert">Open this page with the Gist brand ID.</p> : error ? <p role="alert">{error}</p>
      : results.length < 8 && <button type="button" disabled={!!working} onClick={run}>
        {working || (plan ? 'Make post ' + (results.length + 1) : 'Draft the calendar')}
      </button>}
    <section aria-live="polite">
      {plan?.slots.map((slot, i) => {
        const result = results[i]
        const src = result && 'data:image/png;base64,' + result.png
        return <article key={slot.date + i}>
          <small>{slot.date} · {slot.chatMonth.purpose}</small>
          <h2>{slot.topic}</h2>
          <p>{slot.chatMonth.rationale}</p>
          {result && <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={slot.topic} />
            <p>{result.caption}</p>
            <small>{result.photo ? 'GPT Image 2 base · Claude design' : 'Claude design'}
              {result.checks.length > 0 && ' · Check ' + result.checks.join(', ')}</small>
            <a download={'gist-' + slot.date + '.png'} href={src}>Save image</a>
          </>}
        </article>
      })}
    </section>
  </main>
}
