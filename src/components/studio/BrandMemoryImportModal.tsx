'use client'

import React, { useState } from 'react'
import {
  X,
  Copy,
  Check,
  Upload,
  Sparkles,
  Loader2,
  CheckCircle2,
  ShieldAlert,
  ArrowRight,
  Brain,
} from 'lucide-react'
import { extractImportedMemoryAction } from '@/actions/agencySuite'
import type {
  ImportedClarifyingQuestion,
  ImportedMemoryCandidate,
} from '@/lib/specialist-agents'

export interface CommittedImportedRule {
  kind: 'fact' | 'rule' | 'audience_trait' | 'plan_rationale' | 'user_preference'
  polarity: 'do' | 'avoid' | 'neutral'
  statement: string
}

interface BrandMemoryImportModalProps {
  brandId: string
  brandName: string
  industry: string
  onClose: () => void
  onCommitMemory: (rules: CommittedImportedRule[], skippedStatements?: string[]) => void
}

const CATEGORY_LABELS: Record<ImportedMemoryCandidate['category'], string> = {
  fact: 'Verified Fact',
  voice_rule: 'Voice Rule',
  never_do: 'Hard Never-Do',
  campaign: 'Campaign / Launch',
  audience_insight: 'Audience Insight',
}

export function BrandMemoryImportModal({
  brandId,
  brandName,
  industry,
  onClose,
  onCommitMemory,
}: BrandMemoryImportModalProps) {
  const [step, setStep] = useState<'import' | 'review'>('import')
  const [rawText, setRawText] = useState('')
  const [copiedPrompt, setCopiedPrompt] = useState(false)
  const [extracting, setExtracting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [summary, setSummary] = useState('')
  const [candidates, setCandidates] = useState<Array<ImportedMemoryCandidate & { accepted: boolean }>>([])
  const [questions, setQuestions] = useState<ImportedClarifyingQuestion[]>([])
  const [answers, setAnswers] = useState<Record<string, string>>({})

  const chatGptExportPrompt = `You have been working with me on "${brandName}" (${industry}).
Export EVERYTHING you know about my brand, my personal taste, and our plans into one clean, structured Markdown (.md) document so I can import it into my BLANC 3D Brand Brain.

Include ONLY concrete, verified facts and real preferences (zero fluff, zero generic marketing advice, zero em-dashes):
1. BRAND & VERIFIED PRODUCTS: Exact product/feature names, pricing/free tier, and what makes ${brandName} genuinely different.
2. TARGET BUYERS & REAL OBJECTIONS: Who buys, what exact words they use, and what makes them skeptical.
3. FOUNDER VOICE & TASTE: How I like to sound, favorite formats, references I admire, and hard NEVER-DO words/angles I hate.
4. UPCOMING LAUNCHES & CAMPAIGNS: Any product launches, feature drops, events, or messaging pivots we are planning in the next 60 days.
5. COMPETITOR GAPS: Specific complaints about competitors we want to contrast against.

Output clean Markdown bullet points.`

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(chatGptExportPrompt)
      setCopiedPrompt(true)
      setTimeout(() => setCopiedPrompt(false), 1800)
    } catch {
      // ignore clipboard errors
    }
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const text = await file.text()
    setRawText(text)
    setError(null)
  }

  const handleExtract = async () => {
    if (rawText.trim().length < 25) {
      setError('Paste your ChatGPT/Claude export or upload a .md / .txt file first.')
      return
    }
    setExtracting(true)
    setError(null)
    try {
      const res = await extractImportedMemoryAction({
        brandId,
        brandName,
        industry,
        rawMarkdown: rawText,
      })
      if (!res.success || !res.data) {
        setError(res.error || 'Could not extract memory candidates. Please retry.')
        return
      }
      setSummary(res.data.summary)
      setCandidates(res.data.candidates.map((c) => ({ ...c, accepted: true })))
      setQuestions(res.data.questions)
      setAnswers({})
      setStep('review')
    } finally {
      setExtracting(false)
    }
  }

  const toggleCandidate = (id: string, accepted: boolean) => {
    setCandidates((prev) => prev.map((c) => (c.id === id ? { ...c, accepted } : c)))
  }

  const updateCandidateText = (id: string, statement: string) => {
    setCandidates((prev) => prev.map((c) => (c.id === id ? { ...c, statement } : c)))
  }

  const handleCommit = () => {
    const committed: CommittedImportedRule[] = []
    const skippedStatements: string[] = []
    for (const c of candidates) {
      if (!c.statement.trim()) continue
      if (!c.accepted) {
        skippedStatements.push(c.statement.trim())
        continue
      }
      const kind: CommittedImportedRule['kind'] =
        c.category === 'fact'
          ? 'fact'
          : c.category === 'audience_insight'
          ? 'audience_trait'
          : c.category === 'campaign'
          ? 'plan_rationale'
          : 'rule'
      committed.push({
        kind,
        polarity: c.category === 'never_do' ? 'avoid' : c.polarity,
        statement: c.statement.trim(),
      })
    }

    for (const q of questions) {
      const ans = (answers[q.id] || '').trim()
      if (!ans) continue
      const kind: CommittedImportedRule['kind'] =
        q.category === 'campaign'
          ? 'plan_rationale'
          : q.category === 'audience'
          ? 'audience_trait'
          : q.category === 'voice'
          ? 'user_preference'
          : 'fact'
      committed.push({
        kind,
        polarity: 'neutral',
        statement: `${q.question} -> ${ans}`,
      })
    }

    onCommitMemory(committed, skippedStatements)
    onClose()
  }

  const acceptedCount = candidates.filter((c) => c.accepted).length
  const skippedCount = candidates.filter((c) => !c.accepted).length
  const answeredCount = Object.values(answers).filter((v) => v.trim().length > 0).length

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto"
      style={{ backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink)' }}
    >
      <div className="max-w-3xl mx-auto px-6 py-10 space-y-8">
        {/* Clean-Room Header */}
        <div
          className="flex items-start justify-between gap-4 border-b pb-6"
          style={{ borderColor: 'var(--studio-border-strong)' }}
        >
          <div className="space-y-2">
            <div
              className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.2em]"
              style={{ color: 'var(--studio-ok-ink)' }}
            >
              <Brain className="w-3.5 h-3.5" /> Clean-Room Brand Brain Alignment
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              {step === 'import'
                ? `Import ${brandName} Context from ChatGPT, Claude, or Markdown`
                : 'Review Every Memory Before It Touches Your 3D Brand Brain'}
            </h1>
            <p className="text-xs sm:text-sm leading-relaxed max-w-2xl" style={{ color: 'var(--studio-ink-muted)' }}>
              <strong style={{ color: 'var(--studio-ink)' }}>Undivided attention requested:</strong> Everything approved here directly shapes how BLANC and your specialist agents think. Nothing enters your 3D Brand Brain without your explicit Yes so zero gibberish ever pollutes your memory.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close clean-room import"
            className="p-2 rounded-xl border hover:opacity-80 shrink-0"
            style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-surface)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div
            className="rounded-xl border p-4 text-xs flex items-center gap-2"
            style={{
              borderColor: 'var(--studio-err-border)',
              backgroundColor: 'var(--studio-err-bg)',
              color: 'var(--studio-err-ink)',
            }}
          >
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {step === 'import' ? (
          <div className="space-y-6">
            {/* Step 1A: Copy Prompt for ChatGPT / Claude */}
            <div
              className="rounded-2xl border p-5 space-y-3"
              style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-surface)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                    Step 1 (Optional)
                  </div>
                  <div className="text-sm font-semibold">Run this export prompt in ChatGPT or Claude</div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyPrompt()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold hover:opacity-90"
                  style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
                >
                  {copiedPrompt ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedPrompt ? 'Copied Prompt' : 'Copy Export Prompt'}
                </button>
              </div>
              <pre
                className="text-[11px] font-mono whitespace-pre-wrap border rounded-xl p-3.5 max-h-40 overflow-y-auto leading-relaxed"
                style={{
                  backgroundColor: 'var(--studio-bg)',
                  borderColor: 'var(--studio-border)',
                  color: 'var(--studio-ink-muted)',
                }}
              >
                {chatGptExportPrompt}
              </pre>
            </div>

            {/* Step 1B: Upload .md or Paste */}
            <div
              className="rounded-2xl border p-5 space-y-4"
              style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-surface)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                    Step 2
                  </div>
                  <div className="text-sm font-semibold">Upload a .md / .txt file or paste the output below</div>
                </div>
                <label
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border text-xs font-medium cursor-pointer hover:opacity-80"
                  style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }}
                >
                  <Upload className="w-3.5 h-3.5" /> Upload .md / .txt
                  <input type="file" accept=".md,.txt,.markdown" onChange={(e) => void handleFileUpload(e)} className="hidden" />
                </label>
              </div>

              <textarea
                rows={10}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="Paste your ChatGPT/Claude Markdown export, brand notes, upcoming launch details, or messaging changes here..."
                className="w-full rounded-xl border px-4 py-3 text-xs font-mono focus:outline-none leading-relaxed"
                style={{
                  borderColor: 'var(--studio-border-strong)',
                  backgroundColor: 'var(--studio-bg)',
                  color: 'var(--studio-ink)',
                }}
              />

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-[11px] font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                  {rawText.trim().length} chars loaded · Nothing saves until you click Yes on Step 2
                </span>
                <button
                  type="button"
                  onClick={() => void handleExtract()}
                  disabled={extracting || rawText.trim().length < 25}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold hover:opacity-90 disabled:opacity-40"
                  style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
                >
                  {extracting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  {extracting ? 'Extracting & Filtering...' : 'Extract & Review Before Saving'}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* STEP 2: CLEAN-ROOM YES/NO MEMORY REVIEW + CLARIFYING MCQ/SHORT/LONG QUESTIONS */
          <div className="space-y-8">
            {summary && (
              <div
                className="rounded-2xl border p-4 text-xs leading-relaxed"
                style={{
                  borderColor: 'var(--studio-border-strong)',
                  backgroundColor: 'var(--studio-surface)',
                  color: 'var(--studio-ink)',
                }}
              >
                {summary}
              </div>
            )}

            {/* Part A: Add to Memory? Yes / No Cards */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">
                  1. Add These Insights to Your 3D Brand Brain? ({acceptedCount}/{candidates.length} selected)
                </h2>
                <button
                  type="button"
                  onClick={() => setStep('import')}
                  className="text-xs underline hover:opacity-80"
                  style={{ color: 'var(--studio-ink-muted)' }}
                >
                  Back to Paste
                </button>
              </div>

              <div className="space-y-2.5">
                {candidates.map((cand) => (
                  <div
                    key={cand.id}
                    className={`rounded-2xl border p-4 space-y-2.5 transition-opacity ${
                      cand.accepted ? '' : 'opacity-55'
                    }`}
                    style={{
                      borderColor: cand.accepted ? 'var(--studio-border-strong)' : 'var(--studio-border)',
                      backgroundColor: cand.accepted ? 'var(--studio-surface)' : 'var(--studio-bg)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full border"
                        style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }}
                      >
                        {CATEGORY_LABELS[cand.category]}
                      </span>
                      <div
                        className="inline-flex items-center rounded-lg border p-0.5 text-[11px] font-semibold"
                        style={{ borderColor: 'var(--studio-border-strong)' }}
                      >
                        <button
                          type="button"
                          onClick={() => toggleCandidate(cand.id, true)}
                          className="px-3 py-1 rounded-md"
                          style={
                            cand.accepted
                              ? { backgroundColor: '#10B981', color: '#000000' }
                              : { color: 'var(--studio-ink-muted)' }
                          }
                        >
                          Yes, Save
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleCandidate(cand.id, false)}
                          className="px-3 py-1 rounded-md"
                          style={
                            !cand.accepted
                              ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }
                              : { color: 'var(--studio-ink-muted)' }
                          }
                        >
                          No, Skip
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={cand.statement}
                      onChange={(e) => updateCandidateText(cand.id, e.target.value)}
                      className="w-full rounded-lg border px-3 py-2 text-xs focus:outline-none"
                      style={{
                        borderColor: 'var(--studio-border-strong)',
                        backgroundColor: 'var(--studio-bg)',
                        color: 'var(--studio-ink)',
                      }}
                    />
                    <div className="text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                      {cand.rationale}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Part B: Clarifying Questions (MCQ / Short / Long) */}
            {questions.length > 0 && (
              <div className="space-y-3 pt-2 border-t" style={{ borderColor: 'var(--studio-border)' }}>
                <div className="space-y-0.5">
                  <h2 className="text-sm font-semibold">
                    2. Quick Alignment Questions (Launches, Campaigns &amp; Priorities)
                  </h2>
                  <p className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                    Answer any that apply so BLANC stays aligned with what you are planning right now.
                  </p>
                </div>

                <div className="space-y-3">
                  {questions.map((q) => (
                    <div
                      key={q.id}
                      className="rounded-2xl border p-4 space-y-2.5"
                      style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-surface)' }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs font-semibold">{q.question}</div>
                        <span className="text-[10px] font-mono uppercase shrink-0" style={{ color: 'var(--studio-ink-muted)' }}>
                          {q.category}
                        </span>
                      </div>

                      {q.inputType === 'mcq' && q.options && q.options.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          {q.options.map((opt) => {
                            const selected = answers[q.id] === opt
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: selected ? '' : opt }))}
                                className="px-3 py-1.5 rounded-xl border text-xs transition-colors font-medium"
                                style={
                                  selected
                                    ? {
                                        backgroundColor: 'var(--studio-accent)',
                                        color: 'var(--studio-accent-ink)',
                                        borderColor: 'var(--studio-accent)',
                                      }
                                    : {
                                        borderColor: 'var(--studio-border-strong)',
                                        color: 'var(--studio-ink)',
                                        backgroundColor: 'var(--studio-bg)',
                                      }
                                }
                              >
                                {opt}
                              </button>
                            )
                          })}
                        </div>
                      ) : q.inputType === 'long' ? (
                        <textarea
                          rows={3}
                          value={answers[q.id] || ''}
                          onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                          placeholder={q.placeholder || 'Share context on upcoming launches, campaigns, or messaging pivots...'}
                          className="w-full rounded-xl border px-3 py-2 text-xs focus:outline-none"
                          style={{
                            borderColor: 'var(--studio-border-strong)',
                            backgroundColor: 'var(--studio-bg)',
                            color: 'var(--studio-ink)',
                          }}
                        />
                      ) : (
                        <input
                          type="text"
                          value={answers[q.id] || ''}
                          onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                          placeholder={q.placeholder || 'Type a short answer...'}
                          className="w-full rounded-xl border px-3 py-2 text-xs focus:outline-none"
                          style={{
                            borderColor: 'var(--studio-border-strong)',
                            backgroundColor: 'var(--studio-bg)',
                            color: 'var(--studio-ink)',
                          }}
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Commit Footer */}
            <div
              className="pt-4 border-t flex flex-wrap items-center justify-between gap-3"
              style={{ borderColor: 'var(--studio-border)' }}
            >
              <div className="text-xs font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                Ready to save: {acceptedCount} verified item(s) + {answeredCount} alignment answer(s){skippedCount > 0 ? ` · ${skippedCount} skipped item(s) blocked from resurfacing` : ''}
              </div>
              <button
                type="button"
                onClick={handleCommit}
                disabled={acceptedCount === 0 && answeredCount === 0}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-xs font-semibold hover:opacity-90 disabled:opacity-40"
                style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
              >
                <CheckCircle2 className="w-4 h-4" />
                Lock Verified Memory Into 3D Brand Brain
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
