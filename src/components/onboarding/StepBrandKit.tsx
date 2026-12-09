'use client'

import React, { useState } from 'react'
import { ArrowLeft, ArrowRight, Loader2 } from 'lucide-react'
import type { BrandVisualKit } from '@/stores/brand'
import { BrandKitEditor } from './BrandKitEditor'
import { syncVisualKitPalette } from '@/lib/brand-kit'
import { KIT_SCREENS } from './kit-picks'

export interface StepBrandKitProps {
  brandId: string
  brandName: string
  kit: BrandVisualKit
  fontMatchNote?: string
  loadingDraft?: boolean
  onChange: (nextKit: BrandVisualKit) => void
  onApprove: (approvedKit: BrandVisualKit) => void
  onBack: () => void
  onContinue: () => void
}

export function StepBrandKit({
  brandId,
  brandName,
  kit,
  fontMatchNote,
  loadingDraft = false,
  onChange,
  onApprove,
  onBack,
  onContinue,
}: StepBrandKitProps) {
  // One question per screen. The screen survives a reload so the owner never starts the kit again.
  const storageKey = `blanc:kit-screen:${brandId}`
  const [index, setIndex] = useState(() => {
    try {
      const saved = typeof window === 'undefined' ? 0 : Number(window.sessionStorage.getItem(storageKey))
      return Number.isInteger(saved) && saved > 0 && saved < KIT_SCREENS.length ? saved : 0
    } catch {
      return 0
    }
  })
  const go = (next: number) => {
    setIndex(next)
    try { window.sessionStorage.setItem(storageKey, String(next)) } catch {}
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const screen = KIT_SCREENS[index]
  const last = index === KIT_SCREENS.length - 1

  return (
    <div className="ob-stack" data-testid="step-brand-kit" data-kit-screen={screen.id}>
      <div className="space-y-3">
        <p className="ob-kicker">Your brand kit · {index + 1} of {KIT_SCREENS.length}</p>
        <h1 className="ob-title">{screen.question}</h1>
        <p className="ob-lead">{screen.help}</p>
        <div className="ob-kit-dots" aria-hidden="true">
          {KIT_SCREENS.map((item, i) => (
            <span key={item.id} className={i <= index ? 'is-on' : ''} />
          ))}
        </div>
      </div>

      {loadingDraft && (
        <div className="ob-notice-warm inline-flex items-center gap-2 text-sm">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Reading your website for logo, colours, and font...</span>
        </div>
      )}

      <BrandKitEditor
        brandId={brandId}
        brandName={brandName}
        kit={kit}
        fontMatchNote={fontMatchNote}
        variant="onboarding"
        onChange={onChange}
        onApprove={onApprove}
        hideApprove
        only={screen.id}
      />

      <div className="ob-nav-bar">
        <button type="button" onClick={() => (index > 0 ? go(index - 1) : onBack())} className="s-btn-line">
          <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
        </button>
        <div className="ob-nav-right">
          {last ? (
            <button
              type="button"
              onClick={() => {
                // One button: approving the kit is what moving on means, so every writer and designer uses it.
                if (!kit.approvedAt) {
                  const approved = syncVisualKitPalette({ ...kit, approvedAt: new Date().toISOString() })
                  onChange(approved)
                  onApprove(approved)
                }
                onContinue()
              }}
              className="s-btn"
            >
              {kit.approvedAt ? 'Continue' : 'Approve and continue'} <ArrowRight className="w-4 h-4 ml-1.5" />
            </button>
          ) : (
            <button type="button" onClick={() => go(index + 1)} className="s-btn" data-testid="kit-next">
              Next <ArrowRight className="w-4 h-4 ml-1.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
