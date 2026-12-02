'use client'

import { useEffect, useState } from 'react'
import { syncBrandsFromServer } from '@/stores/brand'
import type { MomentChoice } from '@/lib/moments/agent'
import type { AgentItem, AgentName } from '@/lib/agents/state'

const labels: Record<AgentName, string> = {
  learning: 'Weekly review', plan: 'Plan', report: 'FYI', moments: 'Moments',
  competitors: 'Competitors', safety: 'Checker', autopilot: 'Autopilot', 'owner-feedback': 'Owner feedback',
}

export function AgentFyi({ brandId, onOpenPost, onMakePost, menuId, hideMenus = false }: {
  brandId: string
  onOpenPost: (id: string) => void
  onMakePost: (id: string) => void
  menuId?: string
  hideMenus?: boolean
}) {
  const [items, setItems] = useState<AgentItem[]>([])
  const [dismissed, setDismissed] = useState<string[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [dates, setDates] = useState<Record<string, string>>({})
  useEffect(() => {
    const abort = new AbortController()
    const id = menuId || new URLSearchParams(window.location.search).get('fyiItem')
    const query = new URLSearchParams({ brandId })
    if (id) query.set('fyiItem', id)
    fetch('/api/agent-fyi?' + query, { signal: abort.signal })
      .then(res => res.ok ? res.json() : { items: [] })
      .then(data => { if (!abort.signal.aborted) setItems(data.items || []) })
      .catch(() => {})
    return () => abort.abort()
  }, [brandId, menuId])
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('fyiItem')
    if (id) document.getElementById('fyi-' + id)?.scrollIntoView({ block: 'nearest' })
  }, [items])

  async function undo(id: string, clear = false) {
    setBusy(id)
    setError('')
    try {
      const response = await fetch('/api/agent-fyi', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId, id, ...(clear ? { action: 'clear' } : {}) }),
      })
      if (!response.ok) throw new Error()
      setDismissed(dismissed => [...dismissed, id])
      setItems(items => items.filter(item => item.id !== id))
      await syncBrandsFromServer()
    } catch {
      setError('This change could not be undone.')
    } finally {
      setBusy(null)
    }
  }

  async function makePost(id: string) {
    setBusy(id)
    setError('')
    try {
      const response = await fetch('/api/agent-fyi', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId, id, action: 'make' }),
      })
      if (!response.ok) throw new Error()
      const { postId } = await response.json()
      setItems(items => items.map(item => item.id === id ? { ...item, postId, acceptedAt: new Date().toISOString() } : item))
      await syncBrandsFromServer()
      onMakePost(postId)
    } catch {
      setError('This suggestion could not be turned into a post.')
    } finally {
      setBusy(null)
    }
  }

  async function actOnMoment(id: string, args: Record<string, string>) {
    setBusy(id)
    setError('')
    try {
      const response = await fetch('/api/agent-fyi', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId, id, ...args }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      if (args.action === 'moment-choice') {
        setItems(items => items.map(item => item.id === id && item.momentMenu
          ? { ...item, momentMenu: { ...item.momentMenu, cards: item.momentMenu.cards.filter(card => card.key !== args.key) } } : item))
        if (data.postIds?.length) { await syncBrandsFromServer(); onOpenPost(data.postIds[0]) }
      } else if (args.action === 'moment-date') {
        setItems(items => items.map(item => item.id === id && item.momentMenu
          ? { ...item, momentMenu: { ...item.momentMenu, cards: item.momentMenu.cards.map(card => card.key === args.key
            ? { ...card, date: args.date, from: undefined, until: args.date } : card) } } : item))
      } else {
        setItems(items => items.map(item => item.id === id && item.momentPause
          ? { ...item, momentPause: { ...item.momentPause, clearedAt: new Date().toISOString() } } : item))
        if (!data.resumed) setError('The pause is cleared. Choose a new time for posts whose scheduled time has passed.')
      }
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : 'This Moments change could not be saved.')
    } finally {
      setBusy(null)
    }
  }

  async function confirmSelling(menuId: string, offerId: string, selling: boolean) {
    setBusy(offerId)
    setError('')
    try {
      const response = await fetch('/api/offers', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId, method: 'still-selling', offerId, selling }) })
      if (!response.ok) throw new Error('This offer could not be updated.')
      setItems(items => items.map(item => item.id === menuId && item.momentMenu ? { ...item, momentMenu: { ...item.momentMenu,
        focusReview: item.momentMenu.focusReview?.filter(offer => offer.id !== offerId) } } : item))
      await syncBrandsFromServer()
    } catch { setError('This offer could not be updated.') }
    finally { setBusy(null) }
  }

  function momentMenu(item: AgentItem) {
    if (!item.momentMenu) return null
    const buttons: Array<[MomentChoice, string]> = [['add','Add to calendar'], ['campaign','Build a campaign'], ['skip','Skip'], ['next','Next time']]
    return <div className="space-y-3">{Boolean(item.momentMenu.focusReview?.length) && <div><strong>Still your focus?</strong><ul>{item.momentMenu.focusReview?.map(offer => <li key={offer.id}>{offer.text}{offer.stillSelling && <span className="ml-2 inline-flex gap-2">
      <button type="button" className="underline" disabled={busy !== null} onClick={() => void confirmSelling(item.id, offer.id, true)}>Yes</button>
      <button type="button" className="underline" disabled={busy !== null} onClick={() => void confirmSelling(item.id, offer.id, false)}>No, mark Rest</button></span>}</li>)}</ul><a className="underline" href="/offers">Review your offers</a></div>}<ul className="space-y-3">{item.momentMenu.cards.map(card => {
      const stateKey = item.id + ':' + card.key
      const source = card.moment.source.match(/https:\/\/[^\s)]+/u)?.[0]
      return <li className="rounded border p-3" key={card.key}>
        <p><strong>{card.moment.name}</strong> · {card.moment.type} · {card.date || 'Date to confirm'} {source && <a className="underline" href={source} target="_blank" rel="noreferrer">Source</a>}{!source && ' · ' + card.moment.source}</p>
        <p>Why this brand · {card.score.reason}</p>
        <p>Window · {card.from ? card.from + ' to ' + card.until : card.date ? 'Through ' + card.date : 'Set after the date is confirmed'}</p>
        <p>Angle · {card.score.angle}</p>
        <p>{card.offerName ? `Offer · ${card.offerName}` : 'No confirmed offer fits this moment.'}</p>
        <p>Proof · {card.proof?.source ? <a className="underline" href={card.proof.source} target="_blank" rel="noreferrer">{card.proof.text}</a> : card.proof?.text || 'No matching case in the library'}</p>
        <p>Risk · {(card.moment.risk ? card.moment.risk + ' · ' : '') + 'Pause if serious news makes this angle unsuitable.'}</p>
        <p>Cost · {card.score.production}</p>
        {!card.date && <label className="block">Confirm the date <input type="date" value={dates[stateKey] || ''} onChange={event => setDates(previous => ({ ...previous, [stateKey]: event.target.value }))} />
          <button type="button" className="underline" disabled={busy !== null || !dates[stateKey]} onClick={() => void actOnMoment(item.id, { action: 'moment-date', key: card.key, date: dates[stateKey] })}>Confirm date</button></label>}
        {buttons.map(([choice, label]) => <button key={choice} type="button" className="mr-3 underline"
          disabled={busy !== null || (!card.date && (choice === 'add' || choice === 'campaign'))}
          onClick={() => void actOnMoment(item.id, { action: 'moment-choice', key: card.key, choice })}>{label}</button>)}
      </li>
    })}</ul></div>
  }

  async function answerFeedback(id: string, action: 'yes' | 'no') {
    setBusy(id)
    setError('')
    try {
      const response = await fetch('/api/owner-feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ brandId, id, action }) })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error || 'This suggestion could not be saved.')
      setDismissed(items => [...items, id])
      setItems(items => items.filter(item => item.id !== id))
      await syncBrandsFromServer()
    } catch (err) { setError(err instanceof Error ? err.message : 'This suggestion could not be saved.') }
    finally { setBusy(null) }
  }
  const feedbackButtons = (item?: AgentItem) => item?.learnedPattern || item?.learnedFactEditId ? <div className="flex gap-3">
    <button type="button" className="underline" disabled={busy !== null} onClick={() => void answerFeedback(item.id, 'yes')}>{item.learnedFactEditId ? 'Confirm change' : 'Yes, save rule'}</button>
    <button type="button" className="underline" disabled={busy !== null} onClick={() => void answerFeedback(item.id, 'no')}>No</button>
  </div> : null

  const resume = (item: AgentItem | undefined) => item?.momentPause && !item.momentPause.clearedAt
    ? <button type="button" className="underline" disabled={busy !== null} onClick={() => void actOnMoment(item.id, { action: 'moment-resume' })}>Resume scheduled posts</button>
    : null
  const reconnect = (item?: AgentItem) => item?.integrationReconnect
    ? <a className="mr-3 underline" href={'/studio?' + new URLSearchParams({ brandId,
      tab: item.integrationReconnect === 'whatsapp' ? 'inbox' : 'connectors' })}>Reconnect</a>
    : null
  const boostLink = (item?: AgentItem) => item?.boostPlatform && item.postId
    ? <a className="mr-3 underline" href={'/studio?' + new URLSearchParams({ brandId, tab: 'boosts', boostPost: item.postId, boostPlatform: item.boostPlatform })}>Review boost</a>
    : null
  const suggestion = (item: AgentItem | undefined) => item && (item.moment || item.competitor || item.planSuggestion) ? (
    <div>
      {item.moment && <><p>{item.moment.angle}</p><p>Posting window · {item.moment.from} to {item.moment.until}</p><p>{item.moment.risk}</p></>}
      {item.planSuggestion && <p>{item.planSuggestion.topic}</p>}
      {item.competitor && <><p>{item.competitor.idea}</p><p>{item.competitor.angle}</p></>}
      {!item.acceptedAt && <button type="button" className="mr-3 underline" disabled={busy !== null} onClick={() => void makePost(item.id)}>Make this post</button>}
      {item.acceptedAt && item.postId && <button type="button" className="mr-3 underline" onClick={() => onOpenPost(item.postId!)}>Open post thread</button>}
    </div>
  ) : null

  if (menuId) {
    const menu = items.find(item => item.id === menuId)
    return menu ? <div className="mt-2">{momentMenu(menu)}{error && <p role="alert">{error}</p>}</div> : null
  }

  const report = items.find(item => item.agent === 'report' && item.reportLines)
  const weekly = items.filter(item => item.weeklyResult)
  const latestWeek = weekly.map(item => item.createdAt).sort().at(-1)
  const results = weekly.filter(item => item.createdAt === latestWeek)
  const lines = report?.reportLines?.filter(line => !line.undoId ||
    (!dismissed.includes(line.undoId) && !weekly.some(item => item.id === line.undoId)))
  const covered = new Set(lines?.map(line => line.undoId))
  const separate = items.filter(item => item.agent !== 'report' && !item.weeklyResult && !covered.has(item.id) && (!item.momentMenu || (!hideMenus && (item.momentMenu.cards.length || item.momentMenu.focusReview?.length))))
  if (!separate.length && !lines?.length && !results.length) return null
  return (
    <section aria-label="BLANC FYI" className="mb-4 rounded-xl border p-4">
      <h2 className="font-semibold">BLANC FYI</h2>
      {!!results.length && <details className="my-2 rounded border p-2">
        <summary className="cursor-pointer font-medium">Weekly post results · {new Date(latestWeek!).toLocaleDateString()}</summary>
        <ul className="space-y-2 py-2">{results.map(item => <li key={item.id}><p>{item.summary}</p>
          {item.postId && <button type="button" className="underline" onClick={() => onOpenPost(item.postId!)}>Open post</button>}
        </li>)}</ul>
      </details>}
      {lines?.length ? (
        <div className="space-y-2">
          {(['What I did', 'What I found', 'Ready to approve', 'Needs you'] as const).map(group => {
            const groupLines = lines.filter(line => line.group === group)
            return groupLines.length ? <div key={group}>
              <h3 className="text-sm font-medium">{group}</h3>
              <ul>{groupLines.map(line => <li key={line.id} id={line.undoId ? 'fyi-' + line.undoId : undefined}>
                <p>{line.text}</p>
                {suggestion(items.find(item => item.id === line.undoId))}
                {boostLink(items.find(item => item.id === line.undoId))}
                {reconnect(items.find(item => item.id === line.undoId))}
                {line.postId && <button type="button" className="mr-3 underline" onClick={() => onOpenPost(line.postId!)}>Open post thread</button>}
                {line.source && line.source.startsWith('https://') && <a href={line.source} className="mr-3 underline" target="_blank" rel="noreferrer">Source</a>}
                {resume(items.find(item => item.id === line.undoId))}
                {feedbackButtons(items.find(item => item.id === line.undoId))}
                {line.undoId && !items.some(item => item.id === line.undoId && (item.momentPause || item.learnedPattern || item.learnedFactEditId)) && <button type="button" className="underline" disabled={busy !== null} onClick={() => void undo(line.undoId!, !!items.find(item => item.id === line.undoId)?.alertId)}>{items.find(item => item.id === line.undoId)?.alertId ? 'Clear alert' : 'Undo'}</button>}
              </li>)}</ul>
            </div> : null
          })}
        </div>
      ) : null}
      <ul className="space-y-2">
        {separate.map(item => (
          <li key={item.id} id={'fyi-' + item.id}>
            <small>{labels[item.agent]}</small>
            <p>{item.summary}</p>
            {suggestion(item)}
            {boostLink(item)}
            {reconnect(item)}
            {momentMenu(item)}
            {resume(item)}
            {feedbackButtons(item)}
            {item.edit && <details><summary>See edit</summary><p>Before · {item.edit.before}</p><p>After · {item.edit.after}</p></details>}
            {item.postId && !item.moment && !item.competitor && <button type="button" onClick={() => onOpenPost(item.postId!)} className="mr-3 underline">Open post thread</button>}
            {item.source && item.source.startsWith('https://') && <a href={item.source} className="mr-3 underline" target="_blank" rel="noreferrer">Source</a>}
            {!item.momentMenu && !item.momentPause && !item.learnedPattern && !item.learnedFactEditId && <button type="button" onClick={() => void undo(item.id, !!item.alertId)} disabled={busy !== null} className="underline">{item.alertId ? 'Clear alert' : 'Undo'}</button>}
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
