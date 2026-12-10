/**
 * Post copy helpers (pure TypeScript, zero '@/' runtime imports).
 *
 * `getPublishText` is the ONLY place that decides which text goes live, so the text a
 * founder sees, the text the checker audits and the text sent to a platform are the same.
 */

import { normalizePublishPlatformKey } from './publish-contract'
import { stripLongDashes } from './text-hygiene'
import { markVerificationStale, type VerificationReportLike } from './verification-status'

const ANGLE_LINE = /^\s*(?:angle|approach|strategy|hook\s*angle|note|rationale|direction|option\s*\d+|version\s*\d+)\s*[:\-\u2013\u2014]\s*.*$/i
const INLINE_ANGLE_LEAD = /^\s*(?:angle|approach|strategy|hook\s*angle|note|rationale|direction|option\s*\d+|version\s*\d+)\s*[:\-\u2013\u2014]\s*[^.\n]{1,48}\s*(?:[\u2014\u2013|]| - |: )\s*/i
const ANGLE_PREFIX = /^\s*(?:angle|approach|strategy|hook\s*angle|note|option\s*\d+|version\s*\d+)\s*[:\-\u2013\u2014]\s*/i

/** Strip leaked internal "Angle: ..." / strategist notes from a caption option. */
export function cleanCaptionOption(raw: string): string {
  const normalized = (raw || '').replace(/\r\n/g, '\n').trim()
  if (!normalized) return ''
  const withoutInlineLead = normalized.includes('\n')
    ? normalized
    : normalized.replace(INLINE_ANGLE_LEAD, '')
  const cleaned = stripLongDashes(withoutInlineLead).trim()
  if (!cleaned) return ''
  const lines = cleaned.split('\n')
  while (lines.length > 0 && ANGLE_LINE.test(lines[0])) {
    lines.shift()
  }
  const joined = lines.join('\n').trim()
  if (!joined || ANGLE_PREFIX.test(joined)) return ''
  return joined
}

export interface PublishTextPost {
  platform?: string
  outerCaption?: string
  platformCaptions?: Record<string, string>
}

/** Visible caption for one platform tab: that tab's own caption, otherwise the shared one. */
export function getVisibleCaption(post: PublishTextPost | null | undefined, platform?: string): string {
  if (!post) return ''
  const captions = post.platformCaptions || {}
  const tab = platform || post.platform || ''
  if (Object.prototype.hasOwnProperty.call(captions, tab)) {
    return captions[tab] || post.outerCaption || ''
  }
  const key = normalizePublishPlatformKey(tab)
  const alias = Object.keys(captions).find((k) => normalizePublishPlatformKey(k) === key)
  return (alias && captions[alias]) || post.outerCaption || ''
}

/** Exact text sent to a platform. */
export function getPublishText(post: PublishTextPost | null | undefined, platform?: string): string {
  return getVisibleCaption(post, platform).trim()
}

/** One publishable caption from the separate fields a copywriter returns, without repeating any of them. */
export function composeCaption(parts: { hook?: string; caption?: string; hashtags?: string }): string {
  const hook = (parts.hook || '').trim()
  const caption = (parts.caption || '').trim()
  const captionLower = caption.toLowerCase()
  const captionTags = new Set((captionLower.match(/#[\p{L}\p{N}_]+/gu) || []))
  const missingTags = ((parts.hashtags || '').match(/#[\p{L}\p{N}_]+/gu) || []).filter(
    (t) => !captionTags.has(t.toLowerCase())
  )
  return [hook && !captionLower.startsWith(hook.toLowerCase()) ? hook : '', caption, missingTags.join(' ')]
    .filter(Boolean)
    .join('\n\n')
}

interface EditableCopyPost extends PublishTextPost {
  carouselSlides?: Array<{ slideNum?: number; headline?: string; body?: string }>
  verificationReport?: VerificationReportLike | null
}

export interface PostCopyPatch<S> {
  outerCaption?: string
  platformCaptions?: Record<string, string>
  innerCopyHeadline?: string
  carouselSlides?: S
  qcPassed: boolean
  verificationReport: VerificationReportLike
}

/**
 * Patch that writes new copy into a calendar post and forces a fresh check.
 * The headline is text on the image. Slide 1 of a carousel mirrors it, as in Stage 2.
 */
export function buildPostCopyPatch<P extends EditableCopyPost>(
  post: P,
  next: { caption?: string; headline?: string }
): PostCopyPatch<P['carouselSlides']> {
  const patch: PostCopyPatch<P['carouselSlides']> = {
    qcPassed: false,
    verificationReport: markVerificationStale(post.verificationReport),
  }
  if (next.caption !== undefined) {
    patch.outerCaption = next.caption
    const captions = { ...(post.platformCaptions || {}) }
    if (post.platform) captions[post.platform] = next.caption
    patch.platformCaptions = captions
  }
  if (next.headline !== undefined) {
    patch.innerCopyHeadline = next.headline
    if (post.carouselSlides?.length) {
      patch.carouselSlides = post.carouselSlides.map((s, i) =>
        i === 0 ? { ...s, headline: next.headline } : s
      ) as P['carouselSlides']
    }
  }
  return patch
}

/**
 * Older Workbench drafts were saved only on the task. Copy them onto posts that have no caption
 * at all, so nothing disappears now that the calendar post is the single source.
 * Existing captions are never touched. Returns null when there is nothing to do.
 */
export function backfillCaptionsFromTasks<
  P extends EditableCopyPost & { id: string },
  T extends { payload?: Record<string, unknown>; linkedPostId?: string | null },
>(calendar: P[], tasks: T[]): P[] | null {
  let changed = false
  const next = calendar.map((post) => {
    // '' means the founder cleared it on purpose, so only posts that never had a caption qualify
    if (post.outerCaption !== undefined || post.platformCaptions !== undefined) return post
    const task = tasks.find((t) => (t.payload?.postId || t.linkedPostId) === post.id)
    const text = (v: unknown) => (typeof v === 'string' ? v : '')
    if (!task || !text(task.payload?.caption).trim()) return post
    changed = true
    return {
      ...post,
      ...buildPostCopyPatch(post, {
        caption: composeCaption({
          hook: text(task.payload?.hook),
          caption: text(task.payload?.caption),
          hashtags: text(task.payload?.hashtags),
        }),
      }),
    } as P
  })
  return changed ? next : null
}
