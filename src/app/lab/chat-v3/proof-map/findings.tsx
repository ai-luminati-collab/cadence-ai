'use client'

import { useState } from 'react'
import type { z } from 'zod'
import type { setupActionSchema } from '@/lib/brand-chat/setup-actions'
import type { ChatHome } from '@/lib/brand-chat/workflow'
import { accountPlatform } from '@/lib/brand-chat/account-profile'
import { brainPrompts, type BrainNotes, type BrainSection } from '@/lib/brand-chat/brain-questions'
import { BrandBrain } from '../../brand-brain/brain'
import { sectionNames } from '../../brand-brain/brain-data'
import s from './map.module.css'

type Change = Extract<z.infer<typeof setupActionSchema>['change'], { action: 'findings' }>
type Addition = NonNullable<Change['additions']>[number]
const topics = [
  ['Account', 'Social accounts', 'Which profiles belong to you?', 'Profile link'],
  ['Product', 'Products and services', 'Which offers should I include?', 'Product, service or offer'],
  ['Competitor', 'Competitors', 'Who else do your customers consider?', 'Company name or profile link'],
  ['Location', 'Locations', 'Where do you serve customers?', 'City, service area or address'],
  ['Review', 'Customer reviews', 'Which comments can I use?', ''],
] as const
const guided: BrainSection[] = ['Customers', 'Why us', 'Guardrails']

export function Findings({ home, disabled, save }: {
  home: ChatHome; disabled: boolean; save: (change: Change) => void
}) {
  const [setup] = useState(home.setup!)
  const [version] = useState(home.setupVersion)
  const facts = setup.facts || []
  const steps = topics.filter(([type]) => type !== 'Review' || facts.some(f => f.type === type))
  const [step, go] = useState(-1)
  const [changes, change] = useState<Record<number, Change['changes'][number]>>({})
  const [additions, add] = useState<Addition[]>([])
  const [drafts, draft] = useState<Record<string, string>>({})
  const [notes, note] = useState<BrainNotes>({})
  const [selected, select] = useState<BrainSection>('Customers')
  const [error, warn] = useState('')
  const overview = facts.find(f => f.type === 'Voice') || facts.find(f => f.type === 'Product')
  const back = (to: number) => { warn(''); go(to) }
  if (version !== home.setupVersion) return <p role="alert">Setup changed in another window. Reload to check the latest details before saving.</p>
  const previous = <button type="button" className={s.back} disabled={disabled} onClick={() => back(step - 1)}>Back</button>
  if (step < 0) return <section className={s.oneQ}>
    <h2>What I found for {home.name}</h2>
    <p>{overview?.value || 'I couldn’t verify what you offer yet. You can add it in the next few steps.'}</p>
    {overview && /^https:\/\//.test(overview.source) && <a href={overview.source} target="_blank" rel="noreferrer">View source</a>}
    <button type="button" className={s.primary} disabled={disabled} onClick={() => go(0)}>Check the details</button>
  </section>

  if (step === steps.length) {
    const chapters = sectionNames.map(title => {
      const detail = title === 'Learned from your edits' ? '' : notes[title]?.trim() || ''
      return { title, detail, state: detail ? 'draft' as const : 'empty' as const }
    })
    const [question, why] = brainPrompts[selected]
    const position = guided.indexOf(selected)
    const next = position < 0 ? guided.find(name => !notes[name]?.trim()) : guided[position + 1]
    return <section className={s.interview} aria-label="Brand Brain">
      <div className={s.brainMap}>
        <BrandBrain embedded activeChapter={sectionNames.indexOf(selected)} onChapter={i => {
          const section = sectionNames[i]
          if (section && section !== 'Learned from your edits') select(section)
        }} examples={[{ name: home.name, image: '', chapters }]} fallback={<p>Choose a Brand Brain section to add a detail.</p>} />
      </div>
      <div className={s.oneQ}>
        <label>Brand Brain · optional
          <select value={selected} disabled={disabled} onChange={e => select(e.target.value as BrainSection)}>
            {Object.keys(brainPrompts).map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
        <h2 id="brain-question">{question}</h2>
        <p>{why}</p>
        <textarea aria-labelledby="brain-question" maxLength={440} rows={4} value={notes[selected] || ''} disabled={disabled}
          onChange={e => note({ ...notes, [selected]: e.target.value })} />
        <div className={s.oneQNav}>
          {position > 0 ? <button type="button" className={s.back} disabled={disabled} onClick={() => select(guided[position - 1])}>Back</button> : previous}
          {next && <button type="button" className={s.primary} disabled={disabled} onClick={() => select(next)}>{notes[selected]?.trim() ? 'Next' : 'Skip'}</button>}
          <button type="button" className={next ? s.back : s.primary} disabled={disabled}
            onClick={() => save({ action: 'findings', notes, additions, changes: Object.values(changes) })}>
            {disabled ? 'Saving…' : 'Save and choose a goal'}
          </button>
        </div>
      </div>
    </section>
  }

  const [type, title, question, label] = steps[step]
  const rows = facts.flatMap((fact, index) => fact.type === type ? [{ ...fact, index }] : [])
  const extra = additions.flatMap((a, index) => a.type === type ? [{ ...a, index }] : [])
  const input = drafts[type] || ''
  const baseline = setup.baseline
  function forward(stay: boolean) {
    const updated = { ...changes }
    function validate(text: string) {
      const value = text.trim()
      if (!value) throw Error('Enter a correction or choose Undo.')
      if (type !== 'Account') return value
      const url = 'https://' + value.replace(/^https?:\/\//i, '')
      accountPlatform(url)
      return url
    }
    try {
      for (const row of rows) {
        const item = updated[row.index]
        updated[row.index] = item?.choice === 'fix' ? { ...item, value: validate(item.value || '') }
          : item || { index: row.index, choice: 'keep' }
      }
      if (type !== 'Review' && input.trim()) {
        const value = validate(input)
        if (additions.length >= 15) throw Error('Save these 15 additions first. You can add more in your Brand Kit.')
        if (!extra.some(a => a.value === value)) add([...additions, { type, value }])
        draft({ ...drafts, [type]: '' })
      }
      change(updated)
      warn('')
      if (!stay) go(step + 1)
    } catch (issue) { warn(issue instanceof Error ? issue.message : 'Check this detail.') }
  }

  return <section className={s.oneQ} key={type}>
    <small>{step + 1} of {steps.length}</small>
    <h2>{title}</h2><p>{question}</p>
    {!rows.length && !extra.length && <p>I couldn’t verify any from your link. Add one or skip this step.</p>}
    {type === 'Account' && baseline && baseline.type !== 'unavailable' && <p>
      {baseline.followers != null && baseline.followers.toLocaleString('en-IN') + ' Instagram followers · '}
      {baseline.sample} posts checked{baseline.strongestFormat ? ' · Strongest format is ' + baseline.strongestFormat : ''}
    </p>}
    {type === 'Account' && baseline?.tryThis?.[0] && <p>Worth testing · {baseline.tryThis[0]}</p>}
    {type === 'Competitor' && !!setup.competitorSuggestions?.length && <>
      <p>Possible matches. I’ll compare only the profiles you add.</p>
      {setup.competitorSuggestions.filter(url => !extra.some(item => item.value === url) && !rows.some(row => row.value === url))
        .map(url => <div className={s.oneQRow} key={url}>
          <a href={url} target="_blank" rel="noreferrer">{url.split('/')[3]}</a>
          <button type="button" className={s.back} disabled={disabled || additions.length >= 15}
            onClick={() => add([...additions, { type: 'Competitor', value: url }])}>Add competitor</button>
        </div>)}
    </>}
    {rows.map(({ index, value }) => {
      const choice = changes[index]?.choice
      return <div key={index} className={s.oneQRow}>
        {choice === 'fix' ? <input aria-label={'Correct ' + value} maxLength={800} value={changes[index].value ?? ''} disabled={disabled}
          onChange={e => change({ ...changes, [index]: { index, choice: 'fix', value: e.target.value } })} />
          : choice === 'remove' ? <del>{value}</del> : <span>{value}</span>}
        {choice === 'fix' || choice === 'remove'
          ? <button type="button" className={s.back} disabled={disabled} onClick={() => change({ ...changes, [index]: { index, choice: 'keep' } })}>Undo</button>
          : <>
            <button type="button" className={s.back} disabled={disabled} onClick={() => change({ ...changes, [index]: { index, choice: 'fix', value } })}>Fix</button>
            <button type="button" className={s.back} disabled={disabled} onClick={() => change({ ...changes, [index]: { index, choice: 'remove' } })}>Remove</button>
          </>}
      </div>
    })}
    {extra.map(({ index, value }) => <div className={s.oneQRow} key={'new' + index}><span>{value}</span>
      <button type="button" className={s.back} disabled={disabled} onClick={() => add(additions.filter((_, i) => i !== index))}>Remove</button></div>)}
    {label && <div className={s.oneQRow}>
      <label>{label}<input value={input} maxLength={800} disabled={disabled} onChange={e => { draft({ ...drafts, [type]: e.target.value }); warn('') }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); forward(true) } }} /></label>
      <button type="button" className={s.back} disabled={disabled || !input.trim()} onClick={() => forward(true)}>Add</button>
    </div>}
    {error && <p role="alert">{error}</p>}
    <div className={s.oneQNav}>{previous}
      <button type="button" className={s.primary} disabled={disabled} onClick={() => forward(false)}>
        {rows.length || extra.length || input.trim() ? 'Looks right' : 'Skip'}
      </button>
    </div>
  </section>
}
