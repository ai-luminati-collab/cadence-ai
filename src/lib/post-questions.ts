/**
 * Single source of truth for open owner questions on a calendar post.
 * "Needs your answer" on calendar cards ONLY appears when this list is non-empty,
 * and Stage2ProductionModal renders one dedicated input + Save button for every item here.
 */

import type { CalendarPost } from '@/stores/brand'
import { appendOwnerFact } from './owner-facts'
import { missingFactQuestion } from './required-fact-copy'
import { markVerificationStale } from './verification-status'

export interface OpenPostQuestion {
  id: string
  prompt: string
  field?: string
  source: 'pending' | 'missing_fact'
  index: number
}

/** Legacy Offer-card prompts are retired and never block or ask the owner. */
export function isOfferCardQuestion(text?: string | null): boolean {
  if (!text) return false
  return /\boffer card\b/i.test(text)
}

/** True when a verification issue is only a legacy Offer-card blocker. */
export function isLegacyOfferCardIssue(issue?: { phrase?: string; reason?: string } | null): boolean {
  if (!issue) return false
  const phrase = (issue.phrase || '').trim().toLowerCase()
  const reason = (issue.reason || '').trim().toLowerCase()
  return phrase === 'offer card' || reason.includes('offer card')
}

/** Return every real, answerable question for this post. */
export function getOpenPostQuestions(post?: Partial<CalendarPost> | null): OpenPostQuestion[] {
  if (!post) return []
  const out: OpenPostQuestion[] = []
  const seenPrompts = new Set<string>()

  const pending = Array.isArray(post.pendingQuestions) ? post.pendingQuestions : []
  const pendingFields = Array.isArray(post.pendingQuestionFields) ? post.pendingQuestionFields : []
  pending.forEach((raw, idx) => {
    const prompt = typeof raw === 'string'
      ? raw.trim()
      : raw && typeof raw === 'object'
        ? String((raw as { text?: string; question?: string; id?: string }).text || (raw as { question?: string }).question || (raw as { id?: string }).id || '').trim()
        : ''
    if (!prompt || isOfferCardQuestion(prompt)) return
    const key = prompt.toLowerCase()
    if (seenPrompts.has(key)) return
    seenPrompts.add(key)
    out.push({
      id: `pending:${idx}`,
      prompt,
      field: pendingFields[idx],
      source: 'pending',
      index: idx,
    })
  })

  if (out.length === 0 && (post.needsDetails || (Array.isArray(post.automaticMissingFacts) && post.automaticMissingFacts.length > 0))) {
    const missing = Array.isArray(post.automaticMissingFacts) ? post.automaticMissingFacts.filter(Boolean) : []
    if (missing.length > 0) {
      missing.forEach((field, idx) => {
        const prompt = missingFactQuestion(field)
        const key = prompt.toLowerCase()
        if (seenPrompts.has(key)) return
        seenPrompts.add(key)
        out.push({
          id: `missing:${idx}`,
          prompt,
          field,
          source: 'missing_fact',
          index: idx,
        })
      })
    } else if (post.needsDetails) {
      out.push({
        id: 'missing:0',
        prompt: missingFactQuestion(undefined),
        source: 'missing_fact',
        index: 0,
      })
    }
  }

  return out
}

export function hasOpenPostQuestions(post?: Partial<CalendarPost> | null): boolean {
  return getOpenPostQuestions(post).length > 0
}

/**
 * Apply the owner's answer for ONE specific open question, preserving any other unanswered questions.
 */
export function resolvePostQuestion(
  post: CalendarPost,
  questionId: string,
  rawAnswer: string,
): { patch: Partial<CalendarPost>; answeredPrompt: string; remainingCount: number } | null {
  const answer = rawAnswer.trim()
  if (!answer) return null
  const open = getOpenPostQuestions(post)
  const target = open.find(q => q.id === questionId)
  if (!target) return null

  const factLine = `${target.prompt} ${answer}`
  const nextOwnerFacts = appendOwnerFact(post.ownerFacts, factLine, 'answer')

  let nextPending = (post.pendingQuestions || []).filter(q => !isOfferCardQuestion(q))
  let nextPendingFields = post.pendingQuestionFields ? [...post.pendingQuestionFields] : []
  let nextAutomatic = post.automaticMissingFacts ? [...post.automaticMissingFacts] : []

  if (target.source === 'pending') {
    const origPending = post.pendingQuestions || []
    const origFields = post.pendingQuestionFields || []
    const keptPairs: Array<[string, string | undefined]> = []
    origPending.forEach((q, idx) => {
      if (idx === target.index || isOfferCardQuestion(q)) return
      keptPairs.push([q, origFields[idx]])
    })
    nextPending = keptPairs.map(([q]) => q)
    nextPendingFields = keptPairs.map(([, f]) => f).filter((f): f is string => Boolean(f))
  } else {
    nextPending = []
    nextPendingFields = []
    nextAutomatic = nextAutomatic.filter((_, idx) => idx !== target.index)
  }

  const remainingCount = nextPending.length + (nextPending.length === 0 ? nextAutomatic.length : 0)
  const clearedAll = remainingCount === 0

  const patch: Partial<CalendarPost> = {
    ownerFacts: nextOwnerFacts,
    pendingQuestions: nextPending,
    pendingQuestionFields: nextPendingFields,
    automaticMissingFacts: nextAutomatic,
    needsDetails: clearedAll ? false : Boolean(post.needsDetails),
    ...(clearedAll ? { holdReason: undefined } : {}),
    qcPassed: false,
    verificationReport: markVerificationStale(post.verificationReport),
  }

  return { patch, answeredPrompt: target.prompt, remainingCount }
}
