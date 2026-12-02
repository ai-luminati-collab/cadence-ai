'use client'

import { useState, type FormEvent } from 'react'
import { AccountDeletion } from './AccountDeletion'

const topics = ['Billing', 'Channel connection', 'Publishing', 'Inbox', 'Reels', 'Data rights', 'Other']
const card = 'space-y-3 rounded-lg border border-[var(--studio-border)] p-4'
const field = 'rounded border border-[var(--studio-border-strong)] bg-[var(--studio-surface)] px-3 py-2'
const button = field + ' disabled:opacity-50'

async function supportRequest(brandId: string, payload: object) {
  const response = await fetch('/api/support', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ brandId, ...payload }) })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'Support is temporarily unavailable.')
  return result
}

export function SupportView({ brandId }: { brandId: string }) {
  const [answer, setAnswer] = useState<{ title?: string; answer: string; found?: boolean }>()
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState<'help' | 'contact'>()
  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const question = new FormData(event.currentTarget).get('question')
    setBusy('help')
    try { setAnswer(await supportRequest(brandId, { action: 'help', question })) } catch (error) {
      setAnswer({ answer: error instanceof Error ? error.message : 'Help is temporarily unavailable.' })
    } finally { setBusy(undefined) }
  }
  async function contact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const topic = new FormData(event.currentTarget).get('topic')
    setBusy('contact')
    setFeedback('')
    try {
      await supportRequest(brandId, { action: 'contact', topic })
      setFeedback('Support request sent. The team will reply to your account email.')
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'The request could not be sent.')
    } finally { setBusy(undefined) }
  }
  return <section className="mx-auto max-w-4xl space-y-5 p-6 text-sm">
    <h1 className="text-xl font-semibold">Help &amp; support</h1>
    <section className={card}>
      <h2 className="text-base font-semibold">Ask BLANC about BLANC</h2>
      <form className="flex flex-wrap items-end gap-2" onSubmit={ask}>
        <label className="grid flex-1 gap-1">Your question
          <input className={field} required maxLength={500} name="question" placeholder="How do I connect YouTube?" />
        </label>
        <button className={button} disabled={!!busy}>{busy === 'help' ? 'Looking up…' : 'Ask'}</button>
      </form>
      {answer && <div role="status">
        {answer.title && <h3 className="font-medium">{answer.title}</h3>}
        <p className="whitespace-pre-wrap">{answer.answer}</p>
        {!answer.found && <a className="underline" href="#contact-support">Contact support</a>}
      </div>}
    </section>
    <section className={card} id="contact-support">
      <h2 className="text-base font-semibold">Contact support</h2>
      <p>Send the issue category, brand ID, plan and recent error IDs to the support team.</p>
      <form onSubmit={contact} className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1">Issue category
          <select className={field} name="topic">{topics.map(topic => <option key={topic}>{topic}</option>)}</select>
        </label>
        <button className={button} disabled={!!busy}>{busy === 'contact' ? 'Sending…' : 'Send request'}</button>
      </form>
      {feedback && <p role="status">{feedback}</p>}
    </section>
    <section className={card}>
      <h2 className="text-base font-semibold">Data export</h2>
      <p>Workspace admins can download this brand’s JSON and media links. Private media links expire after one hour.</p>
      <a className="underline" href={'/api/data-rights?' + new URLSearchParams({ brandId })}>Export brand data</a>
    </section>
    <AccountDeletion />
  </section>
}
