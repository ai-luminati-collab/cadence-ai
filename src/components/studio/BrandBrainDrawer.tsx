'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { X, Check, AlertTriangle, RotateCcw, Plus, Sparkles } from 'lucide-react'
import { listBeliefs, createBelief, updateBelief, resolveReview, type Belief, type BeliefKind } from '@/actions/beliefs'

interface BrandBrainDrawerProps {
  open: boolean
  brandId: string
  brandName: string
  fallbackRules?: string[]
  onClose: () => void
  onBeliefMutated?: (flaggedCount: number) => void
}

const KIND_LABELS: Record<BeliefKind, string> = {
  constitution: 'Constitution',
  rule: 'Guardrail',
  fact: 'Verified Fact',
  audience_trait: 'ICP & Psych',
  plan_rationale: 'Strategy',
  lesson: 'Learned',
  user_preference: 'Preference',
}

export function BrandBrainDrawer({
  open,
  brandId,
  brandName,
  fallbackRules = [],
  onClose,
  onBeliefMutated,
}: BrandBrainDrawerProps) {
  const [beliefs, setBeliefs] = useState<Belief[]>([])
  const [loading, setLoading] = useState(false)
  const [view, setView] = useState<'constellation' | 'ledger'>('constellation')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [newStatement, setNewStatement] = useState('')
  const [newKind, setNewKind] = useState<BeliefKind>('rule')
  const [newPolarity, setNewPolarity] = useState<'do' | 'avoid' | 'neutral'>('do')
  const [saving, setSaving] = useState(false)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)

  const refresh = async () => {
    setLoading(true)
    try {
      const res = await listBeliefs(brandId, { status: 'all' })
      if (res.ok) {
        const live = res.data.filter((b) => b.status !== 'retired')
        setBeliefs(live)
        if (!selectedId && live.length > 0) setSelectedId(live[0].id)
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open && brandId) void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, brandId])

  // If server beliefs haven't been seeded yet, display local Brand OS rules gracefully
  const displayBeliefs = useMemo<Belief[]>(() => {
    if (beliefs.length > 0) return beliefs
    return fallbackRules.map((r, i) => ({
      id: `local_${i}`,
      brandId,
      kind: 'rule' as const,
      polarity: /never|avoid|don't|ban/i.test(r) ? 'avoid' : 'do',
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

  const selected = displayBeliefs.find((b) => b.id === selectedId) || displayBeliefs[0] || null

  // Deterministic circular constellation layout (max 10 visible nodes for clean calm aesthetics)
  const nodes = useMemo(() => {
    const visible = displayBeliefs.slice(0, 10)
    const cx = 175
    const cy = 126
    const radius = visible.length <= 4 ? 72 : 88
    return visible.map((b, i) => {
      const angle = (Math.PI * 2 * i) / Math.max(1, visible.length) - Math.PI / 2
      return {
        belief: b,
        x: Math.round(cx + radius * Math.cos(angle)),
        y: Math.round(cy + radius * Math.sin(angle)),
      }
    })
  }, [displayBeliefs])

  const handleAddBelief = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newStatement.trim()) return
    setSaving(true)
    setStatusMsg(null)
    try {
      const res = await createBelief(brandId, {
        kind: newKind,
        polarity: newPolarity,
        statement: newStatement.trim(),
        confidence: 0.95,
        status: 'active',
        origin: 'user',
        evidence: [{ sourceType: 'user', note: 'Added directly in Brand Brain' }],
      })
      if (res.ok) {
        setNewStatement('')
        setStatusMsg('Added to Brand Brain.')
        await refresh()
        onBeliefMutated?.(0)
      } else {
        setStatusMsg(res.error)
      }
    } finally {
      setSaving(false)
    }
  }

  const handleApproveProposed = async (belief: Belief) => {
    if (belief.id.startsWith('local_')) return
    const res = await updateBelief(belief.id, { status: 'active', confidence: 0.9 }, 'Approved by founder')
    if (res.ok) {
      setStatusMsg('Belief activated.')
      await refresh()
      onBeliefMutated?.(res.data.flagged)
    }
  }

  const handleRetire = async (belief: Belief) => {
    if (belief.id.startsWith('local_')) return
    const res = await updateBelief(belief.id, { status: 'retired' }, 'Retired by founder')
    if (res.ok) {
      setStatusMsg(
        res.data.flagged > 0
          ? `Belief retired. ${res.data.flagged} dependent item(s) flagged for re-check.`
          : 'Belief retired.'
      )
      await refresh()
      onBeliefMutated?.(res.data.flagged)
    }
  }

  const handleResolveReview = async (belief: Belief) => {
    if (belief.id.startsWith('local_')) return
    const res = await resolveReview(belief.id, 'Confirmed valid')
    if (res.ok) {
      setStatusMsg('Marked reviewed.')
      await refresh()
    }
  }

  if (!open) return null

  const proposedCount = displayBeliefs.filter((b) => b.status === 'proposed').length
  const flaggedCount = displayBeliefs.filter((b) => b.needsReview).length

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-[2px]">
      <div
        className="w-full max-w-[440px] h-full flex flex-col border-l shadow-2xl"
        style={{
          backgroundColor: 'var(--studio-surface)',
          borderColor: 'var(--studio-border)',
          color: 'var(--studio-ink)',
        }}
      >
        {/* Header */}
        <div
          className="px-5 py-4 border-b flex items-center justify-between gap-3"
          style={{ borderColor: 'var(--studio-border)' }}
        >
          <div>
            <div className="text-xs uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
              Living Brand Brain · Reasons Graph
            </div>
            <h2 className="text-base font-semibold tracking-tight mt-0.5">{brandName}</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg border transition-colors hover:opacity-80"
            style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
            aria-label="Close Brand Brain"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* View Switcher + Signal Counts */}
        <div
          className="px-5 py-3 border-b flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-bg)' }}
        >
          <div
            className="inline-flex rounded-lg border p-0.5 text-xs"
            style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-surface)' }}
          >
            <button
              onClick={() => setView('constellation')}
              className="px-2.5 py-1 rounded-md font-medium transition-colors"
              style={
                view === 'constellation'
                  ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }
                  : { color: 'var(--studio-ink-muted)' }
              }
            >
              Constellation
            </button>
            <button
              onClick={() => setView('ledger')}
              className="px-2.5 py-1 rounded-md font-medium transition-colors"
              style={
                view === 'ledger'
                  ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }
                  : { color: 'var(--studio-ink-muted)' }
              }
            >
              Ledger ({displayBeliefs.length})
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            {proposedCount > 0 && (
              <span className="px-2 py-0.5 rounded-full border text-amber-600 border-amber-300 bg-amber-50 dark:bg-amber-500/10 dark:text-amber-300">
                {proposedCount} proposed
              </span>
            )}
            {flaggedCount > 0 && (
              <span className="px-2 py-0.5 rounded-full border text-rose-600 border-rose-300 bg-rose-50 dark:bg-rose-500/10 dark:text-rose-300">
                {flaggedCount} review
              </span>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading && displayBeliefs.length === 0 ? (
            <div className="text-xs py-10 text-center" style={{ color: 'var(--studio-ink-muted)' }}>
              Loading Reasons Graph…
            </div>
          ) : view === 'constellation' ? (
            <>
              {/* Calm Monochrome Geometric Constellation */}
              <div
                className="rounded-xl border p-3"
                style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-bg)' }}
              >
                <svg viewBox="0 0 350 252" className="w-full h-auto select-none">
                  <circle cx="175" cy="126" r="92" fill="none" stroke="var(--studio-border)" strokeDasharray="2 4" />
                  <circle cx="175" cy="126" r="46" fill="none" stroke="var(--studio-border)" strokeDasharray="2 4" />
                  <circle cx="175" cy="126" r="5" fill="var(--studio-ink)" opacity="0.25" />

                  {nodes.map((n) => {
                    const isSel = selected?.id === n.belief.id
                    return (
                      <line
                        key={`edge_${n.belief.id}`}
                        x1="175"
                        y1="126"
                        x2={n.x}
                        y2={n.y}
                        stroke={isSel ? 'var(--studio-ink)' : 'var(--studio-border-strong)'}
                        strokeWidth={isSel ? 1.5 : 0.9}
                        opacity={isSel ? 0.9 : 0.6}
                      />
                    )
                  })}

                  {nodes.map((n) => {
                    const isSel = selected?.id === n.belief.id
                    const isProposed = n.belief.status === 'proposed'
                    return (
                      <g
                        key={n.belief.id}
                        onClick={() => setSelectedId(n.belief.id)}
                        className="cursor-pointer"
                      >
                        {isSel && <circle cx={n.x} cy={n.y} r="14" fill="var(--studio-ink)" opacity="0.1" />}
                        <circle
                          cx={n.x}
                          cy={n.y}
                          r={isSel ? 6.5 : 4.5}
                          fill={isProposed ? '#F59E0B' : isSel ? 'var(--studio-ink)' : 'var(--studio-surface)'}
                          stroke={isProposed ? '#D97706' : 'var(--studio-ink)'}
                          strokeWidth="1.6"
                        />
                        <text
                          x={n.x}
                          y={n.y + 18}
                          textAnchor="middle"
                          fill={isSel ? 'var(--studio-ink)' : 'var(--studio-ink-muted)'}
                          fontSize="10"
                          fontWeight={isSel ? '600' : '400'}
                        >
                          {KIND_LABELS[n.belief.kind]}
                        </text>
                      </g>
                    )
                  })}
                </svg>
              </div>

              {/* Selected Node Detail */}
              {selected ? (
                <div
                  className="rounded-xl border p-4 space-y-3"
                  style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-bg)' }}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold uppercase tracking-wider">
                      {KIND_LABELS[selected.kind]} · {selected.polarity.toUpperCase()}
                    </span>
                    <span className="font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                      v{selected.version} · {Math.round(selected.confidence * 100)}%
                    </span>
                  </div>

                  <p className="text-sm leading-relaxed">{selected.statement}</p>

                  {selected.needsReview && (
                    <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-200">
                      <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      <span>{selected.reviewReason || 'An upstream belief changed — verify this still holds.'}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t text-xs" style={{ borderColor: 'var(--studio-border)' }}>
                    <span style={{ color: 'var(--studio-ink-muted)' }}>Origin: {selected.origin}</span>
                    <div className="flex items-center gap-2">
                      {selected.status === 'proposed' && (
                        <button
                          onClick={() => handleApproveProposed(selected)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 text-white font-medium hover:bg-emerald-500"
                        >
                          <Check className="w-3 h-3" /> Activate
                        </button>
                      )}
                      {selected.needsReview && (
                        <button
                          onClick={() => handleResolveReview(selected)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border font-medium"
                          style={{ borderColor: 'var(--studio-border)' }}
                        >
                          <RotateCcw className="w-3 h-3" /> Still valid
                        </button>
                      )}
                      {!selected.id.startsWith('local_') && (
                        <button
                          onClick={() => handleRetire(selected)}
                          className="px-2 py-1 rounded-md text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                        >
                          Retire
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-center py-6" style={{ color: 'var(--studio-ink-muted)' }}>
                  No beliefs yet. Approving Research or Strategy populates the Brand Brain automatically.
                </div>
              )}
            </>
          ) : (
            <div className="space-y-2.5">
              {displayBeliefs.map((b) => (
                <div
                  key={b.id}
                  onClick={() => {
                    setSelectedId(b.id)
                    setView('constellation')
                  }}
                  className="p-3.5 rounded-xl border cursor-pointer transition-colors hover:opacity-90 space-y-1.5"
                  style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-bg)' }}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">
                      {KIND_LABELS[b.kind]} · {b.polarity}
                    </span>
                    <span className="font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                      {b.status === 'proposed' ? 'PROPOSED' : `${Math.round(b.confidence * 100)}%`}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                    {b.statement}
                  </p>
                </div>
              ))}
            </div>
          )}

          {statusMsg && (
            <div className="text-xs px-3 py-2 rounded-lg border flex items-center gap-2" style={{ borderColor: 'var(--studio-border)' }}>
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}
        </div>

        {/* Footer: Add Direct Belief */}
        <form
          onSubmit={handleAddBelief}
          className="p-4 border-t space-y-2.5"
          style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-bg)' }}
        >
          <div className="flex items-center gap-2">
            <select
              value={newKind}
              onChange={(e) => setNewKind(e.target.value as BeliefKind)}
              className="text-xs px-2 py-1.5 rounded-lg border"
              style={{
                borderColor: 'var(--studio-border)',
                backgroundColor: 'var(--studio-surface)',
                color: 'var(--studio-ink)',
              }}
            >
              <option value="rule">Guardrail</option>
              <option value="fact">Fact</option>
              <option value="constitution">Constitution</option>
              <option value="audience_trait">ICP Trait</option>
              <option value="user_preference">Preference</option>
            </select>
            <select
              value={newPolarity}
              onChange={(e) => setNewPolarity(e.target.value as 'do' | 'avoid' | 'neutral')}
              className="text-xs px-2 py-1.5 rounded-lg border"
              style={{
                borderColor: 'var(--studio-border)',
                backgroundColor: 'var(--studio-surface)',
                color: 'var(--studio-ink)',
              }}
            >
              <option value="do">DO</option>
              <option value="avoid">AVOID</option>
              <option value="neutral">FACT</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newStatement}
              onChange={(e) => setNewStatement(e.target.value)}
              placeholder="Teach the Brand Brain a permanent rule..."
              className="flex-1 text-xs px-3 py-2 rounded-lg border focus:outline-none"
              style={{
                borderColor: 'var(--studio-border)',
                backgroundColor: 'var(--studio-surface)',
                color: 'var(--studio-ink)',
              }}
            />
            <button
              type="submit"
              disabled={saving || !newStatement.trim()}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium disabled:opacity-50"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
