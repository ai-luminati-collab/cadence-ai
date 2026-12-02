'use client'

import { useEffect, useState } from 'react'
import { canUseAutopilot, postTypes, type AutonomyMode, type PostType } from '@/lib/agents/autonomy-rules'
import { syncBrandsFromServer } from '@/stores/brand'

type Settings = { modes: Partial<Record<PostType, AutonomyMode>>; counts: Partial<Record<PostType, number>>; experiment: boolean; autopilotReady: boolean }

export function AutonomySettings({ brandId }: { brandId: string }) {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const abort = new AbortController()
    fetch('/api/brand-autonomy?' + new URLSearchParams({ brandId }), { signal: abort.signal })
      .then(res => res.ok ? res.json() : null)
      .then(data => { if (!abort.signal.aborted) setSettings(data) }).catch(() => {})
    return () => abort.abort()
  }, [brandId])

  async function save(change: { type: PostType; mode: AutonomyMode } | { experiment: boolean }) {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/brand-autonomy', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId, ...change }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      setSettings(old => old && ('experiment' in change ? { ...old, experiment: change.experiment }
        : { ...old, modes: { ...old.modes, [change.type]: change.mode } }))
      await syncBrandsFromServer()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'These settings could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  if (!settings) return null
  return (
    <section className="m-4 space-y-2 rounded-xl border p-4">
      <h2 className="font-semibold">How much should BLANC do?</h2>
      <p className="text-sm">Choose a level for each type. Draft is the default and keeps approval with you.</p>
      {postTypes.map(type => {
        const count = settings.counts[type] || 0
        return <label className="flex flex-wrap items-center gap-2" key={type}>
          <span className="capitalize">{type}</span>
          <select className="rounded border p-1" value={settings.modes[type] || 'draft'} disabled={busy}
            onChange={event => void save({ type, mode: event.target.value as AutonomyMode })}>
            <option value="suggest">Suggest</option>
            <option value="draft">Draft</option>
            {canUseAutopilot(type) && settings.autopilotReady && count >= 10 && <option value="autopilot">Autopilot</option>}
          </select>
          {canUseAutopilot(type) && count < 10 && <small>{count} of 10 approvals without edits</small>}
        </label>
      })}
      <label className="flex gap-2">
        <input type="checkbox" checked={settings.experiment} disabled={busy} onChange={event => void save({ experiment: event.target.checked })} />
        Try one experiment each week
      </label>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
