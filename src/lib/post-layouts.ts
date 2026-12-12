// Designed post layouts. A post is no longer always "one photo with text on top":
// each slide gets the layout that fits its words, the way a designer would set it.
// Drawing uses the Canvas 2D subset shared by the browser and @napi-rs/canvas.
import { ARTBOARD_DIMENSIONS } from './code-visual-utils'
import { contain, drawLines, hexToRgba, luminance, measureBlock, normalizeHex, readable, roundRectPath, type DrawingContext, type Picture } from './draw-kit'
import type { PostDesign } from './post-design'

export const DESIGN_LAYOUTS = [
  'cover', 'statement', 'editorial-card', 'split-text', 'big-number', 'quote', 'comparison', 'steps', 'list', 'stat-row',
  'photo-hero', 'poster', 'split', 'framed-photo', 'closing',
] as const
export type DesignLayout = typeof DESIGN_LAYOUTS[number]
/** Layouts that show the post's photo. Every other layout is set in type and shape only, so it needs no picture. */
export const PHOTO_LAYOUTS: ReadonlySet<DesignLayout> = new Set(['photo-hero', 'poster', 'split', 'framed-photo'])

export interface LayoutColumn { title: string; points: string[] }
export interface SlidePlan {
  layout: DesignLayout
  /** A short label above the headline, taken from the post. */
  eyebrow?: string
  /** The number a big-number slide leads with. Always a figure written in the post. */
  figure?: string
  /** Rows for steps and list slides. */
  items?: string[]
  left?: LayoutColumn
  right?: LayoutColumn
  stats?: { value: string; label: string }[]
  attribution?: string
  cta?: string
}

type Slide = { headline: string; body?: string }

const ITEM_MARK = /^\s*(?:(\d{1,2})[.)]|[-•*✓])\s+/u
const FIGURE = /^((?:[$€£]|CHF\s?)?\d[\d,.]*\s?(?:%|x|×|\+|k|K|M|h|hrs|min|s)?)(?=\s|$|[,.:])/u

/** Rows written as a list in the body: "1. Do this" or "- Do this". */
export function listItems(body = ''): { items: string[]; numbered: boolean } {
  const lines = body.split('\n').map(line => line.trim()).filter(Boolean)
  const marked = lines.filter(line => ITEM_MARK.test(line))
  if (marked.length < 2 || marked.length < lines.length - 1) return { items: [], numbered: false }
  return {
    items: marked.map(line => line.replace(ITEM_MARK, '').trim()).filter(Boolean).slice(0, 6),
    numbered: marked.every(line => /^\s*\d/.test(line)),
  }
}

/** The number a line leads with, with its unit word when the number has no symbol: "62%", "2 taps", "3 habits". */
export function leadingFigure(text = ''): string {
  const trimmed = text.trim()
  const figure = trimmed.match(FIGURE)?.[1]?.trim() || ''
  if (!figure || /\D$/.test(figure)) return figure
  const unit = trimmed.slice(figure.length).match(/^\s+(\p{L}{2,8})\b/u)?.[1]
  return unit ? figure + ' ' + unit : figure
}

const isQuote = (text = '') => /^\s*[“"']/.test(text) && /[”"']\s*$/.test(text.trim())

export function isFakeExploreCta(cta?: string): boolean {
  return /^explore\s+\S+/i.test((cta || '').trim())
}

/** Stable hash of slide words so changed copy invalidates stale layout plans. */
export function computeSlidesWordsHash(slides: Slide[]): string {
  const payload = slides.map(s => `${(s.headline || '').trim()}\u001f${(s.body || '').trim()}`).join('\u001e')
  let hash = 2166136261
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return `sw_${(hash >>> 0).toString(16)}`
}

const PROSE_VARIETY: DesignLayout[] = ['statement', 'editorial-card', 'split-text']

/**
 * Ensures carousel slides vary visually:
 * - No two adjacent slides share the same layout
 * - Any carousel with 4+ slides uses at least 3 distinct layouts
 * - Strips fake "Explore [Brand]" button CTAs from closing slides
 */
export function enforceCarouselVariety(plans: SlidePlan[]): SlidePlan[] {
  const cleaned = plans.map(plan =>
    plan.layout === 'closing' && isFakeExploreCta(plan.cta)
      ? { ...plan, cta: undefined }
      : { ...plan }
  )
  if (cleaned.length <= 1) return cleaned

  const proseCounts = new Map<DesignLayout, number>(PROSE_VARIETY.map(l => [l, 0]))
  for (const p of cleaned) {
    if (proseCounts.has(p.layout)) proseCounts.set(p.layout, (proseCounts.get(p.layout) || 0) + 1)
  }

  const pickProse = (prev?: DesignLayout, next?: DesignLayout, preferUnused?: Set<DesignLayout>): DesignLayout => {
    const allowed = PROSE_VARIETY.filter(l => l !== prev && l !== next)
    const candidates = allowed.length ? allowed : PROSE_VARIETY.filter(l => l !== prev)
    if (preferUnused?.size) {
      const fresh = candidates.find(l => !preferUnused.has(l))
      if (fresh) return fresh
    }
    return [...candidates].sort((a, b) => (proseCounts.get(a) || 0) - (proseCounts.get(b) || 0))[0] || 'editorial-card'
  }

  // First pass: rotate repeated plain prose slides and break any adjacent duplicate layouts.
  const seenProseCount = new Map<DesignLayout, number>()
  for (let i = 1; i < cleaned.length; i++) {
    const cur = cleaned[i]
    const prevLayout = cleaned[i - 1].layout
    const nextLayout = i + 1 < cleaned.length ? cleaned[i + 1].layout : undefined
    const isMiddleProse = i < cleaned.length - 1 && PROSE_VARIETY.includes(cur.layout)
    const alreadyUsedProse = (seenProseCount.get(cur.layout) || 0) > 0
    if (cur.layout === prevLayout || (isMiddleProse && alreadyUsedProse)) {
      if (cur.layout === 'closing' && i === cleaned.length - 1 && prevLayout !== 'closing') continue
      const old = cur.layout
      const nextChoice = pickProse(prevLayout, nextLayout)
      if (proseCounts.has(old)) proseCounts.set(old, Math.max(0, (proseCounts.get(old) || 1) - 1))
      proseCounts.set(nextChoice, (proseCounts.get(nextChoice) || 0) + 1)
      cleaned[i] = { ...(cur.eyebrow ? { eyebrow: cur.eyebrow } : {}), layout: nextChoice }
    }
    if (PROSE_VARIETY.includes(cleaned[i].layout)) {
      seenProseCount.set(cleaned[i].layout, (seenProseCount.get(cleaned[i].layout) || 0) + 1)
    }
  }

  // Second pass: guarantee >= 3 distinct layouts for carousels of 4 or more slides.
  if (cleaned.length >= 4) {
    let unique = new Set(cleaned.map(p => p.layout))
    for (let guard = 0; unique.size < 3 && guard < cleaned.length; guard++) {
      const layoutFreq = new Map<DesignLayout, number>()
      for (const p of cleaned) layoutFreq.set(p.layout, (layoutFreq.get(p.layout) || 0) + 1)
      let targetIdx = -1
      for (let i = 1; i < cleaned.length - 1; i++) {
        if ((layoutFreq.get(cleaned[i].layout) || 0) > 1) {
          targetIdx = i
          break
        }
      }
      if (targetIdx < 0) {
        for (let i = 1; i < cleaned.length - 1; i++) {
          if (PROSE_VARIETY.includes(cleaned[i].layout)) {
            targetIdx = i
            break
          }
        }
      }
      if (targetIdx < 0) break
      const choice = pickProse(cleaned[targetIdx - 1].layout, cleaned[targetIdx + 1]?.layout, unique)
      if (unique.has(choice)) break
      cleaned[targetIdx] = { ...(cleaned[targetIdx].eyebrow ? { eyebrow: cleaned[targetIdx].eyebrow } : {}), layout: choice }
      unique = new Set(cleaned.map(p => p.layout))
    }
  }

  return cleaned
}

/** A designed layout for every slide, read from the words alone. Used when the art director has not planned the post. */
export function planSlides(input: { slides: Slide[]; hasPhoto: boolean; carousel: boolean; cta?: string }): SlidePlan[] {
  const { slides, hasPhoto, carousel } = input
  const cleanCta = isFakeExploreCta(input.cta) ? undefined : input.cta
  const raw = slides.map((slide, index): SlidePlan => {
    const last = carousel && slides.length > 1 && index === slides.length - 1
    if (index === 0 && hasPhoto) return { layout: 'photo-hero' }
    if (last) return { layout: 'closing', ...(cleanCta ? { cta: cleanCta } : {}) }
    const { items, numbered } = listItems(slide.body)
    if (items.length >= 2) return { layout: numbered ? 'steps' : 'list', items }
    const figure = leadingFigure(slide.headline)
    if (figure && figure.length <= 10 && /\D/.test(figure)) return { layout: 'big-number', figure }
    if (isQuote(slide.headline)) return { layout: 'quote' }
    return { layout: index === 0 && carousel ? 'cover' : 'statement' }
  })
  return carousel ? enforceCarouselVariety(raw) : raw
}

/** True when any slide of the plan shows a photo. */
export function planNeedsPhoto(plan?: SlidePlan[]) {
  return !plan?.length || plan.some(slide => PHOTO_LAYOUTS.has(slide.layout))
}

// The queue owns photo generation through layout planning. Stored artwork still
// requires a source photo even when the queue skips a type-only plan.
export function shouldAutoStartPicture(plan: SlidePlan[] | undefined, needsStored: boolean, hasJob: boolean) {
  return planNeedsPhoto(plan) ? !hasJob : needsStored
}

/** After the owner makes or uploads a picture, the first slide shows it. */
export function withPhotoCover(plan?: SlidePlan[]): SlidePlan[] | undefined {
  if (!plan?.length || PHOTO_LAYOUTS.has(plan[0].layout)) return plan
  return [{ layout: 'photo-hero', ...(plan[0].eyebrow ? { eyebrow: plan[0].eyebrow } : {}) }, ...plan.slice(1)]
}

/** The old photo placement each photo layout draws with. */
export function classicPlacement(plan?: SlidePlan) {
  return plan?.layout === 'poster' ? 'top-left' as const : plan?.layout === 'split' ? 'split' as const
    : plan?.layout === 'photo-hero' ? 'bottom-band' as const : undefined
}

type Assets<Asset extends Picture> = { photo?: Asset; logo?: Asset; family: string }

/**
 * Draws a planned, type-led slide. Returns false when the classic photo drawing should handle it
 * (a photo layout on a slide that has the photo).
 */
export function drawPlannedSlide<Asset extends Picture>(
  ctx: DrawingContext<Asset>, input: PostDesign, index: number, plan: SlidePlan, assets: Assets<Asset>,
): boolean {
  const { photo, logo, family } = assets
  const hasPhoto = Boolean(photo && index === 0)
  if (PHOTO_LAYOUTS.has(plan.layout) && plan.layout !== 'framed-photo' && hasPhoto) return false

  const { width: w, height: h } = ARTBOARD_DIMENSIONS[input.aspect]
  const min = Math.min(w, h)
  const wide = w > h
  const bg = normalizeHex(input.palette.background)
  const ink = readable(bg, normalizeHex(input.palette.ink))
  const accent = readable(bg, normalizeHex(input.palette.accent))
  const muted = hexToRgba(ink, 0.64)
  const hair = hexToRgba(ink, 0.14)
  const tint = hexToRgba(normalizeHex(input.palette.accent), luminance(bg) > 0.179 ? 0.09 : 0.16)
  const weight = input.headlineWeight || 700
  const pad = Math.round(min * 0.074)
  const footerY = h - pad * 0.98
  const safeBottom = footerY - pad * 0.55
  const innerW = w - 2 * pad
  const slide = input.slides[index] || input.slides[0] || { headline: '', body: '' }
  const headline = (slide.headline || '').trim()
  const body = (slide.body || '').trim()
  const count = input.slides.length
  ctx.textBaseline = 'top'
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)

  const text = (value: string, x: number, y: number, size: number, maxW: number, color: string, opts: { weight?: number; leading?: number; maxH?: number; balance?: boolean } = {}) => {
    const block = measureBlock(ctx, value, family, opts.weight ?? 400, size, maxW, opts.maxH ?? h, opts.leading ?? 1.3, opts.balance ?? true)
    drawLines(ctx, block.lines, family, opts.weight ?? 400, block.size, x, y, maxW, opts.leading ?? 1.3, color)
    return block
  }
  const fit = (value: string, size: number, maxW: number, maxH: number, opts: { weight?: number; leading?: number } = {}) =>
    measureBlock(ctx, value, family, opts.weight ?? 400, size, maxW, maxH, opts.leading ?? 1.3, true)
  const rule = (x: number, y: number, length: number, color = hair, thickness = Math.max(1, Math.round(min / 900))) => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, length, thickness)
  }
  const label = (value: string, x: number, y: number, color: string, maxW = innerW) => {
    const size = Math.round(min * 0.024)
    ctx.font = 700 + ' ' + size + 'px ' + family
    ctx.fillStyle = color
    ctx.fillText(value.toUpperCase().slice(0, 48), x, y, maxW)
    return size
  }
  const eyebrow = () => plan.eyebrow ? label(plan.eyebrow, pad, pad, accent) + pad * 0.5 : 0
  const headlineBlock = (top: number, bottom: number, start: number, bottomAlign: boolean) => {
    const block = fit(headline, start, innerW * (wide ? 0.8 : 0.94), bottom - top, { weight, leading: 1.04 })
    const y = bottomAlign ? bottom - block.height : top
    drawLines(ctx, block.lines, family, weight, block.size, pad, y, innerW, 1.04, ink)
    return { y, height: block.height }
  }

  // Footer: the brand mark on the left, the slide count on the right.
  const footer = (cue?: 'swipe') => {
    if (logo) {
      const ratio = Math.min(pad * 2.27 / logo.width, pad * 0.47 / logo.height)
      ctx.drawImage(logo, pad, footerY, logo.width * ratio, logo.height * ratio)
    } else if (input.brandName) {
      ctx.fillStyle = hexToRgba(ink, 0.82)
      ctx.font = 700 + ' ' + Math.round(pad * 0.25) + 'px ' + family
      ctx.fillText(input.brandName, pad, footerY + pad * 0.12, pad * 3)
    }
    const size = Math.round(min * 0.022)
    ctx.font = 700 + ' ' + size + 'px ' + family
    const right = w - pad
    if (cue === 'swipe') {
      const word = 'Swipe'
      const arrow = size * 1.6
      const textW = ctx.measureText(word).width
      ctx.fillStyle = accent
      ctx.fillText(word, right - arrow - size * 0.6 - textW, footerY + pad * 0.12)
      const ay = footerY + pad * 0.12 + size * 0.55
      ctx.strokeStyle = accent
      ctx.lineWidth = Math.max(2, size * 0.1)
      ctx.beginPath()
      ctx.moveTo(right - arrow, ay)
      ctx.lineTo(right, ay)
      ctx.moveTo(right - size * 0.5, ay - size * 0.45)
      ctx.lineTo(right, ay)
      ctx.lineTo(right - size * 0.5, ay + size * 0.45)
      ctx.stroke()
    } else if (count > 1) {
      const pager = String(index + 1).padStart(2, '0') + ' / ' + String(count).padStart(2, '0')
      ctx.fillStyle = muted
      ctx.fillText(pager, right - ctx.measureText(pager).width, footerY + pad * 0.12)
    }
  }

  const layout: DesignLayout = PHOTO_LAYOUTS.has(plan.layout) && !(plan.layout === 'framed-photo' && hasPhoto)
    ? (index === 0 && count > 1 ? 'cover' : 'statement') : plan.layout

  if (layout === 'cover' || layout === 'statement') {
    const top = pad + eyebrow()
    const bodyBlock = body ? fit(body, Math.round(min * 0.034), innerW * 0.86, h * 0.2) : null
    const bottom = safeBottom - (bodyBlock ? bodyBlock.height + pad * 0.45 : 0)
    const start = Math.round(min * (layout === 'cover' ? 0.112 : 0.094))
    const area = Math.max(h * 0.3, top + pad)
    const block = headlineBlock(area, bottom, start, true)
    rule(pad, block.y - pad * 0.42, Math.round(pad * 0.7), accent, Math.max(3, Math.round(min / 260)))
    if (bodyBlock) drawLines(ctx, bodyBlock.lines, family, 400, bodyBlock.size, pad, bottom + pad * 0.45, innerW * 0.86, 1.3, muted)
    footer(layout === 'cover' && count > 1 ? 'swipe' : undefined)
    return true
  }

  if (layout === 'editorial-card') {
    const cardTop = pad
    const cardH = safeBottom - cardTop
    const cardRadius = Math.round(pad * 0.36)
    const inset = Math.round(pad * 0.65)
    roundRectPath(ctx, pad, cardTop, innerW, cardH, cardRadius)
    ctx.fillStyle = tint
    ctx.fill()
    ctx.strokeStyle = hair
    ctx.lineWidth = Math.max(1.5, Math.round(min / 700))
    ctx.stroke()
    // Brand accent bar along top inside the card
    rule(pad + inset, cardTop + inset, Math.round(innerW * 0.24), accent, Math.max(5, Math.round(min / 180)))
    let curY = cardTop + inset + Math.round(pad * 0.45)
    if (plan.eyebrow) {
      curY += label(plan.eyebrow, pad + inset, curY, accent, innerW - inset * 2) + Math.round(pad * 0.4)
    } else if (count > 1) {
      curY += label(`Point ${String(index + 1).padStart(2, '0')}`, pad + inset, curY, accent, innerW - inset * 2) + Math.round(pad * 0.4)
    }
    const cardInnerW = innerW - inset * 2
    const head = text(headline, pad + inset, curY, Math.round(min * 0.076), cardInnerW, ink, {
      weight, leading: 1.06, maxH: (cardTop + cardH - inset - curY) * (body ? 0.56 : 0.92),
    })
    if (body) {
      const divY = curY + head.height + Math.round(pad * 0.45)
      rule(pad + inset, divY, cardInnerW, hair)
      text(body, pad + inset, divY + Math.round(pad * 0.4), Math.round(min * 0.036), cardInnerW, muted, {
        leading: 1.34, maxH: Math.max(60, cardTop + cardH - inset - (divY + Math.round(pad * 0.4))),
      })
    }
    footer()
    return true
  }

  if (layout === 'split-text') {
    const railW = Math.max(6, Math.round(min / 150))
    const textX = pad + railW + Math.round(pad * 0.4)
    const textW = w - pad - textX
    const topBandTop = pad
    const bandSplitY = Math.round(topBandTop + (safeBottom - topBandTop) * (body ? 0.56 : 0.78))
    // Left accent rail next to the headline
    ctx.fillStyle = accent
    ctx.fillRect(pad, topBandTop, railW, bandSplitY - topBandTop - Math.round(pad * 0.35))
    let curY = topBandTop
    if (plan.eyebrow) {
      curY += label(plan.eyebrow, textX, curY, accent, textW) + Math.round(pad * 0.38)
    }
    text(headline, textX, curY, Math.round(min * 0.08), textW, ink, {
      weight, leading: 1.05, maxH: Math.max(80, bandSplitY - curY - Math.round(pad * 0.45)),
    })
    // Lower editorial note strip
    rule(pad, bandSplitY, innerW, accent, Math.max(2, Math.round(min / 420)))
    if (body) {
      const noteTop = bandSplitY + Math.round(pad * 0.45)
      text(body, pad, noteTop, Math.round(min * 0.038), innerW * 0.92, ink, {
        leading: 1.32, maxH: Math.max(60, safeBottom - noteTop),
      })
    }
    footer()
    return true
  }

  if (layout === 'big-number') {
    const top = pad + eyebrow()
    const figure = plan.figure || leadingFigure(headline)
    const rest = figure && headline.startsWith(figure) ? headline.slice(figure.length).replace(/^[\s,.:]+/, '') : headline
    const figBlock = fit(figure, Math.round(min * (wide ? 0.26 : 0.32)), innerW, h * (wide ? 0.42 : 0.34), { weight, leading: 0.95 })
    const figY = Math.max(top, h * (wide ? 0.12 : 0.16))
    drawLines(ctx, figBlock.lines, family, weight, figBlock.size, pad, figY, innerW, 0.95, accent)
    const lineY = figY + figBlock.height + pad * 0.35
    rule(pad, lineY, innerW)
    const labelBlock = text(rest, pad, lineY + pad * 0.5, Math.round(min * 0.074), innerW * 0.9, ink,
      { weight, leading: 1.08, maxH: (safeBottom - lineY) * (body ? 0.55 : 0.9) })
    if (body) text(body, pad, lineY + pad * 0.5 + labelBlock.height + pad * 0.35, Math.round(min * 0.033), innerW * 0.86, muted,
      { maxH: safeBottom - (lineY + pad * 0.85 + labelBlock.height) })
    footer()
    return true
  }

  if (layout === 'quote') {
    const top = pad + eyebrow()
    const markSize = Math.round(min * 0.24)
    const quote = headline.replace(/^\s*[“"']+|[”"']+\s*$/gu, '')
    const attribution = plan.attribution || (body.length <= 60 ? body : '')
    const tail = attribution ? pad * 1.5 : 0
    const quoteBlock = fit(quote, Math.round(min * 0.082), innerW * 0.92, safeBottom - top - markSize * 0.62 - tail, { leading: 1.14 })
    const total = markSize * 0.62 + quoteBlock.height + tail
    const start = Math.max(top, top + (safeBottom - top - total) * 0.42)
    ctx.font = weight + ' ' + markSize + 'px ' + family
    ctx.fillStyle = accent
    ctx.fillText('“', pad - markSize * 0.04, start - markSize * 0.1)
    const qTop = start + markSize * 0.62
    drawLines(ctx, quoteBlock.lines, family, 400, quoteBlock.size, pad, qTop, innerW * 0.92, 1.14, ink)
    if (attribution) {
      const ay = qTop + quoteBlock.height + pad * 0.6
      rule(pad, ay, Math.round(pad * 0.7), accent, Math.max(2, Math.round(min / 400)))
      label(attribution, pad, ay + pad * 0.3, muted)
    } else if (body) {
      text(body, pad, qTop + quoteBlock.height + pad * 0.5, Math.round(min * 0.034), innerW * 0.86, muted, { maxH: safeBottom - qTop - quoteBlock.height - pad * 0.5 })
    }
    footer()
    return true
  }

  if (layout === 'comparison' && plan.left && plan.right) {
    const top = pad + eyebrow()
    const head = text(headline, pad, top, Math.round(min * 0.078), innerW, ink, { weight, leading: 1.04, maxH: h * 0.28 })
    const gap = Math.round(pad * 0.4)
    const colTop = top + head.height + pad * 0.8
    const colW = (innerW - gap) / 2
    const inset = Math.round(pad * 0.45)
    const radius = Math.round(pad * 0.32)
    const columns: [LayoutColumn, boolean][] = [[plan.left, false], [plan.right, true]]
    // Measure first: the boxes take the height their words need, never a stretched empty panel.
    let pointSize = Math.round(min * (wide ? 0.034 : 0.044))
    const measure = (size: number) => columns.map(([column]) => column.points.slice(0, 4).reduce((sum, point) =>
      sum + fit(point, size, colW - inset * 2 - size * 0.9, h, { leading: 1.22 }).height + size * 0.7, 0))
    while (pointSize > 22 && Math.max(...measure(pointSize)) + inset * 2.6 + min * 0.03 > safeBottom - colTop) pointSize -= 2
    const titleSize = Math.round(min * 0.024)
    const boxH = Math.min(safeBottom - colTop, Math.max(...measure(pointSize)) + titleSize + inset * 2.6)
    const boxY = safeBottom - boxH
    columns.forEach(([column, strong], i) => {
      const x = pad + i * (colW + gap)
      roundRectPath(ctx, x, boxY, colW, boxH, radius)
      if (strong) { ctx.fillStyle = tint; ctx.fill() } else { ctx.strokeStyle = hair; ctx.lineWidth = Math.max(1, min / 700); ctx.stroke() }
      label(column.title, x + inset, boxY + inset, strong ? accent : muted, colW - inset * 2)
      let py = boxY + inset + titleSize + inset * 0.9
      for (const point of column.points.slice(0, 4)) {
        const dot = Math.max(6, Math.round(pointSize * 0.26))
        ctx.fillStyle = strong ? accent : hexToRgba(ink, 0.3)
        ctx.fillRect(x + inset, py + pointSize * 0.42, dot, dot)
        const block = text(point, x + inset + pointSize * 0.9, py, pointSize, colW - inset * 2 - pointSize * 0.9, strong ? ink : muted,
          { leading: 1.22, maxH: boxY + boxH - inset - py })
        py += block.height + pointSize * 0.7
      }
    })
    footer()
    return true
  }

  if ((layout === 'steps' || layout === 'list') && plan.items?.length) {
    const top = pad + eyebrow()
    const head = text(headline, pad, top, Math.round(min * 0.078), innerW, ink, { weight, leading: 1.04, maxH: h * 0.28 })
    const items = plan.items.slice(0, 6)
    const listTop = top + head.height + pad * 0.8
    const markW = (size: number) => layout === 'steps' ? size * 2.1 : size * 0.9
    const rowHeights = (size: number) => items.map(item =>
      fit(item, size, innerW - markW(size), h, { leading: 1.2 }).height + size * 1.25)
    let size = Math.round(min * (wide ? 0.042 : 0.054))
    while (size > 22 && rowHeights(size).reduce((a, b) => a + b, 0) > safeBottom - listTop) size -= 2
    const heights = rowHeights(size)
    let y = safeBottom - heights.reduce((a, b) => a + b, 0)
    items.forEach((item, i) => {
      rule(pad, y, innerW)
      const ty = y + size * 0.62
      if (layout === 'steps') {
        ctx.font = weight + ' ' + size + 'px ' + family
        ctx.fillStyle = accent
        ctx.fillText(String(i + 1).padStart(2, '0'), pad, ty)
      } else {
        const square = Math.max(7, Math.round(size * 0.3))
        ctx.fillStyle = accent
        ctx.fillRect(pad, ty + size * 0.36, square, square)
      }
      text(item, pad + markW(size), ty, size, innerW - markW(size), ink, { leading: 1.2, maxH: heights[i] })
      y += heights[i]
    })
    footer()
    return true
  }

  if (layout === 'stat-row' && plan.stats?.length) {
    const top = pad + eyebrow()
    const head = text(headline, pad, top, Math.round(min * 0.06), innerW, ink, { weight, leading: 1.06, maxH: h * 0.24 })
    const stats = plan.stats.slice(0, 3)
    const rowsTop = top + head.height + pad * 0.7
    const rowH = (safeBottom - rowsTop) / stats.length
    stats.forEach((stat, i) => {
      const y = rowsTop + i * rowH
      rule(pad, y, innerW)
      const value = fit(stat.value, Math.round(Math.min(min * 0.12, rowH * 0.6)), innerW * 0.46, rowH * 0.7, { weight, leading: 1 })
      drawLines(ctx, value.lines, family, weight, value.size, pad, y + rowH * 0.16, innerW * 0.46, 1, accent)
      text(stat.label, pad + innerW * 0.52, y + rowH * 0.2, Math.round(min * 0.032), innerW * 0.48, muted, { leading: 1.25, maxH: rowH * 0.7 })
    })
    footer()
    return true
  }

  if (layout === 'framed-photo' && photo) {
    const frameH = Math.round(h * (wide ? 0.58 : 0.54))
    const frameRadius = Math.round(pad * 0.32)
    const inset = Math.round(pad * 0.22)
    ctx.save()
    roundRectPath(ctx, pad, pad, innerW, frameH, frameRadius)
    ctx.fillStyle = hexToRgba(ink, luminance(bg) > 0.179 ? 0.04 : 0.06)
    ctx.fill()
    ctx.strokeStyle = hair
    ctx.lineWidth = Math.max(1, Math.round(min / 900))
    ctx.stroke()
    ctx.restore()
    contain(ctx, photo, pad + inset, pad + inset, innerW - inset * 2, frameH - inset * 2)
    let y = pad + frameH + pad * 0.55
    if (plan.eyebrow) y += label(plan.eyebrow, pad, y, accent) + pad * 0.35
    const head = text(headline, pad, y, Math.round(min * 0.066), innerW, ink, { weight, leading: 1.06, maxH: (safeBottom - y) * (body ? 0.62 : 1) })
    if (body) text(body, pad, y + head.height + pad * 0.3, Math.round(min * 0.032), innerW * 0.9, muted, { maxH: safeBottom - y - head.height - pad * 0.3 })
    footer()
    return true
  }

  if (layout === 'closing') {
    const top = pad + eyebrow()
    const rawCta = (plan.cta || input.cta || '').trim()
    const cta = isFakeExploreCta(rawCta) ? '' : rawCta
    const tailReserve = (body ? h * 0.14 : 0) + (cta ? pad * 1.1 : 0)
    const bottom = safeBottom - tailReserve
    const block = headlineBlock(Math.max(top, h * 0.24), bottom, Math.round(min * 0.084), true)
    rule(pad, block.y - pad * 0.42, Math.round(pad * 1.1), accent, Math.max(4, Math.round(min / 240)))
    let nextY = block.y + block.height + pad * 0.45
    if (body) {
      const b = text(body, pad, nextY, Math.round(min * 0.035), innerW * 0.88, muted, { maxH: Math.max(60, safeBottom - nextY - (cta ? pad * 0.8 : 0)) })
      nextY += b.height + pad * 0.4
    }
    if (cta) {
      text(cta, pad, Math.min(nextY, safeBottom - pad * 0.55), Math.round(min * 0.034), innerW * 0.88, accent, { weight: 700, leading: 1.2, maxH: pad * 0.9 })
    }
    footer()
    return true
  }

  // A plan without the content its layout needs is set as a statement.
  return drawPlannedSlide(ctx, input, index, { ...plan, layout: index === 0 && count > 1 ? 'cover' : 'statement' }, assets)
}
