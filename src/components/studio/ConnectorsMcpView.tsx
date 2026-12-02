'use client'

import { ChannelConnections } from './PublishingChannels'
import React, { useCallback, useEffect, useState } from 'react'
import { Check, Copy, ExternalLink, Loader2, Plug, Terminal, Trash2 } from 'lucide-react'
import { useBrandStore, type WorkspaceConnector } from '@/stores/brand'
import { flushBrandSync } from '@/lib/sync/brandSync'

interface ConnectorsMcpViewProps {
  brandId: string
  brandName: string
  connectors: WorkspaceConnector[]
}

interface AccountStatus {
  connected: boolean
  configured: boolean
  memberName?: string | null
  pageName?: string | null
  igUsername?: string | null
  options?: Array<{ pageId: string; pageName: string; igUsername: string | null }>
}
interface Integrations {
  ready: boolean
  slackConfigured: boolean
  slackLinked: boolean
  tokens: Array<{ id: string; name: string; last_used_at: string | null }>
}

const NONE: AccountStatus = { connected: false, configured: false }
const panel = { backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }
const quiet = { borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }
const solid = { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)', borderColor: 'var(--studio-accent)' }
const muted = { color: 'var(--studio-ink-muted)' }
const button = 'w-full py-2 rounded-xl text-xs font-semibold border inline-flex items-center justify-center gap-1.5 disabled:opacity-60'

export function ConnectorsMcpView({ brandId, brandName, connectors }: ConnectorsMcpViewProps) {
  const [meta, setMeta] = useState<AccountStatus>(NONE)
  const [linkedin, setLinkedin] = useState<AccountStatus>(NONE)
  const [more, setMore] = useState<Integrations | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [newToken, setNewToken] = useState<string | null>(null)
  const [slackCode, setSlackCode] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [banner, setBanner] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null
    const sp = new URLSearchParams(window.location.search)
    if (sp.get('meta_error')) return `Meta: ${sp.get('meta_error')}`
    if (sp.get('li_error')) return `LinkedIn: ${sp.get('li_error')}`
    if (sp.get('meta') === 'connected') return `Meta connected (${sp.get('ig') || 'account'}).`
    if (sp.get('linkedin') === 'connected') return `LinkedIn connected (${sp.get('li') || 'profile'}).`
    return null
  })

  const load = useCallback(async () => {
    const qs = `?brandId=${encodeURIComponent(brandId)}`
    const get = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    const [m, l, i] = await Promise.all([get(`/api/auth/meta/status${qs}`), get(`/api/auth/linkedin/status${qs}`), get(`/api/integrations${qs}`)])
    return { m: (m as AccountStatus) || NONE, l: (l as AccountStatus) || NONE, i: i?.ok ? (i as Integrations) : null }
  }, [brandId])

  const apply = useCallback((r: Awaited<ReturnType<typeof load>>) => {
    setMeta(r.m)
    setLinkedin(r.l)
    setMore(r.i)
  }, [])

  useEffect(() => {
    let active = true
    void load().then((r) => active && apply(r))
    return () => {
      active = false
    }
  }, [load, apply])

  // Browser Back from a sign-in page must not leave buttons disabled
  useEffect(() => {
    const reset = () => setBusy(null)
    const onVisible = () => document.visibilityState === 'visible' && reset()
    window.addEventListener('pageshow', reset)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('pageshow', reset)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  const run = async (key: string, work: () => Promise<string | null>) => {
    if (busy) return
    setBusy(key)
    try {
      const message = await work()
      if (message) setBanner(message)
      apply(await load())
    } catch {
      setBanner('That did not work. Please retry.')
    } finally {
      setBusy(null)
    }
  }

  const connect = async (provider: 'meta' | 'linkedin') => {
    if (busy) return
    setBusy(provider)
    await Promise.race([flushBrandSync(useBrandStore.getState().brands).catch(() => {}), new Promise((r) => setTimeout(r, 2500))])
    window.location.assign(`/api/auth/${provider}/connect?brandId=${encodeURIComponent(brandId)}`)
  }
  const call = async (url: string, method: string, body?: object) => {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    const json = await res.json().catch(() => ({}))
    return res.ok && json.ok !== false ? json : { error: json.error || 'That did not work. Please retry.' }
  }
  const disconnect = (provider: 'meta' | 'linkedin', label: string) =>
    run(provider, async () => (await call(`/api/auth/${provider}/status?brandId=${encodeURIComponent(brandId)}`, 'DELETE')).error || `Disconnected ${label} for ${brandName}.`)
  const choosePage = (pageId: string) =>
    run('choose', async () => (await call(`/api/auth/meta/status?brandId=${encodeURIComponent(brandId)}`, 'POST', { pageId })).error || 'Account chosen for this brand.')
  const integration = (action: string, extra: object = {}) => call('/api/integrations', 'POST', { brandId, action, ...extra })
  const copy = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value).catch(() => {})
    setCopied(key)
    setTimeout(() => setCopied(null), 1800)
  }

  const endpoint = typeof window === 'undefined' ? '/api/mcp' : `${window.location.origin}/api/mcp`
  const mcpConfig = JSON.stringify({ mcpServers: { blanc: { url: endpoint, headers: { Authorization: `Bearer ${newToken || 'YOUR_TOKEN'}` } } } }, null, 2)
  const setup = more && !more.ready ? 'One setup step is missing: run the publishing SQL file in Supabase.' : null

  const card = (c: WorkspaceConnector) => {
    const provider = c.id === 'conn_meta' ? 'meta' : c.id === 'conn_linkedin' ? 'linkedin' : null
    const status = provider === 'meta' ? meta : provider === 'linkedin' ? linkedin : null
    const label = provider === 'meta' ? 'Meta' : 'LinkedIn'
    const connected = status ? status.connected : c.id === 'conn_slack' ? Boolean(more?.slackLinked) : c.id === 'conn_mcp' ? Boolean(more?.tokens.length) : false
    const who = status?.igUsername ? `@${status.igUsername}` : status?.memberName || status?.pageName || 'Connected'
    return (
      <div key={c.id} className="rounded-2xl border p-5 flex flex-col justify-between space-y-4" style={{ backgroundColor: 'var(--studio-surface)', borderColor: connected ? 'var(--studio-ink)' : 'var(--studio-border)' }}>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider" style={muted}>{c.category}</span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-full border truncate max-w-[150px]" style={connected ? { borderColor: 'var(--studio-ok-border)', color: 'var(--studio-ok-ink)' } : { borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}>
              {connected ? (status ? who : 'Connected') : 'Not Connected'}
            </span>
          </div>
          <div className="text-sm font-semibold">{c.name}</div>
          <p className="text-xs leading-relaxed" style={muted}>{c.detail}</p>
        </div>

        {provider === 'meta' && (meta.options?.length || 0) > 1 && (
          <label className="block text-[11px] space-y-1">
            <span className="font-semibold">Account for {brandName}</span>
            <select
              value={meta.options!.find((o) => o.pageName === meta.pageName)?.pageId || ''}
              disabled={busy !== null}
              onChange={(e) => void choosePage(e.target.value)}
              className="w-full rounded-xl border px-2.5 py-2 text-xs"
              style={quiet}
            >
              <option value="" disabled>Choose the Page for this brand</option>
              {meta.options!.map((o) => (
                <option key={o.pageId} value={o.pageId}>{o.pageName}{o.igUsername ? ` (@${o.igUsername})` : ''}</option>
              ))}
            </select>
          </label>
        )}

        {provider && status ? (
          connected || (provider === 'meta' && (meta.options?.length || 0) > 1) ? (
            <button type="button" disabled={busy !== null} onClick={() => void disconnect(provider, label)} className={button} style={quiet}>
              <Plug className="w-3.5 h-3.5" /> Disconnect {label}
            </button>
          ) : (
            <button type="button" disabled={busy !== null} onClick={() => void connect(provider)} className={button} style={solid}>
              {busy === provider ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ExternalLink className="w-3.5 h-3.5" />}
              {busy === provider ? `Opening ${label}...` : `Connect ${label}`}
            </button>
          )
        ) : (
          <span className="text-[11px]" style={muted}>
            {c.id === 'conn_x' ? 'Not Available Yet' : 'Set up below.'}
          </span>
        )}
      </div>
    )
  }

  return (
    <div className="max-w-6xl mx-auto py-6 px-5 sm:px-8 space-y-6">
      <div className="pb-5 border-b space-y-1" style={{ borderColor: 'var(--studio-border)' }}>
        <h1 className="text-2xl font-semibold tracking-tight">Connectors &amp; MCP</h1>
        <p className="text-xs max-w-2xl" style={muted}>Accounts are connected for {brandName} only, and work on every device you sign in on.</p>
        <ChannelConnections key={brandId} brandId={brandId} />
      </div>

      {(banner || setup) && (
        <div className="rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-2" style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-ink)' }}>
          <span>{banner || setup}</span>
          {banner && <button type="button" onClick={() => setBanner(null)} className="underline text-[11px]">Dismiss</button>}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">{connectors.map(card)}</div>

      <section className="rounded-2xl border p-6 space-y-3" style={panel}>
        <h2 className="text-base font-semibold">Slack</h2>
        <p className="text-xs max-w-2xl leading-relaxed" style={muted}>
          Mention @blanc in Slack and the note becomes a proposal in {brandName}&apos;s Brand Brain. Nothing is used until you approve it.
        </p>
        {more?.slackLinked ? (
          <button type="button" disabled={busy !== null} onClick={() => void run('slack', async () => (await integration('slack_unlink')).error || 'Slack unlinked.')} className="px-4 py-2 rounded-xl text-xs font-semibold border disabled:opacity-60" style={quiet}>
            Unlink Slack
          </button>
        ) : !more?.slackConfigured ? (
          <p className="text-xs">Not set up yet. Create a Slack app, point its events to <code>/api/webhooks/slack</code>, and add SLACK_SIGNING_SECRET in Vercel.</p>
        ) : slackCode ? (
          <p className="text-xs">In Slack, post <strong>@blanc link {slackCode}</strong> within 30 minutes, then reload this page.</p>
        ) : (
          <button type="button" disabled={busy !== null} onClick={() => void run('slack', async () => { const r = await integration('slack_code'); if (r.code) setSlackCode(r.code); return r.error || null })} className="px-4 py-2 rounded-xl text-xs font-semibold border disabled:opacity-60" style={solid}>
            Link a Slack workspace
          </button>
        )}
      </section>

      <section className="rounded-2xl border p-6 space-y-4" style={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold inline-flex items-center gap-2"><Terminal className="w-4 h-4" /> MCP access</h2>
            <p className="text-xs max-w-2xl leading-relaxed mt-1" style={muted}>
              Let Claude or another MCP client read this workspace&apos;s brains and calendars, propose rules, comment, and approve checked posts. A token works for this workspace only.
            </p>
          </div>
          <button type="button" disabled={busy !== null} onClick={() => void run('token', async () => { const r = await integration('create_token', { name: 'MCP' }); if (r.token) setNewToken(r.token); return r.error || null })} className="px-4 py-2 rounded-xl text-xs font-semibold border disabled:opacity-60" style={solid}>
            Create token
          </button>
        </div>
        {newToken && <p className="text-xs">Copy the config now. The token is shown only once.</p>}
        <div className="relative">
          <pre className="rounded-xl border p-4 text-xs font-mono overflow-x-auto leading-relaxed" style={quiet}>{mcpConfig}</pre>
          <button type="button" onClick={() => void copy('mcp', mcpConfig)} className="absolute top-2 right-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px]" style={panel}>
            {copied === 'mcp' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />} {copied === 'mcp' ? 'Copied' : 'Copy'}
          </button>
        </div>
        {(more?.tokens || []).map((t) => (
          <div key={t.id} className="flex items-center justify-between gap-3 text-xs border-t pt-3" style={{ borderColor: 'var(--studio-border)' }}>
            <span>{t.name} <span style={muted}>{t.last_used_at ? `last used ${new Date(t.last_used_at).toLocaleDateString()}` : 'never used'}</span></span>
            <button type="button" disabled={busy !== null} onClick={() => void run('token', async () => (await integration('revoke_token', { tokenId: t.id })).error || 'Token revoked.')} className="inline-flex items-center gap-1 underline">
              <Trash2 className="w-3 h-3" /> Revoke
            </button>
          </div>
        ))}
      </section>
    </div>
  )
}
