'use client'

import React from 'react'
import { ArrowLeft, ArrowRight, Loader2 } from 'lucide-react'
import type { BrandVisualKit } from '@/stores/brand'
import { BrandKitEditor } from './BrandKitEditor'
import { syncVisualKitPalette } from '@/lib/brand-kit'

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
  return (
    <div className="ob-stack" data-testid="step-brand-kit">
      <div className="space-y-3">
        <p className="ob-kicker">Your brand kit</p>
        <h1 className="ob-title">Does this look and sound like {brandName || 'your brand'}?</h1>
        <p className="ob-lead">
          BLANC drafted this from your website and notes. Change anything you like, remove what does not fit, and approve it when it feels right.
        </p>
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
      />

      <div className="ob-nav-bar">
        <button type="button" onClick={onBack} className="s-btn-line">
          <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
        </button>
        <div className="ob-nav-right">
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
        </div>
      </div>
    </div>
  )
}
