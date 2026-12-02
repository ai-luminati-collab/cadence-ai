'use client'

import { useState, type FormEvent } from 'react'
import { ThumbsDown, ThumbsUp } from 'lucide-react'

export function ItemFeedback({ brandId, kind, subject }: { brandId: string; kind: 'draft' | 'reply' | 'reel'; subject: string }) {
  const [rating, setRating] = useState<'up' | 'down'>()
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!rating) return
    const note = new FormData(event.currentTarget).get('note')
    setBusy(true)
    setStatus('')
    try {
      const response = await fetch('/api/support', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'feedback', brandId, kind, subject, rating, note }) })
      if (!response.ok) throw new Error()
      setRating(undefined)
      setStatus('Feedback saved.')
    } catch { setStatus('Feedback could not be saved. Try again.') } finally { setBusy(false) }
  }
  return <div className="space-y-2 text-xs" aria-label={kind + ' feedback'}>
    <div className="flex items-center gap-2">
      <span>Was this {kind} useful?</span>
      <button className="rounded border p-1.5" type="button" aria-label="Thumbs up" aria-pressed={rating === 'up'} disabled={busy}
        onClick={() => { setRating('up'); setStatus('') }}><ThumbsUp size={14} /></button>
      <button className="rounded border p-1.5" type="button" aria-label="Thumbs down" aria-pressed={rating === 'down'} disabled={busy}
        onClick={() => { setRating('down'); setStatus('') }}><ThumbsDown size={14} /></button>
    </div>
    {rating && <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <label className="grid gap-1">Note (optional)
        <input name="note" maxLength={500} className="rounded border bg-transparent px-2 py-1" />
      </label>
      <button className="rounded border px-2 py-1" disabled={busy}>Save feedback</button>
    </form>}
    {status && <p role="status">{status}</p>}
  </div>
}
