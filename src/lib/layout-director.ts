// The layout director: decides how each slide of a post is designed, the way a senior designer would,
// before any picture is made. It arranges the post's own words; it never writes new claims.
import { callZdrChat } from './zdr-provider'
import { DESIGN_LAYOUTS, PHOTO_LAYOUTS, enforceCarouselVariety, isFakeExploreCta, planSlides, type DesignLayout, type LayoutColumn, type SlidePlan } from './post-layouts'
import { stripLongDashes } from './text-hygiene'

type Slide = { headline: string; body?: string }
export interface LayoutPost {
  platform?: string
  format?: string
  topic: string
  caption?: string
  cta?: string
  slides: Slide[]
}

const LAYOUT_GUIDE: Record<DesignLayout, string> = {
  'cover': 'carousel first slide set in big type, with a swipe cue. Use when the headline itself is the hook.',
  'statement': 'one strong line set large with lots of space. For a single sharp point.',
  'editorial-card': 'a tinted editorial card frame with an accent bar, bold headline, and supporting note below.',
  'split-text': 'an asymmetric layout with a vertical accent rail next to the headline and a separated takeaway strip below.',
  'big-number': 'a figure set huge with its meaning underneath. Only when the slide leads with a number written in the post.',
  'quote': 'quoted words set large with who said them. Only for words the post presents as a quote.',
  'comparison': 'two boxes side by side, the old way against the better way, 2 to 4 short points each.',
  'steps': 'numbered rows for a process in order, 2 to 6 steps.',
  'list': 'rows for things that belong together but have no order, 2 to 6 rows.',
  'stat-row': '2 or 3 figures stacked, each with a short label. Only figures written in the post.',
  'photo-hero': 'the picture fills the frame and the headline sits on it. For a moment or a product that must be seen.',
  'poster': 'the picture fills the frame with the headline large at the top.',
  'split': 'picture on one half, words on the other. Good for wide formats.',
  'framed-photo': 'the picture set inside a frame with the words below it, like a magazine page.',
  'closing': 'carousel last slide: the takeaway headline and closing note in clean typography (never a fake button).',
}

const COLUMN = { type: 'object', additionalProperties: false, required: ['title', 'points'],
  properties: { title: { type: 'string' }, points: { type: 'array', items: { type: 'string' } } } }
const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['thinking', 'slides'],
  properties: {
    thinking: { type: 'string' },
    slides: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['layout'], properties: {
      layout: { type: 'string', enum: [...DESIGN_LAYOUTS] }, eyebrow: { type: 'string' }, figure: { type: 'string' },
      items: { type: 'array', items: { type: 'string' } }, left: COLUMN, right: COLUMN,
      stats: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['value', 'label'],
        properties: { value: { type: 'string' }, label: { type: 'string' } } } },
      attribution: { type: 'string' }, cta: { type: 'string' },
    } } },
  },
} as const

export function layoutRequest(post: LayoutPost, opts: { hasProductPhoto?: boolean; screenBrand?: boolean } = {}) {
  const carousel = post.slides.length > 1
  return [
    `Post: ${post.platform || 'Instagram'} ${post.format || 'Static'}, ${post.slides.length} slide${carousel ? 's' : ''}.`,
    `Topic: ${post.topic}`,
    post.caption ? `Caption: ${post.caption}` : '',
    post.cta ? `Call to action: ${post.cta}` : '',
    ...post.slides.map((slide, i) => `Slide ${i + 1}\n  headline: ${slide.headline}\n  body: ${slide.body || ''}`),
    opts.hasProductPhoto ? 'A real photo of the product exists, so a photo layout can show it.' : '',
    opts.screenBrand ? 'This is an app or software brand: a photo can only show the life around the product, never its screen.' : '',
    'Layouts:',
    ...DESIGN_LAYOUTS.map(name => `- ${name}: ${LAYOUT_GUIDE[name]}`),
    'Decide each slide like a senior designer: what should someone understand in the first second, and which layout makes these exact words land.',
    'Vary the layouts across a carousel: never use the same layout on two slides next to each other, and use at least 3 distinct layouts on a carousel of 4 or more slides. Use a photo layout only when a picture would say more than the words; type-led slides are often stronger and cost nothing.',
    carousel ? 'A carousel has at most one photo layout, and only on slide 1.' : '',
    'Use only words and figures that are in the post. You may shorten a sentence into a row, but never add a fact, number, name or promise.',
    'eyebrow: optional, 1 to 4 words naming the subject, taken from the topic or copy. Column titles and attribution: 1 to 5 words.',
    'thinking: 2 sentences on why these layouts fit this post. Then one entry per slide, in order.',
  ].filter(Boolean).join('\n')
}

const words = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || [])
const figures = (text: string) => text.match(/\d[\d,.]*/g) || []

/** True when a row only reuses the post's own words: most longer words appear in the post and every figure does. */
function grounded(value: string, source: string, sourceWords: Set<string>) {
  if (figures(value).some(figure => !source.includes(figure))) return false
  const own = words(value)
  return !own.length || own.filter(word => sourceWords.has(word)).length / own.length >= 0.6
}

const cleanText = (value: unknown, max: number) => typeof value === 'string' ? stripLongDashes(value).replace(/\s+/g, ' ').trim().slice(0, max) : ''
const cleanLabel = (value: unknown, source: string) => {
  const label = cleanText(value, 40)
  return label && label.split(' ').length <= 5 && figures(label).every(figure => source.includes(figure)) ? label : ''
}

/** Checks the director's plan against the post. A slide whose plan invents words falls back to the plan read from the copy. */
export function parseLayoutPlan(raw: string, post: LayoutPost, fallback = planSlides({ slides: post.slides, hasPhoto: false, carousel: post.slides.length > 1, cta: post.cta })): SlidePlan[] | null {
  const start = raw.indexOf('{'), end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  let data: { slides?: unknown[] }
  try { data = JSON.parse(raw.slice(start, end + 1)) } catch { return null }
  if (!Array.isArray(data.slides) || !data.slides.length) return null
  const source = [post.topic, post.caption, post.cta, ...post.slides.flatMap(s => [s.headline, s.body])].filter(Boolean).join('\n')
  const sourceWords = new Set(words(source))
  const carousel = post.slides.length > 1
  const rows = (value: unknown, min: number, max: number) => {
    const list = Array.isArray(value) ? value.map(item => cleanText(item, 90)).filter(Boolean) : []
    return list.length >= min && list.length <= max && list.every(item => grounded(item, source, sourceWords)) ? list : null
  }
  const column = (value: unknown): LayoutColumn | null => {
    const c = value as { title?: unknown; points?: unknown } | undefined
    const title = cleanLabel(c?.title, source)
    const points = rows(c?.points, 2, 4)
    return title && points ? { title, points } : null
  }
  const rawPlans = post.slides.map((slide, index): SlidePlan => {
    const item = (data.slides?.[index] || {}) as Record<string, unknown>
    const layout = DESIGN_LAYOUTS.includes(item.layout as DesignLayout) ? item.layout as DesignLayout : null
    const plan: SlidePlan | null = (() => {
      if (!layout) return null
      if (carousel && index > 0 && PHOTO_LAYOUTS.has(layout)) return null
      const eyebrow = cleanLabel(item.eyebrow, source) || undefined
      const base = { layout, ...(eyebrow ? { eyebrow } : {}) }
      if (layout === 'big-number') {
        const figure = cleanText(item.figure, 12)
        return figure && slide.headline.includes(figure) ? { ...base, figure } : null
      }
      if (layout === 'steps' || layout === 'list') {
        const items = rows(item.items, 2, 6)
        return items ? { ...base, items } : null
      }
      if (layout === 'comparison') {
        const left = column(item.left), right = column(item.right)
        return left && right ? { ...base, left, right } : null
      }
      if (layout === 'stat-row') {
        const stats = Array.isArray(item.stats) ? item.stats.map(stat => ({ value: cleanText((stat as { value?: unknown }).value, 12), label: cleanText((stat as { label?: unknown }).label, 60) })) : []
        return stats.length >= 2 && stats.length <= 3 && stats.every(stat => stat.value && source.includes(stat.value) && grounded(stat.label, source, sourceWords))
          ? { ...base, stats } : null
      }
      if (layout === 'quote') {
        const attribution = cleanLabel(item.attribution, source)
        return { ...base, ...(attribution ? { attribution } : {}) }
      }
      if (layout === 'closing') {
        const rawCta = cleanText(item.cta, 40)
        const cta = isFakeExploreCta(rawCta) ? '' : rawCta
        const fallbackCta = post.cta && !isFakeExploreCta(post.cta) ? post.cta : ''
        return { ...base, ...(cta && grounded(cta, source, sourceWords) ? { cta } : fallbackCta ? { cta: fallbackCta } : {}) }
      }
      return base
    })()
    return plan || fallback[index]
  })
  return carousel ? enforceCarouselVariety(rawPlans) : rawPlans
}

const LAYOUT_TIMEOUT_MS = 30_000

/** Plans every slide's layout. Falls back to the plan read from the copy when the model is slow or off. */
export async function directLayouts(post: LayoutPost, opts: { hasProductPhoto?: boolean; screenBrand?: boolean } = {}, chat = callZdrChat): Promise<{ plan: SlidePlan[]; planned: boolean }> {
  // Without the director, a product photo still leads a single post; otherwise the words are set in type.
  const fallback = planSlides({ slides: post.slides, hasPhoto: Boolean(opts.hasProductPhoto), carousel: post.slides.length > 1, cta: post.cta })
  if (!post.slides.length) return { plan: fallback, planned: false }
  const signal = AbortSignal.timeout(LAYOUT_TIMEOUT_MS)
  try {
    const res = await chat({
      job: 'art_director', signal,
      system: "You are BLANC's senior designer. You decide how each slide of a social post is laid out. You arrange the post's own words and never write new claims.",
      user: layoutRequest(post, opts), jsonSchema: SCHEMA as unknown as Record<string, unknown>, maxTokens: 1600, temperature: 0.5,
    })
    const plan = parseLayoutPlan(res.text, post, fallback)
    if (process.env.NODE_ENV !== 'test') console.info('[BLANC:layout-director]', JSON.stringify({ ok: Boolean(plan), layouts: plan?.map(p => p.layout) }))
    return plan ? { plan, planned: true } : { plan: fallback, planned: false }
  } catch (error) {
    if (process.env.NODE_ENV !== 'test') console.info('[BLANC:layout-director]', JSON.stringify({ ok: false, error: error instanceof Error ? error.message.slice(0, 120) : 'unknown' }))
    return { plan: fallback, planned: false }
  }
}
