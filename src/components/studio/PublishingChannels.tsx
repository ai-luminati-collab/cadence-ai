'use client'

import { BillingMessage } from './BillingMessage'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import { CHANNEL_NAMES, type Channel, type ChannelTarget } from '@/lib/channels/catalog'
import type { ChannelSettings } from '@/lib/channels/types'

const box = 'rounded-xl border border-[var(--studio-border)] p-3 space-y-2'
const field = 'rounded-md border border-[var(--studio-border)] bg-[var(--studio-bg)] px-2 py-1.5'
const button = field + ' disabled:opacity-50'
const quiet = 'text-[var(--studio-ink-muted)]'
const endpoint = '/api/channels'

async function request<T>(url: string, payload?: object): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...(payload ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  } : {}) })
  const result = await response.json().catch(() => null)
  if (!response.ok) throw new Error(result?.error || 'Channel settings could not be loaded.')
  return result as T
}

type Account = {
  channel: Channel; configured: boolean; authorized: boolean; connected: boolean; targets: ChannelTarget[]; chosen: string[]
  notice?: string; lastError?: string; quota?: { used: number; limit: number }
}
type Accounts = { canManage: boolean; channels: Account[] }
const callbackNotes: Record<string, string> = { connected: 'Channel access saved.', expired: 'The connection request expired. Try connecting again.',
  cancelled: 'Channel authorization was cancelled.', unavailable: 'Channel authorization could not finish. Check setup and permissions.',
  no_destination: 'The provider did not return a destination. Check that this account has a creator profile, channel, location or board.' }

export function ChannelConnections({ brandId }: { brandId: string }) {
  const [data, setData] = useState<Accounts>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const url = endpoint + '?' + new URLSearchParams({ brandId })
  useEffect(() => {
    let live = true
    void request<Accounts>(url).then(value => { if (live) setData(value) }).catch(() => {})
    return () => { live = false }
  }, [url])
  const change = async (channel: Channel, payload: object) => {
    setBusy(true)
    setMessage('')
    try {
      const result = await request<{ notice?: string }>(endpoint, { brandId, channel, ...payload })
      setData(await request<Accounts>(url))
      setMessage(result.notice || 'Channel destination saved.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save channel settings.')
    } finally { setBusy(false) }
  }
  const callback = typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('channelConnection') || ''
  const callbackNote = callbackNotes[callback] || (callback.endsWith('/studio?tab=billing') ? callback : '')
  if (!data?.channels.length) return callbackNote ? <p role="status"><BillingMessage text={callbackNote} /></p> : null
  return <section className="space-y-3 text-sm">
    <h2 className="text-base font-semibold">Publishing channels</h2>
    {(message || callbackNote) && <p role="status"><BillingMessage text={message || callbackNote} /></p>}
    <div className="grid gap-3 md:grid-cols-2">
      {data.channels.map(account => <div className={box} key={account.channel}>
        <h3 className="font-semibold">{CHANNEL_NAMES[account.channel]}</h3>
        <p>{account.connected ? 'Connected' : account.authorized ? 'Choose a destination' : 'Not connected'}</p>
        {account.notice && <p className={quiet}>{account.notice}</p>}
        {account.quota && <p className={quiet}>{account.quota.used} of {account.quota.limit} project uploads used today. The quota resets at midnight Pacific time.</p>}
        {account.lastError && <p role="status">{account.lastError}</p>}
        {!account.configured && <p className={quiet}>Provider setup is pending.</p>}
        {account.authorized && <DestinationPicker key={account.chosen.join(',')} account={account} editable={data.canManage}
          busy={busy} save={chosen => change(account.channel, { action: 'choose', chosen })} />}
        {data.canManage && <div className="flex gap-2">
          {account.configured && <a className={button} href={'/api/auth/channels?' + new URLSearchParams({ brandId, channel: account.channel })}>
            {account.authorized ? 'Reconnect' : 'Connect'}
          </a>}
          {account.authorized && <button type="button" className={button} disabled={busy}
            onClick={() => void change(account.channel, { action: 'disconnect' })}>Disconnect</button>}
        </div>}
      </div>)}
    </div>
  </section>
}

function DestinationPicker({ account, editable, busy, save }: { account: Account; editable: boolean; busy: boolean; save: (chosen: string[]) => void }) {
  const [chosen, setChosen] = useState(account.chosen)
  const multiple = account.channel === 'google_business_profile'
  if (!editable || account.targets.length === 1) {
    return <p className={quiet}>{account.targets.filter(target => chosen.includes(target.id)).map(target => target.label).join(', ')}</p>
  }
  return <form className="space-y-2" onSubmit={event => { event.preventDefault(); save(chosen) }}>
    {multiple ? <fieldset className="space-y-1">
      <legend>Locations</legend>
      {account.targets.map(target => <label key={target.id} className="flex gap-2"><input type="checkbox" checked={chosen.includes(target.id)}
        onChange={event => setChosen(event.target.checked ? [...chosen, target.id] : chosen.filter(id => id !== target.id))} />{target.label}</label>)}
    </fieldset> : <label className="grid gap-1">{account.channel === 'pinterest' ? 'Board' : 'Account'}
      <select className={field} value={chosen[0] || ''} onChange={event => setChosen([event.target.value])}>
        <option value="">Choose a destination</option>
        {account.targets.map(target => <option key={target.id} value={target.id}>{target.label}</option>)}
      </select>
    </label>}
    <button type="submit" className={button} disabled={busy || !chosen[0]}>Save destination</button>
  </form>
}

type PostView = {
  connected: boolean; notice?: string; creator?: { label: string; username: string; privacy: string[]; comments: boolean; duet: boolean; stitch: boolean; maxSeconds: number }
  approved: boolean; settings?: ChannelSettings; targets: ChannelTarget[]; titles: string[]; text: string; image?: string; video?: string;
  preview: string; listing?: string; booking?: string; terms: string[]; duration?: number; commercial: boolean; verified: boolean;
  delivery?: { note: string; processing: boolean; status: string }; queued?: { run_at: string; note?: string }
}

const privacyLabels: Record<string, string> = {
  SELF_ONLY: 'Only me', PUBLIC_TO_EVERYONE: 'Everyone', MUTUAL_FOLLOW_FRIENDS: 'Friends',
  FOLLOWER_OF_CREATOR: 'Followers', private: 'Private', public: 'Public', unlisted: 'Unlisted',
}

export function ChannelPostOptions({ brandId, postId, channel, sync }: { brandId: string; postId: string; channel: Channel; sync: () => Promise<unknown> }) {
  const [view, setView] = useState<PostView>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const url = endpoint + '?' + new URLSearchParams({ brandId, postId, channel })
  const load = async () => {
    setBusy(true)
    setMessage('')
    try {
      await sync()
      setView(await request<PostView>(url + '&creator=true'))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not read the channel settings.')
    } finally { setBusy(false) }
  }
  const loaded = view !== undefined
  useEffect(() => {
    let live = true
    const poll = () => void request<PostView>(url).then(value => {
      if (live) setView(previous => previous && { ...previous, delivery: value.delivery, queued: value.queued })
    }).catch(() => {})
    if (!loaded) return
    const timer = window.setInterval(poll, 12_000)
    return () => { live = false; window.clearInterval(timer) }
  }, [url, loaded])
  const approve = async (settings: ChannelSettings) => {
    if (!view) return
    setBusy(true)
    setMessage('')
    try {
      await sync()
      await request(endpoint, { brandId, postId, channel, action: 'approve', settings, consent: true, preview: view.preview })
      setView(previous => previous ? { ...previous, approved: true, settings } : previous)
      setMessage('Publishing options approved for this draft.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not approve the channel settings.')
    } finally { setBusy(false) }
  }
  return <section className={box + ' text-sm'} aria-label={CHANNEL_NAMES[channel] + ' publishing settings'}>
    <button type="button" className={button} onClick={() => void load()} disabled={busy}>
      {view ? 'Refresh ' : 'Review '}{CHANNEL_NAMES[channel]} publishing options
    </button>
    {message && <p role="status">{message}</p>}
    {view?.notice && <p className={quiet}>{view.notice}</p>}
    {view?.delivery?.note && <p role="status">{view.delivery.note}</p>}
    {view?.queued && <p>{view.queued.note || 'Scheduled'} · {new Date(view.queued.run_at).toLocaleString()}</p>}
    {view && !view.connected && <p>Connect the channel and choose a destination under Studio → Connectors &amp; MCP.</p>}
    {view && !view.verified && <p>Check this draft before approving the channel settings.</p>}
    {view?.approved && <p className={quiet}>Publishing options approved.</p>}
    {view?.connected && view.verified && !view.delivery?.processing && view.delivery?.status !== 'published' && !view.queued &&
      <PostChannelForm key={JSON.stringify([view.text, view.settings, view.creator?.privacy, view.image, view.video])}
        view={view} channel={channel} busy={busy} approve={approve} />}
  </section>
}

function PostChannelForm({ view, channel, busy, approve }: { view: PostView; channel: Channel; busy: boolean; approve: (settings: ChannelSettings) => void }) {
  const [settings, setSettings] = useState<ChannelSettings>(view.settings || {
    target: view.targets.length === 1 ? view.targets[0].id : '', kind: 'standard', category: '22', madeForKids: false,
    comments: false, duet: false, stitch: false, commercial: view.commercial,
  })
  const [consent, setConsent] = useState(false)
  const patch = (value: Partial<ChannelSettings>) => setSettings(previous => ({ ...previous, ...value }))
  const creator = view.creator
  const video = !!view.video
  const privacy = channel === 'tiktok' ? creator?.privacy : channel === 'youtube' ? view.notice ? ['private'] : ['public','unlisted','private'] : undefined
  const titled = channel === 'youtube' || channel === 'pinterest'
  const requireCreator = channel === 'tiktok' && (!creator?.privacy.length || video && (view.duration || 0) > creator.maxSeconds)
  return <form className="space-y-3" onSubmit={event => {
    event.preventDefault()
    if (consent) approve(settings)
  }}>
    {channel === 'tiktok' && creator && <p>Creator account @{creator.username}{video ? ' · Up to ' + creator.maxSeconds + ' seconds' : ''}</p>}
    {requireCreator && <p role="status">The creator settings currently do not allow this draft. Check the account’s privacy or reel length.</p>}
    {channel !== 'tiktok' && <label className="grid gap-1">Destination<select required className={field} value={settings.target || ''}
      onChange={event => patch({ target: event.target.value })}>
      <option value="">Choose a destination</option>
      {view.targets.map(target => <option key={target.id} value={target.id}>{target.label}</option>)}
    </select></label>}
    <p className="whitespace-pre-wrap break-words">{view.text}</p>
    {channel === 'pinterest' && view.listing && <p className="break-all">Offer page · {view.listing}</p>}
    {channel === 'google_business_profile' && (view.booking || view.listing) && <p className="break-all">Button link · {view.booking || view.listing}</p>}
    {channel === 'google_business_profile' && settings.kind === 'offer' && !!view.terms.length &&
      <ul className="list-disc pl-5">{view.terms.map((term, index) => <li key={index}>{term}</li>)}</ul>}
    {view.video ? <video className="max-h-52 rounded" controls preload="metadata" src={view.video} /> :
      view.image && <Image src={view.image} alt="Checked post photo" width={180} height={180} unoptimized className="max-h-48 w-auto rounded object-contain" />}
    {titled && <label className="grid gap-1">Checked title<select required className={field} value={settings.title || ''}
      onChange={event => patch({ title: event.target.value })}>
      <option value="">Choose from the checked copy</option>
      {view.titles.map(title => <option key={title} value={title}>{title}</option>)}
    </select></label>}
    {titled && !view.titles.length && <p>Add a short headline or first caption line and check the draft again.</p>}
    {privacy && <label className="grid gap-1">Who can see this?<select required className={field} value={settings.privacy || ''}
      onChange={event => patch({ privacy: event.target.value })}>
      <option value="">Choose visibility</option>
      {privacy.map(option => <option key={option} value={option}>{privacyLabels[option]}</option>)}
    </select></label>}
    {channel === 'tiktok' && <fieldset className="space-y-1">
      <legend>Allow on TikTok</legend>
      <label className="flex gap-2"><input type="checkbox" checked={!!settings.comments && !!creator?.comments} disabled={!creator?.comments}
        onChange={event => patch({ comments: event.target.checked })} /> Comments</label>
      {video && <><label className="flex gap-2"><input type="checkbox" checked={!!settings.duet && !!creator?.duet} disabled={!creator?.duet}
        onChange={event => patch({ duet: event.target.checked })} /> Duet</label>
        <label className="flex gap-2"><input type="checkbox" checked={!!settings.stitch && !!creator?.stitch} disabled={!creator?.stitch}
          onChange={event => patch({ stitch: event.target.checked })} /> Stitch</label></>}
      <label className="flex gap-2"><input type="checkbox" checked={!!settings.commercial || view.commercial} disabled={view.commercial}
        onChange={event => patch({ commercial: event.target.checked })} /> Promote my own brand (TikTok labels this Promotional content)</label>
      <a className="underline" href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noreferrer">TikTok Music Usage Confirmation</a>
    </fieldset>}
    {channel === 'youtube' && <>
      <label className="grid gap-1">Category<select className={field} value={settings.category || '22'} onChange={event => patch({ category: event.target.value })}>
        {Object.entries({ 22: 'People & Blogs', 26: 'Howto & Style', 27: 'Education', 28: 'Science & Technology', 24: 'Entertainment', 17: 'Sports', 19: 'Travel & Events' })
          .map(([id, label]) => <option value={id} key={id}>{label}</option>)}
      </select></label>
      <label className="flex gap-2"><input type="checkbox" checked={!!settings.madeForKids}
        onChange={event => patch({ madeForKids: event.target.checked })} /> This video is made for kids</label>
      <a className="underline" href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">YouTube Terms of Service</a>
    </>}
    {(channel === 'google_business_profile' || channel === 'pinterest') && <label className="grid gap-1">Post type
      <select className={field} value={settings.kind || 'standard'} onChange={event => patch({ kind: event.target.value as ChannelSettings['kind'] })}>
        <option value="standard">{channel === 'pinterest' ? 'Pin' : 'What’s new'}</option>
        {channel === 'pinterest' ? <option value="product">Product Pin</option> : <><option value="offer">Offer</option><option value="event">Event</option></>}
      </select>
    </label>}
    <label className="flex gap-2"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />
      {channel === 'tiktok' ? 'I agree to TikTok’s Music Usage Confirmation and approve this media, caption and visibility for posting.' :
        'I approve this media, copy and destination for publishing.'}
    </label>
    <button type="submit" className={button} disabled={busy || !consent || requireCreator}>Approve publishing options</button>
  </form>
}
