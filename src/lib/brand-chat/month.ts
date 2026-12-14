import { activeEvidence } from './active-evidence'
import { purposes, type Purpose } from './post-purpose'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import type { CalendarPost } from '@/stores/brand'
import { computePostTextFingerprint } from '@/lib/verification-status'
import { buildCalendarSlotsFromPlan } from '@/lib/posts/plan-calendar'
import type { BrandPlan, Platform, PostFormat } from '@/lib/v1/contract'
import { chatWeek } from './delivery'
import { kitForAgent, type ChatBrandKit } from './brand-kit-document'
import { kitJson, type KitClaude } from './kit-check'
import { channelLabels, type PostingScope, type RecommendationChannel } from './posting-scope'
import type { ChatSetup } from './workflow'
import type { MonthMoment } from './month-moments'
import { DEFAULT_SLOP_PHRASES, findBannedCopyPatterns } from '@/lib/qc-gate'

export type MonthSlot = { id: string; date: string; scheduledFor: string; channel: RecommendationChannel; format: PostFormat }
export type MonthPlan = {
  id: string; cutoff: string; startedAt: string; kitVersion: string; postIds: string[]; status: 'building' | 'review' | 'approved';
  kitSnapshot?: ChatBrandKit;
  renewalMonth?: string;
  rethink?: { requestId: string; reason: string; sampleIds: string[]; state: 'writing' | 'applied' };
  readyAt?: string; approvedAt?: string; rethinks?: number; reviewDeadline?: string;
  strategy?: MonthStrategy;
}
/** What the month rests on, decided before any slot is planned. Proof lists Brand Kit evidence ids. */
export type MonthStrategy = {
  theme: string; channelJobs: string; moments: string[];
  pillars: { name: string; why: string; audience: string; proof: string[] }[];
}
/** One brief per post, shared by the writer and the picture designer. Proof lists Brand Kit evidence ids. */
export type PostBrief = { pillar: string; audience: string; hook: string; proof: string[]; cta: string; visual: string }
export type MonthPost = {
  purpose?: Purpose; rationale?: string; brief?: PostBrief;
  sessionId: string; evidence: string[]; reviewFlags: Array<'face' | 'product' | 'price' | 'claim'>;
  held?: { question: string; discoveredAt: string }; timelyUntil?: string;
  shareState?: 'ready' | 'shared' | 'not_shared' | 'shelved'; sharedAt?: string; sharedLink?: string; replacedPostId?: string;
  confirmedFlags?: MonthPost['reviewFlags'];
  recoveryId?: string; continuityUsedAt?: string; extra?: boolean; creativeDirection?: string; rethinkSample?: boolean; omitHeldClaim?: boolean;
}

const day = 86_400_000
const date = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const label: Record<PostFormat, CalendarPost['format']> = { static: 'Static', carousel: 'Carousel', text: 'Text', reel: 'Reel' }

/** Translate a local slot to UTC using its date, including offset changes during the month. */
export function localSlot(date: string, timeZone: string, hour = 9) {
  const target = Date.parse(date + 'T' + String(hour).padStart(2, '0') + ':00:00Z')
  const wall = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })
  let candidate = target
  for (let attempt = 0; attempt < 3; attempt++) {
    const fields = Object.fromEntries(wall.formatToParts(candidate).map(part => [part.type, Number(part.value)]))
    const displacement = target - Date.UTC(fields.year, fields.month - 1, fields.day, fields.hour, fields.minute)
    if (!displacement) break
    candidate += displacement
  }
  return new Date(candidate).toISOString()
}

export function monthSlots(brandId: string, scope: PostingScope, timeZone: string, now: Date, weeks = 4, from?: string): MonthSlot[] {
  const startDate = from || date(Date.parse(chatWeek(now, timeZone).date) + 2 * day)
  return scope.channels.flatMap(channel => {
    const plan = { platforms: [{ ...channel, platform: 'instagram' as Platform }], topicMix: [], pushProducts: [] } as unknown as BrandPlan
    return buildCalendarSlotsFromPlan(plan, { startDate, weeks }).map(slot => ({
      id: 'post_chat_' + createHash('sha256').update([brandId, startDate, channel.channel, slot.planSlot].join(':')).digest('hex').slice(0, 24),
      date: slot.date, scheduledFor: localSlot(slot.date, timeZone), channel: channel.channel, format: slot.format,
    }))
  }).sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor) || a.channel.localeCompare(b.channel))
}

const visualGraphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const emojiGlyph = /[\p{Emoji_Presentation}\uFE0F\u20E3]/u

function pictureWords(text: string) {
  return Array.from(visualGraphemes.segment(text), part => emojiGlyph.test(part.segment) ? '' : part.segment)
    .join('').replace(/ {2,}/g, ' ').trim()
}

const draftSchema = z.object({
  topic: z.string().trim().min(1).max(160), concept: z.string().trim().min(1).max(360),
  headline: z.string().trim().max(100), body: z.string().trim().max(250), caption: z.string().trim().min(1).max(1800),
  carousel: z.array(z.object({ headline: z.string().trim().min(1).max(100), body: z.string().trim().max(250) }).strict()).max(8),
  evidence: z.array(z.string()).min(1).max(12),
  flags: z.array(z.enum(['face', 'product', 'price', 'claim'])).max(4),
  missingQuestion: z.string().trim().max(180).nullable(),
}).strict()
const grade = z.object({ passed: z.boolean(), reason: z.string().trim().max(240), missingQuestion: z.string().trim().max(180).nullable(),
  flags: z.array(z.enum(['face', 'product', 'price', 'claim'])).max(4) }).strict()
// The API shows length and count limits to the model as hints but does not enforce them. The model sees the
// strict version; parsing clips an overlong field or list instead of failing a whole month plan or post review.
function monthSchemas(clip: boolean) {
  const text = (max: number, min = 2) => clip
    ? z.string().trim().min(min).transform(value => value.length <= max ? value : value.slice(0, max - 1).replace(/\s+\S*$/, '') + '…')
    : z.string().trim().min(min).max(max)
  const list = <T extends z.ZodType>(item: T, max: number, min = 0) => clip
    ? z.array(item).min(min).transform(rows => rows.slice(0, max)) : z.array(item).min(min).max(max)
  const strategy = z.object({
    theme: text(300),
    pillars: list(z.object({ name: text(80), why: text(300), audience: text(200), proof: list(z.string(), 4) }).strict(), 5, 1),
    moments: list(text(160, 1), 8),
    channelJobs: text(400, 0),
  }).strict()
  const slot = z.object({
    slot: z.string(), purpose: z.enum(purposes), rationale: text(190), idea: text(170), moment: text(170),
    pillar: text(80), audience: text(200, 0), hook: text(200, 0), proof: list(z.string(), 3), cta: text(160, 0), visual: text(300, 0),
  }).strict()
  return {
    plan: z.object({ strategy, slots: list(slot, 200, 1) }).strict(),
    outline: z.object({ strategy, outline: list(z.object({ slot: z.string(), idea: text(170), pillar: text(80) }).strict(), 200, 1) }).strict(),
    part: z.object({ slots: list(slot, 200, 1) }).strict(),
    review: z.object({
      compliance: z.object({ passed: z.boolean(), reason: text(240, 0), missingQuestion: text(180, 0).nullable(),
        flags: list(z.enum(['face', 'product', 'price', 'claim']), 4) }).strict(),
      craft: z.object({ passed: z.boolean(), note: text(320, 0) }).strict(),
    }).strict(),
  }
}
const monthFormat = monthSchemas(false)
const monthParse = monthSchemas(true)
export type PlannedSlot = z.infer<typeof monthParse.part>['slots'][number] & { brief: PostBrief }

/** Short, stable refs for Brand Kit evidence, so models never copy long ids. */
function evidenceRefs(kit: ChatBrandKit) {
  return activeEvidence(kit).map((item, index) => ({ id: item.id, ref: 'E' + (index + 1), quote: item.quote.slice(0, 160) }))
}

const slotRules = 'Give every supplied slot one distinct idea, drawn from a pillar, that serves the goal. Its brief is shared by the writer and the designer: the pillar, the audience, the hook (what makes this person stop, as a first line or a picture idea), the proof (citation refs), the call to action, and the visual (what the picture shows in plain words, and whether it needs a real-looking photo of the product or of people, or a designed graphic). ' +
  'Choose a purpose for each slot based on the actual goal. Describe the moment that makes this relevant to one customer and give the owner a short rationale for the angle. Vary the problem, proof and next action across the month. Prefer a demonstration over an unearned promise. Treat observed patterns and competitor comparisons as tests, never as text to copy, and never claim that interactions prove sales. Do not force a quota for any purpose. Do not imply a named product is served at a location, a booking is open, an offer is current or holiday hours are confirmed unless the supplied evidence says so. When the evidence cannot support an idea, choose another pillar it does support. Concepts are internal; the owner reviews finished designs once. Do not invent offers, facts, feedback, competitor claims or deadlines. Keep every field to one short sentence. Return each supplied slot ID exactly once.'
// One call writes about 200 tokens of brief per slot. A month longer than this is outlined first, then briefed in parallel parts.
const planPart = 12
const strategyRules = 'Strategy: from the Brand Kit, the goal and the evidence, choose two to four content pillars this business can prove, each with the citation refs that prove it and the people it is for. Give the month a one-sentence theme the owner would recognise. From the supplied moments, keep only those this brand’s customers would expect it to mention, and respect each moment’s risk note; often none fit. Say in a sentence or two what each channel is for. '

/**
 * Plans the month the way a marketing lead would: the strategy first, then one brief per slot.
 * Moments are offered as options; the plan keeps only those the brand's customers would expect.
 * A long month gets the strategy and a one-line outline of every slot first; the briefs are then written in
 * parallel parts that each see the whole outline, so no call runs long and no idea repeats.
 */
export async function planMonth(slots: MonthSlot[], kit: ChatBrandKit, setup: ChatSetup, claude: KitClaude,
  comparisons: { profile: string; sample: number; tests: string[] }[] = [], moments: MonthMoment[] = []) {
  const refs = evidenceRefs(kit)
  const idOf = new Map(refs.map(item => [item.ref, item.id]))
  const ids = (list: string[]) => [...new Set(list.flatMap(ref => idOf.get(ref.trim()) ?? []))]
  const shape = (list: MonthSlot[]) => list.map(slot => ({ slot: slot.id, date: slot.date, channel: slot.channel, format: slot.format }))
  const context = { goal: setup.goal, comparisons, accountTests: setup.baseline?.tryThis, signal: setup.goalSignal, postingScope: setup.postingScope,
    advice: setup.recommendation, citations: refs.map(({ ref, quote }) => ({ ref, quote })), moments }
  const stable = kitForAgent(kit)
  const lead = 'Plan this brand’s month the way a senior marketing lead would: decide the strategy first, then '
  let answer: z.infer<typeof monthParse.plan>
  if (slots.length <= planPart + 4) {
    answer = monthParse.plan.parse(kitJson(await claude(
      lead + 'give every slot a brief that follows from it. ' + strategyRules + slotRules,
      JSON.stringify({ ...context, slots: shape(slots) }), stable, 3000 + slots.length * 420, zodOutputFormat(monthFormat.plan),
      { effort: 'medium', step: 'month_plan', timeoutMs: 150_000 },
    )))
  } else {
    const outline = monthParse.outline.parse(kitJson(await claude(
      lead + 'outline the month: give every supplied slot one distinct idea, drawn from a pillar, in one short line, and name its pillar. Vary the problem, proof and next action across the month, and do not force a quota for any purpose. ' + strategyRules + 'Return each supplied slot ID exactly once.',
      JSON.stringify({ ...context, slots: shape(slots) }), stable, 2500 + slots.length * 60, zodOutputFormat(monthFormat.outline),
      { effort: 'medium', step: 'month_outline', timeoutMs: 90_000 },
    )))
    const parts: MonthSlot[][] = []
    for (let index = 0; index < slots.length; index += planPart) parts.push(slots.slice(index, index + planPart))
    const briefs = await Promise.all(parts.map(part => claude(
      'Write the brief for each supplied slot of this brand’s month. The strategy and the outline of the whole month are decided: keep each slot’s outlined idea and pillar, and make its brief follow the strategy. ' + slotRules,
      JSON.stringify({ ...context, strategy: outline.strategy, outline: outline.outline, slots: shape(part) }), stable, 1500 + part.length * 420,
      zodOutputFormat(monthFormat.part), { effort: 'medium', step: 'month_plan_part', timeoutMs: 120_000 },
    ).then(text => monthParse.part.parse(kitJson(text)).slots)))
    answer = { strategy: outline.strategy, slots: briefs.flat() }
  }
  const mapped = new Map<string, PlannedSlot>(answer.slots.map(item => [item.slot, { ...item,
    brief: { pillar: item.pillar, audience: item.audience, hook: item.hook, proof: ids(item.proof), cta: item.cta, visual: item.visual } }]))
  if (answer.slots.length !== slots.length || mapped.size !== slots.length || slots.some(slot => !mapped.has(slot.id))) {
    throw new Error('Claude did not plan every slot.')
  }
  const strategy: MonthStrategy = { theme: answer.strategy.theme, channelJobs: answer.strategy.channelJobs, moments: answer.strategy.moments,
    pillars: answer.strategy.pillars.map(pillar => ({ ...pillar, proof: ids(pillar.proof) })) }
  return { slots: mapped, strategy }
}

export function seededMonthPost(slot: MonthSlot, session: MonthPlan, idea: string, moment: string,
  intent?: { purpose: Purpose; rationale: string; brief?: PostBrief }): CalendarPost {
  return { id: slot.id, date: slot.date, platform: channelLabels[slot.channel], format: label[slot.format],
    topic: idea, conceptSummary: moment, pillar: intent?.brief?.pillar || 'Monthly plan', kitVersion: session.kitVersion,
    productionStatus: 'queued', chatMonth: { purpose: intent?.purpose, rationale: intent?.rationale, brief: intent?.brief,
      sessionId: session.id, evidence: [], reviewFlags: [] } }
}

/** Patterns that read as AI or ad filler. Caught before any model grader, at no model cost. */
export function copyGateNotes(texts: string[]) {
  const present = texts.filter(Boolean)
  const lower = present.map(text => text.toLowerCase())
  const hits = present.flatMap(text => findBannedCopyPatterns(text)).map(hit => hit.message + ' Found: "' + hit.snippet + '".')
  const phrases = DEFAULT_SLOP_PHRASES.filter(phrase => lower.some(text => text.includes(phrase.toLowerCase())))
    .map(phrase => 'Uses the stock phrase "' + phrase + '".')
  return [...new Set([...hits, ...phrases])]
}

export async function writeMonthPost(post: CalendarPost, kit: ChatBrandKit, claude: KitClaude): Promise<CalendarPost> {
  const citations = [
    ...activeEvidence(kit).map(item => ({ id: item.id, quote: item.quote, source: item.url ?? item.source })),
    ...(post.ownerFacts ?? []).map((item, index) => ({ id: 'owner-answer:' + index, quote: item.text, source: 'owner' })),
  ].map((item, index) => ({ ...item, ref: 'E' + (index + 1) }))
  if (!citations.length) throw new Error('The Brand Kit has no evidence for this post.')
  const byRef = new Map(citations.map(item => [item.ref, item.id]))
  const citedDraftSchema = draftSchema.extend({ evidence: z.array(z.enum(citations.map(item => item.ref))).min(1).max(12) })
  const refOf = new Map(citations.map(item => [item.id, item.ref]))
  const brief = post.chatMonth?.brief
  let revise = ''
  let question: string | null = null
  let lastCheck = 'evidence'
  const stable = kitForAgent(kit)
  const started = Date.now()
  // At most three drafts and two full reviews. No new draft starts after 100 s, so even a slow last draft (80 s)
  // and review (80 s) finish inside the 300 s function and job limits.
  for (let attempt = 0, reviews = 0; attempt < 3 && reviews < 2 && (attempt === 0 || Date.now() - started < 100_000); attempt++) {
    const written = await claude(
      'Write one finished post. When a brief is supplied, it comes from the month plan: write to its audience, hook, proof and call to action, and treat the hook as a direction, not wording to copy. In evidence cite short ref codes from the supplied citations list, never the longer Brand Kit ids or URLs. Use the brand’s language mix and the real customer moment. Open on something the reader sees, needs to do or is struggling with. Make the detail distinctive enough that another brand could not reuse the caption unchanged. Avoid generic questions, motivational filler, invented quotes and engagement bait. Write it the way a person would: no em or en dashes, no "not X, it\'s Y" contrasts, no one-line slogan to close, no hype words and no rhythmic lists of three. Let the image demonstrate one thing and the caption add something useful. When creativeDirection is present, follow it over the previous topic or customer moment. If it asks for a question or graphic without factual claims, cite the brand identity or voice as supporting evidence. Prefer a rewrite without any uncertain detail over asking the owner. Use only sourced prices, facts and claims. Never mention named customers or use a face without permission. If information is missing, make the post work without the detail whenever possible. Set missingQuestion only if this post truly cannot work without a fact. When omitUnconfirmedDetail is true, the owner skipped the question. Write a safe alternative angle without that fact and ask nothing. Provide every carousel slide and short on-image copy for stills. Keep emoji out of on-image copy so the brand font can render it. Captions still follow the Brand Kit emoji rules. Supply content only; a designer will plan the picture separately.',
      JSON.stringify({ slotDate: post.date, purpose: post.chatMonth?.purpose, rationale: post.chatMonth?.rationale,
        ...(brief ? { brief: { ...brief, proof: brief.proof.flatMap(id => refOf.get(id) ?? []) } } : {}),
        ...(post.chatMonth?.creativeDirection ? { creativeDirection: post.chatMonth.creativeDirection }
          : { topic: post.topic, customerMoment: post.conceptSummary }), channel: post.platform, format: post.format, correction: revise,
        citations: citations.map(({ ref, quote, source }) => ({ ref, quote, source })),
        omitUnconfirmedDetail: post.chatMonth?.omitHeldClaim || false }),
      stable, 5000, zodOutputFormat(citedDraftSchema), { effort: 'medium', step: 'post_write' },
    )
    const parsed = citedDraftSchema.safeParse(kitJson(written))
    if (!parsed.success || post.format === 'Carousel' && parsed.data.carousel.length < 2) {
      lastCheck = !parsed.success && parsed.error.issues.some(issue => issue.path[0] === 'evidence') ? 'invalid_evidence_id'
        : !parsed.success ? 'editorial' : 'incomplete_carousel'
      revise = 'Choose the short ref codes in the citations list. Supply every requested field, including the full carousel when requested.'
      continue
    }
    const draft = { ...parsed.data, headline: pictureWords(parsed.data.headline), body: pictureWords(parsed.data.body),
      carousel: parsed.data.carousel.map(slide => ({ headline: pictureWords(slide.headline), body: pictureWords(slide.body) })) }
    const evidence = [...new Set(draft.evidence.map(ref => byRef.get(ref)!))]
    if (draft.carousel.some(slide => !slide.headline)) {
      lastCheck = 'incomplete_carousel'
      revise = 'Give every slide a short text headline. Do not use emoji as artwork lettering.'
      continue
    }
    // Filler patterns go straight back to the writer, before any paid review.
    const gate = copyGateNotes([draft.caption, draft.headline, draft.body, ...draft.carousel.flatMap(slide => [slide.headline, slide.body])])
    if (gate.length) {
      lastCheck = 'quality_gate'
      revise = 'Keep the idea, but rewrite without these patterns: ' + gate.join(' ')
      continue
    }
    reviews++
    const check = monthParse.review.parse(kitJson(await claude(
      'Review the actual post twice, independently, and return both verdicts. ' +
      'compliance: check it against the Brand Kit. Grade product names and prices, supported claims, voice, banned words, customer moment and consent. The owner’s creativeDirection is part of the check. Reject any detail that direction specifically excludes, even if it appears in the Brand Kit. Reject unsupported details and promises. Flag faces, new products, prices and claims. Ask the owner one short question only when the post must rely on a specific missing fact that cannot simply be removed. ' +
      'craft: judge it as a demanding creative director who has to put their name on it. Pass it only if this audience would stop at the first line, it carries one clear idea, it uses a detail only this brand could say, it gives the reader a reason to care, its claim rests on the cited proof, and its next step is clear and natural for this channel and format. Fail it if a competitor could post it unchanged, if it reads like a template, an advert or AI filler, if it opens with a generic question, or if the picture text and the caption say different things. In note, say exactly what to change in one or two plain sentences; leave it empty when it passes.',
      JSON.stringify({ draft, brief: brief ? { audience: brief.audience, hook: brief.hook, cta: brief.cta } : undefined,
        citations: citations.filter(item => draft.evidence.includes(item.ref)), channel: post.platform, format: post.format,
        creativeDirection: post.chatMonth?.creativeDirection, ownerAnswers: post.ownerFacts || [] }),
      stable, 3000, zodOutputFormat(monthFormat.review), { effort: 'medium', step: 'post_review' },
    )))
    // The independent check is the final decision about what this rewritten post needs.
    // The writer can report an uncertainty it already avoided in the actual caption.
    question = check.compliance.missingQuestion
    const checkReason = check.compliance.reason.toLowerCase()
    lastCheck = question ? 'missing_fact'
      : check.compliance.passed ? 'craft'
        : /voice|tone|brand language/.test(checkReason) ? 'voice'
          : /unverified|claim|evidence|source|assert|unsupported/.test(checkReason) ? 'unsupported_detail'
            : /price|availability|menu|hours/.test(checkReason) ? 'unconfirmed_fact' : 'editorial'
    if (check.compliance.passed && check.craft.passed && !question) {
      const verified: CalendarPost = {
      ...post, topic: draft.topic, conceptSummary: draft.concept, innerCopyHeadline: draft.headline, innerCopySubcopy: draft.body,
      outerCaption: draft.caption, carouselSlides: draft.carousel.map((slide, index) => ({ ...slide, slideNum: index + 1, visualNote: '' })),
      stage2Ready: true, productionStatus: 'ready' as const, productionError: undefined,
      deliverableMode: post.format === 'Text' ? 'text_only' as const : post.deliverableMode,
      chatMonth: { ...post.chatMonth!, held: undefined, evidence, reviewFlags: [...new Set([...post.chatMonth?.reviewFlags || [], ...draft.flags, ...check.compliance.flags])] },
    }
      return { ...verified, verificationReport: {
        status: 'passed', passed: true, factualPassed: true, guardrailPassed: true, formatPassed: true,
        checkedAt: new Date().toISOString(), modelUsed: 'claude-opus-5-5',
        checkedTextHash: computePostTextFingerprint(verified), issues: [],
      } }
    }
    // No filler fallback: an unsupported claim is dropped or the angle moves to proof the sources support.
    revise = [
      check.compliance.passed ? '' : check.compliance.reason + ' Remove the disputed claim entirely. Use a known location or fact only if it fits, or demonstrate one specific use that the sources support. If the angle cannot work without it, switch to another pillar or proof from the citations.',
      check.craft.passed ? '' : 'Creative director: ' + check.craft.note,
      'Do not carry over the earlier angle if creativeDirection requests a new one.',
    ].filter(Boolean).join(' ')
  }
  if (question) return { ...post, productionStatus: 'ready' as const, chatMonth: {
    ...post.chatMonth!, held: { question, discoveredAt: new Date().toISOString() },
  } }
  throw new Error('The post failed its Brand Kit checks: ' + lastCheck + '.')
}

export async function checkMonthCaption(post: CalendarPost, caption: string, kit: ChatBrandKit, claude: KitClaude): Promise<CalendarPost> {
  const edited = { ...post, outerCaption: caption }
  const checked = grade.parse(kitJson(await claude(
    'Check this exact owner-edited caption and the existing visual copy against the Brand Kit. Check the names, prices, evidence for all claims, voice and permissions. Do not rewrite it. Respect creativeDirection and reject details it excludes. Flag any price, claim, face or new product. Fail when a claim cannot be supported.',
    JSON.stringify({ caption, headline: post.innerCopyHeadline, body: post.innerCopySubcopy, slides: post.carouselSlides, platform: post.platform, creativeDirection: post.chatMonth?.creativeDirection }),
    kitForAgent(kit), 700, zodOutputFormat(grade),
  )))
  if (!checked.passed || checked.missingQuestion) throw new Error(checked.missingQuestion || checked.reason || 'I couldn’t verify the edited caption.')
  return { ...edited, verificationReport: {
    status: 'passed', passed: true, factualPassed: true, guardrailPassed: true, formatPassed: true,
    checkedAt: new Date().toISOString(), modelUsed: 'claude-opus-5-5', checkedTextHash: computePostTextFingerprint(edited), issues: [],
  }, chatMonth: { ...post.chatMonth!, reviewFlags: [...new Set([...post.chatMonth!.reviewFlags.filter(flag => flag === 'face'), ...checked.flags])],
    confirmedFlags: post.chatMonth?.confirmedFlags?.filter(flag => flag === 'face'),
  } }
}
