'use client'

import { ARTBOARD_DIMENSIONS, type ArtboardAspect } from './code-visual-utils'
import type { ImageProfile, Placement } from './image-profile'

type Slide = { headline: string; body?: string }
export interface PostDesign {
  aspect: ArtboardAspect
  slides: Slide[]
  photo?: string
  profile: ImageProfile
  fontUrl?: string
  brandName: string
  placement?: Placement
  cta?: string
}

function loadImage(url: string) {
  const img = new Image()
  img.src = /^https:\/\//i.test(url) ? '/api/proxy-image?url=' + encodeURIComponent(url) : url
  return img.decode().then(() => img)
}

const fonts = new Map<string, Promise<string>>()
function loadFont(family: string, url?: string): Promise<string> {
  const key = family + '|' + url
  const previous = fonts.get(key)
  if (previous) return previous
  const name = family.replace(/[^\p{L}\p{N} -]/gu, '').trim() || 'Arial'
  const ready = (async () => {
    if (url && /^(?:https:\/\/|data:(?:font\/|application\/))/i.test(url)) {
      const response = await fetch(url, { signal: AbortSignal.timeout(8_000) })
      if (!response.ok) throw new Error('Could not load the brand font.')
      const face = await new FontFace(name, await response.arrayBuffer()).load()
      document.fonts.add(face)
    } else {
      const local = await new FontFace(name, 'local("' + name + '")').load().catch(() => null)
      if (local) document.fonts.add(local)
      else {
        const link = document.createElement('link')
        link.rel = 'stylesheet'
        link.href = 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(name) + ':wght@400;700&display=swap'
        await new Promise<void>(resolve => {
          const timer = setTimeout(resolve, 4000)
          link.onload = link.onerror = () => { clearTimeout(timer); resolve() }
          document.head.appendChild(link)
        })
      }
    }
    await Promise.all([document.fonts.load('400 32px "' + name + '"'), document.fonts.load('700 70px "' + name + '"')])
    return '"' + name + '", sans-serif'
  })().catch(error => { fonts.delete(key); throw error })
  fonts.set(key, ready)
  return ready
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

function crop(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number, focusX = .5) {
  const scale = Math.max(w / img.width, h / img.height)
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.drawImage(img, x + (w - img.width * scale) * focusX, y + (h - img.height * scale) / 2, img.width * scale, img.height * scale)
  ctx.restore()
}

function block(ctx: CanvasRenderingContext2D, text: string, family: string, weight: number, size: number,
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

export async function composePostPictures(input: PostDesign): Promise<string[]> {
  const { width: w, height: h } = ARTBOARD_DIMENSIONS[input.aspect]
  const [photo, logo, family] = await Promise.all([
    input.photo ? loadImage(input.photo) : undefined,
    input.profile.logos[0] ? loadImage(input.profile.logos[0]) : undefined,
    loadFont(input.profile.font, input.fontUrl),
  ])
  const { background, accent, ink } = input.profile.palette
  const pad = Math.round(Math.min(w, h) * 0.074)
  const textInk = readable(background, ink)
  return input.slides.map(({ headline, body = '' }, index) => {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Could not prepare the picture.')
    ctx.textBaseline = 'top'
    const close = index > 0 && index === input.slides.length - 1
    const cover = index === 0 && photo
    const layout = input.placement?.layout || 'bottom-band'
    const space = input.placement?.textSpace || ''
    let x = pad, y = h * .29, textWidth = w - 2 * pad, textHeight = h * .4
    ctx.fillStyle = background
    ctx.fillRect(0, 0, w, h)
    if (cover) {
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
        crop(ctx, photo, w * .63, 0, w * .37, h)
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
    return canvas.toDataURL('image/png')
  })
}
