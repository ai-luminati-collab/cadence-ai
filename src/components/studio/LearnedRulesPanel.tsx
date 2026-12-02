'use client'

import { useState } from 'react'
import { syncBrandsFromServer } from '@/stores/brand'
import type { LearnedEditRule } from '@/lib/learning/owner-edits'

export function LearnedRulesPanel({ brandId, rules }: { brandId: string; rules: LearnedEditRule[] }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function remove(id: string) {
    setBusy(true); setError('')
    try {
      const response = await fetch('/api/owner-feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId, id, action: 'delete' }) })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error || 'The rule could not be deleted.')
      await syncBrandsFromServer()
    } catch (err) { setError(err instanceof Error ? err.message : 'The rule could not be deleted.') }
    finally { setBusy(false) }
  }
  if (!rules.length) return null
  return <section className="mb-4 space-y-2 rounded-xl border border-[var(--studio-border)] p-4">
    <h2 className="font-semibold">Rules learned from your edits</h2>
    <ul>{rules.map(rule => <li className="flex justify-between gap-3 py-1" key={rule.id}><span>{rule.statement}</span>
      <button className="text-sm underline" type="button" disabled={busy} onClick={() => void remove(rule.id)}>Delete</button></li>)}</ul>
    {error && <p role="alert">{error}</p>}
  </section>
}
