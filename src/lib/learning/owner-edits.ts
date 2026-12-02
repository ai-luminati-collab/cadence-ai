import type { BrandData, CalendarPost } from '@/stores/brand'
import { isPostLiveOrPossiblyLive } from '@/lib/agent-calendar-merge'
import { computePostTextFingerprint, markVerificationStale } from '@/lib/verification-status'
import { readOffers } from '@/lib/offers/catalog'

export type EditPattern =
  | { kind: 'emoji' | 'hashtags' | 'call to action'; operation: 'remove' }
  | { kind: 'length'; maxWords: number }
  | { kind: 'word'; original: string; replacement?: string }
  | { kind: 'tone'; direction: 'more direct' | 'warmer' | 'more formal' | 'more casual' | 'less promotional' }
  | { kind: 'format'; format: CalendarPost['format'] }
export type FactCorrection = { field: 'price' | 'name' | 'timing'; before: string; after: string; offerId?: string; variantId?: string }
export interface OwnerDraftEdit {
  id: string
  postId: string
  before: string
  after: string
  at: string
  format: CalendarPost['format']
  beforeFormat?: CalendarPost['format']
  reason?: string
  factOnly?: boolean
  assessed?: boolean
  pattern?: EditPattern
  fact?: FactCorrection
  factResolved?: boolean
}
export interface LearnedEditRule { id: string; pattern: EditPattern; statement: string; confirmedAt: string }
export interface DraftEditBaseline { text: string; format: CalendarPost['format'] }

export const emoji = /\p{Extended_Pictographic}|\p{Regional_Indicator}|[0-9#*]\uFE0F?\u20E3/u
export const hashtags = /(?:^|[^\p{L}\p{N}])#[\p{L}\p{N}_]+/u
const cta = /\b(?:shop|order|buy|book|subscribe|register|reserve|sign up|call|dm|follow|share|comment)\s+(?:now|today|us|me|for|below|here|via|at|to|get|your)\b/iu
const dayMs = 86_400_000
const fold = (value: string) => value.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ')
export const wordCount = (text: string) => text.match(/[\p{L}\p{N}]+(?:[’-][\p{L}\p{N}]+)*/gu)?.length || 0
const copyFields = ['outerCaption', 'platformCaptions', 'innerCopyHeadline', 'innerCopySubcopy', 'carouselSlides', 'reelShootSheet', 'format'] as const

export function draftEditCopy(post: CalendarPost) {
  return [...new Set([post.outerCaption, ...Object.values(post.platformCaptions || {}), post.innerCopyHeadline, post.innerCopySubcopy,
    ...(post.carouselSlides || []).flatMap(slide => [slide.headline, slide.body]),
    ...(post.reelShootSheet?.shots || []).flatMap(shot => [shot.spokenLine, shot.onScreenText])].filter(Boolean))].join('\n').slice(0, 8000)
}

export function baselineForEdit(post: CalendarPost | undefined, patch: Partial<CalendarPost>) {
  if (!post || !post.stage2Ready || !copyFields.some(field => field in patch && JSON.stringify(patch[field]) !== JSON.stringify(post[field]))) return undefined
  return post.draftEditBaseline || { text: draftEditCopy(post), format: post.format }
}

export function recordOwnerFeedback(brand: BrandData, postId: string, now: Date, rejectionReason?: string): BrandData {
  const post = brand.calendar?.find(item => item.id === postId)
  const reason = rejectionReason?.trim().slice(0, 400)
  if (!post || (reason && isPostLiveOrPossiblyLive(post)) || (!reason && !post.draftEditBaseline)) return brand
  const { draftEditBaseline: baseline, ...original } = post
  const before = reason ? draftEditCopy(post) : baseline?.text || ''
  const after = reason ? '' : draftEditCopy(post)
  const event: OwnerDraftEdit = { id: `${post.id}:${computePostTextFingerprint({ outerCaption: JSON.stringify([before, after, baseline?.format, post.format, reason]) })}`,
    postId, before, after, reason, at: now.toISOString(), format: post.format, beforeFormat: baseline?.format }
  const isEdit = Boolean(reason || before !== after || baseline?.format !== post.format)
  const latestEdits = brand.ownerDraftEdits || []
  return { ...brand, calendar: brand.calendar?.map(item => item.id !== postId ? item : reason ? { ...original, stage1Approved: false,
    holdReason: 'Owner rejected this draft. Revise it before requesting approval again.', verificationReport: markVerificationStale(original.verificationReport) } : original) || [],
    ownerDraftEdits: !isEdit || latestEdits.some(item => item.id === event.id) ? latestEdits : [...latestEdits, event].slice(-100) }
}

export function captureUnconfirmedFactEdit(brand: BrandData, postId: string, now: Date): BrandData {
  const recorded = recordOwnerFeedback(brand, postId, now)
  const edit = recorded.ownerDraftEdits?.at(-1)
  if (!edit || (brand.ownerDraftEdits || []).some(item => item.id === edit.id)) return brand
  const id = `fact:${edit.id}`
  const edits = brand.ownerDraftEdits || []
  if (edits.some(item => item.id === id)) return brand
  return { ...brand, ownerDraftEdits: [...edits, { ...edit, id, factOnly: true }].slice(-100) }
}

export function patternKey(pattern: EditPattern) {
  if (pattern.kind === 'word') return `word:${fold(pattern.original)}:${fold(pattern.replacement || '')}`
  if (pattern.kind === 'length') return `length:${pattern.maxWords}`
  if (pattern.kind === 'tone') return `tone:${pattern.direction}`
  if (pattern.kind === 'format') return `format:${pattern.format}`
  return `${pattern.kind}:${pattern.operation}`
}

export function ruleStatement(pattern: EditPattern) {
  switch (pattern.kind) {
    case 'emoji': return 'Use no emojis in post copy.'
    case 'hashtags': return 'Use no hashtags in post copy.'
    case 'call to action': return 'Leave out the call to action.'
    case 'length': return `Keep each caption to at most ${pattern.maxWords} words.`
    case 'word': return pattern.replacement ? `Use “${pattern.replacement}” in place of “${pattern.original}”.` : `Avoid the word or phrase “${pattern.original}”.`
    case 'tone': return `Use a ${pattern.direction} tone.`
    case 'format': return `Use the ${pattern.format} post format.`
  }
}

export function learnedRuleIssues(rules: LearnedEditRule[] = [], input: { copy: string; captions: string[]; format: string }) {
  return rules.filter(({ pattern }) => {
    if (pattern.kind === 'emoji') return emoji.test(input.copy)
    if (pattern.kind === 'hashtags') return hashtags.test(input.copy)
    if (pattern.kind === 'call to action') return cta.test(input.copy)
    if (pattern.kind === 'length') return input.captions.some(caption => wordCount(caption) > pattern.maxWords)
    if (pattern.kind === 'format') return input.format !== pattern.format
    if (pattern.kind === 'word') {
      const literal = fold(pattern.original).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return new RegExp(`(?:^|[^\\p{L}\\p{N}])${literal}(?:$|[^\\p{L}\\p{N}])`, 'u').test(fold(input.copy))
    }
    return false
  }).map(rule => rule.statement)
}

export function nextLearningProposal(brand: BrandData, now: Date) {
  const grouped = new Map<string, { pattern: EditPattern; posts: Set<string> }>()
  for (const edit of (brand.ownerDraftEdits || []).slice(-20).reverse()) {
    if (!edit.pattern) continue
    const key = patternKey(edit.pattern)
    const row = grouped.get(key) || { pattern: edit.pattern, posts: new Set<string>() }
    row.posts.add(edit.postId)
    grouped.set(key, row)
  }
  return [...grouped].find(([key, row]) => {
    const until = brand.editPatternDismissedUntil?.[key]
    return row.posts.size >= 3 && (!until || Date.parse(until) <= now.getTime()) &&
      !brand.brandInfo?.learnedEditRules?.some(rule => rule.id === key)
  })
}

export function resolveLearningRule(brand: BrandData, pattern: EditPattern, yes: boolean, now: Date): BrandData {
  if (!brand.brandInfo) return brand
  const id = patternKey(pattern)
  if (!yes) return { ...brand, editPatternDismissedUntil: { ...brand.editPatternDismissedUntil, [id]: new Date(now.getTime() + 60 * dayMs).toISOString() } }
  const rules = brand.brandInfo.learnedEditRules || []
  return { ...brand, calendar: brand.calendar?.map(post => isPostLiveOrPossiblyLive(post) ? post : { ...post, verificationReport: markVerificationStale(post.verificationReport) }) || brand.calendar,
    brandInfo: { ...brand.brandInfo, learnedEditRules: [...rules.filter(rule => rule.id !== id),
    { id, pattern, statement: ruleStatement(pattern), confirmedAt: now.toISOString() }] } }
}

export function deleteLearnedRule(brand: BrandData, id: string, now: Date): BrandData {
  const removed = brand.brandInfo?.learnedEditRules?.find(rule => rule.id === id)
  if (!removed || !brand.brandInfo) return brand
  return { ...resolveLearningRule(brand, removed.pattern, false, now), brandInfo: { ...brand.brandInfo,
    learnedEditRules: brand.brandInfo.learnedEditRules?.filter(rule => rule.id !== id) } }
}

export function confirmFactCorrection(brand: BrandData, fact: FactCorrection, now: Date): BrandData | null {
  if (!brand.brandInfo) return null
  if (!fact.offerId) {
    const facts = brand.brandInfo.confirmedOwnerFacts || []
    return { ...brand, brandInfo: { ...brand.brandInfo, confirmedOwnerFacts: [...new Set([...facts.filter(item => item !== fact.before), fact.after])] } }
  }
  const offers = readOffers(brand.brandInfo)
  const offer = offers.find(item => item.id === fact.offerId)
  const variant = offer?.variants.find(item => item.id === fact.variantId)
  if (!offer || fact.variantId && !variant || (fact.field === 'price' && variant ? variant.price : offer[fact.field]) !== fact.before) return null
  const change = fact.field === 'price' ? { priceSource: 'owner' as const, priceConfirmedAt: now.toISOString(), priceOnRequest: false } : {}
  const updated = variant && fact.field === 'price' ? { ...offer, ...change, variants: offer.variants.map(item => item.id === variant.id ? { ...item, price: fact.after } : item) }
    : { ...offer, ...change, [fact.field]: fact.after }
  return { ...brand, brandInfo: { ...brand.brandInfo, offers: offers.map(item => item.id === offer.id ? updated : item) } }
}

declare module '@/stores/brand' {
  interface CalendarPost { draftEditBaseline?: DraftEditBaseline }
  interface BrandData { ownerDraftEdits?: OwnerDraftEdit[]; editPatternDismissedUntil?: Record<string, string> }
  interface BrandInfo { learnedEditRules?: LearnedEditRule[]; confirmedOwnerFacts?: string[] }
}
