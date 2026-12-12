'use client'

import { chatPhotoAccept, uploadChatPhoto } from '@/lib/media-upload'
import { useState, type ChangeEvent } from 'react'
import type { z } from 'zod'
import type { setupActionSchema } from '@/lib/brand-chat/setup-actions'
import type { ChatHome } from '@/lib/brand-chat/workflow'
import s from './map.module.css'

type Change = z.infer<typeof setupActionSchema>['change']
type Pick = { imageUrl: string; pinUrl: string; title: string; look: string }

async function json<T>(response: Response) {
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Try again in a moment.')
  return data as T
}

export function SetupControls({ home, onSave, onOpenConnectors }: {
  home: ChatHome; onSave: (change: Change) => Promise<void>; onOpenConnectors?: () => void
}) {
  const [actions, setActions] = useState<Record<number, 'keep' | 'fix' | 'remove'>>({})
  const [additionalType, setAdditionalType] = useState<'Account' | 'Product' | 'Competitor' | 'Location'>('Account')
  const [additionalValue, setAdditionalValue] = useState('')
  const [additions, setAdditions] = useState<{ type: typeof additionalType; value: string }[]>([])
  const [corrections, setCorrections] = useState<Record<number, string>>({})
  const [photos, setPhotos] = useState<{ name: string; url: string }[]>([])
  const [picks, setPicks] = useState<Pick[]>([])
  const [selected, setSelected] = useState<Pick[]>([])
  const [setsLeft, setSetsLeft] = useState(3)
  const [editing, setEditing] = useState<string>()
  const [detail, setDetail] = useState('')
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [pickerStatus, setPickerStatus] = useState('')
  const [pickerRetried, setPickerRetried] = useState(false)
  const [savedSelection, setSavedSelection] = useState('')
  const [error, setError] = useState('')
  const setup = home.setup
  if (!setup || !home.editable || !home.setupVersion) return null
  const disabled = busy || home.pending
  const handle = async (work: () => Promise<void>) => {
    setBusy(true); setError('')
    try { await work() } catch (error) { setError(error instanceof Error ? error.message : 'Try again in a moment.') }
    finally { setBusy(false) }
  }
  const save = (change: Change) => void handle(() => onSave(change))
  const current = setup.onboardingStep
  const records = (setup.facts || []).flatMap((fact, index) => ['Account', 'Product', 'Location', 'Competitor', 'Review'].includes(fact.type)
    ? [{ ...fact, index }] : [])
  const kit = setup.brandKit
  const checked = kit?.reviewQueue.filter(id => kit.reviewed.includes(id)).length ?? 0

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    setUploading(true)
    try {
      await handle(async () => {
        const url = await uploadChatPhoto(file, home.brandId)
        setPhotos(current => [...current, { name: '', url }])
      })
    } finally {
      setUploading(false)
    }
  }
  async function loadPicks(more: boolean) {
    await handle(async () => {
      setPickerStatus('Looking for pictures that fit your business…')
      let retried = false
      try {
        for (let polls = 0; polls < 5; polls++) {
          try {
            const result = await json<{ pictures: Pick[]; setsUsed: number; pending?: boolean }>(await fetch('/api/onboarding/pictures', {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ brandId: home.brandId, more }),
            }))
            if (result.pending) continue
            if (!result.pictures.length) throw new Error('Pinterest is taking a while. Try again when you’re ready.')
            setPicks(result.pictures)
            setSetsLeft(3 - result.setsUsed)
            setPickerRetried(false)
            return
          } catch {
            if (retried) throw new Error('I couldn’t load the Pinterest pictures. You can try again.')
            retried = true
            setPickerRetried(true)
            setPickerStatus('I couldn’t load the Pinterest pictures. I’m trying again.')
          }
        }
        throw new Error('Pinterest is taking a while. Try again when you’re ready.')
      } finally {
        setPickerStatus('')
      }
    })
  }
  function confirmPicks() {
    void handle(async () => {
      const selection = selected.map(pick => pick.pinUrl).sort().join(' ')
      try {
        if (savedSelection !== selection) {
          await json(await fetch('/api/onboarding/pictures', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ brandId: home.brandId, picks: selected, seenLooks: picks.map(pick => pick.look) }),
            signal: AbortSignal.timeout(40_000),
          }))
          setSavedSelection(selection)
        }
        await onSave({ action: 'look', choice: 'use' })
      } catch (issue) {
        if (issue instanceof TypeError || issue instanceof DOMException) {
          throw new Error('The connection dropped. Your choices are still here. Try saving again.')
        }
        throw issue
      }
    })
  }

  return <div className={s.liveSetup}>
    {error && <p role="alert">{error}</p>}
    {current === 'findings' && <>
      {setup.baseline?.followers !== null && setup.baseline?.followers !== undefined && <p>{setup.baseline.followers.toLocaleString()} Instagram followers</p>}
      {records.map(record => <div key={record.index}>
        <strong>{record.type}</strong><p>{record.value}</p>
        <label>For the Brand Kit<select value={actions[record.index] || 'keep'} onChange={event => {
          const choice = event.target.value as 'keep' | 'fix' | 'remove'
          setActions(values => ({ ...values, [record.index]: choice }))
        }}><option value="keep">Keep</option><option value="fix">Fix</option><option value="remove">Remove</option></select></label>
        {actions[record.index] === 'fix' && <label>Correction<input value={corrections[record.index] ?? ''}
          onChange={event => setCorrections(values => ({ ...values, [record.index]: event.target.value }))} /></label>}
      </div>)}
      <details><summary>Add another detail</summary>
        <label>What are you adding?<select value={additionalType} onChange={event => setAdditionalType(event.target.value as typeof additionalType)}>
          <option value="Account">Social account</option><option value="Product">Product</option>
          <option value="Competitor">Competitor</option><option value="Location">Location</option>
        </select></label>
        <label>{additionalType === 'Account' ? 'Profile link' : 'Detail'}<input value={additionalValue} onChange={event => setAdditionalValue(event.target.value)} /></label>
        <button type="button" className={s.back} disabled={disabled || !additionalValue.trim()} onClick={() => {
          setAdditions(rows => [...rows, { type: additionalType, value: additionalValue.trim() }]); setAdditionalValue('')
        }}>Add detail</button>
      </details>
      {additions.map((addition, i) => <div key={addition.type + i}><span>{addition.value}</span>
        <button className={s.back} type="button" onClick={() => setAdditions(rows => rows.filter((_, index) => index !== i))}>Remove</button>
      </div>)}
      <button className={s.primary} disabled={disabled} onClick={() => save({ action: 'findings', additions, changes: records.map(({ index }) => ({
        index, choice: actions[index] ?? 'keep', value: corrections[index],
      })) })}>Save findings</button>
    </>}
    {current === 'photos' && <>
      {records.filter(record => record.type === 'Product' && record.image).map(record => <button key={record.index} type="button" className={s.back}
        disabled={disabled || photos.some(photo => photo.url === record.image)}
        onClick={() => setPhotos(values => [...values, { url: record.image!, name: record.value.split(' · ')[0] }])}>
        Keep the photo for {record.value.split(' · ')[0]}
      </button>)}
      <label>Add a product photo<input disabled={disabled} type="file" accept={chatPhotoAccept} onChange={upload} /></label>
      {uploading && <p role="status">Uploading your photo…</p>}
      {photos.map((photo, i) => <label key={photo.url}>Product name
        <input value={photo.name} onChange={event => setPhotos(values => values.map((row, index) => index === i ? { ...row, name: event.target.value } : row))} />
        <button type="button" className={s.back} onClick={() => setPhotos(values => values.filter(row => row.url !== photo.url))}>Remove photo</button>
      </label>)}
      <button className={s.primary} disabled={disabled || photos.some(photo => !photo.name.trim())}
        onClick={() => save({ action: 'photos', photos })}>{photos.length ? 'Save product photos' : 'Skip photos'}</button>
    </>}
    {current === 'look' && <>
      {pickerStatus && <p role="status">{pickerStatus}</p>}
      {!!picks.length && <div>{picks.map(pick => <button key={pick.pinUrl} className={s.back} aria-pressed={selected.some(item => item.pinUrl === pick.pinUrl)}
        onClick={() => setSelected(values => values.some(item => item.pinUrl === pick.pinUrl)
          ? values.filter(item => item.pinUrl !== pick.pinUrl) : [...values, pick])}>
        {/* The picker returns checked reference URLs and each image is labelled by its source. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={pick.imageUrl} alt={pick.title} width={96} height={96} loading="lazy" />{pick.look}
      </button>)}</div>}
      {setsLeft > 0 && <button className={s.back} disabled={disabled} onClick={() => void loadPicks(picks.length > 0)}>
        {pickerRetried ? 'Try Pinterest again' : picks.length ? 'Find more pictures' : 'Find pictures'}
      </button>}
      {!!selected.length && <button className={s.primary} disabled={disabled || selected.length < 3} onClick={confirmPicks}>Use {selected.length} pictures</button>}
      <button className={s.back} disabled={disabled} onClick={() => save({ action: 'look', choice: 'skip' })}>Skip look picks</button>
    </>}
    {current === 'brand_kit' && !kit?.readyAt && !setup.lookPicks?.length && !setup.monthSession
      && (kit || setup.failedStep === 'kit') &&
      <button type="button" className={s.back} disabled={disabled} onClick={() => save({ action: 'reopen_look' })}>Choose look pictures</button>}
    {current === 'brand_kit' && !kit && setup.failedStep === 'kit' &&
      <button className={s.primary} disabled={disabled} onClick={() => save({ action: 'retry_kit' })}>Try the Brand Kit again</button>}
    {current === 'brand_kit' && kit && <>
      <p>{checked} of {kit.reviewQueue.length} checked</p>
      {kit.sections.flatMap(section => section.items.filter(item => kit.reviewQueue.includes(item.id) && !kit.reviewed.includes(item.id)).map(item =>
        <div key={item.id}><strong>{item.title}</strong><p>{item.detail}</p>
          {editing === item.id ? <>
            <label>What should BLANC use?<input value={detail} onChange={event => setDetail(event.target.value)} /></label>
            <button className={s.back} disabled={disabled || !detail.trim()}
              onClick={() => save({ action: 'edit_kit', section: section.name, itemId: item.id, choice: 'fix', detail })}>Save correction</button>
          </> : <>
            <button className={s.back} disabled={disabled}
              onClick={() => save({ action: 'edit_kit', section: section.name, itemId: item.id, choice: 'keep' })}>Keep</button>
            <button className={s.back} disabled={disabled} onClick={() => { setEditing(item.id); setDetail(item.detail) }}>Fix</button>
            <button className={s.back} disabled={disabled}
              onClick={() => save({ action: 'edit_kit', section: section.name, itemId: item.id, choice: 'remove' })}>Remove</button>
          </>}
        </div>))}
      <button className={s.primary} disabled={disabled || checked < kit.reviewQueue.length} onClick={() => save({ action: 'ready_kit' })}>Mark Brand Kit ready</button>
    </>}
    {current === 'prepare_month' && setup.monthPlanFailure && <>
      <p role="status">{setup.monthPlanFailure}</p>
      <button className={s.primary} disabled={disabled} onClick={() => save({ action: 'retry_month' })}>Try the month again</button>
    </>}
    {current === 'connect' && <>
      <p>Connect an account to see its numbers. You’ll still share every post yourself.</p>
      {onOpenConnectors && <button className={s.back} type="button" onClick={onOpenConnectors}>Open account connections</button>}
      <button className={s.primary} disabled={disabled} onClick={() => save({ action: 'connect', choice: 'done' })}>Accounts are connected</button>
      <button className={s.back} disabled={disabled} onClick={() => save({ action: 'connect', choice: 'share' })}>I’ll share the posts myself</button>
    </>}
  </div>
}
