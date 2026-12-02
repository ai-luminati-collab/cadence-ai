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
    needsDetails?: boolean
    pendingQuestions?: string[]
    ownerFacts?: OwnerFact[]
  }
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
