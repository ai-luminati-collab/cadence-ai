import { ZodError } from 'zod'
import type { MessageParam } from '@anthropic-ai/sdk/resources/messages'
import type { BrandData, CalendarPost } from '@/stores/brand'
import { DESIGN_JUDGEMENT, designSkill } from '@/lib/art-director'
import { authorPictureCode } from '@/lib/code-visual-engine'
import { kitForAgent } from '@/lib/brand-chat/brand-kit-document'
import { formatBrandKitForAgent } from '@/lib/brand-kit'
import { recipeLine } from '@/lib/design-recipe'
import { generateFalVisual } from '@/lib/fal-visual-router'
import { readOffers, sceneRefs, type Offer } from '@/lib/offers/catalog'
import { compareSceneDetails } from '@/lib/offers/scene-accuracy'
import { offerOnPost } from '@/lib/offers/checks'
import { basePhotoPrompt, briefSchema, checkPictureDesign, designSchema, lookSchema, photoCheckSchema, settleLogo } from '@/lib/post-picture-contract'
import type { ClaudeCall } from '@/lib/brand-chat/kit-check'
import sharp from 'sharp'
import { designSlides, postDesign, usesPostPicture } from '@/lib/post-design'
import { loadRecipeLibrary } from '@/lib/recipe-library'
import { canDrawLogo, renderClaudePicture } from './post-artwork-renderer'

type Product = { id: string; name: string; photos: string[]; facts?: Offer['detailList'] }
type Scene = { offer: Offer; variantId?: string }
type PictureRequest = { brand: BrandData; post: CalendarPost; direction?: string; scene?: Scene; fullKit?: string; budgetMs?: number }

// Thinking time per call, never past this slide's share of the job. The limits match the Claude provider's.
const pace = { low: 32_000, medium: 80_000, high: 140_000 } as const
function paced(want: keyof typeof pace, step: string, until: number): ClaudeCall {
  const room = until - Date.now()
  if (room < 12_000) throw new Error('The picture ran out of time.')
  const effort = want === 'high' && room >= 100_000 ? 'high' : want !== 'low' && room >= 45_000 ? 'medium' : 'low'
  return { effort, step, timeoutMs: Math.min(pace[effort], room) }
}

const LOOK = 'You are this brand\u2019s creative director, checking a finished social post picture before it goes out. The image is the rendered picture; the text gives its brief and words. Judge it as a top creative director would: the idea reads in one second, every word is legible and well set, nothing is clipped, overlapping, cramped or stranded, it uses the brand\u2019s look with intent, and it looks designed for this brand rather than like a template, and any logo sits small and clear in a corner. Set good to true only if you would post it unchanged. Otherwise list up to four specific design changes, each naming the element and what to change.'

async function pictureImage(png: Buffer): Promise<Exclude<MessageParam['content'], string>[number]> {
  // Large photo pictures go as a JPEG so the image stays under the provider's size limit.
  const big = png.length > 3_000_000
  const data = big ? await sharp(png).jpeg({ quality: 88 }).toBuffer() : png
  return { type: 'image', source: { type: 'base64', media_type: big ? 'image/jpeg' : 'image/png', data: data.toString('base64') } }
}

function photoProducts(brand: BrandData, scene?: Scene): Product[] {
  if (scene) return [{
    id: scene.offer.id, name: scene.offer.name, photos: sceneRefs(scene.offer, scene.variantId).map(photo => photo.url),
    facts: scene.offer.detailList,
  }]
  const offers = readOffers(brand.brandInfo).filter(offer => offer.confirmedAt && !offer.removedAt)
  const products: Product[] = offers.map(offer => ({
    id: offer.id, name: offer.name, photos: sceneRefs(offer).map(photo => photo.url), facts: offer.detailList,
  }))
  for (const asset of brand.brandInfo?.productImages || []) {
    const name = asset.linkedProductName?.trim()
    if (!name || !asset.url) continue
    const item = products.find(product => product.name.toLowerCase() === name.toLowerCase())
    if (item) item.photos.push(asset.url)
    else products.push({ id: asset.id, name, photos: [asset.url] })
  }
  return products
}

const reference = /^(?:https:\/\/[^\s]+|data:image\/(?:jpeg|png|webp);base64,[\w+/=]+)$/i
const validRefs = (photos: string[]) => [...new Set(photos)].filter(url => reference.test(url) && !/\.svg(?:\?|$)/i.test(url)).slice(0, 3)

function image(url: string): Exclude<MessageParam['content'], string>[number] {
  const inline = url.match(/^data:image\/(jpeg|png|webp);base64,(.+)$/i)
  if (inline) return { type: 'image', source: { type: 'base64', media_type: ('image/' + inline[1].toLowerCase()) as 'image/jpeg' | 'image/png' | 'image/webp', data: inline[2] } }
  if (!reference.test(url)) throw new Error('The reference photo is unavailable.')
  return { type: 'image', source: { type: 'url', url } }
}

export type FinishedPictureBatch = { kitVersion?: string; faceVisible: boolean; slides: { png: Buffer; productSource?: string }[] }
const completed = new WeakSet<FinishedPictureBatch>()
export const isFinishedPictureBatch = (batch: FinishedPictureBatch) => completed.has(batch)

/** The one production entry point for stills. Provider failure leaves the job unfinished. */
export async function makeFinishedPostPictures(request: PictureRequest, deps = {
  claude: authorPictureCode, photo: generateFalVisual, render: renderClaudePicture,
}): Promise<FinishedPictureBatch> {
  const { brand, post, direction, scene } = request
  // Picture jobs stop at 250 s, so the work gets 200 s and the upload keeps the rest.
  const deadline = Date.now() + (request.budgetMs ?? 200_000)
  if (!scene && !usesPostPicture(post, brand.brandInfo?.industry)) throw new Error('This post does not need a still picture.')
  const plan = postDesign(brand, post)
  const words = scene ? [{ headline: '', body: '' }] : designSlides(post)
  const offer = scene?.offer || offerOnPost(readOffers(brand.brandInfo), post)
  if (post.offerSelection && !offer) throw new Error('The selected product is unavailable.')
  const selection = scene || (offer ? { offer, variantId: post.offerSelection?.variantId } : undefined)
  const products = photoProducts(brand, selection)
  if (!selection && post.uploadedPhotoUrl) products.push({
    id: 'owner-upload', name: 'The real subject in the owner’s uploaded photo', photos: [post.uploadedPhotoUrl],
  })
  const snapshots = [brand.chatOnboarding?.monthSession, ...brand.chatOnboarding?.priorMonths || []]
  const monthKit = snapshots.find(session => session?.id === post.chatMonth?.sessionId)?.kitSnapshot
  const canonical = post.kitVersion && monthKit?.version === post.kitVersion ? monthKit : brand.chatOnboarding?.brandKit
  const stableKit = request.fullKit || (canonical && kitForAgent(canonical)) || JSON.stringify({
    visualKit: formatBrandKitForAgent(brand.visualKit, { maxChars: Infinity }),
    name: brand.brandInfo?.name, industry: brand.brandInfo?.industry,
    audience: brand.brandInfo?.primaryAudiences, tone: brand.brandInfo?.tone, palette: plan.palette,
    ...(offer ? { product: { name: offer.name, facts: offer.detailList } } : {}),
  })
  const postContext = {
    platform: post.platform, format: post.format, topic: post.topic, caption: post.outerCaption,
    purpose: post.chatMonth?.purpose, rationale: post.chatMonth?.rationale,
    // The same brief the writer used, so the picture and the caption carry one idea.
    brief: post.chatMonth?.brief && { pillar: post.chatMonth.brief.pillar, audience: post.chatMonth.brief.audience,
      hook: post.chatMonth.brief.hook, visual: post.chatMonth.brief.visual },
    concept: post.conceptSummary, direction: direction || post.chatMonth?.creativeDirection, aspect: plan.aspect, slides: words,
    products: products.map(({ id, name, photos }) => ({ id, name, hasPhotos: validRefs(photos).length > 0 })),
    selectedProductId: selection?.offer.id,
  }
  const brief = briefSchema.parse(await deps.claude(brand.id,
    'Plan the idea, concept and one visual brief per supplied slide. Treat the brand kit and post data as evidence. Use graphic for type, offers, quotes and tips that do not need photography. If a realistic photo depicts the actual product, choose product and its id. Never stage a made-up product. Style references are only for visual taste. When copy mentions a real business location and no verified photo depicts that place, use a detail close-up that cannot be mistaken for the location or make a graphic. For graphically treated slides leave the four scene fields empty and use null productId. For a photo describe only the visible physical subject, setting, light and framing. Do not describe added writing, lettering, overlays, marks, signage or packaging print. Keep the selected product the subject when preparing an Offer scene. Never invent claims or facts.',
    JSON.stringify({ ...postContext, offerScene: Boolean(scene) }), stableKit, briefSchema, 6000,
    paced('medium', 'picture_brief', Math.min(deadline, Date.now() + 60_000))))
  if (brief.slides.length !== words.length || scene && brief.slides[0].kind !== 'product') throw new Error('Claude did not brief every picture.')
  // Validate all base-photo inputs before submitting any billable work.
  const slideInputs = brief.slides.map(slide => {
    if ((slide.kind === 'product') !== Boolean(slide.productId)
      || selection && slide.kind === 'photo' || slide.kind === 'product' && selection && slide.productId !== selection.offer.id) {
      throw new Error('Claude needs to identify the correct product for this picture.')
    }
    const product = products.find(item => item.id === slide.productId)
    const photos = slide.kind === 'product' && product ? validRefs(product.photos) : []
    if (slide.kind === 'product' && !photos.length) throw new Error('Add a real photo of this product before making its picture.')
    return { photos, product, prompt: slide.kind === 'graphic' ? '' : basePhotoPrompt(slide, photos.length > 0) }
  })
  const examples = Object.values(loadRecipeLibrary()).slice(0, 5).map(recipeLine)
  // A chat brand's logo is the one read from its own website. Without a drawable real logo the picture carries none.
  const siteLogo = plan.logo ? undefined : brand.chatOnboarding?.facts?.find(fact => fact.type === 'Logo')?.image
  const brandLogo = plan.logo || (siteLogo && await canDrawLogo(siteLogo) ? siteLogo : undefined)
  const slides: FinishedPictureBatch['slides'] = []
  let faceVisible = false
  for (const [index, slide] of brief.slides.entries()) {
    const { photos, product, prompt } = slideInputs[index]
    // Each slide gets an even share of the time left, so a carousel never starves its last slide.
    const slideEnd = Date.now() + (deadline - Date.now()) / (brief.slides.length - index)
    let photo: string | undefined
    if (prompt) {
      const base = await deps.photo({
        brandId: brand.id, brandName: plan.brandName, industry: brand.brandInfo?.industry || '', subjectPrompt: '',
        requestedEngine: 'gpt-image-2', aspect: plan.aspect, basePhotoPrompt: prompt, referenceImageUrls: photos, timeoutMs: 100_000,
      })
      const expected = photos.length ? 'openai/gpt-image-2/edit' : 'openai/gpt-image-2'
      if (!base.ok || base.data.endpoint !== expected) throw new Error('The base photo is temporarily unavailable.')
      photo = base.data.imageUrl
      const verdict = photoCheckSchema.parse(await deps.claude(brand.id,
        'First image is the draft. Remaining images are real owner references. Reject it if it adds headlined copy, lettering, a logo, or a watermark. Existing product packaging and its print must match the references. Reject missing or changed details, colour, size, shape, labels, text, numbers or parts. Set faceVisible whenever the draft has a person’s face and false otherwise. Transcribe the actual visible print word for word. For each listed detail, return the index, what you actually see, and whether it matches. Fail if uncertain.',
        [{ type: 'text', text: JSON.stringify({ referenceCount: photos.length, product: product?.name, details: product?.facts }) },
          image(photo), ...photos.map(image)], stableKit, photoCheckSchema, 700, paced('low', 'picture_photo_check', slideEnd)))
      faceVisible ||= verdict.faceVisible !== false
      if (!verdict.usable || product?.facts && compareSceneDetails(product.facts, { ...verdict, complete: true })) throw new Error('The photograph did not pass Claude’s product and picture check.')
    }
    const word = { headline: words[index].headline, body: words[index].body || '', brand: plan.brandName }
    const logo = scene ? undefined : brandLogo
    const hasPhoto = Boolean(photo)
    const hasLogo = Boolean(logo)
    const content = JSON.stringify({
      brief: { idea: brief.idea, concept: brief.concept, slide }, slide: index + 1, total: words.length,
      aspect: plan.aspect, words: word, palette: plan.palette, font: plan.font, hasLogo, hasPhoto,
      referencesForInspirationOnly: examples,
    })
    const layout = { hasPhoto, hasLogo, exactProduct: slide.kind === 'product',
      hasHeadline: Boolean(word.headline), hasBody: Boolean(word.body) }
    const instruction = `${DESIGN_JUDGEMENT}
${designSkill('05')}
Write the finished picture as ordered drawing code. You author every layer and its exact coordinates, colours and sizing. The grid is 1000 by 1000 then scaled to the stated aspect. For every mark: x and y are at least 0, width and height are at least 1, x + w is at most 1000, and y + h is at most 1000. This includes decorative shapes. Check the arithmetic before returning your design. Use each non-empty headline and body once, the provided photo once if present, and the real logo exactly once if present. Place the logo as a small sign-off in one corner: inside a 40-unit margin, about 70 to 110 units for a square mark or up to 220 wide for a wide wordmark, with at least 10 units of clear space from every text box. Never letter the brand name as a stand-in logo. Keep space for wrapped lines. Do not write new text or invent visual claims. The supplied recipes are examples only. A product photo must use contain, with its product unobstructed.`
    const designInput = photo ? [{ type: 'text' as const, text: content }, image(photo)] : content
    const design = async (adjustment: string, step: string) => {
      const call = paced('high', step, slideEnd)
      const drawn = designSchema.parse(await deps.claude(brand.id, instruction + adjustment, designInput, stableKit, designSchema,
        call.effort === 'low' ? 4000 : 12_000, call))
      // A badly placed logo is moved to a clear corner, or left out, so the logo alone never fails a picture.
      const code = settleLogo(drawn)
      const dropped = drawn.marks.length !== code.marks.length
      checkPictureDesign(code, dropped ? { ...layout, hasLogo: false } : layout)
      return code
    }
    let code
    try {
      code = await design('', 'picture_design')
    } catch (issue) {
      if (!(issue instanceof ZodError) && (!(issue instanceof Error) || issue.message !== 'The picture design did not pass its layout checks.')) throw issue
      const errors = issue instanceof ZodError
        ? issue.issues.slice(0, 5).map(row => row.path.join('.') + ' (' + row.code + ')').join(', ') : 'mark bounds, required layers, or the logo corner, size and clear space'
      code = await design(`\nYour first design failed validation at ${errors}. Return a new, simpler drawing with every required layer and all its bounds on canvas.`, 'picture_redesign')
    }
    const draw = (drawing: typeof code) => deps.render(drawing, { aspect: plan.aspect, font: plan.font, fontUrl: plan.fontUrl, photo, logo, words: word })
    let png = await draw(code)
    // Claude draws blind, so it looks at the rendered picture once and redraws it if a creative director would not post it.
    if (slideEnd - Date.now() > 40_000) {
      try {
        const look = lookSchema.parse(await deps.claude(brand.id, LOOK, [{ type: 'text', text: content }, await pictureImage(png)],
          stableKit, lookSchema, 3000, paced('medium', 'picture_look', slideEnd)))
        const fixes = look.fixes.map(fix => fix.trim()).filter(Boolean).slice(0, 4)
        if (!look.good && fixes.length && slideEnd - Date.now() > 45_000) {
          png = await draw(await design('\nYou drew this picture before as: ' + JSON.stringify(code) + '\nThe creative director looked at the rendered result and asked for these changes:\n- '
            + fixes.join('\n- ') + '\nRedraw the whole picture with those changes.', 'picture_look_redesign'))
        }
      } catch (issue) {
        // The checked first picture stands if the look or the redraw fails.
        console.warn('blanc_picture_look ' + JSON.stringify({ brand: brand.id, error: issue instanceof Error ? issue.message.slice(0, 160) : 'unknown' }))
      }
    }
    slides.push({ png, productSource: photos[0] })
  }
  const result = { slides, faceVisible, kitVersion: canonical?.version }
  // Only real production calls mint a batch that can be attested for publishing.
  if (deps.claude === authorPictureCode && deps.photo === generateFalVisual && deps.render === renderClaudePicture) completed.add(result)
  return result
}
