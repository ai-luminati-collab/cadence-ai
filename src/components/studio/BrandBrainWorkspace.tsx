'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { Plus, Search, RotateCcw, Check, Upload, AlertTriangle } from 'lucide-react'
import { listBeliefs, createBelief, updateBelief, resolveReview, type Belief, type BeliefKind } from '@/actions/beliefs'
import { checkRuleConflictAction } from '@/actions/agencySuite'
import { stripLongDashes } from '@/lib/text-hygiene'
import { CorticalBrain3D, type BrainNeuronItem } from './CorticalBrain3D'
import { BrandMemoryImportModal, type CommittedImportedRule } from './BrandMemoryImportModal'
import { BrandKitEditor } from '@/components/onboarding/BrandKitEditor'
import type { BrandVisualKit } from '@/stores/brand'

interface BrandBrainWorkspaceProps {
  brandId: string
  brandName: string
  industry?: string
  theme?: 'black' | 'white'
  visualKit?: BrandVisualKit
  onUpdateVisualKit?: (kit: BrandVisualKit) => void
  fallbackRules?: string[]
  inhibitedClaims?: string[]
  onAddLocalRule?: (statement: string) => void
  onRemoveLocalRule?: (statement: string) => void
  onAddInhibitedClaims?: (claims: string[]) => void
  onBeliefMutated?: (flagged: number) => void
  onCommitImportedMemory?: (rules: CommittedImportedRule[], skippedStatements?: string[]) => Promise<void> | void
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
  visualKit,
  onUpdateVisualKit,
  fallbackRules = [],
  inhibitedClaims = [],
  onAddLocalRule,
  onRemoveLocalRule,
  onAddInhibitedClaims,
  onBeliefMutated,
  onCommitImportedMemory,
}: BrandBrainWorkspaceProps) {
  const [beliefs, setBeliefs] = useState<Belief[]>([])
  const [brainTab, setBrainTab] = useState<'memories' | 'kit'>('memories')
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
  const [pendingConflict, setPendingConflict] = useState<{
    statement: string
    kind: BeliefKind
    polarity: 'do' | 'avoid' | 'neutral'
    conflictingRuleId: string | null
    conflictingStatement: string
    explanation: string
  } | null>(null)

  const brandIdRef = React.useRef(brandId)
  const loadSeqRef = React.useRef(0)

  const load = async (targetId = brandId) => {
    const seq = ++loadSeqRef.current
    brandIdRef.current = targetId
    setLoading(true)
    try {
      const res = await Promise.race([
        listBeliefs(targetId, { status: 'all' }),
        new Promise<{ ok: false; error: string }>((resolve) =>
          setTimeout(() => resolve({ ok: false, error: 'timeout' }), 8000)
        ),
      ])
      if (seq !== loadSeqRef.current || brandIdRef.current !== targetId) return
      if (res.ok) {
        const activeList = res.data.filter((b) => b.status !== 'retired' && b.brandId === targetId)
        setBeliefs(activeList)
        setSelectedId((prev) => (prev && activeList.some((b) => b.id === prev) ? prev : activeList[0]?.id || null))
      }
    } finally {
      if (seq === loadSeqRef.current) setLoading(false)
    }
  }

  useEffect(() => {
    brandIdRef.current = brandId
    setBeliefs([])
    setSelectedId(null)
    setPendingConflict(null)
    setSaving(false)
    void load(brandId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId])

  // ALWAYS merge DB beliefs + non-duplicate seeded fallback rules so adding 1 rule turns 9 -> 10 (NEVER 9 -> 1!)
  const allBeliefs = useMemo<Belief[]>(() => {
    const dbOnly = beliefs.filter((b) => b.brandId === brandId)
    const seen = new Set(dbOnly.map((b) => stripLongDashes(b.statement).trim().toLowerCase()))
    const seeded: Belief[] = []
    fallbackRules.forEach((r, i) => {
      const clean = stripLongDashes(r).trim()
      if (!clean) return
      const key = clean.toLowerCase()
      if (seen.has(key)) return
      seen.add(key)
      seeded.push({
        id: `local_${i}`,
        brandId,
        kind: 'rule' as const,
        polarity:
          !/^verified\s+(?:product|service|offering|catalog)/i.test(clean) &&
          !/\(\s*never\s+invent\s+others\s*\)/i.test(clean) &&
          /^(?:never|avoid|ban|forbid|don't|do not|no exclamation)\b/i.test(clean)
            ? 'avoid'
            : /^verified\s+/i.test(clean)
              ? 'neutral'
              : 'do',
        statement: clean,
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
      })
    })
    return [...dbOnly, ...seeded]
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

  const persistRuleNow = async (
    clean: string,
    kind: BeliefKind,
    polarity: 'do' | 'avoid' | 'neutral',
    replaceRuleId?: string | null,
    replaceStatement?: string | null
  ) => {
    if (replaceRuleId && !replaceRuleId.startsWith('local_')) {
      await updateBelief(replaceRuleId, { status: 'retired' }, 'Replaced by newer founder guardrail').catch(() => {})
    }
    if (replaceStatement && onRemoveLocalRule) {
      onRemoveLocalRule(replaceStatement)
    }
    const res = await createBelief(brandId, {
      kind,
      polarity,
      statement: clean,
      status: 'active',
      origin: 'user',
      confidence: 1.0,
    })
    if (onAddLocalRule) {
      onAddLocalRule(clean)
    }
    if (res.ok) {
      setNewStatement('')
      setPendingConflict(null)
      setNotice(replaceStatement ? 'Replaced conflicting rule and wired into 3D Brand Brain.' : 'Wired into 3D Brand Brain.')
      await load(brandId)
      onBeliefMutated?.(0)
    } else if (onAddLocalRule) {
      setNewStatement('')
      setPendingConflict(null)
      setNotice('Wired into 3D Brand Brain.')
    } else {
      setNotice(res.error || 'Could not save belief right now.')
    }
  }

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newStatement.trim()) return
    setSaving(true)
    setPendingConflict(null)
    try {
      const clean = stripLongDashes(newStatement.trim())
      const activeExisting = allBeliefs
        .filter((b) => b.status === 'active')
        .map((b) => ({ id: b.id, polarity: b.polarity, statement: b.statement }))

      if (activeExisting.length > 0) {
        const conflictCheck = await checkRuleConflictAction({
          brandName,
          newStatement: clean,
          newPolarity,
          existingRules: activeExisting,
        }).catch(() => ({ success: false as const, data: undefined }))

        if (conflictCheck.success && conflictCheck.data?.hasConflict && conflictCheck.data.conflictingStatement) {
          setPendingConflict({
            statement: clean,
            kind: newKind,
            polarity: newPolarity,
            conflictingRuleId: conflictCheck.data.conflictingRuleId,
            conflictingStatement: conflictCheck.data.conflictingStatement,
            explanation: conflictCheck.data.explanation,
          })
          setNotice('Contradiction detected against an existing Brand Brain rule. Choose how to resolve below.')
          return
        }
      }

      await persistRuleNow(clean, newKind, newPolarity)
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
      await load(brandId)
      onBeliefMutated?.(res.data.flagged || 0)
    }
  }

  const handleResolve = async (belief: Belief) => {
    const res = await resolveReview(belief.id)
    if (res.ok) {
      setNotice('Marked verified.')
      await load(brandId)
    }
  }

  const handleCommitImported = async (rules: CommittedImportedRule[], skippedStatements: string[] = []) => {
    setImportOpen(false)
    if (skippedStatements.length > 0 && onAddInhibitedClaims) {
      onAddInhibitedClaims(skippedStatements)
    }
    if (rules.length === 0) {
      if (skippedStatements.length > 0) {
        setNotice(`Blocked ${skippedStatements.length} skipped claim(s) from resurfacing.`)
      }
      return
    }
    setSaving(true)
    try {
      const cleanedRules = rules
        .map((r) => ({ ...r, statement: stripLongDashes(r.statement.trim()) }))
        .filter((r) => r.statement.length > 0)

      // Persist all accepted rules in parallel with a timeout guard so wiring NEVER hangs!
      const writes = Promise.allSettled(
        cleanedRules.map((item) =>
          createBelief(brandId, {
            kind: item.kind,
            polarity: item.polarity,
            statement: item.statement,
            status: 'active',
            origin: 'user',
            confidence: 0.96,
          })
        )
      )
      await Promise.race([writes, new Promise((r) => setTimeout(r, 9000))])

      for (const item of cleanedRules) {
        if (onAddLocalRule) onAddLocalRule(item.statement)
      }
      if (onCommitImportedMemory) {
        await Promise.resolve(onCommitImportedMemory(cleanedRules, skippedStatements)).catch(() => {})
      }
      await load(brandId)
      onBeliefMutated?.(0)
      const skipMsg =
        skippedStatements.length > 0
          ? ` Blocked ${skippedStatements.length} skipped claim(s) in Inhibitory Memory.`
          : ''
      setNotice(`Committed ${cleanedRules.length} verified memories into your 3D Brand Brain.${skipMsg}`)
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
          {onUpdateVisualKit && (
            <div className="inline-flex rounded-full border p-0.5 text-xs" style={{ borderColor: 'var(--studio-border-strong)' }}>
              <button
                type="button"
                onClick={() => setBrainTab('memories')}
                className="px-3 py-1 rounded-full font-medium"
                style={
                  brainTab === 'memories'
                    ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }
                    : { color: 'var(--studio-ink-muted)' }
                }
              >
                Memories
              </button>
              <button
                type="button"
                onClick={() => setBrainTab('kit')}
                className="px-3 py-1 rounded-full font-medium"
                style={
                  brainTab === 'kit'
                    ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }
                    : { color: 'var(--studio-ink-muted)' }
                }
              >
                Brand Kit
              </button>
            </div>
          )}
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
            {loading ? 'Syncing Brand Brain...' : `${allBeliefs.length} Active Memories`}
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

      {brainTab === 'kit' && onUpdateVisualKit ? (
        <BrandKitEditor
          brandId={brandId}
          brandName={brandName}
          variant="studio"
          kit={
            visualKit || {
              productShots: [],
              styleScreenshots: [],
              directionMode: 'prompt',
            }
          }
          onChange={(nextKit) => onUpdateVisualKit(nextKit)}
          onApprove={(approvedKit) => {
            onUpdateVisualKit(approvedKit)
            setNotice('Brand kit saved and approved.')
          }}
        />
      ) : (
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
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium hover:opacity-85"
                        style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink)' }}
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
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium hover:opacity-85"
                        style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink)' }}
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
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label
                  htmlFor="brain-rule-polarity"
                  className="block text-[10px] font-mono uppercase tracking-wider"
                  style={{ color: 'var(--studio-ink-muted)' }}
                >
                  Rule Polarity
                </label>
                <select
                  id="brain-rule-polarity"
                  value={newPolarity}
                  onChange={(e) => setNewPolarity(e.target.value as 'do' | 'avoid' | 'neutral')}
                  className="w-full rounded-xl border px-3 py-2 text-xs focus:outline-none"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                >
                  <option value="do">DO Playbook</option>
                  <option value="avoid">AVOID Guardrail</option>
                  <option value="neutral">Verified Fact</option>
                </select>
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="brain-memory-kind"
                  className="block text-[10px] font-mono uppercase tracking-wider"
                  style={{ color: 'var(--studio-ink-muted)' }}
                >
                  Memory Kind
                </label>
                <select
                  id="brain-memory-kind"
                  value={newKind}
                  onChange={(e) => setNewKind(e.target.value as BeliefKind)}
                  className="w-full rounded-xl border px-3 py-2 text-xs focus:outline-none"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                >
                  <option value="rule">Guardrail</option>
                  <option value="fact">Verified Fact</option>
                  <option value="constitution">Constitution</option>
                  <option value="audience_trait">ICP &amp; Psych</option>
                  <option value="lesson">Learned Lesson</option>
                </select>
              </div>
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
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-semibold border transition-opacity disabled:opacity-65 disabled:cursor-not-allowed"
              style={{
                backgroundColor: 'var(--studio-accent)',
                color: 'var(--studio-bg)',
                borderColor: 'var(--studio-border-strong)',
              }}
            >
              <Plus className="w-3.5 h-3.5" /> {saving ? 'Checking & Wiring...' : 'Wire Into 3D Brand Brain'}
            </button>

            {pendingConflict && (
              <div
                className="rounded-xl border p-3.5 space-y-2.5 text-xs"
                style={{
                  borderColor: 'var(--studio-warn-border)',
                  backgroundColor: 'var(--studio-warn-bg)',
                }}
              >
                <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--studio-warn-ink)' }}>
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  Conflict Detected With Existing Rule
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--studio-ink)' }}>
                  {pendingConflict.explanation}
                </p>
                <div
                  className="rounded-lg border p-2 text-[11px] font-mono"
                  style={{
                    backgroundColor: 'var(--studio-bg)',
                    borderColor: 'var(--studio-border-strong)',
                    color: 'var(--studio-ink)',
                  }}
                >
                  Existing: &ldquo;{pendingConflict.conflictingStatement}&rdquo;
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      setSaving(true)
                      try {
                        await persistRuleNow(
                          pendingConflict.statement,
                          pendingConflict.kind,
                          pendingConflict.polarity,
                          pendingConflict.conflictingRuleId,
                          pendingConflict.conflictingStatement
                        )
                      } finally {
                        setSaving(false)
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-400 text-black text-[11px] font-semibold hover:opacity-90"
                  >
                    Replace Old Rule
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      setSaving(true)
                      try {
                        await persistRuleNow(
                          pendingConflict.statement,
                          pendingConflict.kind,
                          pendingConflict.polarity
                        )
                      } finally {
                        setSaving(false)
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg border border-white/25 text-[11px] font-medium hover:bg-white/10"
                  >
                    Keep Both Anyway
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingConflict(null)
                      setSaving(false)
                      setNotice(null)
                    }}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] opacity-75 hover:opacity-100"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {inhibitedClaims.length > 0 && (
              <div className="pt-2 border-t text-[11px] font-mono" style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}>
                Inhibitory Memory: {inhibitedClaims.length} skipped/excluded claim(s) actively blocked
              </div>
            )}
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

            {loading && visibleBeliefs.length === 0 ? (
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
      )}

      {importOpen && (
        <BrandMemoryImportModal
          brandId={brandId}
          brandName={brandName}
          industry={industry}
          onClose={() => setImportOpen(false)}
          onCommitMemory={(rules, skipped) => void handleCommitImported(rules, skipped)}
        />
      )}
    </div>
  )
}
