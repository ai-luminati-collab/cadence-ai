'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Heart, RotateCcw, ThumbsUp, X } from 'lucide-react'
import type { TasteAnswer, TasteAnswerValue, TasteCard } from '@/lib/onboarding-contracts'
import { BillingMessage } from '@/components/studio/BillingMessage'
import {
  parseTasteTraitsFromFeel,
  summariseTasteAnswers,
  type TasteSummary,
  type TasteTraits,
} from '@/lib/brand-kit'

/* eslint-disable @next/next/no-img-element */

export interface TasteSwipeProps {
  cards: TasteCard[]
  expectedTotal?: number
  loadingMore?: boolean
  billingError?: string | null
  initialAnswers?: TasteAnswer[]
  initialFeel?: string
  onAnswersChange: (answers: TasteAnswer[], summary: TasteSummary) => void
  onConfirmSummary?: (summary: TasteSummary) => void
  onRetryLoad?: () => void
  onSkip?: () => void
}

const SWIPE_X_THRESHOLD = 72
const SWIPE_Y_THRESHOLD = 64

export function TasteSwipe({
  cards,
  expectedTotal = 20,
  loadingMore = false,
  billingError = null,
  initialAnswers = [],
  initialFeel,
  onAnswersChange,
  onConfirmSummary,
  onRetryLoad,
  onSkip,
}: TasteSwipeProps) {
  const [answers, setAnswers] = useState<TasteAnswer[]>(initialAnswers)
  const [brokenCardIds, setBrokenCardIds] = useState<Record<string, true>>({})
  const [drag, setDrag] = useState<{ x: number; y: number; active: boolean }>({ x: 0, y: 0, active: false })
  const [editingTraits, setEditingTraits] = useState(false)
  const [traitOverrides, setTraitOverrides] = useState<Partial<TasteTraits>>(() =>
    parseTasteTraitsFromFeel(initialFeel)
  )
  const startRef = useRef<{ x: number; y: number; pointerId: number } | null>(null)

  const answeredIds = useMemo(() => new Set(answers.map((a) => a.cardId)), [answers])
  const usableCards = useMemo(
    () => cards.filter((c) => Boolean(c.url) && !brokenCardIds[c.cardId]),
    [cards, brokenCardIds]
  )
  const remainingCards = useMemo(
    () => usableCards.filter((c) => !answeredIds.has(c.cardId)),
    [usableCards, answeredIds]
  )
  const currentCard = remainingCards[0] || null
  const nextCard = remainingCards[1] || null

  const summary = useMemo(
    () => summariseTasteAnswers(answers, traitOverrides),
    [answers, traitOverrides]
  )

  const targetCount = Math.max(usableCards.length, expectedTotal)
  const minDeckBeforeSummary = Math.min(expectedTotal, 4)
  const isComplete =
    answers.length >= expectedTotal ||
    (!loadingMore && usableCards.length >= minDeckBeforeSummary && remainingCards.length === 0)
  const stalledEarly = !loadingMore && !isComplete && remainingCards.length === 0

  const recordAnswer = useCallback(
    (value: TasteAnswerValue) => {
      if (!currentCard) return
      const entry: TasteAnswer = {
        cardId: currentCard.cardId,
        url: currentCard.url,
        tags: currentCard.tags,
        answer: value,
        at: new Date().toISOString(),
      }
      const next = [...answers, entry]
      setAnswers(next)
      setDrag({ x: 0, y: 0, active: false })
      onAnswersChange(next, summariseTasteAnswers(next, traitOverrides))
    },
    [currentCard, answers, onAnswersChange, traitOverrides]
  )

  const undoLast = useCallback(() => {
    if (answers.length === 0) return
    const next = answers.slice(0, -1)
    setAnswers(next)
    setEditingTraits(false)
    onAnswersChange(next, summariseTasteAnswers(next, traitOverrides))
  }, [answers, onAnswersChange, traitOverrides])

  // Keyboard arrow controls: Right = Like, Up = Love, Left = No, Down = Skip
  useEffect(() => {
    if (!currentCard || isComplete) return
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (e.key === 'ArrowRight') {
        e.preventDefault()
        recordAnswer('like')
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        recordAnswer('love')
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        recordAnswer('no')
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        recordAnswer('skip')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [currentCard, isComplete, recordAnswer])

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!currentCard) return
    e.currentTarget.setPointerCapture(e.pointerId)
    startRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId }
    setDrag({ x: 0, y: 0, active: true })
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!startRef.current) return
    setDrag({
      x: e.clientX - startRef.current.x,
      y: e.clientY - startRef.current.y,
      active: true,
    })
  }

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!startRef.current) return
    const dx = e.clientX - startRef.current.x
    const dy = e.clientY - startRef.current.y
    startRef.current = null

    if (Math.abs(dx) >= Math.abs(dy)) {
      if (dx > SWIPE_X_THRESHOLD) {
        recordAnswer('like')
        return
      }
      if (dx < -SWIPE_X_THRESHOLD) {
        recordAnswer('no')
        return
      }
    } else {
      if (dy < -SWIPE_Y_THRESHOLD) {
        recordAnswer('love')
        return
      }
      if (dy > SWIPE_Y_THRESHOLD) {
        recordAnswer('skip')
        return
      }
    }
    setDrag({ x: 0, y: 0, active: false })
  }

  const dragIntent: TasteAnswerValue | null = useMemo(() => {
    if (!drag.active) return null
    if (Math.abs(drag.x) >= Math.abs(drag.y)) {
      if (drag.x > 36) return 'like'
      if (drag.x < -36) return 'no'
    } else {
      if (drag.y < -36) return 'love'
      if (drag.y > 36) return 'skip'
    }
    return null
  }, [drag])

  const updateTrait = <K extends keyof TasteTraits>(key: K, val: TasteTraits[K]) => {
    const nextOverrides = { ...traitOverrides, [key]: val }
    setTraitOverrides(nextOverrides)
    onAnswersChange(answers, summariseTasteAnswers(answers, nextOverrides))
  }

  if (billingError) {
    return (
      <div className="ob-notice-warm space-y-3" data-testid="taste-billing-block">
        <p className="text-base font-medium">
          <BillingMessage text={billingError} />
        </p>
        {onSkip && (
          <button type="button" onClick={onSkip} className="s-btn-line">
            Do this later
          </button>
        )}
      </div>
    )
  }

  if (isComplete) {
    return (
      <div className="ob-taste-summary" data-testid="taste-summary">
        <p className="ob-kicker">Your look</p>
        <p className="ob-summary-quote">{summary.summaryLine}. Right?</p>

        {!editingTraits ? (
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => onConfirmSummary?.(summary)}
              className="s-btn"
            >
              Yes, that&apos;s right
            </button>
            <button
              type="button"
              onClick={() => setEditingTraits(true)}
              className="s-btn-line"
            >
              Change
            </button>
            {answers.length > 0 && (
              <button
                type="button"
                onClick={undoLast}
                className="s-btn-line"
              >
                <RotateCcw className="w-4 h-4 mr-1.5" /> Redo last card
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4 pt-2" data-testid="taste-trait-editor">
            <div className="space-y-1.5">
              <span className="text-sm font-medium block">Energy</span>
              <div className="flex flex-wrap gap-2">
                {(['calm', 'bold'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={summary.traits.energy === opt}
                    onClick={() => updateTrait('energy', opt)}
                    className={summary.traits.energy === opt ? 'ob-pill ob-pill-active' : 'ob-pill'}
                  >
                    {opt === 'calm' ? 'Calm' : 'Bold'}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-sm font-medium block">Mix</span>
              <div className="flex flex-wrap gap-2">
                {([
                  ['graphics', 'Mostly graphic'],
                  ['balance', 'Mix of graphics and people'],
                  ['people', 'People-led'],
                ] as const).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={summary.traits.mix === val}
                    onClick={() => updateTrait('mix', val)}
                    className={summary.traits.mix === val ? 'ob-pill ob-pill-active' : 'ob-pill'}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-sm font-medium block">Faces</span>
              <div className="flex flex-wrap gap-2">
                {([
                  ['none', 'No faces'],
                  ['real', 'Real faces'],
                ] as const).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={summary.traits.faces === val}
                    onClick={() => updateTrait('faces', val)}
                    className={summary.traits.faces === val ? 'ob-pill ob-pill-active' : 'ob-pill'}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-sm font-medium block">Colours</span>
              <div className="flex flex-wrap gap-2">
                {([
                  ['warm', 'Warm colours'],
                  ['cool', 'Cool colours'],
                  ['light', 'Light, airy tones'],
                  ['dark', 'Dark tones'],
                ] as const).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={summary.traits.colours === val}
                    onClick={() => updateTrait('colours', val)}
                    className={summary.traits.colours === val ? 'ob-pill ob-pill-active' : 'ob-pill'}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setEditingTraits(false)
                  onConfirmSummary?.(summary)
                }}
                className="s-btn"
              >
                Save look
              </button>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="ob-taste-wrap" data-testid="taste-swipe">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm" style={{ color: 'var(--soft)' }}>
        <span>
          Card {Math.min(answers.length + 1, targetCount)} of {targetCount}
        </span>
        <span>
          {loadingMore ? 'More coming...' : 'Loading pictures...'}
        </span>
      </div>

      {currentCard ? (
        <>
          <div className="ob-deck-stage">
            {nextCard && (
              <div className="ob-swipe-card ob-swipe-card-next" aria-hidden="true">
                <img src={nextCard.url} alt="" className="w-full h-full object-cover select-none pointer-events-none" />
              </div>
            )}

            <div
              data-testid="taste-active-card"
              data-card-id={currentCard.cardId}
              className="ob-swipe-card ob-swipe-card-top"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={finishPointer}
              onPointerCancel={() => {
                startRef.current = null
                setDrag({ x: 0, y: 0, active: false })
              }}
              style={{
                transform: `translate3d(${drag.x}px, ${drag.y}px, 0) rotate(${drag.x * 0.04}deg)`,
                transition: drag.active ? 'none' : 'transform 260ms var(--out)',
                touchAction: 'none',
              }}
            >
              <img
                src={currentCard.url}
                alt={`Style option ${answers.length + 1}`}
                className="w-full h-full object-cover select-none pointer-events-none"
                draggable={false}
                onError={() => setBrokenCardIds((prev) => ({ ...prev, [currentCard.cardId]: true }))}
              />

              {dragIntent && (
                <span className={`ob-swipe-badge ob-swipe-badge-${dragIntent}`}>
                  {dragIntent === 'love'
                    ? 'Love'
                    : dragIntent === 'like'
                      ? 'Like'
                      : dragIntent === 'no'
                        ? 'No'
                        : 'Skip'}
                </span>
              )}
            </div>
          </div>

          <div className="ob-taste-controls" role="group" aria-label="Rate this look">
            <button
              type="button"
              onClick={() => recordAnswer('no')}
              className="ob-taste-btn ob-taste-btn-no"
              aria-label="No (Left arrow)"
            >
              <X className="w-4 h-4" />
              <span>No</span>
              <kbd className="ob-kbd" aria-hidden="true"><ArrowLeft className="w-3 h-3" /></kbd>
            </button>

            <button
              type="button"
              onClick={() => recordAnswer('skip')}
              className="ob-taste-btn"
              aria-label="Skip, not sure (Down arrow)"
            >
              <span>Skip, not sure</span>
              <kbd className="ob-kbd" aria-hidden="true"><ArrowDown className="w-3 h-3" /></kbd>
            </button>

            <button
              type="button"
              onClick={() => recordAnswer('like')}
              className="ob-taste-btn ob-taste-btn-like"
              aria-label="Like (Right arrow)"
            >
              <ThumbsUp className="w-4 h-4" />
              <span>Like</span>
              <kbd className="ob-kbd" aria-hidden="true"><ArrowRight className="w-3 h-3" /></kbd>
            </button>

            <button
              type="button"
              onClick={() => recordAnswer('love')}
              className="ob-taste-btn ob-taste-btn-love"
              aria-label="Love (Up arrow)"
            >
              <Heart className="w-4 h-4" />
              <span>Love</span>
              <kbd className="ob-kbd" aria-hidden="true"><ArrowUp className="w-3 h-3" /></kbd>
            </button>
          </div>

          {answers.length > 0 && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={undoLast}
                className="text-sm underline inline-flex items-center gap-1.5"
                style={{ color: 'var(--soft)' }}
              >
                <RotateCcw className="w-3.5 h-3.5" /> Undo last answer
              </button>
            </div>
          )}
        </>
      ) : stalledEarly ? (
        <div className="ob-section text-center py-10 space-y-3" data-testid="taste-stalled-fallback">
          <p className="text-base font-medium">Could not load more style cards right now.</p>
          <p className="text-sm" style={{ color: 'var(--soft)' }}>
            Try loading again, or continue with what you have chosen so far.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-1">
            {onRetryLoad && (
              <button type="button" onClick={onRetryLoad} className="s-btn">
                Try again
              </button>
            )}
            {onSkip && (
              <button type="button" onClick={onSkip} className="s-btn-line">
                Continue
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="ob-section text-center py-12 space-y-2">
          <p className="text-base font-medium">Loading pictures...</p>
          <p className="text-sm" style={{ color: 'var(--soft)' }}>
            More coming...
          </p>
        </div>
      )}
    </div>
  )
}
