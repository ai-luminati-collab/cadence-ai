/**
 * Verification Status & Fingerprint Helper (Pure TypeScript, zero '@/' runtime imports).
 *
 * Single source of truth used by Stage 2 Modal, Studio Post Workbench,
 * Today & Approvals, Calendar Squares, MCP `approve_post`, and `node --test`.
 */

import { isChannel } from './channels/catalog'
import { normalizePublishPlatformKey } from './publish-contract'
import { extractArtboardText } from './image-text'
import { hasOpenPostQuestions, isLegacyOfferCardIssue } from './post-questions'

export type VerificationStatus = 'passed' | 'blocked' | 'unavailable' | 'stale'

export interface VerificationIssueLike {
  severity: 'blocker' | 'warning'
  category:
    | 'unsupported_claim'
    | 'guardrail_violation'
    | 'invented_testimonial'
    | 'regulated_risk'
    | 'placeholder'
    | 'format'
  phrase: string
  reason: string
  suggestedFix: string
}

export interface VerificationReportLike {
  status?: VerificationStatus
  passed: boolean
  factualPassed: boolean
  guardrailPassed: boolean
  formatPassed: boolean
  checkedAt: string
  modelUsed?: string
  checkedTextHash?: string
  issues: VerificationIssueLike[]
}

export interface VerifiablePostLike {
  platform?: string
  platforms?: string[]
  stage2Ready?: boolean
  automaticMissingFacts?: string[]
  innerCopyHeadline?: string
  innerCopySubcopy?: string
  carouselSlides?: Array<{ slideNum?: number; headline?: string; body?: string }>
  reelShootSheet?: {
    hookLine?: string
    ctaLine?: string
    shots?: Array<{ onScreenText?: string; spokenLine?: string }>
  }
  outerCaption?: string
  platformCaptions?: Record<string, string>
  hashtags?: string
  codeArtboardHtml?: string
  generatedImageUrl?: string
  uploadedPhotoUrl?: string
  reel?: { id: string; url: string; coverUrl: string; onScreenText: string[] }
  offerSelection?: { offerId: string; variantId?: string; photoId?: string }
  verificationReport?: VerificationReportLike | null
}

function normText(v?: string | null): string {
  return typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim() : ''
}

/**
 * Deterministic 64-bit hex fingerprint (FNV-1a pair) over EVERY editable text field
 * of a post so any change (caption, platform captions, slides, inner copy, reel sheet,
 * hashtags) immediately invalidates a previously verified report.
 */
export function computePostTextFingerprint(post: VerifiablePostLike): string {
  const slidesPart = (post.carouselSlides || [])
    .map((s, idx) => `${idx}:${normText(s.headline)}|${normText(s.body)}`)
    .join('\u001e')

  const reelPart = post.reelShootSheet
    ? [
        normText(post.reelShootSheet.hookLine),
        normText(post.reelShootSheet.ctaLine),
        ...(post.reelShootSheet.shots || []).map(
          (sh, idx) => `${idx}:${normText(sh.onScreenText)}|${normText(sh.spokenLine)}`
        ),
      ].join('\u001e')
    : ''

  const platformCapsPart = post.platformCaptions
    ? Object.keys(post.platformCaptions)
        .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
        .map((k) => `${k.toLowerCase()}=${normText(post.platformCaptions?.[k])}`)
        .join('\u001e')
    : ''

  const canonical = [
    `h:${normText(post.innerCopyHeadline)}`,
    `s:${normText(post.innerCopySubcopy)}`,
    `sl:${slidesPart}`,
    `r:${reelPart}`,
    `c:${normText(post.outerCaption)}`,
    `pc:${platformCapsPart}`,
    `ht:${normText(post.hashtags)}`,
    // Words inside graphics. Added only when present so earlier fingerprints stay valid.
    ...(post.codeArtboardHtml ? [`art:${extractArtboardText(post.codeArtboardHtml)}`] : []),
    ...(post.offerSelection ? [`offer:${post.offerSelection.offerId}:${post.offerSelection.variantId || ''}:${post.offerSelection.photoId || ''}:${post.uploadedPhotoUrl || ''}`] : []),
    ...(!post.offerSelection && post.uploadedPhotoUrl && [post.platform, ...(post.platforms || [])].some(platform =>
      isChannel(normalizePublishPlatformKey(platform))) ? [`photo:${post.uploadedPhotoUrl}`] : []),
    ...(post.reel ? [`video:${JSON.stringify([post.reel.id, post.reel.url, post.reel.coverUrl, post.reel.onScreenText])}`] : []),
    ...(post.generatedImageUrl ? [`img:${post.generatedImageUrl}`] : []),
  ].join('\u001f')

  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i)
    h1 ^= ch
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= ch + (i & 0xff)
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

/**
 * Resolve the honest verification status of any post (including legacy saved posts).
 *
 * Rules:
 * - No report at all -> 'unavailable'
 * - Explicit 'stale' OR text fingerprint mismatch -> 'stale'
 * - Legacy or explicit passed=true with NO modelUsed -> 'unavailable' (checker never ran)
 * - Explicit 'blocked' or legacy report with issues -> 'blocked'
 * - Only returns 'passed' when status is verified, passed === true, modelUsed exists,
 *   and checkedTextHash matches the exact current text. No hash means 'stale'.
 */
export function getVerificationStatus(post?: VerifiablePostLike | null): VerificationStatus {
  if (!post) return 'unavailable'
  if (post.automaticMissingFacts?.length) return 'blocked'
  const report = post.verificationReport
  if (!report) return 'unavailable'

  if (report.status === 'stale') return 'stale'

  if (report.checkedTextHash) {
    const currentHash = computePostTextFingerprint(post)
    if (currentHash !== report.checkedTextHash) {
      return 'stale'
    }
  }

  const realIssues = Array.isArray(report.issues)
    ? report.issues.filter(issue => !isLegacyOfferCardIssue(issue))
    : []

  if (report.status === 'unavailable') return 'unavailable'
  if (report.status === 'blocked') {
    // Legacy saved posts that were ONLY blocked on a retired Offer card are no longer blocked.
    if (Array.isArray(report.issues) && report.issues.length > 0 && realIssues.length === 0) {
      return report.modelUsed && report.checkedTextHash ? 'passed' : 'stale'
    }
    return 'blocked'
  }
  if (realIssues.some(issue => issue.severity === 'blocker')) return 'blocked'
  if (report.status === 'passed') {
    if (report.passed !== true || !report.modelUsed || !report.modelUsed.trim()) {
      return 'unavailable'
    }
    // Without a fingerprint we cannot prove the checked text is the current text
    return report.checkedTextHash ? 'passed' : 'stale'
  }

  // Legacy saved report without explicit `status`: the checker may have run, but these reports
  // carry no fingerprint, so the post needs a fresh check before it can be approved or published
  if (report.passed === true) {
    if (!report.modelUsed || !report.modelUsed.trim()) {
      return 'unavailable'
    }
    return report.checkedTextHash ? 'passed' : 'stale'
  }

  if (Array.isArray(report.issues) && report.issues.length > 0) {
    return 'blocked'
  }

  return 'unavailable'
}

export function markVerificationStale<T extends VerificationReportLike>(
  existing?: T | null
): VerificationReportLike {
  return {
    status: 'stale',
    passed: false,
    factualPassed: false,
    guardrailPassed: false,
    formatPassed: false,
    checkedAt: existing?.checkedAt || new Date().toISOString(),
    modelUsed: existing?.modelUsed,
    checkedTextHash: undefined,
    issues: Array.isArray(existing?.issues) ? existing!.issues : [],
  }
}

export function hasActionableVerificationIssues(report?: VerificationReportLike | null): boolean {
  if (!report || !Array.isArray(report.issues) || report.issues.length === 0) return false
  return report.issues.some((i) => typeof i.phrase === 'string' && i.phrase.trim().length > 0)
}

export function getVerificationLabel(status: VerificationStatus, _issueCount = 0): string {
  void _issueCount
  return status === 'passed' ? 'Ready to approve' : status === 'blocked' ? 'Needs review' : 'Writing'
}

export function calendarPostState(post: import('@/stores/brand').CalendarPost) {
  if (hasOpenPostQuestions(post)) return 'Needs your answer'
  if (post.productionStatus === 'failed') return 'Could not finish. Try again'
  if (post.productionStatus === 'queued') return 'Waiting to start'
  if (post.productionStatus === 'producing' || !post.stage2Ready && !post.outerCaption) return 'Writing'
  if (post.pictureError) return 'Could not finish. Try again'
  if (post.pictureStatus === 'making') return 'Making the picture'
  return getVerificationLabel(getVerificationStatus(post))
}

/**
 * Race guard for async verification checks:
 * If the post's live text changed while `verifyPostAction` was in flight,
 * discard the incoming report and keep the post `'stale'`.
 */
export function reconcileVerificationResult<T extends VerificationReportLike>(
  livePost: VerifiablePostLike,
  preCheckHash: string,
  incomingReport: T
): { accepted: boolean; report: VerificationReportLike } {
  const liveHash = computePostTextFingerprint(livePost)
  if (liveHash !== preCheckHash) {
    return {
      accepted: false,
      report: markVerificationStale(livePost.verificationReport),
    }
  }
  return {
    accepted: true,
    report: incomingReport,
  }
}
