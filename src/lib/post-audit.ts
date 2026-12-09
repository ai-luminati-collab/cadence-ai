/**
 * Shared Two-Layer Post Verification & QC Audit (`runPostVerificationAudit`)
 *
 * Single source of truth used by BOTH Stage 2 Content Production (`produceStage2PostSpecialist`)
 * and standalone Re-verify (`verifyPostAction`). Audits the EXACT current text (inner copy,
 * all carousel slides, reel shoot lines, every platform caption, and hashtags) without ever
 * rewriting a single byte of copy.
 */

import { learnedRuleIssues } from './learning/owner-edits'
import { readOffers, type OfferSelection } from './offers/catalog'
import { hasOfferClaims, offerCopyIssues, offerOnPost, offerWriterContext, unlinkedOfferHold } from './offers/checks'
import { savedFacts } from './required-facts'
import { isAllowlistOrCatalogRule, runDeterministicQC, type QCReport } from './qc-gate'
import { runAdversarialVerificationAgent, type RunVerificationJsonFn } from './verification-agent'
import { readImageText } from './image-reader'
import { extractArtboardText } from './image-text'
import { computePostTextFingerprint, type VerificationStatus } from './verification-status'
import { formatBrandKitForAgent } from './brand-kit'
import type { BrandInfo, BrandVisualKit, VerificationIssue, VerificationReport, VerifiedClaimItem } from '@/stores/brand'

export interface AuditablePostContent {
  topic?: string
  offerSelection?: OfferSelection
  uploadedPhotoUrl?: string
  assetBrief?: string
  platform: string
  platforms?: string[]
  format: string
  innerCopyHeadline?: string
  innerCopySubcopy?: string
  carouselSlides?: Array<{ slideNum: number; headline: string; body: string; visualNote?: string }>
  reel?: import('./reels/types').ReelAsset
  reelShootSheet?: {
    hookLine?: string
    ctaLine?: string
    shots?: Array<{ visualAction?: string; onScreenText?: string; spokenLine?: string }>
  }
  outerCaption: string
  platformCaptions?: Record<string, string>
  hashtags?: string
  codeArtboardHtml?: string
  generatedImageUrl?: string
}

export async function runPostVerificationAudit(params: {
  brandInfo: Pick<BrandInfo, 'name' | 'industry' | 'coreProducts' | 'website' | 'offers' | 'productImages' | 'learnedEditRules' | 'confirmedOwnerFacts'>
  visualKit?: BrandVisualKit | null
  activeRules?: Array<{ kind?: string; polarity?: string; statement: string }>
  claimBank?: VerifiedClaimItem[]
  inhibitedClaims?: string[]
  /** Known problems the owner told BLANC about (late orders, no stock). */
  operationalAlerts?: string[]
  /** The owner's own words for this post (brief, answers to questions). */
  ownerFacts?: string[]
  extraSavedFacts?: string[]
  content: AuditablePostContent
  retryCount?: number
  runJsonOverride?: RunVerificationJsonFn
  runStopOverride?: Parameters<typeof runAdversarialVerificationAgent>[0]['runStopOverride']
  readImageOverride?: typeof readImageText
}): Promise<{ qcReport: QCReport; verificationReport: VerificationReport; checkedTextHash: string }> {
  const { brandInfo, content } = params
  const offer = offerOnPost(readOffers(brandInfo), { ...content, topic: content.topic || '' })
  const activeRules = params.activeRules || []
  const claimBank = params.claimBank || []
  const inhibitedClaims = params.inhibitedClaims || []
  const retryCount = params.retryCount ?? 0

  const kitRules = (params.visualKit?.rules || []).map((r) => r.trim()).filter(Boolean)
  const kitNeverWords = (params.visualKit?.voice?.neverWords || []).map((w) => w.trim()).filter(Boolean)
  const kitAvoidRules = [
    ...kitRules.filter((r) => /\b(?:never|avoid|ban|forbid|don't|do not|no )\b/i.test(r)),
    ...kitNeverWords.map((w) => `Never use the word "${w}"`),
  ]
  const avoidRules = [
    ...activeRules
      .filter(
        (r) =>
          !isAllowlistOrCatalogRule(r.statement) &&
          (r.polarity === 'avoid' || /\b(?:never|avoid|ban|forbid|don't|no exclamation)\b/i.test(r.statement))
      )
      .map((r) => r.statement),
    ...kitAvoidRules,
  ]
  const brandKitText = formatBrandKitForAgent(params.visualKit, { scope: 'checker' })

  const slidesText = (content.carouselSlides || []).map((s) => `${s.headline} ${s.body}`).join(' ')
  const reelLines = content.reel?.onScreenText ?? (content.reelShootSheet
    ? [
        content.reelShootSheet.hookLine || '',
        content.reelShootSheet.ctaLine || '',
        ...(content.reelShootSheet.shots || []).map((s) => `${s.onScreenText || ''} ${s.spokenLine || ''}`.trim()),
      ].filter(Boolean)
    : [])

  // Words inside graphics are published too, so they are checked too
  const artboardText = content.reel ? '' : extractArtboardText(content.codeArtboardHtml)
  const image = !content.reel && (content.generatedImageUrl || (!content.offerSelection && content.uploadedPhotoUrl))
  const imageRead = image
    ? await (params.readImageOverride || readImageText)(image)
    : null
  const graphicText = [artboardText, imageRead?.ok ? imageRead.text : ''].filter(Boolean).join('\n')

  const allPlatformCaptions = content.platformCaptions || {}
  const extraPlatformText = Object.values(allPlatformCaptions)
    .filter((v) => typeof v === 'string' && v.trim() && v.trim() !== content.outerCaption.trim())
    .join('\n')

  const extractedHashtags = (
    `${content.outerCaption} ${extraPlatformText} ${content.hashtags || ''}`.match(/#[a-zA-Z0-9_]+/g) || []
  ).join(' ')
  const firstLine =
    content.outerCaption.split('\n').find((l) => l.trim().length > 0) || content.innerCopyHeadline || ''

  const detQc = runDeterministicQC({
    platform: content.platform,
    format: content.format,
    hook: firstLine,
    caption: content.outerCaption,
    bodyText: `${content.innerCopyHeadline || ''} ${content.innerCopySubcopy || ''} ${slidesText} ${reelLines.join(' ')} ${extraPlatformText} ${graphicText}`.trim(),
    hashtags: extractedHashtags,
    avoidRules,
    inhibitedClaims,
    coreProducts: brandInfo.coreProducts,
    brandName: brandInfo.name,
    canonicalWebsite: offer?.link || offer?.bookingLink ? undefined : brandInfo.website,
    autoRetryCount: retryCount,
    operationalAlerts: params.operationalAlerts,
  })

  // Also run platform-specific deterministic checks (e.g. X 280-char cap) on any distinct per-platform caption
  const extraPlatformDetIssues: QCReport['issues'] = []
  for (const [platKey, platCap] of Object.entries(allPlatformCaptions)) {
    if (!platCap || platCap.trim() === content.outerCaption.trim()) continue
    const platQc = runDeterministicQC({
      platform: platKey,
      format: content.format,
      hook: platCap.split('\n').find((l) => l.trim().length > 0) || '',
      caption: platCap,
      hashtags: (platCap.match(/#[a-zA-Z0-9_]+/g) || []).join(' '),
      avoidRules,
      inhibitedClaims,
      coreProducts: brandInfo.coreProducts,
      brandName: brandInfo.name,
      canonicalWebsite: offer?.link || offer?.bookingLink ? undefined : brandInfo.website,
      autoRetryCount: retryCount,
    })
    for (const iss of platQc.issues) {
      if (!detQc.issues.some((existing) => existing.code === iss.code && existing.snippet === iss.snippet)) {
        extraPlatformDetIssues.push(iss)
      }
    }
  }

  const allDetIssues = [...detQc.issues, ...extraPlatformDetIssues]
  const detHasBlocker = allDetIssues.some((i) => i.severity === 'blocker')

  const adv = await runAdversarialVerificationAgent({
    brandName: brandInfo.name,
    industry: brandInfo.industry,
    platform: content.platform,
    format: content.format,
    brandKit: brandKitText || undefined,
    claimBank,
    verifiedProducts: offer ? [offer.name] : brandInfo.coreProducts || [brandInfo.name],
    savedFacts: [...savedFacts(params), ...(params.extraSavedFacts || [])],
    hardGuardrails: [
      ...(brandInfo.learnedEditRules || []).map(rule => ({ polarity: 'do', statement: rule.statement })),
      ...(offer ? [{ polarity: 'do', statement: offerWriterContext(offer, content) }] : []),
      ...kitRules.map((statement) => ({
        polarity: /\b(?:never|avoid|ban|forbid|don't|do not)\b/i.test(statement) ? 'avoid' : 'do',
        statement,
      })),
      ...kitNeverWords.map((w) => ({ polarity: 'avoid', statement: `Never use the word "${w}"` })),
      ...activeRules.map((r) => ({
        polarity: r.polarity || 'do',
        statement: r.statement,
      })),
    ],
    inhibitedClaims,
    ownerFacts: [...(params.ownerFacts || []), ...(content.reel?.ownerTranscript || [])],
    operationalAlerts: params.operationalAlerts,
    draftPayload: {
      innerCopyHeadline: content.innerCopyHeadline,
      innerCopySubcopy: content.innerCopySubcopy,
      carouselSlides: content.carouselSlides,
      reelLines,
      outerCaption: content.outerCaption,
      platformCaptions: allPlatformCaptions,
      visualDirection: [content.assetBrief, ...(content.carouselSlides || []).map(s => s.visualNote),
        ...(content.reelShootSheet?.shots || []).map(s => s.visualAction)].filter(Boolean).join('\n'),
      graphicText,
      hashtags: extractedHashtags,
    },
    runJsonOverride: params.runJsonOverride,
    runStopOverride: params.runStopOverride,
  })

  const detBlockers: VerificationIssue[] = allDetIssues.map((i) => ({
    severity: i.severity,
    category: (i.code === 'placeholder_leak'
      ? 'placeholder'
      : i.code === 'fact_mismatch'
        ? 'guardrail_violation'
        : 'format') as VerificationIssue['category'],
    phrase: i.snippet || i.code,
    reason: i.message,
    suggestedFix: i.suggestedFix || 'Fix flagged issue before approval.',
  }))

  const unreadImage: VerificationIssue[] =
    imageRead && !imageRead.ok
      ? [{ severity: 'warning', category: 'format', phrase: 'AI image', reason: 'BLANC could not read the text inside this image.', suggestedFix: 'Look at the image yourself before publishing.' }]
      : []
  const copy = [content.innerCopyHeadline, content.innerCopySubcopy, slidesText, ...reelLines,
    content.outerCaption, extraPlatformText, content.hashtags, graphicText].join('\n')
  const sources = [...savedFacts(params), ...(params.extraSavedFacts || []), ...(params.ownerFacts || []), ...(params.operationalAlerts || [])]
  const months = /\b(?:last|next|this) (?:January|February|March|April|May|June|July|August|September|October|November|December)\b/gi
  const dateIssues: VerificationIssue[] = [...new Set(copy.match(months) || [])]
    .filter(date => !sources.some(s => s.toLowerCase().includes(date.toLowerCase())))
    .map(phrase => ({ severity: 'blocker', category: 'unsupported_claim', phrase,
      reason: 'The owner and saved facts do not give this date.', suggestedFix: 'Remove the date.' }))
  const offerIssues: VerificationIssue[] = (!content.offerSelection && hasOfferClaims(copy) ? [unlinkedOfferHold] : offer ? offerCopyIssues(offer, content.offerSelection, copy,
    content.reel?.sourceUrls ?? [content.uploadedPhotoUrl, content.generatedImageUrl].filter((url): url is string => Boolean(url)))
    : content.offerSelection ? ['Select an offer that is still in the catalog.'] : []).map(reason => ({
    severity: 'blocker', category: 'guardrail_violation', phrase: 'Offer card', reason, suggestedFix: 'Use the confirmed Offer card for this post.',
  }))
  const learnedIssues: VerificationIssue[] = learnedRuleIssues(brandInfo.learnedEditRules, {
    copy, captions: [content.outerCaption, ...Object.values(allPlatformCaptions)], format: content.format,
  }).map(statement => ({ severity: 'blocker', category: 'guardrail_violation', phrase: 'Learned rule', reason: statement, suggestedFix: 'Follow the approved rule in Brand Brain.' }))
  const mergedIssues: VerificationIssue[] = [...detBlockers, ...dateIssues, ...offerIssues, ...learnedIssues, ...adv.issues, ...unreadImage]
  const hasAnyBlocker = detHasBlocker || mergedIssues.some((i) => i.severity === 'blocker')
  const advStatus: VerificationStatus = adv.status || (adv.passed && adv.modelUsed ? 'passed' : 'unavailable')

  // Deterministic blockers ALWAYS give 'blocked', even when the AI check is unavailable!
  let status: VerificationStatus
  if (detHasBlocker || hasAnyBlocker || advStatus === 'blocked') {
    status = 'blocked'
  } else if (advStatus === 'unavailable') {
    status = 'unavailable'
  } else {
    status = 'passed'
  }

  const passed = status === 'passed'
  const checkedTextHash = computePostTextFingerprint({
    platform: content.platform, platforms: content.platforms,
    innerCopyHeadline: content.innerCopyHeadline,
    innerCopySubcopy: content.innerCopySubcopy,
    carouselSlides: content.carouselSlides,
    reelShootSheet: content.reelShootSheet,
    reel: content.reel,
    offerSelection: content.offerSelection,
    uploadedPhotoUrl: content.uploadedPhotoUrl,
    outerCaption: content.outerCaption,
    platformCaptions: allPlatformCaptions,
    hashtags: content.hashtags,
    codeArtboardHtml: content.codeArtboardHtml,
    generatedImageUrl: content.generatedImageUrl,
  })

  const verificationReport: VerificationReport = {
    status,
    passed,
    factualPassed: status === 'unavailable' ? false : adv.factualPassed && !dateIssues.length,
    guardrailPassed:
      status === 'unavailable'
        ? false
        : adv.guardrailPassed && !allDetIssues.some((i) => i.code === 'fact_mismatch'),
    formatPassed: status === 'unavailable' ? false : !detHasBlocker && detQc.passed && adv.formatPassed,
    checkedAt: adv.checkedAt,
    modelUsed: adv.modelUsed,
    checkedTextHash,
    issues: mergedIssues,
    ...(hasOfferClaims(graphicText) ? { mediaHasOfferClaims: true } : {}),
  }

  let adjustedScore = detQc.score
  for (const iss of extraPlatformDetIssues) {
    adjustedScore -= iss.severity === 'blocker' ? 2.5 : 0.7
  }
  for (const iss of adv.issues) {
    adjustedScore -= iss.severity === 'blocker' ? 2.5 : 0.7
  }
  adjustedScore = Math.max(1, Math.min(10, Math.round(adjustedScore * 10) / 10))

  const blockerCount = mergedIssues.filter((i) => i.severity === 'blocker').length
  const mergedQc: QCReport = {
    ...detQc,
    issues: allDetIssues,
    passed,
    score: status === 'passed' ? adjustedScore : status === 'unavailable' ? 0 : Math.min(adjustedScore, 6.5),
    summary:
      status === 'passed'
        ? 'Verified · Claims, Guardrails & Format Clean'
        : status === 'unavailable'
          ? 'Check did not run · Verification unavailable'
          : `Blocked · ${Math.max(1, blockerCount)} check(s) needed`,
  }

  return { qcReport: mergedQc, verificationReport, checkedTextHash }
}
