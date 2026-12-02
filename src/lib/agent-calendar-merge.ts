/**
 * Merge a calendar returned by a slow AI call into the LIVE calendar (pure TypeScript).
 *
 * An AI call works on a snapshot that can be more than a minute old. Writing that snapshot
 * back whole erased posts published meanwhile (so they could be published twice) and any
 * edit the founder made. Rules:
 * - Only fields the AI changed compared with its own snapshot are applied.
 * - If the founder changed the same field meanwhile, the founder wins.
 * - Publish results, approvals and verification verdicts never come from the AI.
 * - A post that is, or may be, on a platform is never removed.
 */

import type { CalendarPost } from '@/stores/brand'
import { markVerificationStale } from './verification-status'

/** Planning fields the agent may change. Nothing else is accepted from a tool call. */
const AGENT_STRING_FIELDS = [
  'date',
  'platform',
  'format',
  'topic',
  'pillar',
  'bucketName',
  'conceptSummary',
  'cta',
  'psychTrigger',
  'usageStory',
  'outerCaption',
  'innerCopyHeadline',
  'innerCopySubcopy',
] as const

const MERGEABLE_FIELDS = [
  ...AGENT_STRING_FIELDS,
  // Supplied by the server from owner input, never by pickAgentPostUpdates.
  'offerSelection',
  'ownerFacts',
  'operationalAlerts',
  'pendingQuestions',
  'needsDetails',
  'automaticMissingFacts',
  'platforms',
  'platformCaptions',
  'carouselSlides',
  'reelShootSheet',
] as const satisfies ReadonlyArray<keyof CalendarPost>

/** Changing any of these means the previous check no longer covers the post. */
const CHECKED_FIELDS: ReadonlySet<string> = new Set([
  'offerSelection',
  'ownerFacts',
  'operationalAlerts',
  'platform',
  'format',
  'topic',
  'conceptSummary',
  'usageStory',
  'outerCaption',
  'platformCaptions',
  'innerCopyHeadline',
  'innerCopySubcopy',
  'carouselSlides',
  'reelShootSheet',
])

const VALID_FORMATS: ReadonlySet<string> = new Set(['Reel', 'Carousel', 'Static', 'Story', 'Text', 'Thread'])

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Keep only well-formed, allowlisted fields from an untrusted agent update. */
export function pickAgentPostUpdates(raw: unknown): Partial<CalendarPost> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const src = raw as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const field of AGENT_STRING_FIELDS) {
    const value = src[field]
    if (typeof value !== 'string' || !value.trim()) continue
    if (field === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) continue
    if (field === 'format' && !VALID_FORMATS.has(value.trim())) continue
    out[field] = field === 'date' || field === 'format' || field === 'platform' ? value.trim() : value
  }
  return out as Partial<CalendarPost>
}

/** True when the post is live, being published, or may be live on any platform. */
export function isPostLiveOrPossiblyLive(post: CalendarPost): boolean {
  if (post.publishStatus === 'published' || post.publishStatus === 'tracking') return true
  return Object.values(post.publishResults || {}).some((r) => r.status !== 'failed')
}

export function needsFreshCheck(post: CalendarPost): boolean {
  return Boolean(post.verificationReport || post.stage2Ready || post.outerCaption)
}

function staleFields(post: CalendarPost): Partial<CalendarPost> {
  return { qcPassed: false, verificationReport: markVerificationStale(post.verificationReport) }
}

/** A new post from the AI starts with no publish, approval or verification history. */
function asNewPost(post: CalendarPost): CalendarPost {
  const clean: CalendarPost = { ...post }
  delete clean.publishResults
  delete clean.publishStatus
  delete clean.publishedAt
  delete clean.publishedUrl
  delete clean.performanceMetrics
  delete clean.verificationReport
  delete clean.qcPassed
  delete clean.qcScore
  clean.stage1Approved = false
  clean.stage1Reviewed = false
  return clean
}

export interface CalendarMergeResult {
  calendar: CalendarPost[]
  /** Removed by the AI but kept because the post is or may be live. */
  keptLiveIds: string[]
  /** Removed by the AI but kept because the founder changed it meanwhile. */
  keptEditedIds: string[]
  removedIds: string[]
}

export function mergeAgentCalendar(params: {
  base: CalendarPost[]
  agent: CalendarPost[]
  live: CalendarPost[]
}): CalendarMergeResult {
  const baseById = new Map(params.base.map((p) => [p.id, p]))
  const agentById = new Map(params.agent.map((p) => [p.id, p]))
  const liveIds = new Set(params.live.map((p) => p.id))
  const keptLiveIds: string[] = []
  const keptEditedIds: string[] = []
  const removedIds: string[] = []
  const calendar: CalendarPost[] = []

  for (const live of params.live) {
    const base = baseById.get(live.id)
    const agent = agentById.get(live.id)

    if (!base) {
      calendar.push(live) // added by the founder while the AI was working
      continue
    }

    if (!agent) {
      if (isPostLiveOrPossiblyLive(live)) {
        keptLiveIds.push(live.id)
        calendar.push(live)
      } else if (MERGEABLE_FIELDS.some((f) => !same(live[f], base[f]))) {
        keptEditedIds.push(live.id)
        calendar.push(live)
      } else {
        removedIds.push(live.id)
      }
      continue
    }

    const patch: Record<string, unknown> = {}
    for (const field of MERGEABLE_FIELDS) {
      const agentChanged = !same(agent[field], base[field])
      const founderChanged = !same(live[field], base[field])
      if (agentChanged && !founderChanged) patch[field] = agent[field]
    }
    const agentMadeStale =
      agent.verificationReport?.status === 'stale' && base.verificationReport?.status !== 'stale'
    const checkedTextChanged = Object.keys(patch).some((f) => CHECKED_FIELDS.has(f))
    calendar.push({
      ...live,
      ...(patch as Partial<CalendarPost>),
      ...(needsFreshCheck(live) && (agentMadeStale || checkedTextChanged) ? staleFields(live) : {}),
    })
  }

  for (const agent of params.agent) {
    // In the snapshot but no longer live: the founder deleted it, so it stays deleted.
    if (liveIds.has(agent.id) || baseById.has(agent.id)) continue
    calendar.push(asNewPost(agent))
  }

  return { calendar, keptLiveIds, keptEditedIds, removedIds }
}

export function describeKeptPosts(result: Pick<CalendarMergeResult, 'keptLiveIds' | 'keptEditedIds'>): string {
  const notes: string[] = []
  const live = result.keptLiveIds.length
  const edited = result.keptEditedIds.length
  if (live) notes.push(`I kept ${live} ${live === 1 ? 'post that is' : 'posts that are'} already published or may be live.`)
  if (edited) notes.push(`I kept ${edited} ${edited === 1 ? 'post' : 'posts'} you edited while I was working.`)
  return notes.join(' ')
}
