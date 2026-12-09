import { offerFacts, readOffers } from './offers/catalog'
import { isPromotion } from './qc-gate'
import { runSpecialistJson } from './agent-runtime'
import { PRICE_QUESTION } from './required-fact-copy'
import { stripLongDashes } from './text-hygiene'
import type { BrandInfo, CalendarPost, VerifiedClaimItem } from '@/stores/brand'

export { PRICE_QUESTION }

export const requiredFacts = {
  launch: ['product', 'price', 'when', 'how to buy'],
  sale: ['included items', 'offer', 'start and end', 'how to claim'],
  program: ['program', 'price', 'start date', 'how to join'],
  event: ['event or opening', 'where', 'when', 'how to join'],
  service: ['service', 'where', 'contact or booking'],
  announcement: ['change', 'audience', 'when'],
  education: ['topic', 'brand angle'],
  service_update: ['problem', 'affected customers', 'resolution timing'],
}

const defaultQuestions: Record<string, string> = {
  'how to buy': 'Where should people buy or sign up?',
  program: 'What is the class or program?',
  price: PRICE_QUESTION,
  'start date': 'What date does it start?',
  'how to join': 'How can someone join?',
  'affected customers': 'Which customers are affected?',
  'resolution timing': 'When do you expect the issue to be resolved?',
}

export function savedFacts(params: {
  brandInfo: Partial<BrandInfo>
  claimBank?: VerifiedClaimItem[]
  activeRules?: Array<{ kind?: string; statement: string }>
}) {
  const b = params.brandInfo
  return [b.name, b.industry, b.website, b.pricingPage, b.usp, ...b.primaryAudiences || [], ...b.coreProducts || [], ...b.confirmedOwnerFacts || [],
    ...readOffers(b).filter(offer => offer.confirmedAt && !offer.removedAt && offer.focus !== 'rest').slice(0, 50).flatMap(offer => offerFacts(offer)),
    ...(params.claimBank || []).filter(c => c.approved && c.source !== 'hypothesis').map(c => c.claim),
    ...(params.activeRules || []).filter(r => r.kind === 'fact').map(r => r.statement),
  ].filter((s): s is string => !!s)
}

type Assessment = {
  type: keyof typeof requiredFacts
  evidence: Record<string, string>
  questions: Record<string, string>
}

function validQuote(key: string, quote: unknown, facts: string[]): quote is string {
  if (typeof quote !== 'string' || !quote.trim() || !facts.some(source => source.includes(quote))) return false
  if (key === 'audience' && /^(?:you|they|them|people|customers|users)$/i.test(quote.trim())) return false
  if (key === 'where' && /^(?:walk[- ]ins?(?: welcome)?|open to all|free entry)$/i.test(quote.trim())) return false
  return true
}

function missingFields(data: Assessment, facts: string[], alerts: string[] = []) {
  return requiredFacts[data.type].filter(key => {
    if (key === 'affected customers' && alerts.some(alert =>
      /\b(?:\d[\d,]*|all|some|most|several|many|affected|pending|backlogged)\b[^.!?\n]{0,40}\b(?:orders?|customers?|buyers?|shipments?|subscribers?|members?|bookings?)\b/iu.test(alert))) return false
    if (key === 'program' && facts.some(source =>
      /\b[\p{L}][\p{L}\d-]+\s+(?:batch|cohort|class series|training program(?:me)?)\b/iu.test(source))) return false
    if (key === 'start date') {
      const calendarTime = /\b(?:20\d{2}-\d{2}-\d{2}|today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|(?:this|next)\s+(?:week|month))\b|\b\d{1,2}\s+(?:jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\b/iu
      const quote = data.evidence?.[key]
      if (validQuote(key, quote, facts) && calendarTime.test(quote)) return false
      return !facts.some(source => source.split(/[.!?\n]+/u).some(clause => calendarTime.test(clause) &&
        !/\b(?:write|publish|draft|caption)\b/iu.test(clause)))
    }
    if (['how to buy', 'how to claim', 'how to join', 'contact or booking'].includes(key)) {
      if (key === 'how to buy' && facts.some(s => /\b(?:buy|shop|order|sign up|subscribe|register|get started|download)\b[^.!?\n]{0,48}\b(?:link in (?:our |the )?bio|on (?:our |the )?site|on (?:the )?app store|through|via|from|at)\b/iu.test(s))) return false
      if (facts.some(s => /(?:https?:\/\/|www\.)\S+|\b(?:book|buy|claim|order|register|join|reserve)\b[^.!?\n]{0,32}\b(?:website|online|in person)\b|\b(?:DM|direct message|WhatsApp|call|phone|tel)\b[^\n]{0,28}(?:\d[\d ().+-]{6,}\d|(?:to )?(?:order|book|register|join))\b/iu.test(s))) return false
      if (data.type === 'event' && data.evidence.where && facts.some(s => s.includes(data.evidence.where)) &&
        facts.some(s => /\b(?:walk[- ]ins? welcome|open to (?:all|the public)|free entry)\b/iu.test(s))) return false
    }
    if (['how to buy', 'how to claim'].includes(key) && facts.some(s =>
      /\b(?:our|the|a|at|in)\b[^.!?\n]{0,30}\b(?:shop|stall|cart|store|counter|market)\b|\b(?:use|enter|apply)\s+(?:the\s+)?code\s+\S+/iu.test(s))) return false
    if (key === 'when' && facts.some(s =>
      /\b(?:from|starting|beginning|on|as of|during|by)\s+(?:(?:this|next)\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december)\b|\b\d{4}-\d{2}-\d{2}\b/iu.test(s))) return false
    if (key === 'when' && facts.some(s => s.split(/[.!?\n]+/u).some(clause =>
      /\b(?:now|currently|today|tonight|tomorrow|(?:this|next)\s+(?:week|month|quarter|year))\b/iu.test(clause) &&
      !/\b(?:post|caption|draft|write|publish|schedule)\b/iu.test(clause)))) return false
    if ((key === 'when' || key === 'start and end') && facts.some(s =>
      /\b(?:this|next)\s+weekend\b|\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b[^.!?\n]{0,30}\b(?:to|through|until)\b/i.test(s))) return false
    if (key === 'price' && facts.includes('DM for price')) return false
    if (key === 'price' && facts.some(s => /(?:\p{Sc}|\b(?:[A-Z]{3}\s+|(?:Rs|rs)\.?\s*))\s*\d+(?:[.,]\d+)?|\b\d+(?:[.,]\d+)?\s*(?:\p{Sc}|(?:USD|EUR|GBP|INR|CAD|AUD|AED|JPY|rupees?|rs|dirhams?|pesos?|euros?|dollars?)\b)/u.test(s))) return false
    // Keep literal evidence even if the model put it in its question field.
    const quote = data.evidence?.[key]
    if (key === 'contact or booking' && typeof quote === 'string') {
      const where = data.evidence?.where
      const hasChannel = /\d{3}|@|https?:|\b(?:book|message|contact|phone|call|website|whatsapp|shop|store|stall|cart|clinic|email)\b/iu.test(quote)
      // A neighbourhood or description of the trade does not give people a way to book.
      if (!hasChannel && (!/\s/u.test(quote.trim()) || quote === data.evidence?.service ||
        (typeof where === 'string' && where.trim() && (quote.includes(where) || where.includes(quote))))) return true
    }
    return ![quote, data.questions?.[key]].some(value => validQuote(key, value, facts))
  })
}

function listQuestions(data: Assessment, missing: string[], interactive: boolean) {
  const questions = interactive ? missing.slice(0, 3).flatMap(key => {
    const question = data.questions?.[key]
    return typeof question === 'string' && /[?？؟]/u.test(question) ? [stripLongDashes(question.split(/(?<=[?？؟])/)[0])] : []
  }) : []
  return [...new Set(questions)]
}

export function selectQuestions(data: Assessment | undefined, facts: string[], interactive: boolean) {
  if (!data || !Object.hasOwn(requiredFacts, data.type) || !data.evidence) return { needsDetails: true, questions: [] }
  const missing = missingFields(data, facts)
  return { needsDetails: !!missing.length, questions: listQuestions(data, missing, interactive) }
}

function readAssessment(payload: unknown, types: Partial<typeof requiredFacts>): Assessment | undefined {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return
  const raw = payload as Record<string, unknown>
  if (typeof raw.type === 'string' && Object.hasOwn(types, raw.type)) return raw as Assessment
  // Some models put the selected type around the result instead of in the type field.
  const candidates = Object.entries(raw).flatMap(([type, content]) => {
    if (!Object.hasOwn(types, type) || !content || typeof content !== 'object' || Array.isArray(content)) return []
    const fields = content as Record<string, unknown>
    const evidence = (fields.evidence || fields) as Assessment['evidence']
    if (!requiredFacts[type as Assessment['type']].some(key => typeof evidence[key] === 'string' && evidence[key].trim())) return []
    return [{ type: type as Assessment['type'], evidence, questions: (fields.questions || {}) as Assessment['questions'] }]
  })
  return candidates.length === 1 ? candidates[0] : undefined
}

const timeBoundTopic = /\b(?:launch(?:es|ed|ing)?|introducing|now (?:live|available|open)|coming soon|new (?:product|collection|drop|menu|item|range|feature|release|version|batch|cohort|branch|store|location)|pre-?orders?|sale|discount|\d{1,3}\s?% off|offer ends|deal|giveaway|contest|event|workshop|webinar|masterclass|meetup|pop-?up|opening|enrol(?:l?ment|l?ing)?|admissions?|cohort|batch|registrations?|tickets?|announc(?:e|es|ing|ement))\b/iu

export async function assessPost(post: CalendarPost, saved: string[], interactive = false) {
  const words = (post.ownerFacts || []).map(f => f.text)
  const last = post.ownerFacts?.at(-1)
  const skip = /\b(just write|skip|leave it out|bas likh)\b/i.test(last?.text || '')
  const alerts = post.operationalAlerts || []
  const heldPromotion = alerts.length > 0 && isPromotion(words.join('\n'))
  const initial = words[0] || post.topic || ''
  const programLaunch = /\b(?:new|launch(?:ing)?|introduc(?:e|ing)|enrol(?:l?ment|l?ing))\b[^.!?\n]{0,70}\b(?:batch|cohort|recurring classes|class series|training program(?:me)?)\b/iu.test(initial)
  // A post BLANC planned itself (no owner words) on an evergreen topic, such as privacy or how the product works,
  // needs no launch date, price or booking details. Only time-bound topics go through the fact check.
  if (!words.length && !alerts.length && !post.momentContext && !timeBoundTopic.test(`${post.topic || ''} ${post.pillar || ''}`)) {
    return { needsDetails: false, questions: [] as string[], missingFacts: [] as string[] }
  }
  const forcedType = heldPromotion ? 'service_update' : programLaunch ? 'program' : undefined
  const { service_update, ...standardTypes } = requiredFacts
  const types = heldPromotion ? { service_update } : programLaunch ? { program: requiredFacts.program } : standardTypes
  const prompt = [
    'Choose one post type. Return only this JSON structure: {"type":"selected type","evidence":{"field":"verbatim quote or empty string"},"questions":{"field":"short question or empty string"}}.',
    'For the selected type, return EVERY key in both evidence and questions. Do not return keys for the other types.',
    'For a present fact, put a short verbatim quote in evidence and an empty string in questions. For a missing one, put an empty string in evidence and one short question in questions.',
    'Use the brief, additional words, existing caption or saved facts as evidence for whether details are present.',
    'Determine what the owner wants to communicate. Promotion of a discount is a sale. A tutorial is education. A new recurring class, cohort or batch being offered for enrollment is a program. An ordinary one-off event, or a session whose planned attendance is already set, is an event. A clock time alone never answers a program start date. A new item for purchase is a launch. Appointment availability, service hours and ways to book are service posts, even when a brief calls them an announcement. Use announcement for other changes to what customers or members can access.',
    'Accept an audience identified by eligibility or scope, including anyone who has access. A bare pronoun such as you is not an audience. For where, quote an actual location, never an admission policy. Accept explicit or relative timing, including changes already in effect, dates and weekdays. For an announcement, timing means when the change applies to the audience. Never ask when the social post itself should be published. A stated window can be enough, including the month or day of the week without a specific day or hour. A single window may give both ends.',
    'Accept a price in any currency or an explicitly free price. Accept a usable phone number, messaging order instruction, booking website, or named shop, market stall or cart where customers can buy in person. A city or neighbourhood is enough to answer where. Never assume a contact channel that was not given.',
    'For education accept a supplied specialty or perspective as the brand angle. If a promotion is held, ask about resolving the problem. Never ask for details to support an unsafe claim.',
    'For every question mirror the language and script of the original owner brief, including mixed-language text. Reply in English to an English brief. A brief written in Latin script calls for a question in Latin script, even when its language is usually written in another script. Ask the owner for the fact itself. The location and saved profile do not determine the answer language.',
    JSON.stringify(types),
  ].join('\n')
  const caption = [post.outerCaption, ...Object.values(post.platformCaptions || {})].filter((value): value is string => !!value)
  const user = [
    'Original owner brief:', words[0] || '',
    ...(!words.length && post.topic ? ['Planning topic for classification only, not evidence:', post.topic] : []),
    'Additional owner words and alerts:', ...words.slice(1), ...alerts,
    'Existing caption (details already stated):', ...caption,
    'Saved facts:', ...saved,
  ].join('\n')
  const sources = [...words, ...alerts, ...saved, ...caption]
  const ask = interactive && !skip
  const assess = async (instruction: string, specialist: 'required_facts' | 'required_facts_review', fixedType?: Assessment['type']) => {
    const possible = fixedType ? [fixedType] : Object.keys(types)
    const fields = [...new Set(possible.flatMap(type => requiredFacts[type as Assessment['type']]))]
    const map = { type: 'object', additionalProperties: false, ...(fixedType ? { required: fields } : {}), properties: Object.fromEntries(fields.map(field => [field, { type: 'string' }])) }
    const result = await runSpecialistJson<Assessment>({
      specialist, temperature: 0, maxTokens: 1400, system: instruction, user,
      jsonSchema: {
        type: 'object', additionalProperties: false, required: ['type', 'evidence', 'questions'],
        properties: { type: { type: 'string', enum: possible }, evidence: map, questions: map },
      },
    })
    return result.ok ? readAssessment(result.data, types) : undefined
  }
  function resultFor(data?: Assessment) {
    if (!data?.evidence) return { needsDetails: true, questions: [] as string[], missingFacts: ['details to confirm'] }
    const missingFacts = missingFields(data, sources, alerts)
    return { needsDetails: !!missingFacts.length, questions: listQuestions(data, missingFacts, ask), missingFacts }
  }
  const emptyForced: Assessment | undefined = forcedType ? { type: forcedType, evidence: {}, questions: {} } : undefined
  const data = await assess(prompt, 'required_facts', forcedType) || emptyForced
  const first = resultFor(data)
  if (!ask || !first.needsDetails) return first
  // A request about booking an existing service can look like a general announcement.
  const ambiguousAnnouncement = data?.type === 'announcement'
  const task = ambiguousAnnouncement
    ? 'Check whether this is a routine change to booking, appointment availability or service hours. If so, select service. For other changes, keep announcement. Look for evidence that the earlier check may have missed.'
    : data
      ? 'Reassess this post as ' + data.type + '. Only fill these fields: ' + JSON.stringify(requiredFacts[data.type]) + '. Look for evidence that the earlier check may have missed.'
      : 'Classify according to the aim of the post, then fill only the selected required fields.'
  const checked = await assess(prompt + '\n' + task, 'required_facts_review', ambiguousAnnouncement ? undefined : data?.type)
  if (ambiguousAnnouncement && checked?.type === 'service' && !missingFields(checked, sources, alerts).length) {
    return resultFor(checked)
  }
  const finish = async (assessment: Assessment) => {
    const selected = resultFor(assessment)
    if (!selected.needsDetails) return selected
    const fields = selected.missingFacts.slice(0, 3)
    const language = await runSpecialistJson<{ language: string }>({
      specialist: 'required_facts', temperature: 0, maxTokens: 250,
      system: 'Identify the language and writing system of this owner message. Identify each language if it code-switches. Roman letters do not make a language English. English names and technical terms can occur inside sentences from another language. Return only a JSON object with a short language string in English, mentioning the script.',
      user: words[0] || '',
      jsonSchema: { type: 'object', additionalProperties: false, required: ['language'], properties: { language: { type: 'string' } } },
    })
    const languageHint = language.ok && typeof language.data?.language === 'string' ? language.data.language.slice(0, 100) : ''
    const questionsSchema = {
      type: 'object', additionalProperties: false, required: fields,
      properties: Object.fromEntries(fields.map(field => [field, { type: 'string' }])),
    }
    const result = await runSpecialistJson<{ questions: Record<string, string> }>({
      specialist: 'required_facts_review', temperature: 0, maxTokens: 500,
      system: 'Use the owner’s language and script. When a language and script are supplied, write each question in that language and script, including any listed language mix. Otherwise mirror the brief. Ask one short question about each listed field for the selected post type. Do not ask about anything else. Return a JSON object with questions keyed by those fields.' +
        (heldPromotion ? ' The promotion is held. Ask only about the service problem and the affected customers.' : ''),
      user: 'Owner language and script: ' + languageHint + '\nOriginal owner brief:\n' + (words[0] || '') +
        '\nSelected post type: ' + assessment.type + '\nMissing fields: ' + JSON.stringify(fields),
      jsonSchema: { type: 'object', additionalProperties: false, required: ['questions'], properties: { questions: questionsSchema } },
    })
    const localized = result.ok && result.data?.questions ? result.data.questions : {}
    const questions = Object.fromEntries(fields.map(field => {
      const provided = [localized[field], assessment.questions?.[field]].find(q => typeof q === 'string' && /[?？؟]/u.test(q))
      return [field, provided || defaultQuestions[field] || 'What should readers know about ' + field + '?']
    }))
    return resultFor({ ...assessment, questions })
  }
  if (data && checked?.type === data.type) {
    const evidence = { ...checked.evidence }
    const questions = { ...data.questions, ...checked.questions }
    for (const key of requiredFacts[data.type]) {
      if (!validQuote(key, evidence[key], sources) && validQuote(key, data.evidence?.[key], sources)) {
        evidence[key] = data.evidence[key]
      }
      if (!questions[key]) questions[key] = data.questions?.[key]
    }
    return finish({ type: data.type, evidence, questions })
  }
  if (data) return finish(data)
  if (checked) return finish(checked)
  return words.length ? { ...first, questions: ['What details should readers know about this post?'] } : first
}
