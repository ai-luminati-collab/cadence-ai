'use client'

import React, { useEffect, useState } from 'react'
import { AlertTriangle, Check, Loader2, RefreshCw } from 'lucide-react'
import type { SectorCartridge } from '@/lib/sector-cartridges'

interface TeamBriefingStageProps {
  brandName: string
  cartridge: SectorCartridge
  phase: 'strategy' | 'calendar'
  error: string | null
  onRetry: () => void
}

// Plain steps in the order BLANC really works. The last step stays open until the work is done.
const STEPS: Record<TeamBriefingStageProps['phase'], string[]> = {
  strategy: [
    'Reading what BLANC learned about your brand',
    'Choosing the topics you should own',
    'Writing your strategy slides',
    'Checking every claim against your facts',
  ],
  calendar: [
    'Picking the best days to post',
    'Matching each post to a topic',
    'Writing the first line of every post',
    'Checking every post before you see it',
  ],
}

const STEP_SECONDS = 25

// Always light, whatever the studio theme: this screen continues the onboarding look.
const C = {
  page: '#FBF7F0',
  card: '#FFFFFF',
  ink: '#141414',
  soft: '#6B675F',
  line: '#ECE6DC',
  accent: '#2B4BFF',
  good: '#1F8A5B',
}

export function TeamBriefingStage({ brandName, phase, error, onRetry }: TeamBriefingStageProps) {
  const steps = STEPS[phase]
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (error) return
    const timer = setInterval(() => setTick((prev) => Math.min(prev + 1, steps.length - 1)), STEP_SECONDS * 1000)
    return () => clearInterval(timer)
  }, [phase, error, steps.length])

  const name = brandName || 'your brand'

  return (
    <div className="min-h-full py-12 px-5 sm:px-8" style={{ backgroundColor: C.page, color: C.ink }} data-testid="briefing-wait">
      <div className="max-w-xl mx-auto space-y-6">
        <div className="space-y-2">
          <p className="text-xs font-semibold" style={{ color: C.accent }}>
            {phase === 'strategy' ? 'Your strategy' : 'Your month'}
          </p>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight">
            {phase === 'strategy' ? `BLANC is planning ${name}'s strategy` : `BLANC is planning ${name}'s month`}
          </h1>
          <p className="text-base" style={{ color: C.soft }}>
            This usually takes two to four minutes. Keep this tab open.
          </p>
        </div>

        {error ? (
          <div className="rounded-2xl border p-5 space-y-3" style={{ backgroundColor: C.card, borderColor: '#F2C7C0' }}>
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" style={{ color: '#C2412D' }} />
              <div>
                <div className="text-sm font-semibold">This did not finish</div>
                <div className="text-sm mt-0.5" style={{ color: C.soft }}>{error}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold text-white"
              style={{ backgroundColor: C.accent }}
            >
              <RefreshCw className="w-4 h-4" /> Retry
            </button>
          </div>
        ) : (
          <ol className="rounded-2xl border divide-y" style={{ backgroundColor: C.card, borderColor: C.line }}>
            {steps.map((step, idx) => {
              const done = idx < tick
              const now = idx === tick
              return (
                <li
                  key={step}
                  className="flex items-center gap-3 px-5 py-4 text-sm"
                  style={{ borderColor: C.line, color: done || now ? C.ink : C.soft }}
                  aria-current={now ? 'step' : undefined}
                >
                  <span
                    className="inline-flex items-center justify-center w-6 h-6 rounded-full shrink-0"
                    style={{
                      backgroundColor: done ? C.good : 'transparent',
                      border: done ? 'none' : `1.5px solid ${now ? C.accent : C.line}`,
                      color: done ? '#FFFFFF' : C.accent,
                    }}
                  >
                    {done ? <Check className="w-3.5 h-3.5" /> : now ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  </span>
                  <span className={now ? 'font-semibold' : undefined}>{step}</span>
                </li>
              )
            })}
          </ol>
        )}

        <p className="text-sm" style={{ color: C.soft }}>
          {phase === 'strategy'
            ? 'Next you read the strategy, change anything with one message, and approve it.'
            : 'Next you open each post, change what you like, and approve it. Nothing posts without your click.'}
        </p>
      </div>
    </div>
  )
}
