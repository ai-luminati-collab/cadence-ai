import { isPromotion } from './qc-gate'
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
  service_update: ['problem', 'affected customers', 'resolution timing'],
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
    if (data.type === 'announcement') {
      if (key === 'audience' && facts.some(s => /\b(?:every plan|all plans|all customers|all users)\b/i.test(s))) return false
      if (key === 'when' && facts.some(s => /\b(?:we now|live today|available now)\b/i.test(s))) return false
    }
    const quote = data.evidence[key]
    return typeof quote !== 'string' || !quote.trim() || !facts.some(s => s.includes(quote))
  })
  const questions = interactive ? missing.slice(0, 3).map(key => {
    const q = data.questions?.[key]
    return typeof q === 'string' && q.trim() ? stripLongDashes(q.split(/(?<=[?？])/)[0]) : `Can you tell me more about ${key}?`
  }) : []
  return { needsDetails: !!missing.length, questions: [...new Set(questions)] }
}

export function isFeatureUpdate(text: string) {
  return /\b(?:now (?:syncs?|supports?|integrates?)|feature update)\b/i.test(text)
}

export async function assessPost(post: CalendarPost, saved: string[], interactive = false) {
  const words = (post.ownerFacts || []).map(f => f.text)
  const last = post.ownerFacts?.at(-1)
  const skip = last?.source === 'answer' || /\b(just write|skip|leave it out|bas likh)\b/i.test(last?.text || '')
  const alerts = post.operationalAlerts || []
  const heldPromotion = alerts.length > 0 && isPromotion(words.join('\n'))
  const { service_update, ...standardTypes } = requiredFacts
  const featureUpdate = isFeatureUpdate(words[0] || '')
  const types = heldPromotion ? { service_update }
    : featureUpdate ? { announcement: requiredFacts.announcement } : standardTypes
  const hinglish = /\b(?:bhai|mera|hamara|bana do|chahiye|karo|hai)\b/i.test(words[0] || '')
  const result = await runSpecialistJson<Assessment>({
    specialist: 'required_facts', temperature: 0, maxTokens: 1800,
    system: `Classify the requested post using these types and exact keys: ${JSON.stringify(types)}.
Return JSON {"type":"...", "evidence":{"key":"exact substring or empty string"}, "questions":{"key":"one short question"}}.
For each required key quote a literal substring from owner words or saved facts only. No inference from the planning topic. Relative times including "now" count as when. For updates, a named customer group, supported plan or named tool users count as audience. Appointment slots are service posts. A city or neighbourhood is enough for where. The trade or clinic specialty is enough for service. Booking via a website counts without a URL. For advice, a saved specialty or point of view counts as the brand angle. A weekend covers start and end. A request to call needs actual contact details. Advice needs no numbers. For each missing key give one question only about that key in the owner's language. Use English for English messages regardless of location. Use Roman Hinglish only for a Hinglish brief. Quote just one short continuous span per key, never concatenate fragments. If a sale is on hold, ask only about resolving the problem, never about the sale. Never request proof of a cure or promotion during delays.`,
    user: `Planning topic: ${post.topic}\nOwner words:\n${[...words, ...alerts].join('\n')}\nSaved facts:\n${saved.join('\n')}
Before asking where, copy the city or area from either section if present. Do not ask for a street or a more specific location. Copy "every plan" for audience if present. Never use a claimed time to results as a launch date.
${hinglish ? 'Write all questions in Roman Hinglish, e.g. Kaunse number par call karein?' : 'Use the language of the original message, independent of the brand location.'}`,
  })
  return selectQuestions(result.ok && Object.hasOwn(types, result.data.type) ? result.data : undefined, [...words, ...alerts, ...saved], interactive && !skip)
}
