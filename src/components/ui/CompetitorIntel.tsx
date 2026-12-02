'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { syncBrandsFromServer, type CompetitorHandle } from '@/stores/brand'
import { profileLink } from '@/lib/competitors/data'

export function CompetitorIntel({ brandId }: { brandId: string }) {
  const [items, setItems] = useState<CompetitorHandle[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [edited, setEdited] = useState<CompetitorHandle | null>(null)
  const [name, setName] = useState('')
  const [instagram, setInstagram] = useState('')
  const [linkedin, setLinkedin] = useState('')

  useEffect(() => {
    const abort = new AbortController()
    fetch('/api/competitors?' + new URLSearchParams({ brandId }), { signal: abort.signal })
      .then(res => res.ok ? res.json() : { competitors: [] })
      .then(data => { if (!abort.signal.aborted) setItems(data.competitors || []) }).catch(() => {})
    return () => abort.abort()
  }, [brandId])

  async function save(action: string, payload: Record<string, unknown>) {
    setBusy(true)
    setMessage('')
    try {
      const response = await fetch('/api/competitors', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId, action, ...payload }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      const updated = await fetch('/api/competitors?' + new URLSearchParams({ brandId })).then(res => res.json())
      setItems(updated.competitors || [])
      setMessage(action === 'import' ? 'Audit imported.' : 'Competitor list saved.')
      await syncBrandsFromServer()
      return true
    } catch (error) {
      setMessage(error instanceof Error && error.message ? error.message : 'The changes could not be saved.')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function approve(event: FormEvent) {
    event.preventDefault()
    if (await save('approve', { id: edited?.id, name, instagram, linkedin })) {
      setEdited(null)
      setName('')
      setInstagram('')
      setLinkedin('')
    }
  }

  return (
    <section className="m-4 space-y-3 rounded-xl border p-4">
      <h2 className="font-semibold">Approved competitors</h2>
      <p className="text-sm">Add a public profile you want BLANC to review. You can import LinkedIn and Instagram results from a manual audit.</p>
      <form onSubmit={approve} className="flex flex-wrap gap-2">
        <input className="rounded border p-2" aria-label="Competitor name" placeholder="Name" value={name} onChange={event => setName(event.target.value)} required />
        <input className="rounded border p-2" aria-label="Instagram profile link" placeholder="Instagram profile link" type="url" value={instagram} onChange={event => setInstagram(event.target.value)} />
        <input className="rounded border p-2" aria-label="LinkedIn profile link" placeholder="LinkedIn profile link" type="url" value={linkedin} onChange={event => setLinkedin(event.target.value)} />
        <button className="underline" disabled={busy || !name.trim() || (!instagram && !linkedin)}>{edited ? 'Approve updated links' : 'Add and approve'}</button>
      </form>
      <ul className="space-y-2">
        {items.map(item => <li key={item.id} className="rounded border p-2">
          <p>{item.name} · {item.approvedAt ? 'Approved' : 'Awaiting approval'}</p>
          {(['instagram','linkedin'] as const).map(platform => {
            const link = profileLink(platform, item.handles[platform] || '')
            return link && <a key={platform} href={link} target="_blank" rel="noreferrer" className="mr-3 underline">{platform === 'instagram' ? 'Instagram' : 'LinkedIn'}</a>
          })}
          <button type="button" disabled={busy} className="mr-3 underline" onClick={() => {
            setEdited(item); setName(item.name); setInstagram(item.handles.instagram || ''); setLinkedin(item.handles.linkedin || '')
          }}>Edit approval</button>
          <button type="button" disabled={busy} className="mr-3 underline" onClick={() => void save('remove', { id: item.id })}>Remove</button>
          {item.approvedAt && <label>Import CSV <input type="file" accept=".csv,text/csv" disabled={busy} onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file && file.size <= 300_000) void file.text().then(csv => save('import', { id: item.id, csv })).catch(() => setMessage('The CSV could not be read.'))
            else if (file) setMessage('The audit CSV is too large.')
          }} /></label>}
        </li>)}
      </ul>
      {message && <p role="status">{message}</p>}
    </section>
  )
}
