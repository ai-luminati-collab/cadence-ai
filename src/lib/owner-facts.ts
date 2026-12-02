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
    needsDetails?: boolean
    pendingQuestions?: string[]
    ownerFacts?: OwnerFact[]
  }
}
