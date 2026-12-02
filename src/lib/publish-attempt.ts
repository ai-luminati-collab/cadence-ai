/**
 * One publish attempt, start to finish (pure logic, every side effect injected).
 *
 * Guarantees:
 * - At most one request. Never retried automatically.
 * - Nothing is sent unless the post is verified, not already live or possibly live, and the
 *   attempt itself is saved first.
 * - The text sent is read from the post at the moment of sending, never passed in.
 * - Anything uncertain after sending ends as 'unknown', never as 'failed'.
 */

import {
  canStartPublish,
  displayPlatformName,
  getEffectivePublishEntry,
  mergeCalendarPublishResult,
  normalizePublishPlatformKey,
  parsePublishResult,
  restorePublishEntry,
  unknownConfirmationMessage,
  type CalendarPublishEntry,
} from './publish-contract'
import { getPublishText, type PublishTextPost } from './post-copy'
import { getVerificationStatus, type VerifiablePostLike } from './verification-status'

export interface PublishablePost extends PublishTextPost, VerifiablePostLike {
  publishStatus?: 'draft' | 'published' | 'tracking'
  publishedAt?: string
  publishedUrl?: string
  publishResults?: Record<string, CalendarPublishEntry>
}

export type PublishPostPatch = Pick<
  PublishablePost,
  'publishStatus' | 'publishedAt' | 'publishedUrl' | 'publishResults'
>

export type PublishTone = 'published' | 'warn' | 'failed'

export interface PublishAttemptDeps {
  platform: string
  readPost: () => PublishablePost | undefined
  updatePost: (patch: PublishPostPatch) => void
  /** Save to the cloud. May fail or time out; `isAttemptSaved` decides whether it worked. */
  save: () => Promise<unknown>
  isAttemptSaved: (startedAt: string) => boolean
  /** Must reject on timeout or a dropped connection. */
  send: (text: string) => Promise<{ status: number; ok: boolean; body: string }>
  onPublished: () => void
  notify: (tone: PublishTone, message: string) => void
  now?: () => Date
}

export type PublishAttemptOutcome =
  | 'not_verified'
  | 'already_live'
  | 'not_saved'
  | 'changed'
  | 'rejected'
  | 'published'
  | 'not_connected'
  | 'needs_media'
  | 'failed'
  | 'unknown'
  | 'processing'
  | 'queued'

export async function runPublishAttempt(deps: PublishAttemptDeps): Promise<PublishAttemptOutcome> {
  const { platform, readPost, updatePost, notify } = deps
  const timestamp = () => (deps.now ? deps.now() : new Date()).toISOString()
  const label = displayPlatformName(platform)

  const postAtStart = readPost()
  if (!postAtStart || getVerificationStatus(postAtStart) !== 'passed') {
    notify('warn', 'Run verification check and confirm it passes before publishing.')
    return 'not_verified'
  }
  // The button can be out of date, so the saved state decides
  if (!canStartPublish(getEffectivePublishEntry(postAtStart, platform))) {
    notify('warn', `This post is already published, or may be, on ${label}. Nothing was sent.`)
    return 'already_live'
  }

  const previousEntry = postAtStart.publishResults?.[normalizePublishPlatformKey(platform)] || null
  const startedAt = timestamp()
  const restore = () => {
    const latest = readPost()
    if (latest) updatePost(restorePublishEntry(latest, platform, previousEntry))
  }
  const record = (entry: CalendarPublishEntry) => {
    const latest = readPost()
    if (latest) updatePost(mergeCalendarPublishResult(latest, platform, entry))
  }

  // 1. Save the attempt BEFORE anything is sent
  record({ status: 'publishing', at: startedAt })
  await deps.save()
  if (!deps.isAttemptSaved(startedAt)) {
    restore()
    notify(
      'failed',
      'Could not save before publishing. Nothing was sent. If BLANC is still working on something, try again when it finishes.'
    )
    return 'not_saved'
  }

  // 2. Saving can bring in newer data, so decide again from the live post
  const livePost = readPost()
  const liveEntry = livePost ? getEffectivePublishEntry(livePost, platform) : null
  if (!livePost || liveEntry?.status !== 'publishing' || liveEntry.at !== startedAt) {
    notify('warn', `This post was updated elsewhere. Check ${label} before publishing. Nothing was sent.`)
    return 'changed'
  }
  const text = getPublishText(livePost, platform)
  if (getVerificationStatus(livePost) !== 'passed' || !text) {
    restore()
    notify('warn', 'This post changed while it was being saved. Run the check again. Nothing was sent.')
    return 'changed'
  }

  // 3. Exactly one request
  let response: { status: number; ok: boolean; body: string }
  try {
    response = await deps.send(text)
  } catch {
    record({ status: 'unknown', at: timestamp() })
    notify('warn', unknownConfirmationMessage(platform))
    await deps.save()
    return 'unknown'
  }

  let json: unknown = null
  try {
    json = response.body ? JSON.parse(response.body) : null
  } catch {
    json = null
  }

  // Signed out, not allowed or bad input: refused before any platform was contacted
  if (response.status === 401 || response.status === 403 || response.status === 400 ||
      response.status === 409 && typeof (json as { error?: unknown } | null)?.error === 'string') {
    restore()
    const serverError = (json as { error?: unknown } | null)?.error
    notify(
      'failed',
      response.status === 401
        ? 'Your session expired. Sign in again to publish.'
        : typeof serverError === 'string'
          ? serverError
          : 'Missing platform or post copy.'
    )
    await deps.save()
    return 'rejected'
  }

  const result = parsePublishResult(json, response.ok, platform)
  if (result.status === 'published') {
    record({ status: 'published', at: timestamp(), externalId: result.externalId, url: result.url })
    deps.onPublished()
  } else if (result.status === 'not_connected' || result.status === 'needs_media' || result.status === 'queued') {
    restore()
  } else {
    record({ status: result.status === 'processing' ? 'unknown' : result.status, at: timestamp() })
  }
  // Tell the founder right away. Saving can wait behind other work.
  notify(
    result.status === 'published' ? 'published' : result.status === 'failed' ? 'failed' : 'warn',
    result.message
  )
  await deps.save()
  return result.status
}
