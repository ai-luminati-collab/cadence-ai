'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { Plus, Search, RotateCcw, Check, Upload } from 'lucide-react'
import { listBeliefs, createBelief, updateBelief, resolveReview, type Belief, type BeliefKind } from '@/actions/beliefs'
import { stripLongDashes } from '@/lib/text-hygiene'
import { CorticalBrain3D, type BrainNeuronItem } from './CorticalBrain3D'
import { BrandMemoryImportModal, type CommittedImportedRule } from './BrandMemoryImportModal'

interface BrandBrainWorkspaceProps {
  brandId: string
  brandName: string
  industry?: string
  theme?: 'black' | 'white'
  fallbackRules?: string[]
  onAddLocalRule?: (statement: string) => void
  onRemoveLocalRule?: (statement: string) => void
  onBeliefMutated?: (flagged: number) => void
  onCommitImportedMemory?: (rules: CommittedImportedRule[]) => Promise<void> | void
}

const KIND_LABELS: Record<BeliefKind, string> = {
  constitution: 'Constitution',
  fact: 'Verified Fact',
  audience_trait: 'ICP & Psych',
  plan_rationale: 'Strategy',
  rule: 'Guardrail',
  lesson: 'Learned',
  user_preference: 'Preference',
}

export function BrandBrainWorkspace({
  brandId,
  brandName,
  industry = 'B2B / Consumer Brand',
  theme = 'black',
  fallbackRules = [],
  onAddLocalRule,
  onRemoveLocalRule,
  onBeliefMutated,
  onCommitImportedMemory,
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
  const [importOpen, setImportOpen] = useState(false)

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
      statement: stripLongDashes(r),
      scope: {},
      confidence: 0.92,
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

  const neuronItems = useMemo<BrainNeuronItem[]>(() => {
    const base = allBeliefs.slice(0, 10).map((b) => ({
      id: b.id,
      label: KIND_LABELS[b.kind] || 'Memory',
      polarity: b.polarity,
    }))
    if (base.length > 0) return base
    return [
      { id: 'seed_1', label: 'Core Truth', polarity: 'neutral' },
      { id: 'seed_2', label: 'Do Playbook', polarity: 'do' },
      { id: 'seed_3', label: 'Hard Bans', polarity: 'avoid' },
      { id: 'seed_4', label: '3-Day Radar', polarity: 'trend' },
    ]
  }, [allBeliefs])

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newStatement.trim()) return
    setSaving(true)
    try {
      const clean = stripLongDashes(newStatement.trim())
      const res = await createBelief(brandId, {
        kind: newKind,
        polarity: newPolarity,
        statement: clean,
        status: 'active',
        origin: 'user',
        confidence: 1.0,
      })
      if (res.ok) {
        setNewStatement('')
        setNotice('Wired into 3D Brand Brain.')
        await load()
        onBeliefMutated?.(0)
      } else if (onAddLocalRule) {
        onAddLocalRule(clean)
        setNewStatement('')
        setNotice('Wired into 3D Brand Brain.')
      } else {
        setNotice(res.error || 'Could not save belief right now.')
      }
    } finally {
      setSaving(false)
    }
  }

  const handleStatusChange = async (belief: Belief, status: 'active' | 'retired') => {
    const res = await updateBelief(
      belief.id,
      { status },
      status === 'active' ? 'Approved by founder in 3D Brand Brain' : 'Retired by founder in 3D Brand Brain'
    )
    if (res.ok) {
      setNotice(status === 'active' ? 'Approved into 3D Brand Brain.' : 'Retired from active memory.')
      await load()
      onBeliefMutated?.(res.data.flagged || 0)
    }
  }

  const handleResolve = async (belief: Belief) => {
    const res = await resolveReview(belief.id)
    if (res.ok) {
      setNotice('Marked verified.')
      await load()
    }
  }

  const handleCommitImported = async (rules: CommittedImportedRule[]) => {
    setImportOpen(false)
    if (rules.length === 0) return
    setSaving(true)
    try {
      let savedCount = 0
      for (const item of rules) {
        const clean = stripLongDashes(item.statement.trim())
        if (!clean) continue
        const res = await createBelief(brandId, {
          kind: item.kind,
          polarity: item.polarity,
          statement: clean,
          status: 'active',
          origin: 'user',
          confidence: 0.96,
        })
        if (res.ok) {
          savedCount += 1
        }
        if (onAddLocalRule) {
          onAddLocalRule(clean)
        }
      }
      if (onCommitImportedMemory) {
        await onCommitImportedMemory(rules)
      }
      await load()
      onBeliefMutated?.(0)
      setNotice(`Committed ${savedCount || rules.length} verified memories into your 3D Brand Brain.`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="max-w-6xl mx-auto py-6 px-5 sm:px-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b" style={{ borderColor: 'var(--studio-border)' }}>
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
            Finalized 3D Volumetric Cortical Brand Brain
          </div>
          <h1 className="text-2xl font-semibold tracking-tight mt-0.5">{brandName} Brand Brain</h1>
          <p className="text-xs mt-1" style={{ color: 'var(--studio-ink-muted)' }}>
            Drag to orbit in 3D. Click any memory anchor to fire its live cortical cascade across your specialists, Slack, and MCP.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
          >
            <Upload className="w-3.5 h-3.5" />
            Import from ChatGPT / Claude / MD
          </button>
          <span className="text-xs font-mono px-3 py-1.5 rounded-full border" style={{ borderColor: 'var(--studio-border-strong)' }}>
            {allBeliefs.length} Active Memories
          </span>
        </div>
      </div>

      {notice && (
        <div
          className="px-4 py-2.5 rounded-xl border text-xs flex items-center justify-between"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
        >
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline text-[11px]">
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Finalized 3D Volumetric Cortical Brain + Inspector */}
        <div className="lg:col-span-7 space-y-4">
          <CorticalBrain3D
            items={neuronItems}
            selectedId={selected?.id || null}
            theme={theme}
            onSelect={(id) => setSelectedId(id)}
          />

          {selected && (
            <div
              className="rounded-2xl border p-5 space-y-3"
              style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-ink)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span
                    className="px-2.5 py-0.5 rounded-full border text-[11px] font-semibold uppercase"
                    style={{
                      borderColor:
                        selected.polarity === 'avoid'
                          ? '#ef4444'
                          : selected.polarity === 'do'
                            ? '#22c55e'
                            : 'var(--studio-border-strong)',
                    }}
                  >
                    {KIND_LABELS[selected.kind] || selected.kind}
                  </span>
                  <span className="font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                    {Math.round((selected.confidence || 0.9) * 100)}% confidence
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {!selected.id.startsWith('local_') ? (
                    <>
                      {selected.status === 'proposed' && (
                        <button
                          type="button"
                          onClick={() => void handleStatusChange(selected, 'active')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium"
                          style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                        >
                          <Check className="w-3 h-3" /> Approve
                        </button>
                      )}
                      {selected.needsReview && (
                        <button
                          type="button"
                          onClick={() => void handleResolve(selected)}
                          className="px-2.5 py-1 rounded-lg border text-xs"
                          style={{ borderColor: 'var(--studio-border-strong)' }}
                        >
                          Keep As-Is
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleStatusChange(selected, 'retired')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs"
                        style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
                      >
                        <RotateCcw className="w-3 h-3" /> Revert / Retire
                      </button>
                    </>
                  ) : (
                    onRemoveLocalRule && (
                      <button
                        type="button"
                        onClick={() => {
                          onRemoveLocalRule(selected.statement)
                          setNotice('Reverted & retired rule from 3D Brand Brain.')
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs"
                        style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }}
                      >
                        <RotateCcw className="w-3 h-3" /> Revert / Retire
                      </button>
                    )
                  )}
                </div>
              </div>

              <p className="text-sm font-medium leading-relaxed">{stripLongDashes(selected.statement)}</p>
            </div>
          )}
        </div>

        {/* Right: Teach Memory + Searchable Belief Ledger */}
        <div className="lg:col-span-5 space-y-4">
          <form
            onSubmit={handleAdd}
            className="rounded-2xl border p-5 space-y-3"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
          >
            <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
              Teach New Memory
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={newPolarity}
                onChange={(e) => setNewPolarity(e.target.value as 'do' | 'avoid' | 'neutral')}
                className="rounded-xl border px-3 py-2 text-xs focus:outline-none"
                style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
              >
                <option value="do">DO Playbook</option>
                <option value="avoid">AVOID Guardrail</option>
                <option value="neutral">Verified Fact</option>
              </select>
              <select
                value={newKind}
                onChange={(e) => setNewKind(e.target.value as BeliefKind)}
                className="rounded-xl border px-3 py-2 text-xs focus:outline-none"
                style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
              >
                <option value="rule">Guardrail</option>
                <option value="fact">Verified Fact</option>
                <option value="constitution">Constitution</option>
                <option value="audience_trait">ICP &amp; Psych</option>
                <option value="lesson">Learned Lesson</option>
              </select>
            </div>
            <textarea
              rows={2}
              value={newStatement}
              onChange={(e) => setNewStatement(e.target.value)}
              placeholder="Add a permanent brand rule, product fact, or hard ban..."
              className="w-full rounded-xl border p-2.5 text-xs focus:outline-none"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            />
            <button
              type="submit"
              disabled={saving || !newStatement.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold disabled:opacity-45"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
            >
              <Plus className="w-3.5 h-3.5" /> {saving ? 'Wiring...' : 'Wire Into 3D Brand Brain'}
            </button>
          </form>

          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search Brand Brain..."
                  className="w-full rounded-xl border pl-8 pr-3 py-2 text-xs focus:outline-none"
                  style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
                />
              </div>
              {(['all', 'active', 'proposed'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className="px-2.5 py-2 rounded-xl border text-[11px] capitalize"
                  style={
                    filter === f
                      ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)', borderColor: 'var(--studio-accent)' }
                      : { borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }
                  }
                >
                  {f}
                </button>
              ))}
            </div>

            {loading ? (
              <div className="text-xs p-4 text-center" style={{ color: 'var(--studio-ink-muted)' }}>
                Loading memories...
              </div>
            ) : visibleBeliefs.length === 0 ? (
              <div className="rounded-2xl border border-dashed p-6 text-center text-xs" style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}>
                No matching memories yet. Add a rule above or approve Research.
              </div>
            ) : (
              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                {visibleBeliefs.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setSelectedId(b.id)}
                    className="w-full text-left rounded-xl border p-3.5 space-y-1 transition-colors"
                    style={{
                      backgroundColor: selected?.id === b.id ? 'var(--studio-rail)' : 'var(--studio-surface)',
                      borderColor: selected?.id === b.id ? 'var(--studio-ink)' : 'var(--studio-border)',
                    }}
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span
                        className="uppercase font-semibold"
                        style={{
                          color: b.polarity === 'avoid' ? '#ef4444' : b.polarity === 'do' ? '#22c55e' : 'var(--studio-ink-muted)',
                        }}
                      >
                        {KIND_LABELS[b.kind] || b.kind}
                      </span>
                      <span style={{ color: 'var(--studio-ink-muted)' }}>{Math.round((b.confidence || 0.9) * 100)}%</span>
                    </div>
                    <div className="text-xs leading-relaxed">{stripLongDashes(b.statement)}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {importOpen && (
        <BrandMemoryImportModal
          brandName={brandName}
          industry={industry}
          onClose={() => setImportOpen(false)}
          onCommitMemory={(rules) => void handleCommitImported(rules)}
        />
      )}
    </div>
  )
}
