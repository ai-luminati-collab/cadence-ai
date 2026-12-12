import { z } from 'zod'
import type { BrandData, CalendarPost } from '@/stores/brand'
import { makeFinishedPostPictures } from '@/lib/server/post-picture-pipeline'
import { uploadFinishedPictureBatch } from '@/lib/server/store-post-pictures'
import { withOwnerAi } from '@/lib/billing/ai-usage'
import { getAdmin } from '@/lib/server/admin'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { approvedOfferScenes, offerDetailSchema, readOffers, referenceKey, sceneRefs, type Offer, type OfferPhoto, type OfferScene } from './catalog'
import { accuracyOutput } from './scene-accuracy'
import { visionJson } from './vision'

const detailOutput = z.object({ details: z.array(offerDetailSchema).min(1).max(40) })
export async function inspectDetails(offer: Offer) {
  const refs = sceneRefs(offer)
  if (!refs.length) throw new Error('Add at least one usable photo you own before reading product details.')
  const verdict = await visionJson(detailOutput, 'Read only visible and checkable product details from these real photos. Return {"details":[{"feature":"shape, color, logo, label text, number, pattern or part","value":"literal observation","exact":false}]}. Mark label text, logos with text, and numbers exact and transcribe them verbatim, including case, punctuation and units. Distinguish colors of parts. Omit anything you cannot read. Where photos show different variants, list common details and identify any variant-specific feature or label only when visible.', refs.map(photo => photo.url))
  return verdict.details
}

export async function saveSuggestedDetails(brandId: string, offer: Offer) {
  const details = await inspectDetails(offer)
  let changed = false
  const stored = await updateBrandDocument(brandId, doc => {
    changed = false
    if (!doc.brandInfo) return null
    const offers = readOffers(doc.brandInfo)
    const current = offers.find(item => item.id === offer.id)
    if (!current || current.detailListConfirmed || referenceKey(current) !== referenceKey(offer)) return null
    changed = true
    return { ...doc, brandInfo: { ...doc.brandInfo, offers: offers.map(item => item.id === offer.id ? { ...item, detailList: details } : item) } }
  })
  if (!stored || !changed) throw new Error('Card changed while the details were being read. Open it again.')
  return details
}

export { compareSceneDetails } from './scene-accuracy'

export async function checkImage(offer: Offer, refs: OfferPhoto[], image: string) {
  const numbered = offer.detailList.map((detail, index) => `${index}. ${detail.feature}: ${detail.value}${detail.exact ? ' (exact text)' : ''}`).join('\n')
  return visionJson(accuracyOutput, `The first images are real reference photos. The last image is the new scene. Compare the product in the last image with the references. Ignore background, lighting and scene changes; judge only the product.
Checked details, numbered:
${numbered}
Return JSON: {"complete":true,"visibleText":["each piece of text visible on the product in the LAST image, copied verbatim"],"matches":[{"index":0,"observed":"what the last image shows for detail 0","matches":true,"issue":""}],"issue":""}.
Rules: "matches" must contain exactly ${offer.detailList.length} rows, one per numbered detail, using that detail's number as index. Never merge details into one row. Copy text and numbers exactly as they appear in the last image, even if they differ from the references. Set complete false if the product is hidden, too small or unreadable.`, [...refs.map(photo => photo.url), image], 18_000)
}

export async function generateOfferScene(params: { brand: BrandData; offer: Offer; variantId?: string;
  placement: 'worn' | 'held' | 'in use' | 'in a setting'; prompt: string; post?: CalendarPost; refresh?: boolean },
  finish = async (input: Parameters<typeof makeFinishedPostPictures>[0]) => {
    const db = getAdmin()
    if (!db) throw new Error('Scene storage is unavailable.')
    const result = await withOwnerAi(input.brand.id, async () => ({
      success: true as const, batch: await makeFinishedPostPictures(input),
    }))
    if (!result.success) throw new Error(result.error)
    const uploaded = await uploadFinishedPictureBatch(db, input.brand.id, result.batch, 'offer-scenes')
    return uploaded.urls[0]
  }) {
  const { brand, offer, variantId, placement } = params
  const reference = referenceKey(offer, variantId)
  const prior = approvedOfferScenes(offer, variantId).find(scene => scene.author === 'claude' && scene.model === 'gpt-image-2' && scene.aiMade && scene.placement === placement)
  if (prior && !params.post && !params.refresh) return { scene: prior, checks: [] }
  if (!sceneRefs(offer, variantId).length) throw new Error('Add a usable real photo of this offer and variant first.')
  if (!offer.detailListConfirmed || !offer.detailList.length) throw new Error('Confirm the product details on its Offer card first.')
  const id = crypto.randomUUID()
  const post: CalendarPost = params.post || { id, date: '', platform: 'Instagram', format: 'Static', pillar: '', topic: offer.name }
  const url = await finish({ brand, post, direction: [placement, params.prompt].filter(Boolean).join('. '), scene: { offer, variantId } })
  const at = new Date().toISOString()
  const model = 'gpt-image-2'
  return {
    scene: { id, url, model, referenceKey: reference, variantId, placement, checkedAt: at, aiMade: true, author: 'claude' } satisfies OfferScene,
    checks: [{ id: id + ':1', model, at, passed: true }],
  }
}
