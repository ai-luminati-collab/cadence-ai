import type { BrandAsset, BrandData } from '@/stores/brand'
import { newOffer } from '@/lib/offers/catalog'
import { z } from 'zod'
import { editBrandKit, includeKitLookPicks, markKitReady } from './brand-kit-document'
import { kitSections } from './kit-check'
import { brainPrompts, type BrainSection } from './brain-questions'
import { accountPlatform } from './account-profile'
import { instagramHandle } from './business-link'
import type { ChatSetup } from './workflow'

const title = z.string().trim().min(1).max(100)
const detail = z.string().trim().min(1).max(800)
const link = z.url({ protocol: /^https$/ }).max(2200)
const action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('findings'),
    notes: z.partialRecord(z.enum(Object.keys(brainPrompts) as BrainSection[]), z.string().trim().max(440)).optional(), changes: z.array(z.object({
    index: z.number().int().min(0).max(100), choice: z.enum(['keep', 'fix', 'remove']), value: detail.optional(),
  })).max(50), additions: z.array(z.object({ type: z.enum(['Account', 'Product', 'Competitor', 'Location']), value: detail })).max(15).optional() }),
  z.object({ action: z.literal('photos'), photos: z.array(z.object({ name: title, url: link })).max(18) }),
  z.object({ action: z.literal('reopen_look') }),
  z.object({ action: z.literal('look'), choice: z.enum(['use', 'skip']) }),
  z.object({ action: z.literal('retry_kit') }),
  z.object({ action: z.literal('retry_month') }),
  z.object({ action: z.literal('edit_kit'), section: z.enum(kitSections), itemId: z.string().max(60).optional(),
    choice: z.enum(['keep', 'fix', 'remove', 'add']), title: title.optional(), detail: detail.optional(), reason: detail.optional() }),
  z.object({ action: z.literal('ready_kit') }),
  z.object({ action: z.literal('connect'), choice: z.enum(['done', 'share']) }),
])
export const setupActionSchema = z.object({ brandId: z.string().regex(/^brand_chat_[a-f\d]+$/), version: z.number().int().positive(),
  requestId: z.uuid(), change: action })

type Result = { setup: ChatSetup; message?: string; job?: 'onboarding_kit' | 'verify_kit'; info?: BrandData['brandInfo'] }

export function updateSetup(brand: BrandData, change: z.infer<typeof action>, ownerUpload: (url: string) => boolean,
  now = new Date().toISOString()): Result {
  const setup = brand.chatOnboarding
  if (!setup) throw new Error('Open setup for this brand first.')
  const requireStep = (...steps: ChatSetup['onboardingStep'][]) => {
    if (!steps.includes(setup.onboardingStep)) throw new Error('Refresh to see the current setup step.')
  }
  if (change.action === 'findings') {
    requireStep('findings')
    const answers = (Object.keys(brainPrompts) as BrainSection[]).flatMap(section => {
      const answer = change.notes?.[section]?.trim()
      return answer ? [{ answer, question: brainPrompts[section][0], section, date: now }] : []
    })
    const reviewed = new Map(change.changes.map(item => [item.index, item]))
    const facts = (setup.facts || []).flatMap((fact, index) => {
      const review = reviewed.get(index)
      if (!review) return [fact]
      if (review.choice === 'remove') return []
      if (review.choice === 'fix' && !review.value) throw new Error('Enter the correction first.')
      const value = review.choice === 'fix' ? review.value! : fact.value
      const platform = fact.type === 'Account' && value !== fact.value ? accountPlatform(value) : fact.platform
      return [{ ...fact, value, platform, review: review.choice === 'keep' ? 'kept' as const : 'fixed' as const }]
    })
    for (const addition of change.additions || []) {
      const valid = link.safeParse(addition.value)
      if (addition.type === 'Account' && !valid.success) throw new Error('Add the full profile link.')
      const platform = addition.type === 'Account' ? accountPlatform(addition.value) : undefined
      facts.push({ ...addition, source: valid.success ? valid.data : setup.website, platform, review: 'fixed' })
    }
    const instagram = instagramHandle(facts.find(fact => fact.type === 'Account' && fact.platform === 'instagram')?.value)
    const keepInstagram = instagram === setup.instagram
    const reviewedFacts = [...new Map(facts.map(fact => [fact.type + ':' + fact.value.trim().toLowerCase(), fact])).values()]
    const knownCompetitors = reviewedFacts.filter(fact => fact.type === 'Competitor').map(fact => fact.value)
    return { setup: { ...setup, facts: reviewedFacts, instagram, knownCompetitors, competitorSuggestions: undefined,
      kitAnswers: [...setup.kitAnswers ?? [], ...answers], findingsReviewedAt: now, onboardingStep: 'goal',
      ...(keepInstagram ? {} : { baseline: undefined, channelBaselines: { ...setup.channelBaselines, instagram: undefined } }),
    }, message: 'Thanks, I’ve saved those details. What would make this month a win for you?' }
  }
  if (change.action === 'photos') {
    requireStep('photos')
    if (!brand.brandInfo) throw new Error('Business details are missing.')
    const discoverable = new Set((setup.facts || []).flatMap(item => item.image ? [item.image] : []))
    const photos = [...new Map(change.photos.map(photo => [photo.url, photo])).values()]
    if (photos.some(photo => !discoverable.has(photo.url) && !ownerUpload(photo.url))) throw new Error('Keep a photo we found or upload one of your own.')
    const assets: BrandAsset[] = photos.map(photo => ({ id: crypto.randomUUID(), type: 'image', name: photo.name,
      url: photo.url, linkedProductName: photo.name, addedAt: now }))
    const offerPhotos = (name: string) => assets.filter(asset => asset.name.toLowerCase() === name.toLowerCase()).map(asset => ({
      id: asset.id, url: asset.url, role: 'main' as const, ownPhoto: true, grade: 'use_as_is' as const,
    }))
    const existing = (brand.brandInfo.offers || []).map(offer => ({
      ...offer, photos: [...new Map([...offer.photos, ...offerPhotos(offer.name)].map(photo => [photo.url, photo])).values()],
    }))
    const named = [...new Set(assets.map(asset => asset.name))]
    const added = named.filter(name => !existing.some(offer => offer.name.toLowerCase() === name.toLowerCase())).map(name => ({
      ...newOffer(crypto.randomUUID(), name, 'product'), confirmedAt: now, photos: offerPhotos(name),
    }))
    return {
      setup: { ...setup, onboardingStep: 'look', facts: [...setup.facts || [], ...assets.map(asset => ({
        type: 'Photo' as const, value: asset.name, image: asset.url, source: discoverable.has(asset.url) ? setup.website : asset.url, review: 'kept' as const,
      }))] },
      info: { ...brand.brandInfo, offers: [...existing, ...added], productImages: [...brand.brandInfo.productImages || [], ...assets] },
      message: 'Next, pick a few pictures that feel like your business, or skip to the Brand Kit.',
    }
  }
  if (change.action === 'reopen_look') {
    requireStep('brand_kit')
    if (setup.brandKit?.readyAt || setup.monthSession || (!setup.brandKit && setup.failedStep !== 'kit')) {
      throw new Error('Finish the current Brand Kit step first.')
    }
    return { setup: { ...setup, onboardingStep: 'look', failedStep: undefined } }
  }
  if (change.action === 'look') {
    requireStep('look')
    const picks = brand.visualKit?.styleScreenshots.filter(pick => pick.source === 'pinterest') || []
    if (change.choice === 'use' && picks.length < 3) throw new Error('Save at least three pictures in the look picker first.')
    const next = { ...setup, lookPicks: change.choice === 'use' ? picks : setup.lookPicks ?? [],
      onboardingStep: 'brand_kit' as const, failedStep: undefined }
    if (setup.brandKit) return { setup: { ...next, brandKit: includeKitLookPicks(setup.brandKit, next, now) },
      message: change.choice === 'use' ? 'I’ve added your pictures to the Brand Kit.' : undefined }
    return { setup: next, message: 'I’ll put your Brand Kit together now.', job: 'onboarding_kit' }
  }
  if (change.action === 'retry_kit') {
    requireStep('brand_kit')
    if (setup.brandKit) throw new Error('Your Brand Kit is already here.')
    return { setup: { ...setup, failedStep: undefined }, message: 'I’ll try the Brand Kit again.', job: 'onboarding_kit' }
  }
  if (change.action === 'edit_kit') {
    if (!setup.brandKit) throw new Error('Your Brand Kit is still being written.')
    if (!setup.brandKit.readyAt) requireStep('brand_kit')
    return { setup: { ...setup, brandKit: editBrandKit(setup.brandKit, { ...change, action: change.choice }, now) } }
  }
  if (change.action === 'ready_kit') {
    requireStep('brand_kit')
    if (!setup.brandKit) throw new Error('Your Brand Kit is still being written.')
    return { setup: { ...setup, brandKit: markKitReady(setup.brandKit, now), onboardingStep: 'connect' },
      message: 'Your Brand Kit is ready. Next, connect your accounts or choose to share the finished posts yourself.' }
  }
  if (change.action === 'retry_month') {
    requireStep('prepare_month')
    if (!setup.monthPlanFailure) throw new Error('I’m already preparing the month.')
    return { setup: { ...setup, monthPlanFailure: undefined }, message: 'I’ll try preparing the month again.' }
  }
  requireStep('connect')
  if (!setup.brandKit?.readyAt || !setup.postingScope) throw new Error('Finish the Brand Kit and posting plan first.')
  return {
    setup: { ...setup, onboardingStep: 'prepare_month', firstMonthStartedAt: now, sharePreference: change.choice },
    message: 'I’ll make the first month in the background and bring it here once the designs are ready.',
    job: 'verify_kit',
  }
}
