'use client'

import React, { useId, useState } from 'react'
import { ArrowLeft, ArrowRight, FileText, Loader2, Upload, X } from 'lucide-react'
import { BillingMessage } from '@/components/studio/BillingMessage'

export interface StepWebsiteProps {
  brandName: string
  website: string
  goal: string
  deckFiles: File[]
  busy: boolean
  error: string | null
  onBrandNameChange: (val: string) => void
  onWebsiteChange: (val: string) => void
  onGoalChange: (val: string) => void
  onAddDeckFiles: (files: File[]) => void
  onRemoveDeckFile: (name: string) => void
  onBack: () => void
  onContinue: () => void
}

export function StepWebsite({
  brandName,
  website,
  goal,
  deckFiles,
  busy,
  error,
  onBrandNameChange,
  onWebsiteChange,
  onGoalChange,
  onAddDeckFiles,
  onRemoveDeckFile,
  onBack,
  onContinue,
}: StepWebsiteProps) {
  const nameId = useId()
  const siteId = useId()
  const goalId = useId()
  const [showDeckUpload, setShowDeckUpload] = useState(deckFiles.length > 0)

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    onContinue()
  }

  return (
    <form onSubmit={handleSubmit} className="ob-stack" data-testid="step-website">
      <div className="space-y-3">
        <p className="ob-kicker">Your website</p>
        <h1 className="ob-title">What is your brand called, and where can we read about it?</h1>
        <p className="ob-lead">
          BLANC starts reading your website in the background as soon as you continue.
        </p>
      </div>

      {error && (
        <div role="alert" className="ob-notice-err" data-testid="step-website-error">
          <BillingMessage text={error} />
        </div>
      )}

      <div className="ob-section">
        <div className="ob-field">
          <label htmlFor={nameId} className="ob-label">
            Brand name
          </label>
          <input
            id={nameId}
            type="text"
            required
            autoComplete="organization"
            value={brandName}
            onChange={(e) => {
              onBrandNameChange(e.target.value)
              window.dispatchEvent(new Event('blanc:key'))
            }}
            placeholder="e.g. Northwind Coffee"
            className="ob-input ob-input-lg"
          />
        </div>

        <div className="ob-field">
          <label htmlFor={siteId} className="ob-label">
            Website
          </label>
          <input
            id={siteId}
            type="text"
            inputMode="url"
            autoComplete="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={website}
            onChange={(e) => {
              onWebsiteChange(e.target.value)
              window.dispatchEvent(new Event('blanc:key'))
            }}
            placeholder="https://yourbrand.com"
            className="ob-input ob-input-lg"
          />
        </div>

        <div className="ob-field">
          <label htmlFor={goalId} className="ob-label">
            Main goal right now (optional)
          </label>
          <input
            id={goalId}
            type="text"
            value={goal}
            onChange={(e) => onGoalChange(e.target.value)}
            placeholder="e.g. Bring in steady signups on LinkedIn and Instagram"
            className="ob-input"
          />
        </div>

        <div className="pt-1">
          {!showDeckUpload ? (
            <button
              type="button"
              onClick={() => setShowDeckUpload(true)}
              className="ob-link-btn"
            >
              Add a brand deck or document
            </button>
          ) : (
            <div className="space-y-3 pt-2 border-t" style={{ borderColor: 'var(--line)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium">Brand deck or document (optional)</span>
                <label className="s-btn-line ob-btn-sm cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>Choose files</span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.ppt,.pptx,.doc,.docx,.txt,.md"
                    className="sr-only"
                    aria-label="Upload brand deck or document"
                    onChange={(e) => {
                      const picked = Array.from(e.target.files || [])
                      e.target.value = ''
                      if (picked.length > 0) onAddDeckFiles(picked)
                    }}
                  />
                </label>
              </div>
              {deckFiles.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {deckFiles.map((f) => (
                    <li
                      key={f.name}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-sm"
                      style={{ backgroundColor: 'var(--paper)', border: '1px solid var(--line)' }}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>{f.name}</span>
                      <button
                        type="button"
                        onClick={() => onRemoveDeckFile(f.name)}
                        aria-label={`Remove ${f.name}`}
                        className="p-0.5 hover:opacity-70"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="ob-nav-bar">
        <button type="button" onClick={onBack} className="s-btn-line" disabled={busy}>
          <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
        </button>
        <div className="ob-nav-right">
          <button type="submit" className="s-btn" disabled={busy || (!brandName.trim() && !website.trim())}>
            {busy ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
            {busy ? 'Starting...' : 'Continue'}
            {!busy && <ArrowRight className="w-4 h-4 ml-1.5" />}
          </button>
        </div>
      </div>
    </form>
  )
}
