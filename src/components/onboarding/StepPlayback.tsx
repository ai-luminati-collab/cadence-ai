'use client'

import React, { useState } from 'react'
import { ArrowLeft, ArrowRight, Loader2 } from 'lucide-react'

const JUMP_STEPS: Array<{ step: number; label: string }> = [
  { step: 2, label: 'Name and website' },
  { step: 3, label: 'Platforms' },
  { step: 4, label: 'Competitors' },
  { step: 5, label: 'Brand kit and voice' },
  { step: 6, label: 'Visual taste' },
  { step: 7, label: 'What BLANC found' },
]

export interface StepPlaybackProps {
  sentence: string
  finishing: boolean
  onYes: () => void
  onJumpToStep: (step: number) => void
  onBack: () => void
}

export function StepPlayback({
  sentence,
  finishing,
  onYes,
  onJumpToStep,
  onBack,
}: StepPlaybackProps) {
  const [pickingChange, setPickingChange] = useState(false)

  return (
    <div className="ob-stack" data-testid="step-playback">
      <div className="ob-playback-card">
        <p className="ob-kicker">Ready to move on</p>
        <h1 className="ob-playback-quote" data-testid="playback-sentence">
          {sentence}
        </h1>
        <p className="ob-lead">
          Next, add your products and prices so BLANC only writes about what you actually sell.
        </p>

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            onClick={onYes}
            disabled={finishing}
            className="s-btn s-btn-big"
            data-testid="playback-yes-btn"
          >
            {finishing ? <Loader2 className="w-5 h-5 mr-2 animate-spin" /> : null}
            {finishing ? 'Saving...' : 'Yes'}
            {!finishing && <ArrowRight className="w-5 h-5 ml-2" />}
          </button>

          <button
            type="button"
            onClick={() => setPickingChange((v) => !v)}
            disabled={finishing}
            className="s-btn-line s-btn-big"
          >
            Change
          </button>
        </div>

        {pickingChange && (
          <div className="pt-4 border-t space-y-3" style={{ borderColor: 'var(--line)' }} data-testid="playback-change-menu">
            <p className="text-sm font-medium" style={{ color: 'var(--soft)' }}>
              Which part do you want to change?
            </p>
            <div className="flex flex-wrap gap-2">
              {JUMP_STEPS.map((item) => (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => onJumpToStep(item.step)}
                  className="ob-pill"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="ob-nav-bar">
        <button type="button" onClick={onBack} className="s-btn-line" disabled={finishing}>
          <ArrowLeft className="w-4 h-4 mr-1.5" /> Back
        </button>
      </div>
    </div>
  )
}
