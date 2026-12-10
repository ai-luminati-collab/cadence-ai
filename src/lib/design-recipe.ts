// A design recipe says how a post picture is made, in BLANC's own design words: which of our
// layouts it uses, how the headline is set, how colour and space are used, what the picture does
// and why it stops the scroll. The reader looks at a picture and names its parts. It never keeps
// or copies the picture, and what the post is about is kept apart from how it looks.
// Recipes feed the taste deck, the design dials and the picture checks.
import { DESIGN_LAYOUTS } from './post-layouts'

export const RECIPE_OPTIONS = {
  layout: [...DESIGN_LAYOUTS, 'other'],
  headlineWeight: ['none', 'light', 'regular', 'bold', 'heavy'],
  headlineCase: ['none', 'sentence', 'title', 'upper', 'lower', 'mixed'],
  headlineSize: ['none', 'small', 'medium', 'large', 'huge'],
  typeface: ['none', 'sans', 'serif', 'mono', 'script', 'display', 'mixed'],
  textAlign: ['none', 'left', 'center', 'right', 'mixed'],
  textAmount: ['none', 'headline', 'headline-and-line', 'paragraph', 'dense'],
  background: ['white', 'light', 'mid', 'dark', 'black', 'photo', 'gradient', 'texture'],
  palette: ['mono', 'duo', 'trio', 'many'],
  accent: ['none', 'touch', 'some', 'lots'],
  contrast: ['low', 'medium', 'high'],
  whitespace: ['tight', 'balanced', 'airy'],
  imageRole: ['none', 'full-bleed', 'half', 'framed', 'cutout', 'grid', 'texture'],
  imageSubject: ['none', 'person', 'hands', 'product', 'food', 'place', 'object', 'abstract', 'illustration', 'interface'],
  imageTreatment: ['none', 'natural', 'warm-film', 'tinted', 'duotone', 'black-white', 'high-contrast', 'flat-illustration', '3d-render', 'collage'],
  textOnImage: ['no', 'clear-area', 'scrim', 'busy'],
  device: [
    'huge-number', 'bold-claim', 'question', 'eye-contact', 'colour-pop', 'odd-object', 'before-after',
    'list-promise', 'quote', 'close-detail', 'calm-space', 'humour', 'tease',
  ],
  confidence: ['high', 'medium', 'low'],
} as const

type Option<K extends keyof typeof RECIPE_OPTIONS> = typeof RECIPE_OPTIONS[K][number]

export interface DesignRecipe {
  layout: Option<'layout'>
  /** A short name for the layout when none of ours fits: the layouts people love that we cannot make yet. */
  layoutGap?: string
  headline: {
    weight: Option<'headlineWeight'>
    case: Option<'headlineCase'>
    size: Option<'headlineSize'>
    typeface: Option<'typeface'>
    align: Option<'textAlign'>
  }
  textAmount: Option<'textAmount'>
  colour: {
    background: Option<'background'>
    palette: Option<'palette'>
    accent: Option<'accent'>
    contrast: Option<'contrast'>
  }
  whitespace: Option<'whitespace'>
  image: {
    role: Option<'imageRole'>
    subject: Option<'imageSubject'>
    treatment: Option<'imageTreatment'>
    textOnImage: Option<'textOnImage'>
  }
  /** Why it stops the scroll, as one of our named devices. */
  device: Option<'device'>
  /** 3 to 5 details anyone can point at in the picture, each saying what and where. */
  anchors: string[]
  /** What the post is about. Kept apart from the look and never used to make a picture. */
  topic: string
  confidence: Option<'confidence'>
}

/** The full reading guide, so the reader and a person reading recipes use the words the same way. */
export const RECIPE_GUIDE = `Layouts (pick the closest; use "other" only when none fits and name it in layoutGap):
- cover: carousel first slide, a big title that promises what follows, little else
- statement: one strong line of type on a plain or coloured ground, no photo
- big-number: a figure is the hero, words explain it
- quote: words in quote marks with a name or source
- comparison: two sides set against each other (before/after, this vs that, myth/fact)
- steps: numbered rows that run in order
- list: rows without order (tips, reasons, features)
- stat-row: two to four figures side by side with labels
- photo-hero: a photo fills the frame and the headline sits on it
- poster: a photo inside a designed page with a bold type block, like a magazine or event poster
- split: the frame is cut in two, photo on one side and type on the other
- framed-photo: a photo sits inside a border, card or margin on a plain ground, type outside it
- closing: last slide, a call to act, follow or save
Headline size is the cap height against the frame height: small under 5%, medium 5 to 10%, large 10 to 18%, huge over 18%.
Accent is how much of the frame is a strong brand or highlight colour: touch under 5%, some 5 to 20%, lots over 20%.
Whitespace: tight means elements fill the frame, airy means at least a third of the frame is empty.
Image role: full-bleed fills the frame, half takes one side, framed sits in a border, cutout is a subject with no background, grid is several pictures, texture is a faint pattern behind type.
Text on image: clear-area means type sits on a calm part of the photo, scrim means a shade or band behind the type, busy means type over detail.
Devices: huge-number, bold-claim (a strong statement), question, eye-contact (a face looking at you), colour-pop (one clashing or saturated colour), odd-object (something unexpected), before-after, list-promise ("5 ways"), quote, close-detail (macro or texture), calm-space (stops by being quiet), humour, tease (makes you swipe).`

export const RECIPE_READER_PROMPT = `You are BLANC's senior designer. Read this social post picture and write its design recipe, so we can learn the craft without copying the picture.
Ignore brand names, logos, handles, watermarks and app chrome. Never repeat words from the picture except in "topic".
Every value must be something you can see. If you cannot see it, use "none".
${RECIPE_GUIDE}
Reply with JSON only, values from these lists:
{"layout":"${RECIPE_OPTIONS.layout.join('|')}","layoutGap":"short name, only when layout is other",
"headline":{"weight":"${RECIPE_OPTIONS.headlineWeight.join('|')}","case":"${RECIPE_OPTIONS.headlineCase.join('|')}","size":"${RECIPE_OPTIONS.headlineSize.join('|')}","typeface":"${RECIPE_OPTIONS.typeface.join('|')}","align":"${RECIPE_OPTIONS.textAlign.join('|')}"},
"textAmount":"${RECIPE_OPTIONS.textAmount.join('|')}",
"colour":{"background":"${RECIPE_OPTIONS.background.join('|')}","palette":"${RECIPE_OPTIONS.palette.join('|')}","accent":"${RECIPE_OPTIONS.accent.join('|')}","contrast":"${RECIPE_OPTIONS.contrast.join('|')}"},
"whitespace":"${RECIPE_OPTIONS.whitespace.join('|')}",
"image":{"role":"${RECIPE_OPTIONS.imageRole.join('|')}","subject":"${RECIPE_OPTIONS.imageSubject.join('|')}","treatment":"${RECIPE_OPTIONS.imageTreatment.join('|')}","textOnImage":"${RECIPE_OPTIONS.textOnImage.join('|')}"},
"device":"${RECIPE_OPTIONS.device.join('|')}",
"anchors":["3 to 5 visible details, each saying what and where, e.g. heavy condensed caps across the top third"],
"topic":"what the post is about, a few words",
"confidence":"high|medium|low"}`

const SYNONYMS: Record<string, string> = {
  black: 'heavy', extrabold: 'heavy', 'extra-bold': 'heavy', semibold: 'bold', medium: 'regular', thin: 'light',
  uppercase: 'upper', caps: 'upper', 'all-caps': 'upper', lowercase: 'lower', 'title-case': 'title', 'sentence-case': 'sentence',
  centre: 'center', centered: 'center', centred: 'center',
  'sans-serif': 'sans', monospace: 'mono', handwritten: 'script',
  'full-bleed-photo': 'full-bleed', fullbleed: 'full-bleed', background: 'full-bleed', photo: 'full-bleed',
  monochrome: 'mono', 'black-and-white': 'black-white', bw: 'black-white', film: 'warm-film', illustration: 'flat-illustration',
  '3d': '3d-render', none: 'none', no: 'no',
}

const pick = <K extends keyof typeof RECIPE_OPTIONS>(key: K, value: unknown, fallback: Option<K>): Option<K> => {
  const list = RECIPE_OPTIONS[key] as readonly string[]
  const raw = typeof value === 'string' ? value.trim().toLowerCase().replace(/[\s_]+/g, '-') : ''
  if (list.includes(raw)) return raw as Option<K>
  const mapped = SYNONYMS[raw]
  return (mapped && list.includes(mapped) ? mapped : fallback) as Option<K>
}

const clean = (value: unknown, max: number) =>
  typeof value === 'string'
    ? value.replace(/\s*[—–]\s*/g, ', ').replace(/\s+/g, ' ').trim().slice(0, max)
    : ''

/** Details that name a source (a handle, link or watermark) are dropped, so recipes never point back at someone's post. */
const namesSource = (text: string) => /@\w|https?:\/\/|www\.|\.com\b|watermark|handle|logo of/i.test(text)

const PHOTO_ROLES = new Set(['full-bleed', 'half', 'framed', 'cutout', 'grid'])

/**
 * Turns a reader's answer into a checked recipe, or null when it is too thin to learn from.
 * Pure, so it can be tested. Parts that contradict each other are put right here, so a recipe
 * never says "no picture" and "text over a busy photo" at once.
 */
export function normaliseRecipe(raw: unknown): DesignRecipe | null {
  if (!raw || typeof raw !== 'object') return null
  type Part = Record<string, unknown>
  const r = raw as Part
  const part = (value: unknown): Part => (value && typeof value === 'object' ? value as Part : {})
  const layout = pick('layout', r.layout, 'other')
  const anchors = (Array.isArray(r.anchors) ? r.anchors : [])
    .map((a: unknown) => clean(a, 120))
    .filter((a: string) => a.length >= 8 && !namesSource(a))
  const unique = [...new Set(anchors)].slice(0, 5) as string[]
  if (unique.length < 3) return null

  const textAmount = pick('textAmount', r.textAmount, 'headline')
  const noText = textAmount === 'none'
  const h = part(r.headline)
  // A post with text always has a headline, so "none" there falls back like an unknown value.
  const set = <K extends 'headlineWeight' | 'headlineCase' | 'headlineSize' | 'typeface' | 'textAlign'>(key: K, value: unknown, fallback: Option<K>) => {
    const got = pick(key, value, fallback)
    return got === 'none' ? fallback : got
  }
  const headline: DesignRecipe['headline'] = noText
    ? { weight: 'none', case: 'none', size: 'none', typeface: 'none', align: 'none' }
    : {
        weight: set('headlineWeight', h.weight, 'regular'),
        case: set('headlineCase', h.case, 'sentence'),
        size: set('headlineSize', h.size, 'medium'),
        typeface: set('typeface', h.typeface, 'sans'),
        align: set('textAlign', h.align, 'left'),
      }

  const c = part(r.colour ?? r.color)
  const i = part(r.image)
  let role = pick('imageRole', i.role, 'none')
  let background = pick('background', c.background, 'light')
  if (role === 'none' && background === 'photo') role = 'full-bleed'
  if (role === 'full-bleed') background = 'photo'
  const hasPicture = role !== 'none' && role !== 'texture'
  const image: DesignRecipe['image'] = {
    role,
    subject: role === 'none' ? 'none' : pick('imageSubject', i.subject, 'object'),
    treatment: role === 'none' ? 'none' : pick('imageTreatment', i.treatment, 'natural'),
    textOnImage: hasPicture && !noText ? pick('textOnImage', i.textOnImage, 'no') : 'no',
  }

  let confidence = pick('confidence', r.confidence, 'medium')
  const photoLayout = layout === 'photo-hero' || layout === 'poster' || layout === 'split' || layout === 'framed-photo'
  if ((photoLayout && !PHOTO_ROLES.has(role)) || (layout === 'statement' && role === 'full-bleed')) confidence = 'low'

  const layoutGap = layout === 'other' ? clean(r.layoutGap, 40).toLowerCase() : ''
  return {
    layout,
    ...(layoutGap ? { layoutGap } : {}),
    headline,
    textAmount,
    colour: {
      background,
      palette: pick('palette', c.palette, 'duo'),
      accent: pick('accent', c.accent, 'touch'),
      contrast: pick('contrast', c.contrast, 'medium'),
    },
    whitespace: pick('whitespace', r.whitespace, 'balanced'),
    image,
    device: pick('device', r.device, 'bold-claim'),
    anchors: unique,
    topic: clean(r.topic, 80),
    confidence,
  }
}

/** Reads the JSON out of a model reply and checks it. */
export function parseRecipeReply(text: string): DesignRecipe | null {
  const match = text.replace(/<think>[\s\S]*?<\/think>/gi, '').match(/\{[\s\S]*\}/)
  if (!match) return null
  try { return normaliseRecipe(JSON.parse(match[0])) } catch { return null }
}

/** One plain line a designer prompt can use. The topic is left out on purpose: we borrow the look, never the content. */
export function recipeLine(recipe: DesignRecipe): string {
  const h = recipe.headline
  const type = recipe.textAmount === 'none'
    ? 'no text'
    : `${h.size} ${h.weight} ${h.typeface} headline in ${h.case} case, ${h.align}-aligned, ${recipe.textAmount.replace(/-/g, ' ')}`
  const picture = recipe.image.role === 'none'
    ? 'type and shape only'
    : `${recipe.image.role} ${recipe.image.treatment} picture of ${recipe.image.subject}${recipe.image.textOnImage !== 'no' ? `, text on ${recipe.image.textOnImage}` : ''}`
  return [
    `layout ${recipe.layout === 'other' && recipe.layoutGap ? recipe.layoutGap : recipe.layout}`,
    type,
    `${recipe.colour.background} ground, ${recipe.colour.palette} palette, ${recipe.colour.accent} accent, ${recipe.colour.contrast} contrast`,
    `${recipe.whitespace} space`,
    picture,
    `stops the scroll with ${recipe.device.replace(/-/g, ' ')}`,
  ].join('; ')
}
