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

function luminance(hex: string) {
  const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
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

function block(ctx: Pick<CanvasRenderingContext2D, 'font' | 'measureText' | 'fillText'>, text: string, family: string, weight: number, size: number,
  x: number, y: number, width: number, maxHeight: number, leading: number) {
  const wrap = () => {
    ctx.font = weight + ' ' + size + 'px ' + family
    const lines: string[] = []
    for (const paragraph of text.split('\n')) {
      let line = ''
      for (const word of paragraph.trim().split(/\s+/u)) {
        const next = line ? line + ' ' + word : word
        if (ctx.measureText(next).width <= width) { line = next; continue }
        if (line) lines.push(line)
        line = ''
        for (const char of word) {
          if (line && ctx.measureText(line + char).width > width) { lines.push(line); line = '' }
          line += char
        }
      }
      lines.push(line)
    }
    return lines
  }
  let lines = wrap()
  while (size > 20 && lines.length * size * leading > maxHeight) { size -= 2; lines = wrap() }
  const count = Math.max(1, Math.floor(maxHeight / (size * leading)))
  if (lines.length > count) lines[count - 1] = lines[count - 1].replace(/.{0,2}$/u, '…')
  lines.slice(0, count).forEach((line, i) => ctx.fillText(line, x, y + i * size * leading, width))
  return Math.min(lines.length, count) * size * leading
}

export function drawPostPicture<Asset extends { width: number; height: number }>(
  ctx: DrawingContext<Asset>, input: PostDesign, index: number,
  { photo, logo, family }: { photo?: Asset; logo?: Asset; family: string },
) {
  const { width: w, height: h } = ARTBOARD_DIMENSIONS[input.aspect]
  const { background, accent, ink } = input.palette
  const pad = Math.round(Math.min(w, h) * 0.074)
  const textInk = readable(background, ink)
  const { headline: original, body = '' } = input.slides[index]
  let headline = original
  ctx.textBaseline = 'top'
  const close = index > 0 && index === input.slides.length - 1
  const cover = index === 0 && photo
  const layout = input.placement?.layout || 'bottom-band'
  const space = input.placement?.textSpace || ''
  let x = pad, y = h * .29, textWidth = w - 2 * pad, textHeight = h * .4
  ctx.fillStyle = background
  ctx.fillRect(0, 0, w, h)
  if (cover && input.keepPhotoIntact) {
    const top = layout === 'top-left' || layout !== 'bottom-band' && /\b(?:top|upper)\b/i.test(space)
    const split = layout === 'split' && w >= h
    const right = /\bright\b/i.test(space)
    const panelWidth = split ? w * .48 : w
    const panelHeight = split ? h : h * .50 - (top ? pad : 0)
    const panelX = split && !right ? w - panelWidth : 0
    const panelY = !split && top ? h - panelHeight - pad : 0
    contain(ctx, photo, panelX, panelY, panelWidth, panelHeight)
    if (split && right) x = w * .48 + pad
    y = split ? h * .22 : top ? pad : h * .55
    textWidth = split ? w * .52 - pad * 1.7 : textWidth
    textHeight = split ? h * .55 : h * .34
  } else if (cover) {
    crop(ctx, photo, 0, 0, w, h)
    const right = /\bright\b/i.test(space)
    const top = layout === 'top-left' || layout !== 'bottom-band' && /\b(?:top|upper)\b/i.test(space)
    if (layout === 'split') {
      const panel = w * .54
      crop(ctx, photo, right ? 0 : panel, 0, w - panel, h, right ? .38 : .62)
      ctx.fillRect(right ? w - panel : 0, 0, panel, h)
      x = right ? w - panel + pad : pad
      y = h * .23
      textWidth = panel - 1.65 * pad
      textHeight = h * .51
    } else {
      const edge = top ? 0 : h
      const fade = ctx.createLinearGradient(0, edge, 0, top ? h * .74 : h * .22)
      fade.addColorStop(0, background)
      fade.addColorStop(.66, background + 'f0')
      fade.addColorStop(1, background + '00')
      ctx.fillStyle = fade
      ctx.fillRect(0, 0, w, h)
      y = top ? pad : h * .59
      textHeight = h * (top ? .41 : .28)
      if (layout === 'big-number') {
        const figure = headline.match(/^([\d,.]+(?:%|×)?)(?:\s+|$)/u)
        if (figure) {
          ctx.fillStyle = readable(background, accent)
          ctx.font = '700 ' + Math.round(Math.min(w, h) * .12) + 'px ' + family
          ctx.fillText(figure[1], x, y - pad * .18)
          y += Math.min(w, h) * .121
          textHeight -= Math.min(w, h) * .121
          headline = headline.slice(figure[0].length)
        }
      }
      if (layout === 'quote') headline = '“' + headline.replace(/^[“"]|[”"]$/gu, '') + '”'
    }
  } else {
    const gradient = ctx.createLinearGradient(w * .32, h * .46, w, h)
    gradient.addColorStop(0, background)
    gradient.addColorStop(1, accent)
    ctx.globalAlpha = .28
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, w, h)
    ctx.globalAlpha = 1
    ctx.fillStyle = accent
    if (close) {
      ctx.beginPath()
      ctx.ellipse(w, h * .2, w * .31, h * .19, -.45, 0, 2 * Math.PI)
      ctx.fill()
      y = h * .39
      textWidth *= .89
    } else if (index % 3 === 1) {
      ctx.font = '700 ' + Math.round(Math.min(w, h) * .29) + 'px ' + family
      ctx.fillText(String(index).padStart(2, '0'), pad * .86, h * .105)
      y = h * .42
    } else if (index % 3 === 2 && photo) {
      if (input.keepPhotoIntact) contain(ctx, photo, w * .63, 0, w * .37, h)
      else crop(ctx, photo, w * .63, 0, w * .37, h)
      textWidth = w * .63 - 1.7 * pad
      y = h * .25
      textHeight = h * .49
    } else {
      ctx.strokeStyle = accent
      ctx.lineWidth = pad * .11
      for (const scale of [.34, .47]) {
        ctx.beginPath()
        ctx.arc(w, h * -.04, w * scale, 0, Math.PI * 2)
        ctx.stroke()
      }
      y = h * .36
      textWidth *= .88
    }
  }

  ctx.fillStyle = readable(background, accent)
  ctx.fillRect(x, y, pad * .64, Math.round(pad * .075))
  y += pad * .41
  ctx.fillStyle = textInk
  const size = Math.min(115, Math.min(w, h) * (cover && layout === 'big-number' ? .109 : .087))
  const gap = pad * .23
  const used = block(ctx, headline, family, 700, size, x, y, textWidth, textHeight * (body ? .68 : .94), 1.05)
  if (body || close && input.cta) {
    const supporting = close && input.cta ? input.cta : body
    block(ctx, supporting, family, close ? 700 : 400, Math.min(w, h) * .034, x, y + used + gap, textWidth,
      Math.max(48, textHeight - used - gap), 1.27)
  }

  ctx.fillStyle = background
  const footerY = h - pad * .98
  ctx.fillRect(pad * .8, footerY - pad * .14, pad * 2.7, pad * .74)
  if (logo) {
    const ratio = Math.min(pad * 2.27 / logo.width, pad * .47 / logo.height)
    ctx.drawImage(logo, pad, footerY, logo.width * ratio, logo.height * ratio)
  } else {
    ctx.fillStyle = textInk
    ctx.font = '700 ' + Math.round(pad * .29) + 'px ' + family
    ctx.fillText(input.brandName, pad, footerY + pad * .09, pad * 2.26)
  }
}
