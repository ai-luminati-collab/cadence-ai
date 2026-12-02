'use client'

import { useState, type FormEvent } from 'react'
import { createClient } from '@/lib/supabase/client'
import { clearLocalBrandData } from '@/stores/brand'
import { resetBrandSyncSession } from '@/lib/sync/brandSync'

export function AccountDeletion() {
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [done, setDone] = useState(false)
  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const confirmation = new FormData(event.currentTarget).get('confirmation')
    if (confirmation !== 'DELETE ACCOUNT') {
      setStatus('Type DELETE ACCOUNT to confirm.')
      return
    }
    setBusy(true)
    setStatus('')
    try {
      const response = await fetch('/api/data-rights', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation }) })
      const result = await response.json()
      if (!response.ok || !result.deleted) throw new Error(result.error || 'Account deletion could not finish.')
      setDone(true)
      setStatus([result.confirmationSent ? 'Account deleted. Check your email for confirmation.'
        : 'Account deleted. BLANC will retry the confirmation email.',
        result.providerReview?.length ? 'Review access in these providers if it is no longer needed. ' + result.providerReview.join(', ') + '.' : '',
      ].filter(Boolean).join(' '))
      resetBrandSyncSession()
      await clearLocalBrandData().catch(() => undefined)
      await createClient().auth.signOut({ scope: 'local' }).catch(() => undefined)
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Account deletion could not finish.') } finally { setBusy(false) }
  }
  return <section className="space-y-3 rounded-lg border border-rose-500/40 p-4">
    <h2 className="font-semibold">Delete account</h2>
    {!done && <>
      <p>This permanently deletes your BLANC login and every workspace you created, including its brands and stored media. Other people’s workspaces stay with their owners. Export any brand data you want to keep first.</p>
      <form className="flex flex-wrap items-end gap-2" onSubmit={remove}>
        <label className="grid gap-1">Type DELETE ACCOUNT to confirm
          <input name="confirmation" required autoComplete="off" className="rounded border bg-transparent px-3 py-2" />
        </label>
        <button className="rounded border border-rose-500/60 px-3 py-2 disabled:opacity-50" disabled={busy}>
          {busy ? 'Deleting account…' : 'Permanently delete account'}
        </button>
      </form>
    </>}
    {status && <p role="status">{status}</p>}
    {done && <a href="/login" className="underline">Return to sign in</a>}
  </section>
}
