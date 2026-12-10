// Shared Canvas 2D helpers for post pictures. Works in the browser and in @napi-rs/canvas.
export type Picture = { width: number; height: number }
export type DrawingContext<Asset extends Picture> = Pick<CanvasRenderingContext2D,
  'arc' | 'arcTo' | 'beginPath' | 'closePath' | 'lineTo' | 'moveTo' | 'clip' | 'createLinearGradient' | 'ellipse' | 'fill' | 'fillRect' | 'fillStyle' | 'fillText' |
  'font' | 'globalAlpha' | 'lineWidth' | 'measureText' | 'rect' | 'restore' | 'save' | 'stroke' | 'strokeStyle' | 'textBaseline'
> & { drawImage(image: Asset, x: number, y: number, width: number, height: number): void }

export function contain<Asset extends Picture>(ctx: DrawingContext<Asset>, img: Asset, x: number, y: number, w: number, h: number) {
  const scale = Math.min(w / img.width, h / img.height)
  ctx.drawImage(img, x + (w - img.width * scale) / 2, y + (h - img.height * scale) / 2, img.width * scale, img.height * scale)
}

export function normalizeHex(hex: string) {
  const clean = (hex || '').trim()
  if (/^#[a-f0-9]{6}$/i.test(clean)) return clean
  if (/^#[a-f0-9]{3}$/i.test(clean)) return '#' + [...clean.slice(1)].map(c => c + c).join('')
  return '#141518'
}

export function hexToRgba(hex: string, alpha: number) {
  const full = normalizeHex(hex)
  const r = parseInt(full.slice(1, 3), 16)
  const g = parseInt(full.slice(3, 5), 16)
  const b = parseInt(full.slice(5, 7), 16)
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`
}

export function luminance(hex: string) {
  const full = normalizeHex(hex)
  const channels = [1, 3, 5].map(i => parseInt(full.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
}

export function readable(bg: string, ink: string) {
  const values = [luminance(bg), luminance(ink)].sort((a, b) => a - b)
  return (values[1] + 0.05) / (values[0] + 0.05) >= 4.5 ? ink : luminance(bg) > 0.179 ? '#111111' : '#ffffff'
}

export function crop<Asset extends Picture>(ctx: DrawingContext<Asset>, img: Asset, x: number, y: number, w: number, h: number, focusX = .5) {
  const scale = Math.max(w / img.width, h / img.height)
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.drawImage(img, x + (w - img.width * scale) * focusX, y + (h - img.height * scale) / 2, img.width * scale, img.height * scale)
  ctx.restore()
}

export function wrapLines(ctx: Pick<CanvasRenderingContext2D, 'measureText'>, text: string, width: number, balance: boolean) {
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

export function measureBlock(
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

export function drawLines<Asset extends Picture>(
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


export function roundRectPath<Asset extends Picture>(ctx: DrawingContext<Asset>, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}
