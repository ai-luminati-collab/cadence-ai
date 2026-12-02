'use client'

import { useEffect, useState } from 'react'
import { syncBrandsFromServer } from '@/stores/brand'
import type { AgentItem, AgentName } from '@/lib/agents/state'

const labels: Record<AgentName, string> = {
  learning: 'Weekly review', plan: 'Plan', report: 'FYI', moments: 'Moments',
  competitors: 'Competitors', safety: 'Checker', autopilot: 'Autopilot',
}

export function AgentFyi({ brandId, onOpenPost, onMakePost }: { brandId: string; onOpenPost: (id: string) => void; onMakePost: (id: string) => void }) {
  const [items, setItems] = useState<AgentItem[]>([])
  const [dismissed, setDismissed] = useState<string[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const abort = new AbortController()
    const id = new URLSearchParams(window.location.search).get('fyiItem')
    const query = new URLSearchParams({ brandId })
    if (id) query.set('fyiItem', id)
    fetch('/api/agent-fyi?' + query, { signal: abort.signal })
      .then(res => res.ok ? res.json() : { items: [] })
      .then(data => { if (!abort.signal.aborted) setItems(data.items || []) })
      .catch(() => {})
    return () => abort.abort()
  }, [brandId])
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

  const suggestion = (item: AgentItem | undefined) => item && (item.moment || item.competitor || item.planSuggestion) ? (
    <div>
      {item.moment && <><p>{item.moment.angle}</p><p>Posting window · {item.moment.from} to {item.moment.until}</p><p>{item.moment.risk}</p></>}
      {item.planSuggestion && <p>{item.planSuggestion.topic}</p>}
      {item.competitor && <><p>{item.competitor.idea}</p><p>{item.competitor.angle}</p></>}
      {!item.acceptedAt && <button type="button" className="mr-3 underline" disabled={busy !== null} onClick={() => void makePost(item.id)}>Make this post</button>}
      {item.acceptedAt && item.postId && <button type="button" className="mr-3 underline" onClick={() => onOpenPost(item.postId!)}>Open post thread</button>}
    </div>
  ) : null

  const report = items.find(item => item.agent === 'report' && item.reportLines)
  const lines = report?.reportLines?.filter(line => !line.undoId || !dismissed.includes(line.undoId))
  const covered = new Set(lines?.map(line => line.undoId))
  const separate = items.filter(item => item.agent !== 'report' && !covered.has(item.id))
  if (!separate.length && !lines?.length) return null
  return (
    <section aria-label="BLANC FYI" className="mb-4 rounded-xl border p-4">
      <h2 className="font-semibold">BLANC FYI</h2>
      {lines?.length ? (
        <div className="space-y-2">
          {(['What I did', 'What I found', 'Ready to approve', 'Needs you'] as const).map(group => {
            const groupLines = lines.filter(line => line.group === group)
            return groupLines.length ? <div key={group}>
              <h3 className="text-sm font-medium">{group}</h3>
              <ul>{groupLines.map(line => <li key={line.id} id={line.undoId ? 'fyi-' + line.undoId : undefined}>
                <p>{line.text}</p>
                {suggestion(items.find(item => item.id === line.undoId))}
                {line.postId && <button type="button" className="mr-3 underline" onClick={() => onOpenPost(line.postId!)}>Open post thread</button>}
                {line.source && line.source.startsWith('https://') && <a href={line.source} className="mr-3 underline" target="_blank" rel="noreferrer">Source</a>}
                {line.undoId && <button type="button" className="underline" disabled={busy !== null} onClick={() => void undo(line.undoId!, !!items.find(item => item.id === line.undoId)?.alertId)}>{items.find(item => item.id === line.undoId)?.alertId ? 'Clear alert' : 'Undo'}</button>}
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
            {item.edit && <details><summary>See edit</summary><p>Before · {item.edit.before}</p><p>After · {item.edit.after}</p></details>}
            {item.postId && !item.moment && !item.competitor && <button type="button" onClick={() => onOpenPost(item.postId!)} className="mr-3 underline">Open post thread</button>}
            {item.source && item.source.startsWith('https://') && <a href={item.source} className="mr-3 underline" target="_blank" rel="noreferrer">Source</a>}
            <button type="button" onClick={() => void undo(item.id, !!item.alertId)} disabled={busy !== null} className="underline">{item.alertId ? 'Clear alert' : 'Undo'}</button>
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
