'use client'

import React, { useState } from 'react'
import { Sparkles, Check, RotateCcw, X, Loader2, HelpCircle } from 'lucide-react'
import { editSectionWithAIAction, type LearnedInsightProposal } from '@/actions/agencySuite'

interface InlineAIEditBoxProps {
  brandId: string
  brandName: string
  industry: string
  sectionLabel: string
  currentContent: string
  contextSummary?: string
  onApply: (newContent: string) => void
  onProposedInsight?: (insight: LearnedInsightProposal, sourceLabel: string) => void
  onClose: () => void
}

export function InlineAIEditBox({
  brandId,
  brandName,
  industry,
  sectionLabel,
  currentContent,
  contextSummary,
  onApply,
  onProposedInsight,
  onClose,
}: InlineAIEditBoxProps) {
  const [suggestion, setSuggestion] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<{
    proposedContent: string
    explanation: string
    clarifyingQuestion: string | null
    learnedInsight?: LearnedInsightProposal | null
  } | null>(null)

  const handleGenerate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!suggestion.trim() || loading) return
    setLoading(true)
    setError(null)
    try {
      const res = await editSectionWithAIAction({
        brandId,
        brandName,
        industry,
        sectionLabel,
        currentContent: preview?.proposedContent || currentContent,
        userSuggestion: suggestion.trim(),
        contextSummary,
      })
      if (res.success && res.data) {
        setPreview(res.data)
        setSuggestion('')
      } else {
        setError(res.error || 'Could not generate a suggestion right now.')
      }
    } catch {
      setError('Could not reach BLANC right now. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      className="mt-3 rounded-2xl border p-4 space-y-3 shadow-sm"
      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-ink)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold">
          <Sparkles className="w-3.5 h-3.5" />
          <span>Edit &ldquo;{sectionLabel}&rdquo; with BLANC</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg hover:opacity-70"
          aria-label="Close AI editor"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Preview of AI Output BEFORE Applying */}
      {preview && (
        <div
          className="rounded-xl border p-3.5 space-y-2.5"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
        >
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-semibold text-emerald-700">
            <span>Proposed Revision</span>
            <span className="font-normal normal-case" style={{ color: 'var(--studio-ink-muted)' }}>
              {preview.explanation}
            </span>
          </div>

          <p className="text-sm leading-relaxed whitespace-pre-wrap">{preview.proposedContent}</p>

          {preview.clarifyingQuestion && (
            <div
              className="rounded-lg border px-3 py-2 text-xs flex items-start gap-2"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
            >
              <HelpCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                <strong style={{ color: 'var(--studio-ink)' }}>BLANC asks:</strong> {preview.clarifyingQuestion}
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-medium"
              style={{ borderColor: 'var(--studio-border-strong)' }}
            >
              <RotateCcw className="w-3 h-3" /> Discard Preview
            </button>
            <button
              type="button"
              onClick={() => {
                onApply(preview.proposedContent)
                if (preview.learnedInsight && onProposedInsight) {
                  onProposedInsight(preview.learnedInsight, sectionLabel)
                }
                onClose()
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
            >
              <Check className="w-3.5 h-3.5" /> Apply This Revision
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="text-xs px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-red-700">
          {error}
        </div>
      )}

      {/* Suggestion Input (works both for initial rewrite AND follow-up refinement!) */}
      <form onSubmit={handleGenerate} className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={suggestion}
          onChange={(e) => setSuggestion(e.target.value)}
          placeholder={
            preview
              ? 'Want to tweak it further? Tell BLANC what to adjust...'
              : 'Tell BLANC what to change (e.g. make it sharper, focus on proof, shorter)...'
          }
          className="flex-1 rounded-xl border px-3.5 py-2 text-xs focus:outline-none"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
          autoFocus
        />
        <button
          type="submit"
          disabled={loading || !suggestion.trim()}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-45 shrink-0"
          style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          {loading ? 'Drafting...' : preview ? 'Refine Further' : 'Preview Rewrite'}
        </button>
      </form>
    </div>
  )
}
