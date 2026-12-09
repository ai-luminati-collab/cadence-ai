'use client'

import React, { useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Loader2, Pencil, Plus, RefreshCw, Search, X } from 'lucide-react'
import type { CompetitorHandle } from '@/stores/brand'
import { findPages, scanCompetitors, type FoundPages, type Platform } from './onboarding-api'

const MAX_COMPETITORS = 5
const ALL_PLATFORMS: Platform[] = ['instagram', 'linkedin', 'facebook', 'x']
const START_ROWS = 3

interface CompetitorRow {
  key: string
  name: string
  website: string
}

let rowSeq = 0
function emptyRows(count: number): CompetitorRow[] {
  return Array.from({ length: count }, () => ({ key: `row_${++rowSeq}`, name: '', website: '' }))
}

const PLATFORM_LABELS: Record<Platform, string> = {
  instagram: 'Instagram',
  linkedin: 'LinkedIn',
  facebook: 'Facebook',
  x: 'X',
}

export interface StepCompetitorsProps {
  brandId: string
  brandName: string
  selectedPlatforms: string[]
  competitors: CompetitorHandle[]
  onChange: (next: CompetitorHandle[]) => void
  onBack: () => void
  onSkip: () => void
  onContinue: () => void
}

function activePlatformKeys(selectedPlatforms: string[]): Platform[] {
  const lowered = selectedPlatforms.map((p) => p.toLowerCase())
  const keys = ALL_PLATFORMS.filter((k) => lowered.includes(k))
  return keys.length > 0 ? keys : ['instagram', 'linkedin']
}

export function StepCompetitors({
  brandId,
  brandName,
  selectedPlatforms,
  competitors,
  onChange,
  onBack,
  onSkip,
  onContinue,
}: StepCompetitorsProps) {
  const [scanning, setScanning] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)
  const [candidates, setCandidates] = useState<FoundPages[]>([])
  const [removedNames, setRemovedNames] = useState<string[]>([])
  const [editingCandidateIdx, setEditingCandidateIdx] = useState<number | null>(null)
  const [editingKeptId, setEditingKeptId] = useState<string | null>(null)

  const [rows, setRows] = useState<CompetitorRow[]>(() => emptyRows(START_ROWS))
  const [addingManual, setAddingManual] = useState(false)
  const [rowNote, setRowNote] = useState<string | null>(null)

  const platforms = useMemo(() => activePlatformKeys(selectedPlatforms), [selectedPlatforms])
  const allApproved = competitors.length > 0 && competitors.every((c) => Boolean(c.approvedAt))

  const excludeNames = useMemo(
    () => Array.from(new Set([...competitors.map((c) => c.name), ...removedNames])),
    [competitors, removedNames]
  )

  const handleScan = async () => {
    setScanning(true)
    setScanError(null)
    setEditingCandidateIdx(null)
    try {
      const res = await scanCompetitors(brandId, excludeNames)
      if (res.status !== 'found' || res.competitors.length === 0) {
        setCandidates([])
        setScanError("Couldn't find competitors this time. Add them in the rows instead.")
      } else {
        setCandidates(res.competitors)
      }
    } catch {
      setCandidates([])
      setScanError("Couldn't find competitors this time. Add them in the rows instead.")
    } finally {
      setScanning(false)
    }
  }

  const keepCandidate = (candidate: FoundPages) => {
    if (competitors.length >= MAX_COMPETITORS) return
    if (competitors.some((c) => c.name.toLowerCase() === candidate.name.toLowerCase())) {
      setCandidates((prev) => prev.filter((c) => c.name !== candidate.name))
      return
    }
    const cleanHandles: Record<string, string> = {}
    for (const [k, v] of Object.entries(candidate.handles || {})) {
      if (v && v.trim()) cleanHandles[k] = v.trim()
    }
    const nextItem: CompetitorHandle = {
      id: `comp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: candidate.name.trim(),
      website: candidate.website?.trim() || undefined,
      why: candidate.why?.trim() || undefined,
      handles: cleanHandles,
      addedAt: new Date().toISOString(),
    }
    onChange([...competitors, nextItem].slice(0, MAX_COMPETITORS))
    setCandidates((prev) => prev.filter((c) => c.name !== candidate.name))
    setEditingCandidateIdx(null)
  }

  const keepAllCandidates = () => {
    const slotsLeft = MAX_COMPETITORS - competitors.length
    if (slotsLeft <= 0) return
    const existingLower = new Set(competitors.map((c) => c.name.toLowerCase()))
    const toAdd: CompetitorHandle[] = []
    const keptNames = new Set<string>()
    for (const candidate of candidates) {
      if (toAdd.length >= slotsLeft) break
      if (existingLower.has(candidate.name.toLowerCase())) continue
      const cleanHandles: Record<string, string> = {}
      for (const [k, v] of Object.entries(candidate.handles || {})) {
        if (v && v.trim()) cleanHandles[k] = v.trim()
      }
      toAdd.push({
        id: `comp_${Date.now()}_${toAdd.length}_${Math.random().toString(36).slice(2, 5)}`,
        name: candidate.name.trim(),
        website: candidate.website?.trim() || undefined,
        why: candidate.why?.trim() || undefined,
        handles: cleanHandles,
        addedAt: new Date().toISOString(),
      })
      keptNames.add(candidate.name)
    }
    if (toAdd.length > 0) {
      onChange([...competitors, ...toAdd])
      setCandidates((prev) => prev.filter((c) => !keptNames.has(c.name)))
    }
  }

  const removeCandidate = (name: string) => {
    setRemovedNames((prev) => (prev.includes(name) ? prev : [...prev, name]))
    setCandidates((prev) => prev.filter((c) => c.name !== name))
    setEditingCandidateIdx(null)
  }

  const slotsLeft = Math.max(0, MAX_COMPETITORS - competitors.length)
  const filledRows = rows.filter((r) => r.name.trim())

  const updateRow = (key: string, patch: Partial<CompetitorRow>) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }

  const removeRow = (key: string) => {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : emptyRows(1)))
  }

  const addRow = () => {
    setRows((prev) => (prev.length >= MAX_COMPETITORS ? prev : [...prev, ...emptyRows(1)]))
  }

  const handleAddManual = async (e: React.FormEvent) => {
    e.preventDefault()
    setRowNote(null)
    const existing = new Set(competitors.map((c) => c.name.trim().toLowerCase()))
    const seen = new Set<string>()
    const wanted = filledRows.filter((r) => {
      const key = r.name.trim().toLowerCase()
      if (existing.has(key) || seen.has(key)) return false
      seen.add(key)
      return true
    })
    const toFind = wanted.slice(0, slotsLeft)
    if (toFind.length === 0) {
      if (filledRows.length > 0) setRowNote(slotsLeft === 0 ? `Your list is full. Remove one to add another.` : 'Those are already on your list.')
      return
    }
    setAddingManual(true)
    try {
      const found = await Promise.all(
        toFind.map((row) =>
          findPages(brandId, row.name.trim(), row.website.trim() || undefined).catch(() => null)
        )
      )
      const added: CompetitorHandle[] = toFind.map((row, i) => {
        const pages = found[i]
        const handles: Record<string, string> = {}
        for (const [k, v] of Object.entries(pages?.handles || {})) {
          if (v && v.trim()) handles[k] = v.trim()
        }
        return {
          id: `comp_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          name: pages?.name?.trim() || row.name.trim(),
          website: pages?.website?.trim() || row.website.trim() || undefined,
          handles,
          addedAt: new Date().toISOString(),
        }
      })
      onChange([...competitors, ...added].slice(0, MAX_COMPETITORS))
      const leftOut = wanted.length - toFind.length
      if (leftOut > 0) setRowNote(`Added ${toFind.length}. Your list holds ${MAX_COMPETITORS}, so ${leftOut} did not fit.`)
      setRows(emptyRows(Math.max(1, Math.min(START_ROWS, MAX_COMPETITORS - competitors.length - added.length))))
    } finally {
      setAddingManual(false)
    }
  }

  const removeKept = (item: CompetitorHandle) => {
    setRemovedNames((prev) => (prev.includes(item.name) ? prev : [...prev, item.name]))
    onChange(competitors.filter((c) => c.id !== item.id))
    if (editingKeptId === item.id) setEditingKeptId(null)
  }

  const updateKept = (id: string, patch: Partial<CompetitorHandle>) => {
    onChange(competitors.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  }

  const handleConfirmCompetitors = () => {
    const now = new Date().toISOString()
    onChange(competitors.map((c) => ({ ...c, approvedAt: c.approvedAt || now })))
  }

  return (
    <div className="ob-stack" data-testid="step-competitors">
      <div className="space-y-3">
        <p className="ob-kicker">Your competitors</p>
        <h1 className="ob-title">Who do you watch?</h1>
        <p className="ob-lead">
          Add the brands you watch, one per row, or let BLANC look for brands like {brandName || 'yours'}. Up to {MAX_COMPETITORS}.
        </p>
      </div>

      <div className="ob-two-col">
        {/* Left: Add your own, one competitor per row */}
        <form onSubmit={handleAddManual} className="ob-section" data-testid="competitor-rows">
          <div className="space-y-1">
            <h2 className="ob-subhead">Add your own</h2>
            <p className="text-sm" style={{ color: 'var(--soft)' }}>
              One competitor per row. BLANC fills in their social pages.
            </p>
          </div>

          <div className="ob-comp-rows">
            <div className="ob-comp-row ob-comp-row-head" aria-hidden="true">
              <span>Name</span>
              <span>Website (optional)</span>
              <span />
            </div>
            {rows.map((row, i) => (
              <div key={row.key} className="ob-comp-row" data-competitor-row={i + 1}>
                <input
                  id={i === 0 ? 'manual-comp-name' : undefined}
                  type="text"
                  aria-label={`Competitor ${i + 1} name`}
                  value={row.name}
                  onChange={(e) => updateRow(row.key, { name: e.target.value })}
                  placeholder={i === 0 ? 'e.g. Linear' : 'Name'}
                  className="ob-input"
                  disabled={addingManual}
                />
                <input
                  type="text"
                  inputMode="url"
                  aria-label={`Competitor ${i + 1} website`}
                  value={row.website}
                  onChange={(e) => updateRow(row.key, { website: e.target.value })}
                  placeholder="competitor.com"
                  className="ob-input"
                  disabled={addingManual}
                />
                <button
                  type="button"
                  onClick={() => removeRow(row.key)}
                  aria-label={`Clear row ${i + 1}`}
                  className="ob-icon-remove"
                  disabled={addingManual}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            {rows.length < MAX_COMPETITORS && (
              <button type="button" onClick={addRow} className="ob-link-btn inline-flex items-center" disabled={addingManual}>
                <Plus className="w-4 h-4 mr-1" /> Add another row
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={addingManual || filledRows.length === 0 || slotsLeft === 0}
            className="s-btn"
            data-testid="add-competitor-btn"
          >
            {addingManual ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Plus className="w-4 h-4 mr-2" />}
            {addingManual
              ? 'Finding their pages...'
              : filledRows.length > 1
                ? `Add ${filledRows.length} competitors`
                : 'Add competitor'}
          </button>

          {rowNote && (
            <p role="status" className="text-sm" style={{ color: 'var(--soft)' }}>
              {rowNote}
            </p>
          )}

          {slotsLeft === 0 && !rowNote && (
            <p className="text-sm" style={{ color: 'var(--soft)' }}>
              You have {MAX_COMPETITORS} competitors (the maximum). Remove one to add another.
            </p>
          )}
        </form>

        {/* Right: Let BLANC look */}
        <section className="ob-section">
          <div className="space-y-1">
            <h2 className="ob-subhead">Scan for competitors</h2>
            <p className="text-sm" style={{ color: 'var(--soft)' }}>
              BLANC searches the web and finds their pages on your chosen platforms.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleScan()}
              disabled={scanning}
              className="s-btn"
              data-testid="scan-competitors-btn"
            >
              {scanning ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : candidates.length > 0 || removedNames.length > 0 ? (
                <RefreshCw className="w-4 h-4 mr-2" />
              ) : (
                <Search className="w-4 h-4 mr-2" />
              )}
              {scanning
                ? `Looking for brands like ${brandName || 'yours'}...`
                : candidates.length > 0 || removedNames.length > 0
                  ? 'Scan again'
                  : 'Scan for competitors'}
            </button>

            {candidates.length > 0 && competitors.length < MAX_COMPETITORS && (
              <button
                type="button"
                onClick={keepAllCandidates}
                className="s-btn-line ob-btn-sm"
              >
                Keep all
              </button>
            )}
          </div>

          {scanError && (
            <p role="status" className="text-sm" style={{ color: 'var(--soft)' }} data-testid="scan-competitors-error">
              {scanError}
            </p>
          )}

          {candidates.length > 0 && (
            <div className="space-y-3 pt-1" data-testid="competitor-candidates">
              {candidates.map((cand, idx) => {
                const isEditing = editingCandidateIdx === idx
                return (
                  <div
                    key={cand.name}
                    className="rounded-2xl p-4 space-y-2.5"
                    style={{ backgroundColor: 'var(--paper)', border: '1px solid var(--line)' }}
                    data-candidate={cand.name}
                  >
                    {isEditing ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          aria-label="Competitor name"
                          value={cand.name}
                          onChange={(e) =>
                            setCandidates((prev) =>
                              prev.map((c, i) => (i === idx ? { ...c, name: e.target.value } : c))
                            )
                          }
                          className="ob-input"
                        />
                        {platforms.map((p) => (
                          <div key={p} className="ob-field">
                            <label className="text-xs font-medium">{PLATFORM_LABELS[p]}</label>
                            <input
                              type="text"
                              aria-label={`${cand.name} ${PLATFORM_LABELS[p]} link`}
                              value={cand.handles[p] || ''}
                              onChange={(e) =>
                                setCandidates((prev) =>
                                  prev.map((c, i) =>
                                    i === idx
                                      ? { ...c, handles: { ...c.handles, [p]: e.target.value } }
                                      : c
                                  )
                                )
                              }
                              placeholder="Paste link (optional)"
                              className="ob-input"
                            />
                          </div>
                        ))}
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingCandidateIdx(null)}
                            className="s-btn-line ob-btn-sm"
                          >
                            Done editing
                          </button>
                          <button
                            type="button"
                            onClick={() => keepCandidate(cand)}
                            disabled={competitors.length >= MAX_COMPETITORS}
                            className="s-btn ob-btn-sm"
                          >
                            Keep
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-semibold text-base">{cand.name}</div>
                            {cand.website && (
                              <div className="text-xs" style={{ color: 'var(--soft)' }}>
                                {cand.website}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => keepCandidate(cand)}
                              disabled={competitors.length >= MAX_COMPETITORS}
                              className="s-btn ob-btn-sm"
                            >
                              Keep
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCandidateIdx(idx)}
                              aria-label={`Edit ${cand.name}`}
                              className="ob-icon-remove"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeCandidate(cand.name)}
                              aria-label={`Remove ${cand.name}`}
                              className="ob-icon-remove"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {cand.why && (
                          <p className="text-sm" style={{ color: 'var(--soft)' }}>
                            {cand.why}
                          </p>
                        )}

                        <div className="flex flex-wrap gap-2 text-xs" style={{ color: 'var(--soft)' }}>
                          {platforms.map((p) => (
                            <span
                              key={p}
                              className="px-2.5 py-1 rounded-full"
                              style={{ backgroundColor: 'var(--white)', border: '1px solid var(--line)' }}
                            >
                              {PLATFORM_LABELS[p]}: {cand.handles[p] ? 'Found' : 'Not found'}
                            </span>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </section>

      </div>

      {/* Unified kept list */}
      <section className="ob-section" data-testid="kept-competitors">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="ob-subhead">
              Your list ({competitors.length} of {MAX_COMPETITORS})
            </h2>
            <p className="text-sm" style={{ color: 'var(--soft)' }}>
              BLANC only reads posts from competitors you confirm below.
            </p>
          </div>
          {competitors.length > 0 && (
            <button
              type="button"
              onClick={handleConfirmCompetitors}
              className={allApproved ? 'ob-chip-good' : 's-btn ob-btn-sm'}
              data-testid="confirm-competitors-btn"
            >
              <Check className="w-4 h-4" />
              <span>{allApproved ? 'Competitors confirmed' : 'These are my competitors'}</span>
            </button>
          )}
        </div>

        {competitors.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--soft)' }}>
            Nothing kept yet. Scan above or add a brand by name.
          </p>
        ) : (
          <div className="space-y-3">
            {competitors.map((item) => {
              const editing = editingKeptId === item.id
              return (
                <div
                  key={item.id}
                  className="rounded-2xl p-4 space-y-2.5"
                  style={{ backgroundColor: 'var(--paper)', border: '1px solid var(--line)' }}
                  data-kept-competitor={item.name}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-base">{item.name}</span>
                        {item.approvedAt && (
                          <span className="ob-chip-good text-xs">Confirmed</span>
                        )}
                      </div>
                      {item.website && (
                        <div className="text-xs" style={{ color: 'var(--soft)' }}>
                          {item.website}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditingKeptId(editing ? null : item.id)}
                        aria-label={`Edit ${item.name}`}
                        className="ob-icon-remove"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeKept(item)}
                        aria-label={`Remove ${item.name}`}
                        className="ob-icon-remove"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {editing ? (
                    <div className="space-y-2 pt-1">
                      <div className="ob-field">
                        <label className="text-xs font-medium">Name</label>
                        <input
                          type="text"
                          value={item.name}
                          onChange={(e) => updateKept(item.id, { name: e.target.value })}
                          className="ob-input"
                        />
                      </div>
                      {platforms.map((p) => (
                        <div key={p} className="ob-field">
                          <label className="text-xs font-medium">{PLATFORM_LABELS[p]}</label>
                          <input
                            type="text"
                            aria-label={`${item.name} ${PLATFORM_LABELS[p]} link`}
                            value={item.handles[p] || ''}
                            onChange={(e) => {
                              const nextHandles = { ...item.handles }
                              if (e.target.value.trim()) nextHandles[p] = e.target.value.trim()
                              else delete nextHandles[p]
                              updateKept(item.id, { handles: nextHandles })
                            }}
                            placeholder="Not found. Paste link (optional)"
                            className="ob-input"
                          />
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => setEditingKeptId(null)}
                        className="s-btn-line ob-btn-sm"
                      >
                        Save changes
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1.5 text-sm">
                      {platforms.map((p) => (
                        <div key={p} className="flex flex-wrap items-center gap-2">
                          <span className="font-medium w-24">{PLATFORM_LABELS[p]}</span>
                          {item.handles[p] ? (
                            <span className="truncate text-sm" style={{ color: 'var(--soft)' }}>
                              {item.handles[p]}
                            </span>
                          ) : (
                            <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                              <span className="text-xs" style={{ color: 'var(--soft)' }}>
                                Not found
                              </span>
                              <input
                                type="text"
                                aria-label={`Paste ${item.name} ${PLATFORM_LABELS[p]} link`}
                                value=""
                                onChange={(e) => {
                                  if (!e.target.value.trim()) return
                                  updateKept(item.id, {
                                    handles: { ...item.handles, [p]: e.target.value.trim() },
                                  })
                                }}
                                placeholder="Paste link (optional)"
                                className="ob-input flex-1"
                              />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      <div className="ob-nav-bar">
        <button type="button" onClick={onBack} className="s-btn-line">
          <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
        </button>
        <div className="ob-nav-right">
          <button type="button" onClick={onSkip} className="ob-link-btn">
            Do this later
          </button>
          <button type="button" onClick={onContinue} className="s-btn">
            Continue <ArrowRight className="w-4 h-4 ml-1.5" />
          </button>
        </div>
      </div>
    </div>
  )
}
