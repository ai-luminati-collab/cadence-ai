'use client'

import { useEffect, useState } from 'react'
import type { AgentItem, AgentName } from '@/lib/agents/state'

const labels: Record<AgentName, string> = {
  learning: 'Weekly review', plan: 'Plan', report: 'FYI', moments: 'Moments',
  competitors: 'Competitors', safety: 'Checker',
}

export function AgentFyi({ brandId, onOpenPost }: { brandId: string; onOpenPost: (id: string) => void }) {
  const [items, setItems] = useState<AgentItem[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const abort = new AbortController()
    fetch('/api/agent-fyi?' + new URLSearchParams({ brandId }), { signal: abort.signal })
      .then(res => res.ok ? res.json() : { items: [] })
      .then(data => { if (!abort.signal.aborted) setItems(data.items || []) })
      .catch(() => {})
    return () => abort.abort()
  }, [brandId])

  async function undo(id: string) {
    setBusy(id)
    setError('')
    try {
      const response = await fetch('/api/agent-fyi', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId, id }),
      })
      if (!response.ok) throw new Error()
      setItems(items => items.filter(item => item.id !== id))
    } catch {
      setError('This change could not be undone.')
    } finally {
      setBusy(null)
    }
  }

  if (!items.length) return null
  return (
    <section aria-label="BLANC FYI" className="mb-4 rounded-xl border p-4">
      <h2 className="font-semibold">BLANC FYI</h2>
      <ul className="space-y-2">
        {items.map(item => (
          <li key={item.id}>
            <small>{labels[item.agent]}</small>
            <p>{item.summary}</p>
            {item.edit && <details><summary>See edit</summary><p>Before · {item.edit.before}</p><p>After · {item.edit.after}</p></details>}
            {item.postId && <button type="button" onClick={() => onOpenPost(item.postId!)} className="mr-3 underline">Open post</button>}
            <button type="button" onClick={() => void undo(item.id)} disabled={busy !== null} className="underline">Undo</button>
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
