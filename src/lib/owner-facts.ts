export interface OwnerFact {
  text: string
  source: 'brief' | 'answer' | 'chat'
  createdAt: string
}

export function appendOwnerFact(facts: OwnerFact[] = [], text: string, source: OwnerFact['source']): OwnerFact[] {
  if (!text.trim() || (facts.at(-1)?.text === text && facts.at(-1)?.source === source)) return facts
  return [...facts, { text, source, createdAt: new Date().toISOString() }]
}

// The calendar lives inside the versioned brand JSON document.
declare module '@/stores/brand' {
  interface CalendarPost {
    operationalAlerts?: string[]
    holdReason?: string
    needsDetails?: boolean
    automaticMissingFacts?: string[]
    pendingQuestions?: string[]
    pendingQuestionFields?: string[]
    ownerFacts?: OwnerFact[]
  }
}

export function unresolvedOperationalAlerts(alerts: string[] = []) {
  return alerts.filter(alert => {
    const deliveryProblem = /\b(?:orders?|shipping|shipments?|dispatch|delivery)\b/i.test(alert)
    const allResolved = /\b(?:all (?:orders? |shipments? )?(?:(?:have been|have|were|are) )?(?:shipped|delivered)|orders? (?:are|have been) all (?:shipped|delivered))(?: now)?[.!]?\s*$/i.test(alert)
    const otherProblem = /\b(?:stock|checkout|refund|site|backlog|still|except|not|unshipped)\b/i.test(alert)
    return !(deliveryProblem && allResolved && !otherProblem)
  })
}

/** Sentences where the founder mentions an operational problem (late orders, no stock, broken checkout). */
export function findOperationalAlerts(messages: string[]): string[] {
  const rx = /\b(?:late (?:orders?|deliver(?:y|ies)|shipments?|dispatch)|(?:orders?|deliver(?:y|ies)|shipments?|parcels?) (?:are |is |were |was |running )?(?:[\d\u2013-]+ (?:days?|weeks?) )?(?:late|delayed|stuck)|delayed|delays? in (?:shipping|delivery|dispatch)|backlog|not (?:yet )?(?:shipped|delivered)|out of stock|stock ?out|sold out|no stock|refunds? pending|angry (?:customers|dms|messages)|complaints|checkout (?:is )?(?:down|broken)|site (?:is )?down)\b/i
  let out: string[] = []
  for (const msg of messages) {
    for (const sentence of String(msg || '').split(/(?<=[.!?\n])\s+/)) {
      if (/^(?:all (?:the )?orders (?:are |have been )?shipped|orders are all shipped)(?: now)?[.!]?$/i.test(sentence.trim())) {
        out = out.filter(a => !/orders?|shipping|shipment|dispatch|backlog/i.test(a) || /stock|checkout|refund|site/i.test(a))
      } else if (rx.test(sentence)) out.push(sentence)
    }
  }
  return [...new Set(out)]
}

export function explainIssue(issue: import('@/stores/brand').VerificationIssue) {
  if (issue.category === 'unsupported_claim' && issue.phrase) {
    return `This says “${issue.phrase}”. I could not confirm that. Remove it or tell me if it is true.`
  }
  return [issue.phrase && `This says “${issue.phrase}”.`, issue.reason, issue.suggestedFix].filter(Boolean).join(' ')
}

export function evidenceKey(post: { ownerFacts?: OwnerFact[]; operationalAlerts?: string[] }) {
  return JSON.stringify([post.ownerFacts || [], post.operationalAlerts || []])
}
