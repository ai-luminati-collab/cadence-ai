import type { BrandData, CalendarPost } from '@/stores/brand'
import { isPromotion } from '@/lib/qc-gate'
import { getVerificationStatus, computePostTextFingerprint } from '@/lib/verification-status'
import { unresolvedOperationalAlerts } from '@/lib/owner-facts'

export const postTypes = ['education','behind the scenes','announcement','product','health','finance','claims','sales and offers'] as const
export type PostType = typeof postTypes[number]
export type AutonomyMode = 'suggest' | 'draft' | 'autopilot'
export type AutopilotType = 'education' | 'behind the scenes' | 'announcement'
export type OperationalIssue = 'shipping' | 'inventory' | 'refunds' | 'checkout' | 'inbox-complaints'

export interface OperationalAlert {
  id: string
  kind: OperationalIssue
  title: string
  observedAt: string
  recordedAt?: string
  source?: string
  clearedAt?: string
}

declare module '@/stores/brand' {
  interface BrandData {
    autonomy?: {
      modes: Partial<Record<PostType, AutonomyMode>>
      autopilotBy: Partial<Record<PostType, string>>
      experiment?: boolean
    }
    approvalEvidence?: Array<{ id: string; postType: PostType; fingerprint: string; approvedAt: string }>
    operationalSignals?: OperationalAlert[]
  }
  interface CalendarPost {
    agentDraft?: boolean
    experiment?: { week: string; variant: 'question first'; metric: 'likes'; median: number; sample: number }
  }
}

const health = /\b(?:health|wellness|medical|surgery|dental|clinic|diagnosis|supplement|pharmacy|cure|heals?|treats?|bimari|diabetes|eczema|acne|hair loss|weight loss)\b/i
const money = /\b(?:banking|investment|financial|insurance|financial advisor|loan|crypto|returns|profit|interest rate|betting|gambling|cash prize)\b/i
const claims = /\b(?:guarantee(?:d|s)?|certified|tested|approved by|cuts? costs?|clinically|proven|rated|best in|improves?|boosts?|reduces?|results in|faster|more effective|customer said)\b|\d+\s*%/i

export function publicCopy(post: CalendarPost) {
  return [
    post.outerCaption, post.innerCopyHeadline, post.innerCopySubcopy, post.storyCopy, post.assetBrief, post.codeArtboardHtml,
    ...Object.values(post.platformCaptions || {}), ...(post.carouselSlides || []).flatMap(slide => [slide.headline, slide.body]),
    ...(post.reel?.onScreenText ?? (post.reelShootSheet?.shots || []).flatMap(shot => [shot.spokenLine, shot.onScreenText])),
  ].filter(Boolean).join('\n')
}

export function postType(post: CalendarPost, brand?: Pick<BrandData, 'brandInfo'>): PostType {
  const text = [post.topic, post.conceptSummary, publicCopy(post)].filter(Boolean).join('\n')
  const industry = brand?.brandInfo?.industry || ''
  if (isPromotion(text) || /\b(?:discount|special offer|price drop)\b/i.test(text)) return 'sales and offers'
  if (health.test(industry + ' ' + text)) return 'health'
  if (money.test(industry + ' ' + text)) return 'finance'
  if (claims.test(text)) return 'claims'
  if (/\b(?:launch|new product|new collection|buy now|order now)\b/i.test(text)) return 'product'
  if (/\b(?:guide|how to|learn|explain|education|tutorial|tips?)\b/i.test(text)) return 'education'
  if (/\b(?:behind the scenes|workshop process|meet the team|how we make)\b/i.test(text)) return 'behind the scenes'
  return 'announcement'
}

export function canUseAutopilot(type: PostType): type is AutopilotType {
  return type === 'education' || type === 'behind the scenes' || type === 'announcement'
}

export function uninterruptedApprovals(doc: BrandData, type: PostType) {
  const edited = new Set((doc.editEvents || []).map(event => event.postId))
  return new Set((doc.approvalEvidence || []).filter(evidence => {
    const post = doc.calendar?.find(candidate => candidate.id === evidence.id)
    return post && !edited.has(post.id) && evidence.postType === type && evidence.fingerprint === computePostTextFingerprint(post)
  }).map(evidence => evidence.id)).size
}

export function captureUneditedApproval(doc: BrandData, postId: string): BrandData {
  const post = doc.calendar?.find(p => p.id === postId)
  if (!post || getVerificationStatus(post) !== 'passed' ||
    (doc.editEvents || []).some(event => event.postId === postId) ||
    (doc.agencyTasks || []).some(task => (task.linkedPostId === postId || task.payload?.postId === postId) &&
      (task.versions || []).some(version => version.authorRole === 'user'))) return doc
  const entry = { id: post.id, postType: postType(post, doc), fingerprint: computePostTextFingerprint(post), approvedAt: new Date().toISOString() }
  return { ...doc, approvalEvidence: [...(doc.approvalEvidence || []).filter(item => item.id !== post.id), entry] }
}

export function activeAlertTexts(doc: BrandData, post?: CalendarPost) {
  const cleared = new Set((doc.operationalSignals || []).filter(signal => signal.clearedAt).map(signal => signal.title))
  return [...new Set(unresolvedOperationalAlerts([
    ...(post?.operationalAlerts || []).filter(text => !cleared.has(text)),
    ...(doc.operationalSignals || []).filter(signal => !signal.clearedAt).map(signal => signal.title),
  ]))]
}

export function pausePromotion(doc: BrandData, post: CalendarPost) {
  return activeAlertTexts(doc, post).length > 0 && postType(post, doc) === 'sales and offers'
}


export function needsServiceRecheck(doc: BrandData, post: CalendarPost) {
  return (doc.operationalSignals || []).some(signal => !signal.clearedAt && signal.kind !== 'inbox-complaints' &&
    (!post.operationalAlerts?.includes(signal.title) || !post.verificationReport ||
      Date.parse(signal.recordedAt || signal.observedAt) > Date.parse(post.verificationReport.checkedAt)))
}
