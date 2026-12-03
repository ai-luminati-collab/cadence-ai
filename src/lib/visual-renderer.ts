/**
 * Programmatic Agency-Grade Monochrome Visual Renderer
 *
 * Renders razor-sharp, zero-AI-slop static creatives & carousel covers
 * deterministically as high-DPI SVG data URLs:
 * - Zero misspelled text or garbled typography
 * - Clean real brand logo / monogram placement in safe corner
 * - 4 Swiss architectural layouts: Proof Card, Comparison Split, Carousel Cover, Metric Receipt
 * - Works at 0 API cost in both Pitch Black (#000000) and Pure White (#FFFFFF)
 */

export type EditorialLayout =
  | 'editorial_proof'
  | 'comparison_split'
  | 'carousel_cover'
  | 'metric_receipt'

export type VisualAspect = '4:5' | '1:1' | '16:9' | '9:16'

export interface RenderEditorialVisualInput {
  brandName: string
  platform: string
  format: string
  /** 1-based position for the carousel badge. Without it no badge is drawn. */
  slide?: { number: number; total: number }
  pillar?: string
  bucketName?: string
  headline: string
  subcopy: string
  layout?: EditorialLayout
  aspect?: VisualAspect
  theme?: 'black' | 'white'
  logoDataUrl?: string | null
  logoName?: string | null
}

function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function wrapLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  const lines: string[] = []
  let current = ''

  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w
    if (candidate.length <= maxCharsPerLine) {
      current = candidate
    } else {
      if (current) lines.push(current)
      current = w
      if (lines.length >= maxLines - 1) break
    }
  }
  if (current && lines.length < maxLines) lines.push(current)
  return lines
}

function getDimensions(aspect: VisualAspect): { w: number; h: number } {
  switch (aspect) {
    case '1:1':
      return { w: 1080, h: 1080 }
    case '16:9':
      return { w: 1280, h: 720 }
    case '9:16':
      return { w: 1080, h: 1920 }
    default:
      return { w: 1080, h: 1350 }
  }
}

function sanitizeEditorialKicker(raw?: string, fallback = 'EDITORIAL'): string {
  const cleaned = (raw || '')
    .replace(/\[[^\]]*\]/g, '') // Strip internal bracketed tags like [SCREEN RECORDING/STATIC PROOF CARD]
    .replace(/\b(?:instagram|linkedin|twitter|facebook|youtube|static|carousel|thread|reel|story)\b/gi, '')
    .replace(/[|/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const chosen = cleaned || fallback
  return chosen.length > 28 ? `${chosen.slice(0, 26).trimEnd()}..` : chosen
}

export function renderEditorialVisualSvgDataUrl(input: RenderEditorialVisualInput): string {
  const theme = input.theme || 'black'
  const aspect = input.aspect || '4:5'
  const layout = input.layout || 'editorial_proof'
  const { w, h } = getDimensions(aspect)

  const bg = theme === 'black' ? '#000000' : '#FFFFFF'
  const surface = theme === 'black' ? '#0C0C0C' : '#F6F6F6'
  const border = theme === 'black' ? '#262626' : '#DCDCDC'
  const ink = theme === 'black' ? '#FFFFFF' : '#000000'
  const muted = theme === 'black' ? '#9A9A9A' : '#555555'
  const accent = theme === 'black' ? '#FFFFFF' : '#000000'
  const accentInk = theme === 'black' ? '#000000' : '#FFFFFF'

  const pad = Math.round(w * 0.075)
  // CMO Craft Rule: NEVER stamp internal taxonomy (INSTAGRAM · STATIC, [SCREEN RECORDING], or long bucket strings) onto customer-facing artboards!
  const eyebrow = escapeXml(sanitizeEditorialKicker(input.pillar, input.brandName || 'BRAND').toUpperCase())
  const brandUpper = escapeXml((input.brandName || 'BLANC').toUpperCase())

  const isLongHeadline = (input.headline || '').length > 72
  const headChars = aspect === '16:9' ? (isLongHeadline ? 36 : 30) : isLongHeadline ? 27 : 20
  const headLines = wrapLines(input.headline || input.brandName, headChars, isLongHeadline ? 6 : 4)
  const bodyLines = wrapLines(input.subcopy || '', aspect === '16:9' ? 54 : 38, 5)

  const headFontSize = aspect === '16:9' ? (isLongHeadline ? 44 : 54) : isLongHeadline ? 50 : 66
  const headLineHeight = Math.round(headFontSize * 1.16)
  const bodyFontSize = aspect === '16:9' ? 24 : 28
  const bodyLineHeight = Math.round(bodyFontSize * 1.45)

  const startY = layout === 'carousel_cover' ? Math.round(h * 0.30) : Math.round(h * 0.25)

  // Logo block in bottom-right safe corner (auto-sized wordmark pill so long names like "THE ORDINARY" NEVER clip!)
  const brandLabelRaw = (input.brandName || 'BLANC').trim().toUpperCase().slice(0, 24)
  const brandLabelXml = escapeXml(brandLabelRaw)
  const badgeFontSize = brandLabelRaw.length > 16 ? 13 : brandLabelRaw.length > 11 ? 14 : 16
  const badgeW = Math.max(130, Math.min(360, Math.round(brandLabelRaw.length * (badgeFontSize * 0.85) + 38)))
  const logoBlock = input.logoDataUrl && /^data:image\//i.test(input.logoDataUrl)
    ? `<image href="${escapeXml(input.logoDataUrl)}" x="${w - pad - 110}" y="${h - pad - 54}" width="110" height="44" preserveAspectRatio="xMaxYMid meet" />`
    : `<g transform="translate(${w - pad - badgeW}, ${h - pad - 42})">
        <rect x="0" y="0" width="${badgeW}" height="40" rx="8" fill="${accent}" />
        <text x="${Math.round(badgeW / 2)}" y="26" text-anchor="middle" font-family="Inter, -apple-system, Helvetica, sans-serif" font-size="${badgeFontSize}" font-weight="700" letter-spacing="1.8" fill="${accentInk}">${brandLabelXml}</text>
      </g>`

  let centerMarkup = ''

  if (layout === 'comparison_split') {
    const splitHeadLines = wrapLines(input.headline || input.brandName, 32, 3)
    const splitHeadSize = splitHeadLines.length >= 3 ? 44 : 52
    const splitHeadLH = Math.round(splitHeadSize * 1.16)
    const boxY = Math.round(h * (splitHeadLines.length >= 3 ? 0.48 : 0.44))
    const boxH = Math.round(h * 0.32)
    const colW = Math.round((w - pad * 2 - 24) / 2)
    // Split subcopy cleanly into two DISTINCT slots so Left NEVER duplicates the top headline!
    const rawSub = (input.subcopy || '').trim()
    const headNorm = (input.headline || '').trim().toLowerCase()
    const explicitParts = rawSub
      .split(/\s+(?:vs\.?|versus|instead of)\s+|\s*\|\s*/i)
      .map((s) => s.trim())
      .filter(Boolean)
    const sentenceParts = rawSub
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean)

    let leftText = ''
    let rightText = ''
    if (explicitParts.length >= 2 && rawSub.toLowerCase() !== headNorm) {
      leftText = explicitParts[0]
      rightText = explicitParts.slice(1).join(' ')
    } else if (sentenceParts.length >= 2 && rawSub.toLowerCase() !== headNorm) {
      leftText = sentenceParts[0]
      rightText = sentenceParts.slice(1).join(' ')
    } else {
      leftText = 'The default approach leaves quality and proof to guesswork.'
      rightText =
        rawSub && rawSub.toLowerCase() !== headNorm
          ? rawSub
          : `Built to show concrete proof with ${input.brandName}.`
    }
    if (!leftText || headNorm.includes(leftText.trim().toLowerCase())) {
      leftText = 'The default approach leaves quality and proof to guesswork.'
    }
    if (
      !rightText ||
      headNorm.includes(rightText.trim().toLowerCase()) ||
      rightText.trim().toLowerCase() === leftText.trim().toLowerCase()
    ) {
      rightText = `Verified side-by-side proof with ${input.brandName}.`
    }
    const leftLines = wrapLines(leftText, 24, 5)
    const rightLines = wrapLines(rightText, 24, 5)
    centerMarkup = `
      ${splitHeadLines
        .map(
          (ln, i) =>
            `<text x="${pad}" y="${Math.round(h * 0.21) + i * splitHeadLH}" font-family="Inter, -apple-system, Helvetica, sans-serif" font-size="${splitHeadSize}" font-weight="700" letter-spacing="-1.2" fill="${ink}">${escapeXml(ln)}</text>`
        )
        .join('')}
      <rect x="${pad}" y="${boxY}" width="${colW}" height="${boxH}" rx="20" fill="${surface}" stroke="${border}" stroke-width="2" />
      <text x="${pad + 28}" y="${boxY + 46}" font-family="ui-monospace, Menlo, monospace" font-size="16" font-weight="700" letter-spacing="1.8" fill="${muted}">BEFORE</text>
      ${leftLines
        .map(
          (ln, i) =>
            `<text x="${pad + 28}" y="${boxY + 90 + i * 32}" font-family="Inter, -apple-system, Helvetica, sans-serif" font-size="21" fill="${muted}">${escapeXml(ln)}</text>`
        )
        .join('')}

      <rect x="${pad + colW + 24}" y="${boxY}" width="${colW}" height="${boxH}" rx="20" fill="${surface}" stroke="${ink}" stroke-width="2.5" />
      <text x="${pad + colW + 52}" y="${boxY + 46}" font-family="ui-monospace, Menlo, monospace" font-size="16" font-weight="700" letter-spacing="1.8" fill="${ink}">${brandUpper.slice(0, 18)}</text>
      ${rightLines
        .map(
          (ln, i) =>
            `<text x="${pad + colW + 52}" y="${boxY + 90 + i * 32}" font-family="Inter, -apple-system, Helvetica, sans-serif" font-size="21" font-weight="600" fill="${ink}">${escapeXml(ln)}</text>`
        )
        .join('')}
    `
  } else if (layout === 'metric_receipt') {
    const cardY = Math.round(h * 0.23)
    const cardH = Math.round(h * 0.56)
    centerMarkup = `
      <rect x="${pad}" y="${cardY}" width="${w - pad * 2}" height="${cardH}" rx="24" fill="${surface}" stroke="${border}" stroke-width="2" />
      <text x="${pad + 40}" y="${cardY + 56}" font-family="ui-monospace, Menlo, monospace" font-size="18" letter-spacing="2" fill="${muted}">VERIFIED RECEIPT · ${escapeXml(input.platform.toUpperCase())}</text>
      <line x1="${pad + 40}" y1="${cardY + 78}" x2="${w - pad - 40}" y2="${cardY + 78}" stroke="${border}" stroke-width="1.5" stroke-dasharray="6 6" />
      ${headLines
        .map(
          (ln, i) =>
            `<text x="${pad + 40}" y="${cardY + 150 + i * Math.round(headFontSize * 1.05)}" font-family="Inter, -apple-system, Helvetica, sans-serif" font-size="${Math.round(headFontSize * 0.85)}" font-weight="700" letter-spacing="-1.2" fill="${ink}">${escapeXml(ln)}</text>`
        )
        .join('')}
      <line x1="${pad + 40}" y1="${cardY + cardH - 190}" x2="${w - pad - 40}" y2="${cardY + cardH - 190}" stroke="${border}" stroke-width="1.5" stroke-dasharray="6 6" />
      ${bodyLines
        .slice(0, 3)
        .map(
          (ln, i) =>
            `<text x="${pad + 40}" y="${cardY + cardH - 140 + i * 36}" font-family="ui-monospace, Menlo, monospace" font-size="22" fill="${muted}">${escapeXml(ln)}</text>`
        )
        .join('')}
    `
  } else {
    // editorial_proof & carousel_cover
    const pillMarkup =
      layout === 'carousel_cover' && input.slide
        ? `<g transform="translate(${w - pad - 132}, ${pad - 12})">
             <rect x="0" y="0" width="132" height="36" rx="18" fill="${surface}" stroke="${border}" stroke-width="1.5" />
             <text x="66" y="23" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="15" font-weight="600" fill="${ink}">SLIDE ${String(input.slide.number).padStart(2, '0')} / ${String(input.slide.total).padStart(2, '0')}</text>
           </g>`
        : ''

    centerMarkup = `
      ${pillMarkup}
      ${headLines
        .map(
          (ln, i) =>
            `<text x="${pad}" y="${startY + i * headLineHeight}" font-family="Inter, -apple-system, Helvetica, sans-serif" font-size="${headFontSize}" font-weight="700" letter-spacing="-2" fill="${ink}">${escapeXml(ln)}</text>`
        )
        .join('')}
      <line x1="${pad}" y1="${startY + headLines.length * headLineHeight + 28}" x2="${pad + 120}" y2="${startY + headLines.length * headLineHeight + 28}" stroke="${ink}" stroke-width="3" />
      ${bodyLines
        .map(
          (ln, i) =>
            `<text x="${pad}" y="${startY + headLines.length * headLineHeight + 84 + i * bodyLineHeight}" font-family="Inter, -apple-system, Helvetica, sans-serif" font-size="${bodyFontSize}" fill="${muted}">${escapeXml(ln)}</text>`
        )
        .join('')}
    `
  }

  const footerLeft = layout === 'carousel_cover' ? 'SWIPE TO READ' : brandUpper

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" fill="${bg}" />
  <rect x="28" y="28" width="${w - 56}" height="${h - 56}" rx="28" fill="none" stroke="${border}" stroke-width="1.5" />
  <text x="${pad}" y="${pad + 12}" font-family="ui-monospace, Menlo, monospace" font-size="18" font-weight="600" letter-spacing="2.2" fill="${muted}">${eyebrow}</text>
  <line x1="${pad}" y1="${pad + 34}" x2="${w - pad}" y2="${pad + 34}" stroke="${border}" stroke-width="1.2" />
  ${centerMarkup}
  <line x1="${pad}" y1="${h - pad - 72}" x2="${w - pad}" y2="${h - pad - 72}" stroke="${border}" stroke-width="1.2" />
  <text x="${pad}" y="${h - pad - 18}" font-family="ui-monospace, Menlo, monospace" font-size="16" letter-spacing="1.8" fill="${muted}">${footerLeft}</text>
  ${logoBlock}
</svg>`

  const encoded = typeof Buffer !== 'undefined'
    ? Buffer.from(svg, 'utf8').toString('base64')
    : btoa(unescape(encodeURIComponent(svg)))

  return `data:image/svg+xml;base64,${encoded}`
}
