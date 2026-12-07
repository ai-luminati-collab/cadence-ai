import { ARTBOARD_DIMENSIONS } from './code-visual-utils'
import type { PostDesign } from './post-design'

type Picture = { width: number; height: number }
export type DrawingContext<Asset extends Picture> = Pick<CanvasRenderingContext2D,
  'arc' | 'beginPath' | 'clip' | 'createLinearGradient' | 'ellipse' | 'fill' | 'fillRect' | 'fillStyle' | 'fillText' |
  'font' | 'globalAlpha' | 'lineWidth' | 'measureText' | 'rect' | 'restore' | 'save' | 'stroke' | 'strokeStyle' | 'textBaseline'
> & { drawImage(image: Asset, x: number, y: number, width: number, height: number): void }

function contain<Asset extends Picture>(ctx: DrawingContext<Asset>, img: Asset, x: number, y: number, w: number, h: number) {
  const scale = Math.min(w / img.width, h / img.height)
  ctx.drawImage(img, x + (w - img.width * scale) / 2, y + (h - img.height * scale) / 2, img.width * scale, img.height * scale)
}

function normalizeHex(hex: string) {
  const clean = (hex || '').trim()
  if (/^#[a-f0-9]{6}$/i.test(clean)) return clean
  if (/^#[a-f0-9]{3}$/i.test(clean)) return '#' + [...clean.slice(1)].map(c => c + c).join('')
  return '#141518'
}

function hexToRgba(hex: string, alpha: number) {
  const full = normalizeHex(hex)
  const r = parseInt(full.slice(1, 3), 16)
  const g = parseInt(full.slice(3, 5), 16)
  const b = parseInt(full.slice(5, 7), 16)
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`
}

function luminance(hex: string) {
  const full = normalizeHex(hex)
  const channels = [1, 3, 5].map(i => parseInt(full.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
}

function readable(bg: string, ink: string) {
  const values = [luminance(bg), luminance(ink)].sort((a, b) => a - b)
  return (values[1] + 0.05) / (values[0] + 0.05) >= 4.5 ? ink : luminance(bg) > 0.179 ? '#111111' : '#ffffff'
}

function crop<Asset extends Picture>(ctx: DrawingContext<Asset>, img: Asset, x: number, y: number, w: number, h: number, focusX = .5) {
  const scale = Math.max(w / img.width, h / img.height)
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.drawImage(img, x + (w - img.width * scale) * focusX, y + (h - img.height * scale) / 2, img.width * scale, img.height * scale)
  ctx.restore()
}

function wrapLines(ctx: Pick<CanvasRenderingContext2D, 'measureText'>, text: string, width: number, balance: boolean) {
  const greedy = (maxW: number) => {
    const lines: string[] = []
    for (const paragraph of text.split('\n')) {
      const words = paragraph.trim().split(/\s+/u).filter(Boolean)
      if (!words.length) continue
      let line = ''
      for (const word of words) {
        const next = line ? line + ' ' + word : word
        if (ctx.measureText(next).width <= maxW) { line = next; continue }
        if (line) lines.push(line)
        line = ''
        for (const char of word) {
          if (line && ctx.measureText(line + char).width > maxW) { lines.push(line); line = '' }
          line += char
        }
      }
      if (line) lines.push(line)
    }
    return lines
  }
  const base = greedy(width)
  if (!balance || base.length < 2) return base
  const last = base[base.length - 1]
  // Avoid awkward single-word orphan lines by gently tightening line width when line count stays equal.
  if (last.split(/\s+/u).length === 1 && ctx.measureText(last).width < width * 0.42) {
    for (const factor of [0.88, 0.80, 0.74]) {
      const balanced = greedy(width * factor)
      if (balanced.length === base.length) {
        const balancedLast = balanced[balanced.length - 1]
        if (balancedLast.split(/\s+/u).length >= 2 || ctx.measureText(balancedLast).width >= width * 0.35) {
          return balanced
        }
      }
    }
  }
  return base
}

function measureBlock(
  ctx: Pick<CanvasRenderingContext2D, 'font' | 'measureText'>,
  text: string, family: string, weight: number, startSize: number,
  width: number, maxHeight: number, leading: number, balance: boolean,
) {
  let size = startSize
  ctx.font = weight + ' ' + size + 'px ' + family
  let lines = wrapLines(ctx, text, width, balance)
  while (size > 20 && lines.length * size * leading > maxHeight) {
    size -= 2
    ctx.font = weight + ' ' + size + 'px ' + family
    lines = wrapLines(ctx, text, width, balance)
  }
  const count = Math.max(1, Math.floor(maxHeight / (size * leading)))
  if (lines.length > count) lines[count - 1] = lines[count - 1].replace(/.{0,2}$/u, '…')
  const visible = lines.slice(0, count)
  return { size, lines: visible, height: visible.length * size * leading }
}

function drawLines<Asset extends Picture>(
  ctx: DrawingContext<Asset>,
  lines: string[],
  family: string,
  weight: number,
  size: number,
  x: number,
  y: number,
  width: number,
  leading: number,
  color: string,
) {
  ctx.font = weight + ' ' + size + 'px ' + family
  ctx.fillStyle = color
  lines.forEach((line, i) => ctx.fillText(line, x, y + i * size * leading, width))
}

export function drawPostPicture<Asset extends { width: number; height: number }>(
  ctx: DrawingContext<Asset>, input: PostDesign, index: number,
  { photo, logo, family }: { photo?: Asset; logo?: Asset; family: string },
) {
  const { width: w, height: h } = ARTBOARD_DIMENSIONS[input.aspect]
  const background = normalizeHex(input.palette.background)
  const accent = normalizeHex(input.palette.accent)
  const ink = normalizeHex(input.palette.ink)
  const pad = Math.round(Math.min(w, h) * 0.074)
  const textInk = readable(background, ink)
  const accentInk = readable(background, accent)
  const darkSurface = luminance(background) <= 0.179
  const isWide = w > h
  const slide = input.slides[index] || input.slides[0] || { headline: '', body: '' }
  const { headline: original, body = '' } = slide
  let headline = original || ''
  ctx.textBaseline = 'top'
  const close = index > 0 && index === input.slides.length - 1
  const cover = Boolean(index === 0 && photo)
  const layout = input.placement?.layout || 'bottom-band'
  const space = input.placement?.textSpace || ''
  const footerY = h - pad * .98
  const safeBottom = footerY - pad * 0.45

  let x = pad
  let footerX = pad
  let y = h * (isWide ? .22 : .28)
  let textWidth = w - 2 * pad
  let textHeight = safeBottom - y
  let alignBottom = false
  let drawTopHairline = false
  let bigFigure = ''
  let figSize = 0

  ctx.fillStyle = background
  ctx.fillRect(0, 0, w, h)

  if (cover && photo && input.keepPhotoIntact) {
    const top = layout === 'top-left' || layout !== 'bottom-band' && /\b(?:top|upper)\b/i.test(space)
    const split = layout === 'split' && w >= h
    const right = /\bright\b/i.test(space)
    const panelWidth = split ? w * .48 : w
    const panelHeight = split ? h : h * .50 - (top ? pad : 0)
    const panelX = split && !right ? w - panelWidth : 0
    const panelY = !split && top ? h - panelHeight - pad : 0
    contain(ctx, photo, panelX, panelY, panelWidth, panelHeight)
    if (split && right) {
      x = w * .48 + pad
      footerX = x
    }
    y = split ? h * .22 : top ? pad : h * .55
    textWidth = split ? w * .52 - pad * 1.7 : textWidth
    textHeight = Math.min(safeBottom - y, split ? h * .55 : h * .34)
    drawTopHairline = true
  } else if (cover && photo) {
    const right = /\bright\b/i.test(space)
    const top = layout === 'top-left' || layout !== 'bottom-band' && /\b(?:top|upper)\b/i.test(space)
    if (layout === 'split') {
      const panel = w * .46
      crop(ctx, photo, right ? 0 : panel, 0, w - panel, h, right ? .38 : .62)
      ctx.fillStyle = background
      ctx.fillRect(right ? w - panel : 0, 0, panel, h)
      ctx.fillStyle = hexToRgba(accentInk, 0.28)
      ctx.fillRect(right ? w - panel : panel - 1, 0, 1, h)
      x = right ? w - panel + pad : pad
      footerX = x
      y = h * .22
      textWidth = panel - 1.75 * pad
      textHeight = Math.min(safeBottom - y, h * .52)
      drawTopHairline = true
    } else {
      crop(ctx, photo, 0, 0, w, h)
      const isBigNum = layout === 'big-number'
      const scrimSpan = top
        ? (isWide ? h * .60 : h * .52)
        : (isBigNum ? (isWide ? h * .68 : h * .58) : (isWide ? h * .64 : h * .54))
      const fade = top
        ? ctx.createLinearGradient(0, 0, 0, scrimSpan)
        : ctx.createLinearGradient(0, h, 0, h - scrimSpan)
      fade.addColorStop(0, hexToRgba(background, 0.92))
      fade.addColorStop(0.48, hexToRgba(background, 0.72))
      fade.addColorStop(0.80, hexToRgba(background, 0.26))
      fade.addColorStop(1, hexToRgba(background, 0))
      ctx.fillStyle = fade
      ctx.fillRect(0, top ? 0 : h - scrimSpan, w, scrimSpan)

      if (top) {
        // Gentle footer scrim only in the bottom strip so the logo stays legible without a box.
        const footFade = ctx.createLinearGradient(0, h, 0, h - pad * 2.2)
        footFade.addColorStop(0, hexToRgba(background, 0.62))
        footFade.addColorStop(1, hexToRgba(background, 0))
        ctx.fillStyle = footFade
        ctx.fillRect(0, h - pad * 2.2, w, pad * 2.2)
        y = pad * 0.95
        textWidth = Math.min(w - 2 * pad, w * 0.84)
        textHeight = h * (isWide ? .44 : .36)
      } else {
        alignBottom = true
        textWidth = Math.min(w - 2 * pad, w * (isWide ? 0.80 : 0.88))
        textHeight = h * (isWide ? .44 : .36)
        y = safeBottom - textHeight
      }

      if (isBigNum) {
        const figure = headline.match(/^([\d,.]+(?:%|×|\+)?)(?:\s+|$)/u)
        if (figure) {
          bigFigure = figure[1]
          figSize = Math.round(Math.min(w, h) * .115)
          headline = headline.slice(figure[0].length)
        }
      }
      if (layout === 'quote') {
        headline = '“' + headline.replace(/^[“"]|[”"]$/gu, '') + '”'
      }
    }
  } else {
    // Editorial slide system (Skill 05): clean tonal surface, consistent margins, zero overlapping circles.
    const wash = ctx.createLinearGradient(0, 0, w, h)
    wash.addColorStop(0, hexToRgba(accent, 0))
    wash.addColorStop(0.65, hexToRgba(accent, 0))
    wash.addColorStop(1, hexToRgba(accent, darkSurface ? 0.09 : 0.14))
    ctx.fillStyle = wash
    ctx.fillRect(0, 0, w, h)

    // Subtle editorial frame line around the outer perimeter (generous clearance from type and footer).
    ctx.strokeStyle = hexToRgba(textInk, 0.11)
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.rect(pad * 0.42, pad * 0.42, w - pad * 0.84, h - pad * 0.84)
    ctx.stroke()

    if (close) {
      drawTopHairline = true
      y = h * (isWide ? .26 : .34)
      textWidth = Math.min(w - 2 * pad, w * 0.82)
      textHeight = safeBottom - y
    } else if (index > 0 && index % 3 === 1) {
      const numSize = Math.round(Math.min(w, h) * (isWide ? .17 : .19))
      ctx.fillStyle = hexToRgba(accentInk, 0.22)
      ctx.font = '700 ' + numSize + 'px ' + family
      ctx.fillText(String(index).padStart(2, '0'), pad, pad * 0.95)
      y = Math.max(h * .38, pad * 0.95 + numSize * 1.1)
      textWidth = Math.min(w - 2 * pad, w * 0.84)
      textHeight = safeBottom - y
    } else if (index > 0 && index % 3 === 2 && photo) {
      const splitX = Math.round(w * .60)
      if (input.keepPhotoIntact) contain(ctx, photo, splitX, 0, w - splitX, h)
      else crop(ctx, photo, splitX, 0, w - splitX, h)
      ctx.fillStyle = hexToRgba(textInk, 0.18)
      ctx.fillRect(splitX, 0, 1, h)
      drawTopHairline = true
      textWidth = splitX - 1.75 * pad
      y = h * .24
      textHeight = Math.min(safeBottom - y, h * .52)
    } else {
      drawTopHairline = true
      y = h * (isWide ? .24 : .29)
      textWidth = Math.min(w - 2 * pad, w * 0.84)
      textHeight = safeBottom - y
    }
  }

  const supporting = close && input.cta ? input.cta : body
  const headlineStartSize = Math.min(104, Math.round(Math.min(w, h) * (cover && layout === 'big-number' ? .096 : isWide ? .084 : .080)))
  const bodySize = Math.round(Math.min(w, h) * (isWide ? .034 : .032))
  const gap = Math.round(pad * .24)

  const figBlockH = bigFigure ? Math.round(figSize * 1.05) : 0
  const remainingHeight = Math.max(80, textHeight - figBlockH)
  const headlineMaxH = remainingHeight * (supporting ? .66 : .94)
  const measuredHeadline = headline
    ? measureBlock(ctx, headline, family, 700, headlineStartSize, textWidth, headlineMaxH, 1.08, true)
    : { size: headlineStartSize, lines: [], height: 0 }
  const measuredBody = supporting
    ? measureBlock(ctx, supporting, family, close ? 700 : 400, bodySize, textWidth, Math.max(48, remainingHeight - measuredHeadline.height - gap), 1.34, true)
    : null
  const totalBlockH = figBlockH + measuredHeadline.height + (measuredBody ? gap + measuredBody.height : 0)

  if (alignBottom) {
    y = Math.max(pad, safeBottom - totalBlockH)
  }

  if (drawTopHairline) {
    ctx.fillStyle = hexToRgba(accentInk, 0.72)
    ctx.fillRect(x, y - Math.round(pad * .28), Math.round(pad * .52), 2)
  }

  if (bigFigure) {
    ctx.fillStyle = accentInk
    ctx.font = '700 ' + figSize + 'px ' + family
    ctx.fillText(bigFigure, x, y, textWidth)
  }
  const headlineY = y + figBlockH
  if (measuredHeadline.lines.length) {
    drawLines(ctx, measuredHeadline.lines, family, 700, measuredHeadline.size, x, headlineY, textWidth, 1.08, textInk)
  }
  if (measuredBody) {
    const bodyColor = close ? accentInk : hexToRgba(textInk, 0.84)
    drawLines(ctx, measuredBody.lines, family, close ? 700 : 400, measuredBody.size, x, headlineY + measuredHeadline.height + gap, textWidth, 1.34, bodyColor)
  }

  // Clean logo or refined wordmark anchored in the safe bottom margin aligned with the text panel (no opaque box behind it).
  if (logo) {
    const ratio = Math.min(pad * 2.27 / logo.width, pad * .47 / logo.height)
    ctx.drawImage(logo, footerX, footerY, logo.width * ratio, logo.height * ratio)
  } else if (input.brandName) {
    ctx.fillStyle = hexToRgba(textInk, 0.78)
    ctx.font = '700 ' + Math.round(pad * .25) + 'px ' + family
    ctx.fillText(input.brandName, footerX, footerY + pad * .12, pad * 2.5)
  }
}
