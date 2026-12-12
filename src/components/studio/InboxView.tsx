'use client'

import { BillingMessage } from './BillingMessage'

import { ItemFeedback } from './ItemFeedback'

import { useCallback, useEffect, useState } from 'react'
import { inboxDay, inboxHour, inboxPlatforms, inboxTypes } from '@/lib/inbox/types'
import type { inboxOwnerView } from '@/lib/inbox/worker'
import type { WhatsAppTemplate } from '@/lib/inbox/graph'

type Item = ReturnType<typeof inboxOwnerView>
type InboxPage = {
  enabled?: boolean
  items: Item[]
  hasMore: boolean
  trust: Array<{ type: string; approvals: number; enabled: boolean }>
  canPublish: boolean
  canManage: boolean
  canEraseOrders: boolean
  whatsappConnected: boolean
  templates: WhatsAppTemplate[]
}

const labels = { instagram: 'Instagram', facebook: 'Facebook', whatsapp: 'WhatsApp', google_business_profile: 'Google Business Profile' }
const button = 'rounded-lg border border-[var(--studio-border-strong)] px-3 py-2 text-sm disabled:opacity-50'
const primary = 'rounded-lg bg-[var(--studio-ink)] px-3 py-2 text-sm text-[var(--studio-bg)] disabled:opacity-50'
const field = 'rounded-lg border border-[var(--studio-border-strong)] bg-[var(--studio-bg)] px-3 py-2 text-sm'
const panel = 'rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4'
const muted = 'text-sm text-[var(--studio-ink-muted)]'

async function requestInbox<T>(url: string, init?: RequestInit) {
  const response = await fetch(url, { ...init, cache: 'no-store' })
  const result = await response.json().catch(() => null)
  if (!response.ok) throw new Error(result?.error || 'The inbox request could not finish.')
  return result as T
}

function timeLeft(until: number, now: number) {
  const minutes = Math.max(1, Math.ceil((until - now) / 60_000))
  const hours = Math.floor(minutes / 60)
  return hours >= 24 ? `${Math.floor(hours / 24)}d ${hours % 24}h` : hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`
}

function windowFor(item: Item, now: number) {
  const since = Date.parse(item.surface === 'comment' ? item.receivedAt : item.lastInboundAt)
  const free = since + inboxDay
  const extended = since + 7 * inboxDay
  if (!Number.isFinite(since)) return { label: 'Reply time could not be confirmed.', reply: false, template: false, private: false }
  if (item.platform === 'google_business_profile') return { label: 'Public Google review', reply: true, template: false, private: false }
  if (item.surface === 'comment') {
    const privateReply = item.platform === 'instagram' && now < extended
    return { label: item.platform !== 'instagram' ? 'Public comment' : privateReply
      ? `Private reply available for ${timeLeft(extended, now)}` : 'Private reply window closed',
    reply: true, template: false, private: privateReply }
  }
  if (now < free) return { label: `Standard reply window · ${timeLeft(free, now)} left`, reply: true, template: false, private: false }
  if (item.platform === 'whatsapp') return { label: '24-hour window closed · approved templates only', reply: false, template: true, private: false }
  if (now < extended) return { label: `Human Agent reply only · ${timeLeft(extended, now)} left`, reply: true, template: false, private: false }
  return { label: 'Seven-day reply window closed', reply: false, template: false, private: false }
}

export function InboxView({ brandId }: { brandId: string }) {
  const [page, setPage] = useState<InboxPage>()
  const [platform, setPlatform] = useState('')
  const [type, setType] = useState('')
  const [needsMe, setNeedsMe] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const endpoint = '/api/inbox'

  const load = useCallback(async (offset = 0, signal?: AbortSignal) => {
    const search = new URLSearchParams({ brandId, offset: String(offset), needsMe: String(needsMe),
      ...(platform ? { platform } : {}), ...(type ? { type } : {}) })
    const data = await requestInbox<InboxPage>(endpoint + '?' + search, { signal })
    if (!signal?.aborted) setPage(previous => offset && previous ? { ...data, items: [...previous.items, ...data.items.filter(item => !previous.items.some(row => row.id === item.id))] } : data)
  }, [brandId, needsMe, platform, type])

  useEffect(() => {
    const controller = new AbortController()
    load(0, controller.signal).catch(err => { if (!controller.signal.aborted) setError(err.message) })
    const timer = setInterval(() => setNow(Date.now()), inboxHour / 120)
    return () => { clearInterval(timer); controller.abort() }
  }, [load])

  async function action(key: string, payload: Record<string, unknown>, message: string) {
    setBusy(key); setError(''); setNotice('')
    try {
      await requestInbox(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, brandId }) })
      setNotice(message)
      await load()
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The inbox action could not finish.')
      await load().catch(() => undefined)
      return false
    } finally { setBusy('') }
  }

  return <section className="mx-auto max-w-5xl space-y-5 p-4 md:p-7">
    <header className="flex items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">Inbox</h1>
      <button type="button" className={button} disabled={!!busy} onClick={() => { setError(''); void load().catch(err => setError(err.message)) }}>Refresh</button>
    </header>
    <div className="flex flex-wrap items-center gap-3">
      <select aria-label="Platform" className={field} value={platform} onChange={event => setPlatform(event.target.value)}>
        <option value="">All platforms</option>{inboxPlatforms.map(item => <option key={item} value={item}>{labels[item]}</option>)}
      </select>
      <select aria-label="Reply type" className={field} value={type} onChange={event => setType(event.target.value)}>
        <option value="">All types</option>{inboxTypes.map(item => <option key={item}>{item}</option>)}
      </select>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={needsMe} onChange={event => setNeedsMe(event.target.checked)} /> Needs me</label>
    </div>
    {notice && <p role="status" className={muted}>{notice}</p>}
    {error ? (
      <div className={panel + ' space-y-2'} data-testid="inbox-empty-state">
        <p className="text-sm font-medium">Connect Instagram to see replies here.</p>
        <p className={muted}><BillingMessage text={error} /></p>
      </div>
    ) : !page ? (
      <p className={muted}>Loading inbox…</p>
    ) : page.enabled === false ? (
      <div className={panel} data-testid="inbox-empty-state">
        <p className="text-sm font-medium">Connect Instagram to see replies here.</p>
      </div>
    ) : !page.items.length ? (
      <div className={panel} data-testid="inbox-empty-state">
        <p className={muted}>
          {platform || type || needsMe ? 'No items match these filters.' : 'Connect Instagram to see replies here.'}
        </p>
      </div>
    ) : null}
    {page?.items.map(item => <InboxCard key={item.id} item={item} now={now} page={page} brandId={brandId} busy={!!busy} run={action} />)}
    {page?.hasMore && <button type="button" className={button} disabled={!!busy}
      onClick={() => void load(page.items.length).catch(err => setError(err.message))}>Load more</button>}
    {page?.canManage && <details className={panel}>
      <summary className="cursor-pointer font-medium">Reply settings</summary>
      <div className="mt-4 space-y-3">
        {page.trust.map(setting => <div key={setting.type} className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--studio-border)] pb-2">
          <div><p className="text-sm capitalize">{setting.type === 'google review' ? 'Google review thank-you replies (4 or 5 stars)' : setting.type}</p><p className={muted}>{Math.min(10, setting.approvals)} of 10 unedited approvals</p></div>
          <select className={field} aria-label={setting.type + ' reply mode'} value={setting.enabled ? 'auto' : 'suggest'} disabled={!!busy}
            onChange={event => void action('settings', { action: 'trust', type: setting.type, enabled: event.target.value === 'auto' }, 'Reply settings saved.')}>
            <option value="suggest">Suggest</option><option value="auto" disabled={setting.approvals < 10}>{setting.type === 'google review' ? 'Allow automatic public thank-you replies' : 'Auto-send'}</option>
          </select>
        </div>)}
        <WhatsAppSetup connected={page.whatsappConnected} busy={!!busy} run={action} />
      </div>
    </details>}
  </section>
}

type RunAction = (key: string, payload: Record<string, unknown>, message: string) => Promise<boolean>

function WhatsAppSetup({ connected, busy, run }: { connected: boolean; busy: boolean; run: RunAction }) {
  return <form className="grid gap-3 pt-2" onSubmit={event => {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    void run('settings', { action: 'connect-whatsapp', phoneId: String(data.get('phoneId') || '').trim(),
      wabaId: String(data.get('wabaId') || '').trim(), token: data.get('token') }, 'WhatsApp connection and approved templates saved.')
      .then(saved => { if (saved) form.reset() })
  }}>
    <h3 className="font-medium">WhatsApp Business{connected ? ' · Connected' : ''}</h3>
    <div className="grid gap-2 sm:grid-cols-3">
      <label className="grid gap-1 text-sm">Phone number ID<input name="phoneId" className={field} inputMode="numeric" required /></label>
      <label className="grid gap-1 text-sm">Business account ID<input name="wabaId" className={field} inputMode="numeric" required /></label>
      <label className="grid gap-1 text-sm">Access token<input name="token" className={field} type="password" autoComplete="off" required /></label>
    </div>
    <div><button type="submit" className={button} disabled={busy}>{connected ? 'Update connection and templates' : 'Connect WhatsApp'}</button></div>
  </form>
}

function InboxCard({ item, now, page, brandId, busy, run }: {
  item: Item; now: number; page: InboxPage; brandId: string; busy: boolean; run: RunAction
}) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [template, setTemplate] = useState<WhatsAppTemplate>()
  const [preview, setPreview] = useState('')
  const [consent, setConsent] = useState(false)
  const [templateError, setTemplateError] = useState('')
  const [erasing, setErasing] = useState(false)
  const [shopifyOrders, setShopifyOrders] = useState('')
  const orders = shopifyOrders.split(/[\s,]+/).filter(Boolean)
  const validOrders = orders.length <= 30 && orders.every(order => /^(?:gid:\/\/shopify\/Order\/)?[1-9]\d{0,29}$/.test(order))
  const available = windowFor(item, now)
  const reviewed = item.status === 'review' && page.canPublish
  const send = (action: 'reply' | 'private') => {
    void run(item.id, { id: item.id, action, ...(editing ? { text } : {}) }, action === 'private' ? 'Private reply sent.' : 'Reply sent.')
      .then(sent => { if (sent) setEditing(false) })
  }
  const moderate = (action: 'hide' | 'delete') => {
    if (!window.confirm(action === 'hide' ? 'Hide this comment on the platform?' : 'Permanently delete this comment on the platform?')) return
    void run(item.id, { id: item.id, action }, action === 'hide' ? 'Comment hidden.' : 'Comment deleted.')
  }
  return <article className={panel + ' space-y-3'}>
    <header className="flex flex-wrap justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <h2 className="font-semibold">{labels[item.platform]} {item.platform === 'google_business_profile' ? 'review' : item.surface}</h2>
        <span className="capitalize text-[var(--studio-ink-muted)]">{item.type}</span>
        {item.language !== 'und' && <span lang={item.language} className={muted}>{item.language}</span>}
        {item.urgency === 'high' && <span className="font-medium">High urgency</span>}
      </div>
      <time className={muted} dateTime={item.receivedAt}>{new Date(item.receivedAt).toLocaleString()}</time>
    </header>
    {item.platform === 'google_business_profile' && <p className="text-sm">{item.stars} out of 5 stars{item.attribution ? ' · ' + item.attribution : ''}</p>}
    <p className="whitespace-pre-wrap break-words" dir="auto">{item.message || (item.attachment ? 'Attachment in original inbox' : item.platform === 'google_business_profile' ? 'Rating only' : 'Message unavailable')}</p>
    <p className={muted}>{available.label}{item.human ? ' · Customer requested a person' : ''}</p>
    {item.note && <p className="text-sm font-medium">{item.note}</p>}
    {(item.sent || item.draft) && <div className="rounded-lg border border-[var(--studio-border)] p-3">
      <h3 className="text-sm font-medium">{item.sent ? 'Sent reply' : 'Draft reply'}</h3>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm" dir="auto">{item.sent || item.draft}</p>
      <ItemFeedback brandId={brandId} kind="reply" subject={item.id} />
      {!item.sent && !!item.sources.length && <details className="mt-2 text-sm">
        <summary className="cursor-pointer">Sources ({item.sources.length})</summary>
        <ul className="mt-1 list-disc space-y-1 pl-5">{item.sources.map(source => <li key={source.id} className="break-words">{source.label} · {source.fact}</li>)}</ul>
      </details>}
    </div>}
    {reviewed && (available.reply || available.private) && editing && <label className="grid gap-1 text-sm">Edit reply
      <textarea className={field} rows={4} maxLength={1000} dir="auto" value={text} onChange={event => setText(event.target.value)} />
    </label>}
    {reviewed && available.template && <div className="grid gap-2 text-sm">
      {page.templates.length ? <>
        <label className="grid gap-1">Approved template
          <select className={field} value={template ? template.name + ':' + template.language : ''} onChange={event => {
            const chosen = page.templates.find(value => value.name + ':' + value.language === event.target.value)
            setTemplate(chosen); setPreview(''); setConsent(false); setTemplateError('')
            if (chosen) void requestInbox<{ text: string }>('/api/inbox?' + new URLSearchParams({ brandId, mode: 'template', ...chosen }))
              .then(data => setPreview(data.text)).catch(err => setTemplateError(err.message))
          }}>
            <option value="">Choose a template</option>
            {page.templates.map(value => <option key={value.name + ':' + value.language} value={value.name + ':' + value.language}>{value.name} ({value.language})</option>)}
          </select>
        </label>
        {templateError && <p role="alert">{templateError}</p>}
        {preview && template && <>
          <p className="whitespace-pre-wrap break-words" dir="auto">{preview}</p>
          <label className="flex gap-2"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} /> I confirm the customer has agreed to this WhatsApp contact.</label>
          <div><button type="button" className={primary} disabled={busy || !consent}
            onClick={() => void run(item.id, { id: item.id, action: 'template', template, templateText: preview, consent }, 'Approved template sent.')}>Approve &amp; send template</button></div>
        </>}
      </> : <p>No approved static utility templates are available for this connection.</p>}
    </div>}
    <div className="flex flex-wrap gap-2">
      {reviewed && <>
        {available.reply && <button type="button" className={primary} disabled={busy || !(editing ? text.trim() : item.draft)}
          onClick={() => send('reply')}>Approve &amp; send</button>}
        {available.private && <button type="button" className={button} disabled={busy || !(editing ? text.trim() : item.draft)}
          onClick={() => send('private')}>Send private reply</button>}
        {(available.reply || available.private) && <button type="button" className={button} disabled={busy} onClick={() => {
          setText(item.draft || ''); setEditing(!editing)
        }}>{editing ? 'Cancel edit' : 'Edit'}</button>}
        {!item.draft && (available.reply || available.private) && <button type="button" className={button} disabled={busy}
          onClick={() => void run(item.id, { id: item.id, action: 'retry' }, 'Draft queued.')}>Try drafting again</button>}
        <button type="button" className={button} disabled={busy} onClick={() => void run(item.id, { id: item.id, action: 'skip' }, 'Item skipped.')}>Skip</button>
        {item.surface === 'comment' && item.platform !== 'google_business_profile' && <>
          <button type="button" className={button} disabled={busy} onClick={() => moderate('hide')}>Hide comment</button>
          <button type="button" className={button} disabled={busy} onClick={() => moderate('delete')}>Delete comment</button>
        </>}
      </>}
      {page.canManage && !erasing && <button type="button" className={button} disabled={busy} onClick={() => setErasing(true)}>
        Erase customer from BLANC
      </button>}
    </div>
    {erasing && page.canManage && <form className="space-y-2 rounded border p-3" onSubmit={event => {
      event.preventDefault()
      if (!validOrders) return
      void run(item.id, { threadId: item.threadId, action: 'erase', ...(orders.length ? { shopifyOrders: orders } : {}) },
        orders.length ? 'Customer messages and specified Shopify order data erased from BLANC.' : 'Customer messages erased.')
    }}>
      <p>Erase all Inbox messages for this customer on this connected account.</p>
      {page.canEraseOrders && <label className="block">Shopify internal order IDs to erase from BLANC (optional)
        <input className={field + ' mt-1 block w-full'} value={shopifyOrders}
          onChange={event => setShopifyOrders(event.target.value)} autoComplete="off" maxLength={1800} />
        <small>Use the IDs from the Shopify admin order URLs.</small>
      </label>}
      {!validOrders && <p role="alert">Enter up to 30 internal order IDs separated by spaces or commas.</p>}
      <div className="flex gap-2"><button className={button} disabled={busy || !validOrders}>Confirm erasure</button>
        <button type="button" className={button} disabled={busy} onClick={() => { setErasing(false); setShopifyOrders('') }}>Cancel</button></div>
    </form>}
    {item.status !== 'review' && <p className={muted}>{({ queued: 'Draft queued', processing: 'Preparing draft', sending: 'Sending',
      uncertain: 'Needs review in original inbox', sent: 'Sent', skipped: 'Skipped', moderated: 'Comment moderated' })[item.status]}</p>}
  </article>
}
