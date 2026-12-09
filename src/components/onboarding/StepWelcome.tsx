'use client'

import React from 'react'
import { ArrowRight, Clock } from 'lucide-react'
import { Field } from '@/components/site/field'

export interface StepWelcomeProps {
  onStart: () => void
}

export function StepWelcome({ onStart }: StepWelcomeProps) {
  return (
    <div className="ob-welcome-hero" data-testid="step-welcome">
      <div className="ob-welcome-copy">
        <div
          className="inline-flex items-center gap-2 text-sm font-medium px-3.5 py-1.5 rounded-full w-fit"
          style={{ backgroundColor: 'var(--vanilla)', color: 'var(--ink)' }}
        >
          <Clock className="w-4 h-4" /> About 10 minutes
        </div>

        <h1 className="ob-title">Let BLANC learn your brand properly.</h1>

        <p className="ob-lead">
          In one sitting, BLANC reads your website, learns your look and voice, checks the competitors
          you watch, and shows you what is working before you plan a single post.
        </p>

        <p className="text-base" style={{ color: 'var(--soft)' }}>
          It works best with your full attention for these 10 minutes. Progress saves after every step,
          and you can change or remove anything later.
        </p>

        <div className="pt-2">
          <button type="button" onClick={onStart} className="s-btn s-btn-big">
            Start <ArrowRight className="w-5 h-5 ml-2" />
          </button>
        </div>
      </div>

      <div className="ob-welcome-shapes" aria-hidden="true">
        <Field layout="panel" />
      </div>
    </div>
  )
}
