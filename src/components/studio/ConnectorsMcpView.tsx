'use client'

import React, { useEffect, useState } from 'react'
import { Check, Copy, Plug, Send, Terminal, ShieldCheck, ExternalLink, Loader2 } from 'lucide-react'
import { useBrandStore, type WorkspaceConnector } from '@/stores/brand'
import { flushBrandSync } from '@/lib/sync/brandSync'

interface ConnectorsMcpViewProps {
  brandId: string
  brandName: string
  connectors: WorkspaceConnector[]
  onToggleConnector: (id: string) => void
  onSimulateSlackMention: (channel: string, message: string) => void
}

export function ConnectorsMcpView({
  brandId,
  brandName,
  connectors,
  onToggleConnector,
  onSimulateSlackMention,
}: ConnectorsMcpViewProps) {
  const [copiedMcp, setCopiedMcp] = useState(false)
  const [slackChannel, setSlackChannel] = useState('#marketing-launch')
  const [slackText, setSlackText] = useState(
    `@blanc add this to your brand brain and plan a brief for a small launch campaign in next month's calendar: enterprise teams keep asking for local-only privacy proof.`
  )
  const [slackNotice, setSlackNotice] = useState<string | null>(null)
  const [metaStatus, setMetaStatus] = useState<{
    connected: boolean
    igUsername: string | null
    pageName: string | null
    configured: boolean
  }>({ connected: false, igUsername: null, pageName: null, configured: false })
  const [liStatus, setLiStatus] = useState<{
    connected: boolean
    memberName: string | null
    configured: boolean
  }>({ connected: false, memberName: null, configured: false })
  const [metaBanner, setMetaBanner] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null
    const sp = new URLSearchParams(window.location.search)
    const mErr = sp.get('meta_error')
    const mOk = sp.get('meta')
    const ig = sp.get('ig')
    const lErr = sp.get('li_error')
    const lOk = sp.get('linkedin')
    const liName = sp.get('li')
    if (mOk === 'connected') return `Meta Unified Login connected (${ig || 'Instagram Business Account'}).`
    if (mErr) return `Meta connection note: ${mErr}`
    if (lOk === 'connected') return `LinkedIn OAuth connected (${liName || 'LinkedIn Member'}).`
    if (lErr) return `LinkedIn connection note: ${lErr}`
    return null
  })

  useEffect(() => {
    let active = true
    const qs = `?brandId=${encodeURIComponent(brandId)}`
    setMetaStatus({ connected: false, igUsername: null, pageName: null, configured: false })
    setLiStatus({ connected: false, memberName: null, configured: false })

    fetch(`/api/auth/meta/status${qs}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return
        setMetaStatus({
          connected: Boolean(data?.connected),
          igUsername: data?.igUsername || null,
          pageName: data?.pageName || null,
          configured: Boolean(data?.configured),
        })
      })
      .catch(() => {})

    fetch(`/api/auth/linkedin/status${qs}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return
        setLiStatus({
          connected: Boolean(data?.connected),
          memberName: data?.memberName || null,
          configured: Boolean(data?.configured),
        })
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [brandId])

  const [connectingProvider, setConnectingProvider] = useState<'meta' | 'linkedin' | null>(null)

  // Reset OAuth loading state immediately on browser Back (bfcache restore) or tab refocus
  useEffect(() => {
    const resetConnecting = () => setConnectingProvider(null)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') setConnectingProvider(null)
    }
    window.addEventListener('pageshow', resetConnecting)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pageshow', resetConnecting)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  const handleStartOAuth = async (provider: 'meta' | 'linkedin') => {
    if (connectingProvider) return
    setConnectingProvider(provider)
    try {
      // Flush all pending calendar/strategy/live-stage edits to Cloud DB BEFORE leaving for OAuth
      await Promise.race([
        flushBrandSync(useBrandStore.getState().brands).catch(() => {}),
        new Promise((r) => setTimeout(r, 2500)),
      ])
    } finally {
      window.location.assign(`/api/auth/${provider}/connect?brandId=${encodeURIComponent(brandId)}`)
    }
  }

  const handleMetaDisconnect = async () => {
    await fetch(`/api/auth/meta/status?brandId=${encodeURIComponent(brandId)}`, { method: 'DELETE' }).catch(() => {})
    setMetaStatus((prev) => ({ ...prev, connected: false, igUsername: null, pageName: null }))
    setMetaBanner(`Disconnected Meta Unified Login for ${brandName}.`)
  }

  const handleLinkedInDisconnect = async () => {
    await fetch(`/api/auth/linkedin/status?brandId=${encodeURIComponent(brandId)}`, { method: 'DELETE' }).catch(() => {})
    setLiStatus((prev) => ({ ...prev, connected: false, memberName: null }))
    setMetaBanner(`Disconnected LinkedIn OAuth for ${brandName}.`)
  }

  const mcpEndpoint =
    typeof window !== 'undefined' && window.location.origin.startsWith('http')
      ? `${window.location.origin}/api/mcp`
      : 'https://cadence-ai-one.vercel.app/api/mcp'

  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        blanc: {
          url: mcpEndpoint,
          headers: {
            Authorization: 'Bearer <YOUR_BLANC_MCP_TOKEN>',
          },
          defaultBrandId: brandId,
        },
      },
    },
    null,
    2
  )

  const handleCopyMcp = async () => {
    try {
      await navigator.clipboard.writeText(mcpConfigJson)
      setCopiedMcp(true)
      setTimeout(() => setCopiedMcp(false), 1800)
    } catch {
      // ignore
    }
  }

  const handleTriggerSlack = (e: React.FormEvent) => {
    e.preventDefault()
    if (!slackText.trim()) return
    onSimulateSlackMention(slackChannel.trim() || '#marketing', slackText.trim())
    setSlackNotice(
      `Captured @blanc mention from ${slackChannel}. Added a pending Brand Brain proposal in Today & Approvals and posted the campaign brief inside BLANC.`
    )
  }

  return (
    <div className="max-w-5xl mx-auto py-6 px-5 sm:px-8 space-y-6">
      <div
        className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b"
        style={{ borderColor: 'var(--studio-border)' }}
      >
        <div className="space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
            Publishing APIs, Slack Listener &amp; Native MCP Server
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Connectors &amp; MCP</h1>
          <p className="text-xs max-w-2xl" style={{ color: 'var(--studio-ink-muted)' }}>
            Connect Meta Graph API, LinkedIn, X, and Slack for {brandName}, or plug Claude directly into BLANC&apos;s live Streamable HTTP MCP Server.
          </p>
        </div>

        <span
          className="inline-flex items-center gap-1.5 text-xs font-mono px-3 py-1 rounded-full border"
          style={{ borderColor: 'var(--studio-border-strong)' }}
        >
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
          /api/mcp Live Endpoint
        </span>
      </div>

      {metaBanner && (
        <div
          className="rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-2"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-ink)' }}
        >
          <span>{metaBanner}</span>
          <button type="button" onClick={() => setMetaBanner(null)} className="underline text-[11px]">
            Dismiss
          </button>
        </div>
      )}

      {/* Platform Connectors Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {connectors.map((c) => {
          const isMeta = c.id === 'conn_meta'
          const isLinkedIn = c.id === 'conn_linkedin'
          const isX = c.id === 'conn_x'
          const isConnected = isMeta ? metaStatus.connected : isLinkedIn ? liStatus.connected : isX ? false : c.connected
          return (
            <div
              key={c.id}
              className="rounded-2xl border p-5 flex flex-col justify-between space-y-4"
              style={{
                backgroundColor: 'var(--studio-surface)',
                borderColor: isConnected ? 'var(--studio-ink)' : 'var(--studio-border)',
              }}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                    {c.category}
                  </span>
                  <span
                    className="text-[11px] font-mono px-2 py-0.5 rounded-full border truncate max-w-[140px]"
                    style={{
                      borderColor: isConnected ? '#22c55e' : 'var(--studio-border)',
                      color: isConnected ? '#22c55e' : 'var(--studio-ink-muted)',
                    }}
                  >
                    {isConnected
                      ? isMeta && metaStatus.igUsername
                        ? `@${metaStatus.igUsername}`
                        : isLinkedIn && liStatus.memberName
                          ? liStatus.memberName
                          : 'Connected'
                      : 'Not Connected'}
                  </span>
                </div>
                <div className="text-sm font-semibold">{c.name}</div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                  {c.detail}
                </p>
              </div>

              {isMeta ? (
                isConnected ? (
                  <button
                    type="button"
                    onClick={() => void handleMetaDisconnect()}
                    className="w-full py-2 rounded-xl text-xs font-semibold border inline-flex items-center justify-center gap-1.5"
                    style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }}
                  >
                    <Plug className="w-3.5 h-3.5" /> Disconnect Meta
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={connectingProvider !== null}
                    onClick={() => void handleStartOAuth('meta')}
                    className="w-full py-2 rounded-xl text-xs font-semibold border inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)', borderColor: 'var(--studio-accent)' }}
                  >
                    {connectingProvider === 'meta' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ExternalLink className="w-3.5 h-3.5" />}
                    {connectingProvider === 'meta' ? 'Saving & Opening Meta...' : 'Connect via Meta Unified Login'}
                  </button>
                )
              ) : isLinkedIn ? (
                isConnected ? (
                  <button
                    type="button"
                    onClick={() => void handleLinkedInDisconnect()}
                    className="w-full py-2 rounded-xl text-xs font-semibold border inline-flex items-center justify-center gap-1.5"
                    style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }}
                  >
                    <Plug className="w-3.5 h-3.5" /> Disconnect LinkedIn
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={connectingProvider !== null}
                    onClick={() => void handleStartOAuth('linkedin')}
                    className="w-full py-2 rounded-xl text-xs font-semibold border inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)', borderColor: 'var(--studio-accent)' }}
                  >
                    {connectingProvider === 'linkedin' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ExternalLink className="w-3.5 h-3.5" />}
                    {connectingProvider === 'linkedin' ? 'Saving & Opening LinkedIn...' : 'Connect via LinkedIn OAuth'}
                  </button>
                )
              ) : isX ? (
                <button
                  type="button"
                  onClick={() =>
                    setMetaBanner(
                      'X API v2 direct publishing requires adding X_ACCESS_TOKEN in Vercel Environment Variables (BLANC never fakes a connected status).'
                    )
                  }
                  className="w-full py-2 rounded-xl text-xs font-semibold border inline-flex items-center justify-center gap-1.5"
                  style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }}
                >
                  <Plug className="w-3.5 h-3.5" /> Setup Required (X API Key)
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onToggleConnector(c.id)}
                  className="w-full py-2 rounded-xl text-xs font-semibold border inline-flex items-center justify-center gap-1.5"
                  style={
                    isConnected
                      ? { borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }
                      : { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)', borderColor: 'var(--studio-accent)' }
                  }
                >
                  <Plug className="w-3.5 h-3.5" />
                  {isConnected ? 'Disconnect' : 'Connect'}
                </button>
              )}
            </div>
          )
        })}
      </div>

      {/* Live Slack @blanc Listener Simulator */}
      <div
        className="rounded-2xl border p-6 space-y-4"
        style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
              Slack Events Webhook (/api/webhooks/slack)
            </div>
            <h2 className="text-base font-semibold mt-0.5">
              Mention @blanc in any Slack channel to teach the Brand Brain &amp; plan next month&apos;s brief
            </h2>
          </div>
        </div>

        <form onSubmit={handleTriggerSlack} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              value={slackChannel}
              onChange={(e) => setSlackChannel(e.target.value)}
              placeholder="#channel"
              className="rounded-xl border px-3 py-2 text-xs font-mono focus:outline-none"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            />
            <input
              type="text"
              value={slackText}
              onChange={(e) => setSlackText(e.target.value)}
              placeholder="@blanc add this to your brand brain and plan a brief..."
              className="sm:col-span-3 rounded-xl border px-3 py-2 text-xs focus:outline-none"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
              Test the end-to-end Slack capture loop locally before linking your Slack App signing secret.
            </span>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
            >
              <Send className="w-3.5 h-3.5" /> Simulate @blanc Mention
            </button>
          </div>
        </form>

        {slackNotice && (
          <div
            className="rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-2"
            style={{ backgroundColor: 'var(--studio-bg)', borderColor: '#22c55e' }}
          >
            <span>{slackNotice}</span>
            <button type="button" onClick={() => setSlackNotice(null)} className="underline text-[11px]">
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* Native BLANC MCP Server Card */}
      <div
        className="rounded-2xl border p-6 space-y-4"
        style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-ink)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
              <Terminal className="w-3.5 h-3.5" /> Native BLANC MCP Server (JSON-RPC 2.0 Streamable HTTP)
            </div>
            <h2 className="text-base font-semibold mt-0.5">
              Connect Claude Desktop or any MCP client directly to your Brand Brain &amp; Calendar
            </h2>
          </div>

          <button
            type="button"
            onClick={() => void handleCopyMcp()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold"
            style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
          >
            {copiedMcp ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedMcp ? 'Copied Claude Config' : 'Copy Claude MCP Config'}
          </button>
        </div>

        <pre
          className="rounded-xl border p-4 text-xs font-mono overflow-x-auto leading-relaxed"
          style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
        >
          {mcpConfigJson}
        </pre>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] font-mono">
          {[
            'list_brands',
            'read_brand_brain',
            'add_brand_belief',
            'get_calendar',
            'comment_on_post',
            'approve_post',
          ].map((tool) => (
            <div
              key={tool}
              className="rounded-lg border px-3 py-1.5"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
            >
              tool: {tool}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
