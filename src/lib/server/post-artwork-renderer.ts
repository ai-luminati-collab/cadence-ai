import { readFileSync } from 'node:fs'
import path from 'node:path'
import { createCanvas, GlobalFonts, loadImage, type Image } from '@napi-rs/canvas'
import sharp from 'sharp'
import { ARTBOARD_DIMENSIONS } from '@/lib/code-visual-utils'
import { drawPostPicture, type DrawingContext } from '@/lib/draw-post-picture'
import { sha256 } from '@/lib/server/secret-box'
import type { PostDesign } from '@/lib/post-design'
import { readPublicArtworkAsset } from '@/lib/offers/website'

const fontFile = path.join(process.cwd(), 'src/lib/reels/fonts/NotoSans.ttf')
const supportedFonts = /^(?:OTTO|ttcf|wOFF|wOF2|\x00\x01\x00\x00)/
const fontData = /^data:(?:font\/[\w.-]+|application\/(?:font-[\w.-]+|octet-stream));base64,([^,]+)$/i
const imageData = /^data:image\/(?:png|jpeg|webp|svg\+xml);base64,([^,]+)$/i
const fallback = 'BLANC Noto Sans'
const fallbackFont = () => {
  if (!GlobalFonts.has(fallback)) GlobalFonts.register(readFileSync(fontFile), fallback)
  return '"' + fallback + '"'
}

async function imageAsset(url: string, logo: boolean, readAsset: typeof readPublicArtworkAsset) {
  const data = url.match(imageData)
  const bytes = data && data[1].length < 10_000_000 ? Buffer.from(data[1], 'base64') : await readAsset(url)
  const image = sharp(bytes, { limitInputPixels: 24_000_000, failOn: 'warning' })
  const meta = await image.metadata()
  if (meta.format === 'svg') {
    if (!logo || bytes.length > 750_000) throw new Error('Choose a supported picture.')
    const svg = bytes.toString('utf8')
    const links = Array.from(svg.matchAll(/(?:href|src)\s*=\s*["']([^"']+)["']/gi), match => match[1].trim())
    const paintSources = Array.from(svg.matchAll(/url\(\s*([^)]*)\)/gi), match => match[1].trim().replace(/^["']|["']$/g, ''))
    if (/<!DOCTYPE|<!ENTITY|<\s*(?:script|foreignObject)\b|@import/i.test(svg)
      || links.some(link => !link.startsWith('#') && !link.match(imageData))
      || paintSources.some(link => !link.startsWith('#'))) {
      throw new Error('Choose a logo with its artwork embedded in the file.')
    }
  }
  if (!['svg', 'png', 'jpeg', 'webp'].includes(meta.format || '')) throw new Error('Choose a supported picture.')
  return loadImage(await image.rotate().resize(2200, 2200, { fit: 'inside', withoutEnlargement: true }).png().toBuffer())
}

/** Whether a saved logo file can be drawn, so a picture never fails on an unreadable logo. */
export async function canDrawLogo(url: string, readAsset = readPublicArtworkAsset) {
  try {
    await imageAsset(url, true, readAsset)
    return true
  } catch {
    return false
  }
}

async function fontFiles(design: Pick<PostDesign, 'font' | 'fontUrl'>, readAsset: typeof readPublicArtworkAsset) {
  const name = design.font.replace(/[^\p{L}\p{N} -]/gu, '').trim().slice(0, 80) || 'Arial'
  if (design.fontUrl) {
    const data = design.fontUrl.match(fontData)
    const bytes = data && data[1].length < 4_000_000 ? Buffer.from(data[1], 'base64') : await readAsset(design.fontUrl)
    if (bytes.length > 3_000_000 || !supportedFonts.test(bytes.subarray(0, 4).toString('latin1'))) throw new Error('The saved font file could not be loaded.')
    return { name, files: [bytes], required: true }
  }
  if (GlobalFonts.has(name) || /^(?:Arial|Helvetica|sans-serif|serif|monospace)$/i.test(name)) return { name, files: [] }
  try {
    const css = (await readAsset('https://fonts.googleapis.com/css2?family=' + encodeURIComponent(name) + ':wght@400;700&display=swap')).toString('utf8')
    const blocks = Array.from(css.matchAll(/@font-face\s*\{[^}]*\}/g), match => match[0])
    const pickWeight = (weight: string) => {
      const matching = blocks.filter(block => new RegExp(`font-weight:\\s*${weight}\\b`).test(block))
      const chosen = matching.at(-1)
      return chosen?.match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/)?.[1] || ''
    }
    const weighted = [pickWeight('400'), pickWeight('700')].filter(Boolean)
    const fallbackUrls = [...new Set(Array.from(css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g), match => match[1]))].slice(-2)
    const urls = [...new Set(weighted.length ? weighted : fallbackUrls)]
    const files = await Promise.all(urls.map(url => readAsset(url)))
    return { name, files: files.filter(bytes => supportedFonts.test(bytes.subarray(0, 4).toString('latin1'))) }
  } catch { return { name, files: [] } }
}

export async function renderSavedPostPictures(design: PostDesign, readAsset = readPublicArtworkAsset) {
  if (!design.slides.length || design.slides.length > 20) throw new Error('Use between 1 and 20 pictures.')
  const [photo, logo, font] = await Promise.all([
    design.photo ? imageAsset(design.photo, false, readAsset) : undefined,
    design.logo ? imageAsset(design.logo, true, readAsset) : undefined,
    fontFiles(design, readAsset),
  ])
  const alias = font.files.length ? 'BLANC ' + sha256(font.files.map(file => sha256(file.toString('base64'))).join(':')).slice(0, 24) : font.name
  const keys = font.files.flatMap(file => {
    const registered = GlobalFonts.register(file, alias)
    return registered ? [registered] : []
  })
  try {
    if (font.required && !keys.length) throw new Error('The saved font file could not be loaded.')
    const { width, height } = ARTBOARD_DIMENSIONS[design.aspect]
    return design.slides.map((_, index) => {
      const canvas = createCanvas(width, height)
      // The shared drawing code uses the subset of Canvas 2D implemented in both runtimes.
      const ctx = canvas.getContext('2d') as unknown as DrawingContext<Image>
      drawPostPicture(ctx, design, index, { photo, logo, family: '"' + alias + '", ' + fallbackFont() })
      return canvas.toBuffer('image/png')
    })
  } finally {
    if (keys.length) GlobalFonts.removeBatch(keys)
  }
}

/** Executes Claude's drawing instructions without choosing a layout or inserting any content. */
export async function renderClaudePicture(
  code: import('@/lib/post-picture-contract').PictureDesign,
  input: { aspect: PostDesign['aspect']; font: string; fontUrl?: string; photo?: string; logo?: string; words: Record<'headline' | 'body' | 'brand', string> },
  readAsset = readPublicArtworkAsset,
) {
  const [photo, logo, font] = await Promise.all([
    input.photo ? imageAsset(input.photo, false, readAsset) : undefined,
    input.logo ? imageAsset(input.logo, true, readAsset) : undefined,
    fontFiles(input, readAsset),
  ])
  const alias = font.files.length ? 'BLANC ' + sha256(font.files.map(file => sha256(file.toString('base64'))).join(':')).slice(0, 24) : font.name
  const keys = font.files.flatMap(file => {
    const key = GlobalFonts.register(file, alias)
    return key ? [key] : []
  })
  try {
    if (font.required && !keys.length) throw new Error('The saved font file could not be loaded.')
    const { width, height } = ARTBOARD_DIMENSIONS[input.aspect]
    const canvas = createCanvas(width, height)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = code.background
    ctx.fillRect(0, 0, width, height)
    for (const mark of code.marks) {
      const x = mark.x * width / 1000
      const y = mark.y * height / 1000
      const w = mark.w * width / 1000
      const h = mark.h * height / 1000
      ctx.save()
      try {
        if (mark.kind === 'rect' || mark.kind === 'ellipse') {
          ctx.fillStyle = mark.fill
          ctx.globalAlpha = mark.opacity
          ctx.beginPath()
          if (mark.kind === 'rect') ctx.roundRect(x, y, w, h, mark.radius * width / 1000)
          else ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 2 * Math.PI)
          ctx.fill()
        } else if (mark.kind === 'type') {
          const size = mark.size * width / 1000
          ctx.font = `${mark.weight} ${size}px "${alias}", ${fallbackFont()}`
          ctx.fillStyle = mark.color
          ctx.textAlign = mark.align
          ctx.textBaseline = 'top'
          const lines: string[] = []
          for (const paragraph of input.words[mark.word].split('\n')) {
            let line = ''
            for (const word of paragraph.trim().split(/\s+/)) {
              const next = line ? line + ' ' + word : word
              if (ctx.measureText(word).width > w) throw new Error('A word does not fit the design.')
              if (line && ctx.measureText(next).width > w) { lines.push(line); line = word }
              else line = next
            }
            lines.push(line)
          }
          const lineHeight = size * mark.lineHeight
          if (lines.length * lineHeight > h) throw new Error('The copy does not fit the design.')
          const textX = mark.align === 'left' ? x : mark.align === 'center' ? x + w / 2 : x + w
          lines.forEach((line, i) => ctx.fillText(line, textX, y + i * lineHeight))
        } else {
          const image = mark.kind === 'photo' ? photo : logo
          if (!image) throw new Error('A picture layer is missing its source.')
          const scale = mark.kind === 'photo' && mark.fit === 'cover'
            ? Math.max(w / image.width, h / image.height)
            : Math.min(w / image.width, h / image.height)
          ctx.beginPath()
          ctx.rect(x, y, w, h)
          ctx.clip()
          ctx.drawImage(image, x + (w - image.width * scale) / 2, y + (h - image.height * scale) / 2, image.width * scale, image.height * scale)
        }
      } finally {
        ctx.restore()
      }
    }
    return canvas.toBuffer('image/png')
  } finally {
    if (keys.length) GlobalFonts.removeBatch(keys)
  }
}
