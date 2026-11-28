'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { Check, Plus, RotateCcw, AlertTriangle, Sparkles, Search } from 'lucide-react'
import { listBeliefs, createBelief, updateBelief, resolveReview, type Belief, type BeliefKind } from '@/actions/beliefs'

interface BrandBrainWorkspaceProps {
  brandId: string
  brandName: string
  fallbackRules?: string[]
  onBeliefMutated?: (flagged: number) => void
}

const KIND_META: Record<BeliefKind, { label: string; ring: number }> = {
  constitution: { label: 'Constitution', ring: 1 },
  fact: { label: 'Verified Fact', ring: 1 },
  audience_trait: { label: 'ICP & Psych', ring: 2 },
  plan_rationale: { label: 'Strategy', ring: 2 },
  rule: { label: 'Guardrail', ring: 2 },
  lesson: { label: 'Learned', ring: 3 },
  user_preference: { label: 'Preference', ring: 3 },
}

export function BrandBrainWorkspace({
  brandId,
  brandName,
  fallbackRules = [],
  onBeliefMutated,
}: BrandBrainWorkspaceProps) {
  const [beliefs, setBeliefs] = useState<Belief[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<'all' | 'active' | 'proposed' | 'review'>('all')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [newStatement, setNewStatement] = useState('')
  const [newKind, setNewKind] = useState<BeliefKind>('rule')
  const [newPolarity, setNewPolarity] = useState<'do' | 'avoid' | 'neutral'>('do')
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    try {
      const res = await listBeliefs(brandId, { status: 'all' })
      if (res.ok) {
        const activeList = res.data.filter((b) => b.status !== 'retired')
        setBeliefs(activeList)
        if (!selectedId && activeList[0]) setSelectedId(activeList[0].id)
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId])

  const allBeliefs = useMemo<Belief[]>(() => {
    if (beliefs.length > 0) return beliefs
    return fallbackRules.map((r, i) => ({
      id: `local_${i}`,
      brandId,
      kind: 'rule' as const,
      polarity: /never|avoid|ban|don't/i.test(r) ? 'avoid' : 'do',
      statement: r,
      scope: {},
      confidence: 0.9,
      status: 'active' as const,
      needsReview: false,
      reviewReason: null,
      subjectUserId: null,
      origin: 'user' as const,
      version: 1,
      validFrom: new Date().toISOString(),
      validTo: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }))
  }, [beliefs, fallbackRules, brandId])

  const visibleBeliefs = useMemo(() => {
    return allBeliefs.filter((b) => {
      if (filter === 'active' && b.status !== 'active') return false
      if (filter === 'proposed' && b.status !== 'proposed') return false
      if (filter === 'review' && !b.needsReview) return false
      if (query.trim() && !b.statement.toLowerCase().includes(query.toLowerCase())) return false
      return true
    })
  }, [allBeliefs, filter, query])

  const selected = visibleBeliefs.find((b) => b.id === selectedId) || visibleBeliefs[0] || null

  // Architectural orbital layout (3 concentric rings by belief depth)
  const graphNodes = useMemo(() => {
    const capped = allBeliefs.slice(0, 14)
    const cx = 220
    const cy = 185
    return capped.map((b, i) => {
      const ring = KIND_META[b.kind]?.ring || 2
      const r = ring === 1 ? 68 : ring === 2 ? 116 : 154
      const angle = (Math.PI * 2 * i) / Math.max(1, capped.length) - Math.PI / 2
      return {
        belief: b,
        x: Math.round(cx + r * Math.cos(angle)),
        y: Math.round(cy + r * Math.sin(angle)),
      }
    })
  }, [allBeliefs])

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newStatement.trim()) return
    setSaving(true)
    try {
      const res = await createBelief(brandId, {
        kind: newKind,
        polarity: newPolarity,
        statement: newStatement.trim(),
        confidence: 0.95,
        status: 'active',
        origin: 'user',
        evidence: [{ sourceType: 'user', note: 'Added in Brand Brain workspace' }],
      })
      if (res.ok) {
        setNewStatement('')
        setNotice('Saved to Brand Brain. Every specialist will obey this rule immediately.')
        await load()
        onBeliefMutated?.(0)
      }
    } finally {
      setSaving(false)
    }
  }

  const handleApprove = async (b: Belief) => {
    if (b.id.startsWith('local_')) return
    const res = await updateBelief(b.id, { status: 'active', confidence: 0.92 }, 'Approved by founder')
    if (res.ok) {
      setNotice('Belief activated.')
      await load()
      onBeliefMutated?.(res.data.flagged)
    }
  }

  const handleRetire = async (b: Belief) => {
    if (b.id.startsWith('local_')) return
    const res = await updateBelief(b.id, { status: 'retired' }, 'Retired by founder')
    if (res.ok) {
      setNotice(
        res.data.flagged > 0
          ? `Belief retired. ${res.data.flagged} dependent item(s) flagged for re-check.`
          : 'Belief retired.'
      )
      await load()
      onBeliefMutated?.(res.data.flagged)
    }
  }

  const handleConfirmValid = async (b: Belief) => {
    if (b.id.startsWith('local_')) return
    const res = await resolveReview(b.id, 'Confirmed valid')
    if (res.ok) {
      setNotice('Marked verified.')
      await load()
    }
  }

  return (
    <div className="max-w-6xl mx-auto py-6 px-5 sm:px-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
            Living Brand Brain (Reasons Graph)
          </div>
          <h1 className="text-2xl font-semibold tracking-tight mt-0.5">{brandName} Knowledge Map</h1>
          <p className="text-xs mt-1" style={{ color: 'var(--studio-ink-muted)' }}>
            Every fact, rule, and learned edit lives here. Changing any core belief automatically flags affected posts.
          </p>
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          {(['all', 'active', 'proposed', 'review'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setFilter(tab)}
              className="px-3 py-1.5 rounded-full border capitalize font-medium"
              style={
                filter === tab
                  ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)', borderColor: 'var(--studio-accent)' }
                  : { backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }
              }
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div
          className="rounded-xl border px-4 py-2.5 text-xs flex items-center gap-2"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Teach Brand Brain Bar */}
      <form
        onSubmit={handleAdd}
        className="rounded-2xl border p-4 flex flex-wrap items-center gap-2.5"
        style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
      >
        <select
          value={newKind}
          onChange={(e) => setNewKind(e.target.value as BeliefKind)}
          className="text-xs px-3 py-2 rounded-xl border"
          style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
        >
          <option value="rule">Guardrail</option>
          <option value="fact">Verified Fact</option>
          <option value="constitution">Constitution</option>
          <option value="audience_trait">ICP Trait</option>
          <option value="user_preference">Preference</option>
        </select>
        <select
          value={newPolarity}
          onChange={(e) => setNewPolarity(e.target.value as 'do' | 'avoid' | 'neutral')}
          className="text-xs px-3 py-2 rounded-xl border"
          style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
        >
          <option value="do">DO</option>
          <option value="avoid">AVOID</option>
          <option value="neutral">FACT</option>
        </select>
        <input
          type="text"
          value={newStatement}
          onChange={(e) => setNewStatement(e.target.value)}
          placeholder="Teach the Brand Brain a permanent rule or verified product fact..."
          className="flex-1 min-w-[240px] text-xs px-3.5 py-2 rounded-xl border focus:outline-none"
          style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
        />
        <button
          type="submit"
          disabled={saving || !newStatement.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium disabled:opacity-45"
          style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
        >
          <Plus className="w-3.5 h-3.5" /> Add Belief
        </button>
      </form>

      {/* Main 2-Column Spacious Brain Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Architectural Orbital Constellation */}
        <div
          className="lg:col-span-6 rounded-3xl border p-6 space-y-4"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
        >
          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
            <span>Click any node to inspect provenance & impact</span>
            <span className="font-mono">{allBeliefs.length} beliefs</span>
          </div>

          <div className="rounded-2xl border p-3" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}>
            <svg viewBox="0 0 440 370" className="w-full h-auto select-none">
              <circle cx="220" cy="185" r="154" fill="none" stroke="var(--studio-border)" strokeDasharray="3 5" />
              <circle cx="220" cy="185" r="116" fill="none" stroke="var(--studio-border)" strokeDasharray="3 5" />
              <circle cx="220" cy="185" r="68" fill="none" stroke="var(--studio-border)" strokeDasharray="3 5" />

              {/* Center Brand Core */}
              <circle cx="220" cy="185" r="22" fill="var(--studio-surface)" stroke="var(--studio-ink)" strokeWidth="1.5" />
              <text x="220" y="189" textAnchor="middle" fill="var(--studio-ink)" fontSize="11" fontWeight="600">
                {brandName.slice(0, 6)}
              </text>

              {graphNodes.map((n) => {
                const isSel = selected?.id === n.belief.id
                return (
                  <line
                    key={`e_${n.belief.id}`}
                    x1="220"
                    y1="185"
                    x2={n.x}
                    y2={n.y}
                    stroke={isSel ? 'var(--studio-ink)' : 'var(--studio-border-strong)'}
                    strokeWidth={isSel ? 1.8 : 1}
                    opacity={isSel ? 0.95 : 0.55}
                  />
                )
              })}

              {graphNodes.map((n) => {
                const isSel = selected?.id === n.belief.id
                const isProp = n.belief.status === 'proposed'
                return (
                  <g key={n.belief.id} onClick={() => setSelectedId(n.belief.id)} className="cursor-pointer">
                    {isSel && <circle cx={n.x} cy={n.y} r="16" fill="var(--studio-ink)" opacity="0.1" />}
                    <circle
                      cx={n.x}
                      cy={n.y}
                      r={isSel ? 8 : 5.5}
                      fill={isProp ? '#F59E0B' : isSel ? 'var(--studio-ink)' : 'var(--studio-surface)'}
                      stroke={isProp ? '#D97706' : 'var(--studio-ink)'}
                      strokeWidth="1.8"
                    />
                    <text
                      x={n.x}
                      y={n.y + 20}
                      textAnchor="middle"
                      fill={isSel ? 'var(--studio-ink)' : 'var(--studio-ink-muted)'}
                      fontSize="10.5"
                      fontWeight={isSel ? '600' : '400'}
                    >
                      {KIND_META[n.belief.kind]?.label}
                    </text>
                  </g>
                )
              })}
            </svg>
          </div>

          {selected && (
            <div className="rounded-2xl border p-4 space-y-3" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}>
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold uppercase tracking-wider">
                  {KIND_META[selected.kind]?.label} / {selected.polarity.toUpperCase()}
                </span>
                <span className="font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                  v{selected.version} / {Math.round(selected.confidence * 100)}% confidence
                </span>
              </div>
              <p className="text-sm leading-relaxed">{selected.statement}</p>
              {selected.needsReview && (
                <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  <span>{selected.reviewReason || 'Upstream belief changed. Please verify.'}</span>
                </div>
              )}
              <div className="flex items-center justify-between pt-2 border-t text-xs" style={{ borderColor: 'var(--studio-border)' }}>
                <span style={{ color: 'var(--studio-ink-muted)' }}>Source: {selected.origin}</span>
                <div className="flex items-center gap-2">
                  {selected.status === 'proposed' && (
                    <button onClick={() => handleApprove(selected)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-medium">
                      <Check className="w-3 h-3" /> Activate
                    </button>
                  )}
                  {selected.needsReview && (
                    <button onClick={() => handleConfirmValid(selected)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border">
                      <RotateCcw className="w-3 h-3" /> Keep Valid
                    </button>
                  )}
                  {!selected.id.startsWith('local_') && (
                    <button onClick={() => handleRetire(selected)} className="px-2.5 py-1 rounded-lg text-rose-600 hover:bg-rose-50">
                      Retire
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Searchable Belief Ledger */}
        <div className="lg:col-span-6 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3.5 top-2.5" style={{ color: 'var(--studio-ink-muted)' }} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search beliefs, product facts, tone rules..."
              className="w-full rounded-xl border pl-10 pr-3.5 py-2 text-xs focus:outline-none"
              style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
            />
          </div>

          {loading && visibleBeliefs.length === 0 ? (
            <div className="text-xs py-12 text-center" style={{ color: 'var(--studio-ink-muted)' }}>
              Loading Brand Brain...
            </div>
          ) : visibleBeliefs.length === 0 ? (
            <div className="rounded-2xl border border-dashed p-10 text-center text-xs" style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }}>
              No matching beliefs yet.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
              {visibleBeliefs.map((b) => {
                const active = selected?.id === b.id
                return (
                  <div
                    key={b.id}
                    onClick={() => setSelectedId(b.id)}
                    className="rounded-2xl border p-4 cursor-pointer transition-all space-y-2"
                    style={{
                      backgroundColor: 'var(--studio-surface)',
                      borderColor: active ? 'var(--studio-ink)' : 'var(--studio-border)',
                    }}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold">
                        {KIND_META[b.kind]?.label} ({b.polarity.toUpperCase()})
                      </span>
                      <span className="font-mono text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                        {b.status === 'proposed' ? 'PROPOSED' : `${Math.round(b.confidence * 100)}%`}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                      {b.statement}
                    </p>
                    <div className="w-full h-1 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--studio-bg)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.round(b.confidence * 100)}%`, backgroundColor: 'var(--studio-ink)' }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
