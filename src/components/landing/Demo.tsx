'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'

/** A sample month the visitor can work through. Every step mirrors a step in the product. */

type FactState = 'open' | 'in' | 'out'
const FACTS = [
  { text: 'Roasts every Tuesday and ships the same day.', from: 'marlowcoffee.example, About page' },
  { text: 'Sells whole beans and ground coffee, no pods.', from: 'The shop page' },
  { text: 'Ships to 12 countries.', from: 'Found once, on a 2021 press page' },
]

const PILLARS = [
  { name: 'Proof', line: 'Real orders, real roasts and the mistakes we made.', colour: 'blue' },
  { name: 'Craft', line: 'How the coffee is made, in plain words.', colour: 'tomato' },
  { name: 'People', line: 'The team and the customers behind it.', colour: 'pine' },
]

type DayStatus = 'approved' | 'drafted' | 'check' | 'planned' | 'blank'
const STATUS_WORD: Record<DayStatus, string> = {
  approved: 'Approved',
  drafted: 'Drafted',
  check: 'Needs a check',
  planned: 'Planned',
  blank: 'Blank',
}
const DAYS: Record<number, { where: string; line: string; status: DayStatus }> = {
  3: { where: 'Instagram carousel', line: 'Five ways to ruin a good coffee bean.', status: 'approved' },
  4: { where: 'LinkedIn text', line: 'We roast on Tuesdays and ship the same day.', status: 'approved' },
  6: { where: 'Instagram static', line: 'The grinder is the first thing to upgrade.', status: 'drafted' },
  7: { where: 'Facebook text', line: 'Saturday tasting at the roastery, 10 to 1.', status: 'approved' },
  10: { where: 'LinkedIn carousel', line: 'What a small roaster learned from three years of returns.', status: 'check' },
  12: { where: 'Instagram static', line: 'Washed or natural? Pick one and we will explain.', status: 'drafted' },
  13: { where: 'LinkedIn text', line: 'Why we stopped selling the 1 kg bag.', status: 'planned' },
  15: { where: 'Instagram carousel', line: 'Our roast dates, explained on one slide.', status: 'planned' },
  18: { where: 'LinkedIn text', line: 'The email that made us change our packaging.', status: 'planned' },
  20: { where: 'Facebook text', line: 'Meet Ana, who has cupped every batch since May.', status: 'planned' },
  22: { where: 'Any platform', line: 'Still blank. Yours to decide.', status: 'blank' },
  25: { where: 'Instagram carousel', line: 'A grind size for every brewer you own.', status: 'planned' },
  27: { where: 'LinkedIn text', line: 'What one bad harvest did to our prices.', status: 'planned' },
}

const STEPS = [
  { name: 'Confirm the facts', line: 'Blanc reads the website and lists what it found. You keep it or throw it out.' },
  { name: 'Shape the strategy', line: 'It proposes what to talk about and how much. Move a pillar and the rest follow.' },
  { name: 'Read the calendar', line: 'One tile per post, with a platform, a format and an idea.' },
  { name: 'Check and approve', line: 'Every claim is compared with your facts. Nothing is approved for you.' },
]

function rebalance(values: number[], index: number, next: number): number[] {
  const out = [...values]
  out[index] = next
  const others = [0, 1, 2].filter((i) => i !== index)
  const left = 100 - next
  const sum = others.reduce((t, i) => t + values[i], 0) || 1
  out[others[0]] = Math.round((left * values[others[0]]) / sum / 5) * 5
  out[others[1]] = left - out[others[0]]
  return out
}

function Facts({ facts, set, go }: { facts: FactState[]; set: (i: number, s: FactState) => void; go: () => void }) {
  const done = facts.every((f) => f !== 'open')
  const open = facts.filter((f) => f === 'open').length
  return (
    <>
      <ul className="d-facts">
        {FACTS.map((f, i) => (
          <li key={f.text} data-state={facts[i]}>
            <div>
              <b>{f.text}</b>
              <small>{f.from}</small>
            </div>
            <div className="d-choice" role="group" aria-label={f.text}>
              <button type="button" aria-pressed={facts[i] === 'in'} onClick={() => set(i, 'in')}>
                Confirm
              </button>
              <button type="button" aria-pressed={facts[i] === 'out'} onClick={() => set(i, 'out')}>
                Throw out
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div className="d-foot">
        <span aria-live="polite">{done ? 'Every fact has an answer.' : `${open} ${open === 1 ? 'fact needs' : 'facts need'} your answer.`}</span>
        <button type="button" className="s-btn" disabled={!done} onClick={go}>
          Build the strategy
        </button>
      </div>
    </>
  )
}

function Strategy({ mix, setMix, go }: { mix: number[]; setMix: (m: number[]) => void; go: () => void }) {
  return (
    <>
      <div className="d-mix" aria-hidden="true">
        {PILLARS.map((p, i) => (
          <span key={p.name} className={`c-${p.colour}`} style={{ flexGrow: mix[i] }} />
        ))}
      </div>
      <div className="d-pillars">
        {PILLARS.map((p, i) => (
          <div key={p.name} className="d-pillar">
            <output>{mix[i]}%</output>
            <label htmlFor={`pillar-${i}`}>
              <b>{p.name}</b>
              <small>{p.line}</small>
            </label>
            <input
              id={`pillar-${i}`}
              type="range"
              min={10}
              max={70}
              step={5}
              value={mix[i]}
              className={`c-${p.colour}`}
              onChange={(e) => setMix(rebalance(mix, i, Number(e.target.value)))}
            />
          </div>
        ))}
      </div>
      <div className="d-foot">
        <span>Pillars always add up to 100%.</span>
        <button type="button" className="s-btn" onClick={go}>
          Plan the month
        </button>
      </div>
    </>
  )
}

function Month({ day, setDay, go }: { day: number; setDay: (d: number) => void; go: () => void }) {
  const d = DAYS[day]
  return (
    <>
      <div className="d-month">
        {Array.from({ length: 30 }, (_, i) => i + 1).map((n) => {
          const p = DAYS[n]
          return p ? (
            <button
              key={n}
              type="button"
              className={`d-day st-${p.status}`}
              aria-pressed={n === day}
              aria-label={`Day ${n}, ${p.where}, ${STATUS_WORD[p.status]}`}
              onClick={() => setDay(n)}
            >
              {n}
            </button>
          ) : (
            <span key={n} className="d-day d-day-off" aria-hidden="true">
              {n}
            </span>
          )
        })}
      </div>
      <div className="d-read" aria-live="polite">
        <div>
          <span className="d-read-where">
            Day {day}: {d.where}
          </span>
          <span className={`s-chip st-${d.status}`}>{STATUS_WORD[d.status]}</span>
        </div>
        <p>{d.line}</p>
      </div>
      <div className="d-foot">
        <span>Day 10 needs a check.</span>
        <button type="button" className="s-btn" onClick={go}>
          Open day 10
        </button>
      </div>
    </>
  )
}

type Fix = 'open' | 'running' | 'cut' | 'kept'
function Check({ fix, setFix, approved, approve, start, startLabel }: {
  fix: Fix
  setFix: (f: Fix) => void
  approved: boolean
  approve: () => void
  start: string
  startLabel: string
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const run = (to: Fix) => {
    setFix('running')
    timer.current = setTimeout(() => setFix(to), 900)
  }
  const ok = fix === 'cut' || fix === 'kept'
  return (
    <>
      <div className="d-post">
        <span className="d-read-where">LinkedIn carousel, day 10</span>
        <p>
          Three years ago we started reading every return note.{' '}
          {fix === 'cut' ? (
            <span>We changed the bag, the grind guide and the shipping day.</span>
          ) : (
            <>
              We changed the bag, the grind guide and the shipping day. <mark data-ok={fix === 'kept'}>Returns fell 40%.</mark>
            </>
          )}
        </p>
      </div>
      <ul className="d-checks" aria-live="polite">
        <li data-ok="true">No banned phrases.</li>
        <li data-ok="true">Tone matches the rules you set.</li>
        <li data-ok={ok} data-run={fix === 'running'}>
          {fix === 'running' && 'Checking again.'}
          {fix === 'open' && '"Returns fell 40%" is not in your facts.'}
          {fix === 'cut' && 'No number left to match.'}
          {fix === 'kept' && '"Returns fell 40%" is now a confirmed fact.'}
        </li>
      </ul>
      <div className="d-foot">
        {approved ? (
          <>
            <span>Approved by you.</span>
            <Link href={start} className="s-btn">
              {startLabel}
            </Link>
          </>
        ) : ok ? (
          <>
            <span>The check passed.</span>
            <button type="button" className="s-btn" onClick={approve}>
              Approve
            </button>
          </>
        ) : (
          <>
            <span>Approve is locked until this is fixed.</span>
            <span className="d-pair">
              <button type="button" className="s-btn-line" disabled={fix === 'running'} onClick={() => run('kept')}>
                It is true
              </button>
              <button type="button" className="s-btn" disabled={fix === 'running'} onClick={() => run('cut')}>
                Cut it
              </button>
            </span>
          </>
        )}
      </div>
    </>
  )
}

export function Demo({ start, startLabel }: { start: string; startLabel: string }) {
  const [step, setStep] = useState(0)
  const [facts, setFacts] = useState<FactState[]>(['in', 'open', 'open'])
  const [mix, setMix] = useState([40, 35, 25])
  const [day, setDay] = useState(3)
  const [fix, setFix] = useState<Fix>('open')
  const [approved, setApproved] = useState(false)

  return (
    <div className="d-demo" data-step={step}>
      <ol className="d-steps">
        {STEPS.map((s, i) => (
          <li key={s.name}>
            <button type="button" aria-current={i === step ? 'step' : undefined} onClick={() => setStep(i)}>
              <span className="d-num">{i + 1}</span>
              <span className="d-step-text">
                <b>{s.name}</b>
                <small>{s.line}</small>
              </span>
            </button>
          </li>
        ))}
      </ol>
      <div className="d-stage">
        <div className="d-frame">
          <div className="d-frame-head">
            <span>Marlow Coffee</span>
            <span>Sample brand</span>
          </div>
          <div className="d-frame-body" key={step}>
            {step === 0 && (
              <Facts facts={facts} set={(i, s) => setFacts(facts.map((f, j) => (j === i ? s : f)))} go={() => setStep(1)} />
            )}
            {step === 1 && <Strategy mix={mix} setMix={setMix} go={() => setStep(2)} />}
            {step === 2 && <Month day={day} setDay={setDay} go={() => setStep(3)} />}
            {step === 3 && (
              <Check
                fix={fix}
                setFix={setFix}
                approved={approved}
                approve={() => setApproved(true)}
                start={start}
                startLabel={startLabel}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
