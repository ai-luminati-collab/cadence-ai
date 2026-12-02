'use client'

import { useState } from 'react'

export function OperatorPause({ brandId, paused }: { brandId: string; paused: boolean }) {
  const [stopped, setStopped] = useState(paused)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function pause() {
    if (!window.confirm('Pause all automation for this brand?')) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/operator', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'pause', brandId }) })
      if (!response.ok) throw new Error()
      setStopped(true)
    } catch { setError('The brand’s automation could not be paused.') } finally { setBusy(false) }
  }
  return stopped ? <p role="status">Automation paused.</p> : <>
    <button className="rounded border px-3 py-2" type="button" disabled={busy} onClick={() => void pause()}>Pause all automation for this brand</button>
    {error && <p role="alert">{error}</p>}
  </>
}
