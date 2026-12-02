import { runSpecialistJson } from './agent-runtime'
import { stripLongDashes } from './text-hygiene'
import type { BrandInfo, CalendarPost, VerifiedClaimItem } from '@/stores/brand'

export const requiredFacts = {
  launch: ['product', 'price', 'when', 'how to buy'],
  sale: ['included items', 'offer', 'start and end', 'how to claim'],
  event: ['event or opening', 'where', 'when', 'how to join'],
  service: ['service', 'where', 'contact or booking'],
  announcement: ['change', 'audience', 'when'],
  education: ['topic', 'brand angle'],
}

export function savedFacts(params: {
  brandInfo: Partial<BrandInfo>
  claimBank?: VerifiedClaimItem[]
  activeRules?: Array<{ kind?: string; statement: string }>
}) {
  const b = params.brandInfo
  return [b.name, b.industry, b.website, b.usp, ...b.primaryAudiences || [], ...b.coreProducts || [],
    ...(params.claimBank || []).filter(c => c.approved && c.source !== 'hypothesis').map(c => c.claim),
    ...(params.activeRules || []).filter(r => r.kind === 'fact').map(r => r.statement),
  ].filter((s): s is string => !!s)
}

type Assessment = {
  type: keyof typeof requiredFacts
  evidence: Record<string, string>
  questions: Record<string, string>
}

export function selectQuestions(data: Assessment | undefined, facts: string[], interactive: boolean) {
  if (!data || !Object.hasOwn(requiredFacts, data.type) || !data.evidence) {
    return { needsDetails: true, questions: [] }
  }
  const missing = requiredFacts[data.type].filter(key => {
    const quote = data.evidence[key]
    return typeof quote !== 'string' || !quote.trim() || !facts.some(s => s.includes(quote))
  })
  const questions = interactive ? missing.slice(0, 3).map(key => {
    const q = data.questions?.[key]
    return typeof q === 'string' && q.trim() ? stripLongDashes(q.split(/(?<=[?？])/)[0]) : `Can you share the ${key}?`
  }) : []
  return { needsDetails: !!missing.length, questions: [...new Set(questions)] }
}

export async function assessPost(post: CalendarPost, saved: string[], interactive = false) {
  const words = (post.ownerFacts || []).map(f => f.text)
  const last = post.ownerFacts?.at(-1)
  const skip = last?.source === 'answer' || /\b(just write|skip|leave it out|bas likh)\b/i.test(last?.text || '')
  const result = await runSpecialistJson<Assessment>({
    specialist: 'required_facts', temperature: 0, maxTokens: 1800,
    system: `Classify the requested post using these types and exact keys: ${JSON.stringify(requiredFacts)}.
Return JSON {"type":"...", "evidence":{"key":"exact substring or empty string"}, "questions":{"key":"one short question"}}.
For each required key quote a literal substring from owner words or saved facts only. No inference from the planning topic. Relative times count. A weekend covers start and end. A request to call needs actual contact details. Advice needs no numbers. For each missing key give one question only about that key in the owner's language, including Roman Hinglish. Never request proof of a cure or promotion during delays.`,
    user: `Planning topic: ${post.topic}\nOwner words:\n${words.join('\n')}\nSaved facts:\n${saved.join('\n')}`,
  })
  return selectQuestions(result.ok ? result.data : undefined, [...words, ...saved], interactive && !skip)
}
