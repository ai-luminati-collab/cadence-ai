'use client'

import React from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import type { TasteAnswer, TasteCard } from '@/lib/onboarding-contracts'
import type { TasteSummary } from '@/lib/brand-kit'
import { TasteSwipe } from './TasteSwipe'

export interface StepTasteProps {
  brandName: string
  cards: TasteCard[]
  loadingMore: boolean
  billingError: string | null
  answers: TasteAnswer[]
  savedFeel?: string
  onAnswersChange: (answers: TasteAnswer[], summary: TasteSummary) => void
  onConfirmSummary: (summary: TasteSummary) => void
  onRetryLoad?: () => void
  onBack: () => void
  onSkip: () => void
  onContinue: () => void
}

export function StepTaste({
  brandName,
  cards,
  loadingMore,
  billingError,
  answers,
  savedFeel,
  onAnswersChange,
  onConfirmSummary,
  onRetryLoad,
  onBack,
  onSkip,
  onContinue,
}: StepTasteProps) {
  return (
    <div className="ob-stack" data-testid="step-taste">
      <div className="space-y-3">
        <p className="ob-kicker">Your taste</p>
        <h1 className="ob-title">Show BLANC what feels like {brandName || 'your brand'}.</h1>
        <p className="ob-lead">
          About 20 cards, about a minute. Swipe right for Like, up for Love, left for No, or down to skip. Arrow keys work too.
        </p>
      </div>

      <TasteSwipe
        cards={cards}
        expectedTotal={20}
        loadingMore={loadingMore}
        billingError={billingError}
        initialAnswers={answers}
        initialFeel={savedFeel}
        onAnswersChange={onAnswersChange}
        onConfirmSummary={(summary) => {
          onConfirmSummary(summary)
          onContinue()
        }}
        onRetryLoad={onRetryLoad}
        onSkip={onSkip}
      />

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
