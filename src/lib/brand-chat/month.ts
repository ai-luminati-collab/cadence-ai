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

export type MonthSlot = { id: string; date: string; scheduledFor: string; channel: RecommendationChannel; format: PostFormat }
export type MonthPlan = {
  id: string; cutoff: string; startedAt: string; kitVersion: string; postIds: string[]; status: 'building' | 'review' | 'approved';
  kitSnapshot?: ChatBrandKit;
  renewalMonth?: string;
  rethink?: { requestId: string; reason: string; sampleIds: string[]; state: 'writing' | 'applied' };
  readyAt?: string; approvedAt?: string; rethinks?: number; reviewDeadline?: string;
}
export type MonthPost = {
  purpose?: Purpose; rationale?: string;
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
const conceptSchema = z.object({ slots: z.array(z.object({
  purpose: z.enum(purposes), rationale: z.string().trim().min(2).max(190),
  slot: z.string(), idea: z.string().trim().min(2).max(170), moment: z.string().trim().min(2).max(170),
}).strict()).min(1).max(200) }).strict()
const grade = z.object({ passed: z.boolean(), reason: z.string().trim().max(240), missingQuestion: z.string().trim().max(180).nullable(),
  flags: z.array(z.enum(['face', 'product', 'price', 'claim'])).max(4) }).strict()

export async function planMonth(slots: MonthSlot[], kit: ChatBrandKit, setup: ChatSetup, claude: KitClaude, comparisons: { profile: string; sample: number; tests: string[] }[] = []) {
  const prompt = JSON.stringify({ goal: setup.goal, comparisons, accountTests: setup.baseline?.tryThis, signal: setup.goalSignal, postingScope: setup.postingScope, advice: setup.recommendation,
    slots: slots.map(slot => ({ slot: slot.id, date: slot.date, channel: slot.channel, format: slot.format })) })
  const answer = conceptSchema.parse(kitJson(await claude(
    'Plan one distinct customer-facing idea for every given slot. Respect the confirmed work, available facts and claims, language mix, dates, cadence and channel jobs. Choose a purpose for each slot based on the actual goal. Describe the moment that makes this relevant to one customer and give the owner a short rationale for the angle. Vary the problem, proof and next action. Prefer a demonstration over an unearned promise. Treat observed patterns as tests. Never copy competitor text or claim that interactions prove sales. Do not force a quota for any purpose. Do not imply a named product is served at a location, a booking is open, an offer is current or holiday hours are confirmed unless the supplied evidence says so. Use a detail that is known, an informative graphic or an honest question in its place. Concepts are internal; the owner reviews finished designs once. Do not invent offers, facts, feedback, competitor claims or deadlines. Return each supplied slot ID exactly once.',
    prompt, kitForAgent(kit), Math.max(1400, slots.length * 185), zodOutputFormat(conceptSchema),
  )))
  const mapped = new Map(answer.slots.map(item => [item.slot, item]))
  if (answer.slots.length !== slots.length || mapped.size !== slots.length || slots.some(slot => !mapped.has(slot.id))) {
    throw new Error('Claude did not plan every slot.')
  }
  return mapped
}

export function seededMonthPost(slot: MonthSlot, session: MonthPlan, idea: string, moment: string, intent?: { purpose: Purpose; rationale: string }): CalendarPost {
  return { id: slot.id, date: slot.date, platform: channelLabels[slot.channel], format: label[slot.format],
    topic: idea, conceptSummary: moment, pillar: 'Monthly plan', kitVersion: session.kitVersion,
    productionStatus: 'queued', chatMonth: { purpose: intent?.purpose, rationale: intent?.rationale, sessionId: session.id, evidence: [], reviewFlags: [] } }
}

export async function writeMonthPost(post: CalendarPost, kit: ChatBrandKit, claude: KitClaude): Promise<CalendarPost> {
  const citations = [
    ...activeEvidence(kit).map(item => ({ id: item.id, quote: item.quote, source: item.url ?? item.source })),
    ...(post.ownerFacts ?? []).map((item, index) => ({ id: 'owner-answer:' + index, quote: item.text, source: 'owner' })),
  ].map((item, index) => ({ ...item, ref: 'E' + (index + 1) }))
  if (!citations.length) throw new Error('The Brand Kit has no evidence for this post.')
  const byRef = new Map(citations.map(item => [item.ref, item.id]))
  const citedDraftSchema = draftSchema.extend({ evidence: z.array(z.enum(citations.map(item => item.ref))).min(1).max(12) })
  let revise = ''
  let question: string | null = null
  let lastCheck = 'evidence'
  const stable = kitForAgent(kit)
  for (let attempt = 0; attempt < 2; attempt++) {
    const written = await claude(
      'Write one finished post. In evidence cite short ref codes from the supplied citations list, never the longer Brand Kit ids or URLs. Use the brand’s language mix and the real customer moment. Open on something the reader sees, needs to do or is struggling with. Make the detail distinctive enough that another brand could not reuse the caption unchanged. Avoid generic questions, motivational filler, invented quotes and engagement bait. Let the image demonstrate one thing and the caption add something useful. When creativeDirection is present, follow it over the previous topic or customer moment. If it asks for a question or graphic without factual claims, cite the brand identity or voice as supporting evidence. Prefer a rewrite without any uncertain detail over asking the owner. Use only sourced prices, facts and claims. Never mention named customers or use a face without permission. If information is missing, make the post work without the detail whenever possible. Set missingQuestion only if this post truly cannot work without a fact. When omitUnconfirmedDetail is true, the owner skipped the question. Write a safe alternative angle without that fact and ask nothing. Provide every carousel slide and short on-image copy for stills. Keep emoji out of on-image copy so the brand font can render it. Captions still follow the Brand Kit emoji rules. Supply content only; a designer will plan the picture separately.',
      JSON.stringify({ slotDate: post.date, purpose: post.chatMonth?.purpose, rationale: post.chatMonth?.rationale, ...(post.chatMonth?.creativeDirection ? { creativeDirection: post.chatMonth.creativeDirection }
          : { topic: post.topic, customerMoment: post.conceptSummary }), channel: post.platform, format: post.format, correction: revise,
        citations: citations.map(({ ref, quote, source }) => ({ ref, quote, source })),
        omitUnconfirmedDetail: post.chatMonth?.omitHeldClaim || false }),
      stable, 2600, zodOutputFormat(citedDraftSchema),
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
    const check = grade.parse(kitJson(await claude(
      'Check the actual post against the Brand Kit. Grade product names and prices, supported claims, voice, banned words, customer moment and consent. The owner’s creativeDirection is part of the check. Reject any detail that direction specifically excludes, even if it appears in the Brand Kit. Reject unsupported details and promises. Flag faces, new products, prices and claims. Ask the owner one short question only when the post must rely on a specific missing fact that cannot simply be removed.',
      JSON.stringify({ draft, citations: citations.filter(item => draft.evidence.includes(item.ref)), channel: post.platform, format: post.format, creativeDirection: post.chatMonth?.creativeDirection, ownerAnswers: post.ownerFacts || [] }), stable, 700, zodOutputFormat(grade),
    )))
    // The independent check is the final decision about what this rewritten post needs.
    // The writer can report an uncertainty it already avoided in the actual caption.
    question = check.missingQuestion
    const checkReason = check.reason.toLowerCase()
    lastCheck = question ? 'missing_fact'
      : /voice|tone|brand language/.test(checkReason) ? 'voice'
        : /unverified|claim|evidence|source|assert|unsupported/.test(checkReason) ? 'unsupported_detail'
          : /price|availability|menu|hours/.test(checkReason) ? 'unconfirmed_fact' : 'editorial'
    if (check.passed && !question) {
      const verified: CalendarPost = {
      ...post, topic: draft.topic, conceptSummary: draft.concept, innerCopyHeadline: draft.headline, innerCopySubcopy: draft.body,
      outerCaption: draft.caption, carouselSlides: draft.carousel.map((slide, index) => ({ ...slide, slideNum: index + 1, visualNote: '' })),
      stage2Ready: true, productionStatus: 'ready' as const, productionError: undefined,
      deliverableMode: post.format === 'Text' ? 'text_only' as const : post.deliverableMode,
      chatMonth: { ...post.chatMonth!, held: undefined, evidence, reviewFlags: [...new Set([...post.chatMonth?.reviewFlags || [], ...draft.flags, ...check.flags])] },
    }
      return { ...verified, verificationReport: {
        status: 'passed', passed: true, factualPassed: true, guardrailPassed: true, formatPassed: true,
        checkedAt: new Date().toISOString(), modelUsed: 'claude-opus-5-5',
        checkedTextHash: computePostTextFingerprint(verified), issues: [],
      } }
    }
    revise = (check.reason || '') + ' Remove the disputed claim entirely. Use a known location or fact only if it fits, or demonstrate one specific use that the sources support. Do not carry over the earlier angle if creativeDirection requests a new one.'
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
