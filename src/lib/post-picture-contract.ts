import { z } from 'zod'

const description = z.string().trim().min(3).max(450)
export const briefSchema = z.object({
  idea: description,
  concept: description,
  slides: z.array(z.object({
    kind: z.enum(['graphic', 'photo', 'product']),
    productId: z.string().nullable(),
    subject: z.string().max(450),
    setting: z.string().max(450),
    lighting: z.string().max(450),
    framing: z.string().max(450),
  }).strict()).min(1).max(20),
}).strict()

export type PictureBrief = z.infer<typeof briefSchema>
export type SlideBrief = PictureBrief['slides'][number]

const overlayTerms = /\b(?:text|headlines?|taglines?|typeface|typography|wordmarks?|logos?|watermarks?|letters?|lettering|captions?|labels?|signage|signboards?|slogans?|words?|inscriptions?|monograms?|banners?|badge|signs?|writing|written|numbers?|digits?|brand(?:ing|ed))\b|["“”]/iu

/** Only the four Claude-authored scene fields reach the base-photo model. */
export function basePhotoPrompt(slide: SlideBrief, hasReferences: boolean) {
  const fields = [slide.subject, slide.setting, slide.lighting, slide.framing]
  if (slide.kind === 'graphic' || (slide.kind === 'product') !== hasReferences
    || fields.some(value => value.trim().length < 3 || overlayTerms.test(value.normalize('NFKC')))) {
    throw new Error('The picture needs a clean photo brief.')
  }
  return [
    'Make one natural photograph.',
    ...fields,
    hasReferences ? 'Keep the actual product, shape, colour, materials and all existing packaging and print exactly as in the supplied reference photos.' : '',
    'Add no headline, text, typography, logo, signage or watermark.',
  ].filter(Boolean).join('\n')
}

const hex = z.string().regex(/^#[a-f\d]{6}$/i)
const unit = z.number().min(0).max(1000)
const positive = z.number().min(1).max(1000)
const box = { x: unit, y: unit, w: positive, h: positive }
const mark = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('rect'), ...box, fill: hex, radius: unit, opacity: z.number().min(0).max(1) }).strict(),
  z.object({ kind: z.literal('ellipse'), ...box, fill: hex, opacity: z.number().min(0).max(1) }).strict(),
  z.object({ kind: z.literal('type'), ...box, word: z.enum(['headline', 'body']), color: hex, size: positive,
    lineHeight: z.number().min(1).max(2), weight: z.union([z.literal(400), z.literal(700)]),
    align: z.enum(['left', 'center', 'right']) }).strict(),
  z.object({ kind: z.literal('photo'), ...box, fit: z.enum(['contain', 'cover']) }).strict(),
  z.object({ kind: z.literal('logo'), ...box }).strict(),
])
export const designSchema = z.object({ background: hex, marks: z.array(mark).min(1).max(45) }).strict()
/** Claude's look at the rendered picture, as the brand's creative director would before it is posted. */
export const lookSchema = z.object({ good: z.boolean(), fixes: z.array(z.string()) })

export const photoCheckSchema = z.object({
  usable: z.boolean(), faceVisible: z.boolean().optional(), reason: z.string().max(320), visibleText: z.array(z.string()),
  matches: z.array(z.object({ index: z.number().int().nonnegative(), observed: z.string(), matches: z.boolean() }).strict()),
}).strict()
export type PictureDesign = z.infer<typeof designSchema>

export function checkPictureDesign(design: PictureDesign, input: { hasPhoto: boolean; hasLogo: boolean; hasHeadline: boolean; hasBody: boolean; exactProduct: boolean }) {
  const layersOf = (kind: string) => design.marks.filter(mark => mark.kind === kind).length
  const textOf = (word: string) => design.marks.filter(mark => mark.kind === 'type' && mark.word === word).length
  if (design.marks.some(mark => mark.x + mark.w > 1000 || mark.y + mark.h > 1000)
    || layersOf('photo') !== Number(input.hasPhoto) || layersOf('logo') !== Number(input.hasLogo)
    || textOf('headline') !== Number(input.hasHeadline) || textOf('body') !== Number(input.hasBody)
    || input.exactProduct && design.marks.some(mark => mark.kind === 'photo' && mark.fit !== 'contain')) {
    throw new Error('The picture design did not pass its layout checks.')
  }
  const logo = design.marks.find(mark => mark.kind === 'logo')
  if (logo && !logoSignsOff(logo, design.marks)) throw new Error('The picture design did not pass its layout checks.')
}

type Box = { x: number; y: number; w: number; h: number }
/** The real logo signs the picture off as a designer would: small, in a corner, inside the margin and clear of the words. */
export function logoSignsOff(logo: Box, marks: (Box & { kind: string })[]) {
  const inMargin = logo.x >= 30 && logo.y >= 30 && logo.x + logo.w <= 970 && logo.y + logo.h <= 970
  const small = logo.w >= 30 && logo.w <= 240 && logo.h >= 30 && logo.h <= 160
  const corner = (logo.x <= 150 || logo.x + logo.w >= 850) && (logo.y <= 150 || logo.y + logo.h >= 850)
  const clear = marks.every(mark => mark.kind !== 'type' || mark.x >= logo.x + logo.w + 10 || logo.x >= mark.x + mark.w + 10
    || mark.y >= logo.y + logo.h + 10 || logo.y >= mark.y + mark.h + 10)
  return inMargin && small && corner && clear
}

/** Keeps Claude's logo when it signs off well; otherwise moves it to the first clear corner, or leaves it out. */
export function settleLogo(design: PictureDesign): PictureDesign {
  const index = design.marks.findIndex(mark => mark.kind === 'logo')
  const logo = design.marks[index]
  if (!logo || logoSignsOff(logo, design.marks)) return design
  const w = Math.min(Math.max(logo.w, 60), 200)
  const h = Math.min(Math.max(logo.h, 60), 110)
  for (const [x, y] of [[940 - w, 940 - h], [60, 60], [940 - w, 60], [60, 940 - h]]) {
    const moved = { ...logo, x, y, w, h }
    if (logoSignsOff(moved, design.marks)) return { ...design, marks: design.marks.map((mark, i) => i === index ? moved : mark) }
  }
  return { ...design, marks: design.marks.filter((_, i) => i !== index) }
}
