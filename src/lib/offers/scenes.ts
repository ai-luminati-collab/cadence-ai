import { z } from 'zod'
import sharp from 'sharp'
import { generateFalVisual, selectFalEngine } from '@/lib/fal-visual-router'
import { getAdmin } from '@/lib/server/admin'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { approvedOfferScenes, offerDetailSchema, readOffers, referenceKey, sceneRefs, type Offer, type OfferPhoto, type OfferScene } from './catalog'
import { visionJson } from './vision'
import { readOfferPhoto } from './website'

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

const accuracyOutput = z.object({ complete: z.boolean(), matches: z.array(z.object({ index: z.number().int().nonnegative(),
  observed: z.string(), matches: z.boolean(), issue: z.string().optional() })), issue: z.string().optional() })
type Accuracy = z.infer<typeof accuracyOutput>

export function compareSceneDetails(details: Offer['detailList'], verdict: Accuracy): string | null {
  if (!verdict.complete || verdict.matches.length !== details.length) return verdict.issue || 'The product or a required detail was obscured.'
  for (const [index, detail] of details.entries()) {
    const matches = verdict.matches.filter(item => item.index === index)
    if (matches.length !== 1 || !matches[0].matches || !matches[0].observed.trim() || detail.exact && matches[0].observed !== detail.value) {
      return `${detail.feature} should read ${detail.value}. Observed ${matches[0]?.observed || 'an unreadable detail'}.`.slice(0, 500)
    }
  }
  return null
}

async function checkImage(offer: Offer, refs: OfferPhoto[], image: string) {
  return visionJson(accuracyOutput, `The first images are real reference photos. The last image is the new scene. Compare the product directly. Separate scene/background changes from product changes. Return {"complete":true,"matches":[{"index":0,"observed":"exact transcription or observation from the final image","matches":true,"issue":""}],"issue":""}. Set complete false if anything is hidden, too small or unreadable. Include every detail once. Copy visible text including punctuation and numbers exactly, even if it differs. Confirm shape, color, parts, pattern, and logo from the photographs. Checked details: ${JSON.stringify(offer.detailList)}`, [...refs.map(photo => photo.url), image], 18_000)
}

async function realPhotoLayout(brandId: string, photo: OfferPhoto) {
  const admin = getAdmin()
  if (!admin) return photo.url
  try {
    const input = await readOfferPhoto(photo.url)
    const art = await sharp(input, { limitInputPixels: 24_000_000 }).rotate().resize(1000, 1220, { fit: 'contain', background: '#f6f2eb' })
      .extend({ top: 30, bottom: 30, left: 32, right: 32, background: '#e7e0d5' }).jpeg({ quality: 95 }).toBuffer()
    const path = `offer-scenes/${encodeURIComponent(brandId)}/${crypto.randomUUID()}.jpg`
    const bucket = admin.storage.from('brand-media')
    const { error } = await bucket.upload(path, art, { contentType: 'image/jpeg' })
    return error ? photo.url : bucket.getPublicUrl(path).data.publicUrl
  } catch { return photo.url }
}

async function storeCheckedScene(brandId: string, url: string) {
  const admin = getAdmin()
  if (!admin) throw new Error('Scene storage is unavailable.')
  const bytes = await readOfferPhoto(url)
  const jpeg = await sharp(bytes, { limitInputPixels: 24_000_000 }).jpeg({ quality: 96 }).toBuffer()
  const path = `offer-scenes/${encodeURIComponent(brandId)}/${crypto.randomUUID()}.jpg`
  const bucket = admin.storage.from('brand-media')
  const { error } = await bucket.upload(path, jpeg, { contentType: 'image/jpeg' })
  if (error) throw new Error('Could not save the checked scene.')
  return bucket.getPublicUrl(path).data.publicUrl
}

type SceneDeps = { generate?: typeof generateFalVisual; check?: typeof checkImage; layout?: typeof realPhotoLayout; store?: typeof storeCheckedScene }
export async function generateOfferScene(params: { brandId: string; brandName: string; industry: string; offer: Offer; variantId?: string;
  placement: 'worn' | 'held' | 'in use' | 'in a setting'; prompt: string; model?: 'nano-banana-2.1' | 'gpt-image-2' }, deps: SceneDeps = {}) {
  const { offer, variantId, placement } = params
  const refs = sceneRefs(offer, variantId)
  const reference = referenceKey(offer, variantId)
  const prior = approvedOfferScenes(offer, variantId).find(scene => scene.aiMade && scene.placement === placement)
  if (prior) return { scene: prior, checks: [] }
  if (!refs.length) throw new Error('Add a usable real photo of this offer and variant first.')
  if (!offer.detailListConfirmed || !offer.detailList.length) throw new Error('Confirm the product details on its Offer card first.')
  const checks: NonNullable<Offer['sceneChecks']> = []
  const id = crypto.randomUUID()
  const engine = params.model || selectFalEngine({ industry: params.industry, prompt: `${params.prompt} ${offer.detailList.some(detail => detail.exact) ? 'label' : ''}`,
    hasReferencePhotos: true, hasProductPhotos: true })
  let issue = ''
  if (refs.length >= 2) for (let attempt = 0; attempt < 4; attempt++) {
    const result = await (deps.generate || generateFalVisual)({ brandName: params.brandName, industry: params.industry,
      subjectPrompt: `Show ${offer.name} ${placement}. Scene request: ${params.prompt}. Preserve the product pixel-for-pixel in shape, colors, label, numbers and parts. Use the real references as ground truth. Keep all product details readable. ${JSON.stringify(offer.detailList)} ${issue ? `Fix the previous mismatch: ${issue}` : ''}`,
      referenceImageUrls: refs.map(photo => photo.url), hasProductPhotos: true, requestedEngine: engine, timeoutMs: 36_000 })
    if (!result.ok) {
      checks.push({ id: `${id}:${attempt}`, model: engine, at: new Date().toISOString(), passed: false, issue: 'Generation was unavailable.' })
      if (result.needsApiKey) break
      continue
    }
    issue = await (deps.check || checkImage)(offer, refs, result.data.imageUrl).then(verdict => compareSceneDetails(offer.detailList, verdict))
      .catch(() => 'The image accuracy check was unavailable.') || ''
    const url = !issue ? await (deps.store || storeCheckedScene)(params.brandId, result.data.imageUrl).catch(() => undefined) : undefined
    if (!issue && !url) issue = 'The checked image could not be saved.'
    const at = new Date().toISOString()
    checks.push({ id: `${id}:${attempt}`, model: engine, at, passed: !issue, issue: issue || undefined })
    if (url) return { scene: { id, url, model: engine, referenceKey: reference, variantId, placement, checkedAt: at, aiMade: true } satisfies OfferScene, checks }
  }
  const url = await (deps.layout || realPhotoLayout)(params.brandId, refs[0])
  const at = new Date().toISOString()
  checks.push({ id: `${id}:real`, model: 'real photo layout', at, passed: true })
  return { scene: { id, url, model: 'real photo layout', referenceKey: reference, variantId, placement, checkedAt: at, approvedAt: at, aiMade: false } satisfies OfferScene, checks }
}
