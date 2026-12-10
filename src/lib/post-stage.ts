import type { CalendarPost } from '@/stores/brand'
import { hasOpenPostQuestions } from '@/lib/post-questions'
import { usesPostPicture } from '@/lib/post-design'
import { planNeedsPhoto } from '@/lib/post-layouts'
import { calendarPostState, getVerificationStatus } from '@/lib/verification-status'

/**
 * Where a calendar post is, in the owner's words. Two light gates only:
 *   idea → (Keep) → making → ready → (Approve) → approved → posted.
 * "attention" is a made post that needs the owner: a question, a missing/failed picture, or a check that did not pass.
 */
export type PostStage = 'idea' | 'making' | 'attention' | 'ready' | 'approved' | 'posted'

export function isPosted(post: CalendarPost): boolean {
  return post.publishStatus === 'published' || Object.values(post.publishResults || {}).some(r => r.status === 'published')
}

/** True when a visual post's plan expects a photo that has not been made or uploaded yet. */
export function needsMissingPicture(post: CalendarPost, industry?: string): boolean {
  if (!usesPostPicture(post, industry)) return false
  if (!planNeedsPhoto(post.designPlan)) return false
  return !post.generatedImageUrl && !post.uploadedPhotoUrl && !post.codeArtboardHtml
}

export function postStage(post: CalendarPost, approvedIds: Set<string>, industry?: string): PostStage {
  if (isPosted(post)) return 'posted'
  if (!post.stage1Approved) return 'idea'
  if (hasOpenPostQuestions(post) || post.productionStatus === 'failed' || post.pictureError) return 'attention'
  const made = Boolean(post.stage2Ready || post.outerCaption)
  if (!made || post.productionStatus === 'queued' || post.productionStatus === 'producing' || post.pictureStatus === 'making') return 'making'
  if (needsMissingPicture(post, industry)) return 'attention'
  const checked = getVerificationStatus(post) === 'passed'
  if (approvedIds.has(post.id) && checked) return 'approved'
  return checked ? 'ready' : 'attention'
}

export function postStageLabel(post: CalendarPost, approvedIds: Set<string>, industry?: string): string {
  const stage = postStage(post, approvedIds, industry)
  if (stage === 'attention' && !hasOpenPostQuestions(post) && post.productionStatus !== 'failed' && !post.pictureError && needsMissingPicture(post, industry)) {
    return 'Needs a picture'
  }
  return stage === 'idea' ? 'Idea'
    : stage === 'making' ? 'Making'
    : stage === 'attention' ? calendarPostState(post)
    : stage === 'ready' ? 'Ready for you'
    : stage === 'approved' ? 'Approved'
    : 'Posted'
}
