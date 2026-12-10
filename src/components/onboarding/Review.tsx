'use client'
import { useEffect, useState } from 'react'
import type { BeliefInput } from '@/actions/beliefs'
import { goals, involvement, type Seed } from '@/lib/plan/model'
import type { Answers } from '@/lib/plan/questions'
import { labelFor, type Understanding } from '@/lib/plan/understanding'
import type { Fact } from '@/lib/plan/reader'
import { remember, revise } from './owner'
import { Voice } from './Voice'
type Line = { label: string; value: string; kind: BeliefInput['kind']; confirmed: boolean; id?: string }
function ReviewLine({ line, change }: { line: Line; change: (line: Line) => void }) {
  const [editing, edit] = useState(false)
  const [draft, type] = useState(line.value)
  const [busy, wait] = useState(false)
  const [error, fail] = useState(false)
  async function save(value: string) {
    if (!line.id) return
    wait(true)
    try {
      await revise(line.id, line.label + ' · ' + value)
      change({ ...line, value, confirmed: true })
      edit(false)
      fail(false)
    } catch {
      fail(true)
    } finally {
      wait(false)
    }
  }
  return (
    <section>
      <small>
        {line.label} · {line.confirmed ? 'From you' : 'My guess'}
      </small>
      {editing ? (
        <>
          <Voice value={draft} onChange={type} />
          <div className="buttons">
            <button disabled={busy || !draft.trim()} onClick={() => save(draft.trim())}>
              Save my words
            </button>
            <button onClick={() => edit(false)}>Cancel</button>
          </div>
        </>
      ) : (
        <div className="line">
          <b>{line.value}</b>
          <div className="buttons">
            <button disabled={!line.id || busy} onClick={() => save(line.value)}>
              Right
            </button>
            <button disabled={!line.id || busy} onClick={() => edit(true)}>
              Not quite
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert">I couldn’t save your change. Try again.</p>}
    </section>
  )
}
export function Review({
  seed,
  answers,
  tone,
  facts,
  understanding: u,
  done,
}: {
  seed: Seed
  answers: Answers
  tone: string[]
  facts: Fact[]
  understanding?: Understanding
  done: (s: Seed) => void
}) {
  const goalLabel = seed.goalNote || labelFor(u, 'goal', answers.goal)[0] || goals[seed.goal]
  const audience = labelFor(u, 'audience', answers.audience).join(', ')
  const [lines, set] = useState<Line[]>(() => [
    { label: 'Goal', value: goalLabel, kind: 'plan_rationale', confirmed: !!answers.goal },
    {
      label: 'What to push',
      value:
        seed.pushProducts.join(', ') ||
        facts.find((f) => f.type === 'Product')?.value.split(' · ')[0] ||
        'How you work',
      kind: 'fact',
      confirmed: !!answers.push,
    },
    {
      label: 'Voice',
      value:
        labelFor(u, 'voice', answers.voice)[0] ||
        tone.join(', ') ||
        u?.voice ||
        answers.story?.[0]?.slice(0, 100) ||
        'Friendly and direct',
      kind: 'lesson',
      confirmed: !!answers.voice || !!tone.length,
    },
    {
      label: 'Audience',
      value:
        audience ||
        answers.conflict?.find((v) => ['Offices', 'Students'].includes(v)) ||
        u?.who ||
        'People discovering ' +
          (facts.find((f) => f.type === 'Name')?.value || 'your work') +
          ' for the first time',
      kind: 'audience_trait',
      confirmed: !!audience || !!answers.conflict?.find((v) => ['Offices', 'Students'].includes(v)),
    },
    {
      label: 'Never',
      value: answers.never?.join(', ') || 'Make claims we can’t back up',
      kind: 'rule',
      confirmed: !!answers.never,
      id: seed.neverId,
    },
    { label: 'Working together', value: involvement[seed.involvement], kind: 'user_preference', confirmed: false },
  ])
  const [failed, fail] = useState(false)
  const [attempt, retry] = useState(0)
  const [jobs] = useState(() => new Map<string, Promise<string>>())
  useEffect(() => {
    lines.forEach((line, i) => {
      if (line.id || jobs.has(line.label)) return
      const job = remember(seed.brandId, {
        statement: line.label + ' · ' + line.value,
        kind: line.kind,
        polarity: line.label === 'Never' ? 'avoid' : 'neutral',
        scope: { field: line.label },
        origin: line.confirmed ? 'user' : 'research',
        status: line.confirmed ? 'active' : 'proposed',
        evidence: line.confirmed
          ? [{ sourceType: 'user' }]
          : [{ sourceType: 'research', sourceRef: facts[0]?.source, note: 'Starting suggestion' }],
      })
      jobs.set(line.label, job)
      void job
        .then((id) => set((prev) => prev.map((v, j) => (j === i ? { ...v, id } : v))))
        .catch(() => {
          jobs.delete(line.label)
          fail(true)
        })
    })
  }, [attempt, seed.brandId, facts, lines, jobs])
  function finish() {
    const goal = lines[0].value
    const working = lines[5].value
    const key = (Object.keys(involvement) as Seed['involvement'][]).find((k) => involvement[k] === working)
    done({
      ...seed,
      involvementId: lines[5].id,
      goal: goal === goalLabel ? seed.goal : 'other',
      goalNote: goal === goalLabel ? seed.goalNote || (goal !== goals[seed.goal] ? goal : undefined) : goal,
      pushProducts: lines[1].confirmed
        ? lines[1].value === seed.pushProducts.join(', ')
          ? seed.pushProducts
          : lines[1].value.split(', ').filter(Boolean)
        : [],
      involvement:
        key ||
        (/week|sunday/i.test(working)
          ? 'weekly'
          : /tell me after/i.test(working)
            ? 'post_and_tell'
            : 'every_post'),
      direction: [seed.direction, goal].join(' '),
    })
  }
  return (
    <>
      <h1>Here’s how I understand you.</h1>
      <p>Change anything I missed. I’ll leave the rest as guesses until you confirm them.</p>
      {lines.map((line, i) => (
        <ReviewLine
          key={line.label}
          line={line}
          change={(l) => set((prev) => prev.map((v, j) => (j === i ? l : v)))}
        />
      ))}
      {failed && (
        <button
          onClick={() => {
            fail(false)
            retry(attempt + 1)
          }}
        >
          Try saving again
        </button>
      )}
      <button className="primary" disabled={lines.some((l) => !l.id)} onClick={finish}>
        See my plan
      </button>
    </>
  )
}
