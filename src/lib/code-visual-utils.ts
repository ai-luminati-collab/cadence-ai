/**
 * Client-safe dimensions and HTML helpers for existing post layouts.
 */

export type ArtboardAspect = '4:5' | '1:1' | '16:9' | '9:16'

export const ARTBOARD_DIMENSIONS: Record<ArtboardAspect, { width: number; height: number; label: string }> = {
  '4:5': { width: 1080, height: 1350, label: 'Portrait 4:5 (1080x1350)' },
  '1:1': { width: 1080, height: 1080, label: 'Square 1:1 (1080x1080)' },
  '16:9': { width: 1200, height: 675, label: 'Landscape 16:9 (1200x675)' },
  '9:16': { width: 1080, height: 1920, label: 'Vertical 9:16 (1080x1920)' },
}

const stripDashes = (s: string): string =>
  (s || '').replace(/\s*[\u2014\u2013]\s*/g, ', ').replace(/\s{2,}/g, ' ').trim()

/**
 * Strict deterministic HTML sanitizer for bespoke artboards.
 * Strips every script tag, iframe, object, embed, form, inline on* handler,
 * javascript: URL, and CSS @import so LLM-written artboards can NEVER execute code.
 */
export function sanitizeArtboardHtml(rawHtml: string): string {
  if (!rawHtml || typeof rawHtml !== 'string') return ''
  let clean = rawHtml.trim()
  clean = clean.replace(/^```(?:html)?\s*/i, '').replace(/\s*```$/i, '').trim()
  clean = clean
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object\b[^>]*>[\s\S]*?<\/object>/gi, '')
    .replace(/<embed\b[^>]*\/?>/gi, '')
    .replace(/<link\b[^>]*\/?>/gi, '')
    .replace(/<meta\b[^>]*\/?>/gi, '')
    .replace(/<base\b[^>]*\/?>/gi, '')
    .replace(/<form\b[^>]*>[\s\S]*?<\/form>/gi, '')
    .replace(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:javascript|vbscript)\s*:/gi, 'blocked:')
    .replace(/@import\s+[^;]+;/gi, '')

  return stripDashes(clean)
}

function escapeHtml(str: string): string {
  return stripDashes(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Render checked copy into an editorial card without a model or an external asset. */
export function buildEditorialCardHtml(params: {
  brandName: string
  headline: string
  subcopy?: string
  aspect: ArtboardAspect
  background?: string
  text?: string
}) {
  const { width, height } = ARTBOARD_DIMENSIONS[params.aspect]
  const colorsAreSet = [params.background, params.text].every(color => typeof color === 'string' && /^#[\da-f]{6}$/i.test(color))
  const background = colorsAreSet ? params.background : '#111827'
  const text = colorsAreSet ? params.text : '#F9FAFB'
  const size = params.headline.length > 80 ? 58 : 76
  const html = `<div style="width:${width}px;height:${height}px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between;overflow:hidden;padding:8%;background:${background};color:${text};font-family:Inter,Arial,sans-serif;">
    <div style="display:flex;flex-direction:column;justify-content:center;flex:1;gap:24px;overflow-wrap:anywhere;">
      <div style="font-size:${size}px;font-weight:700;line-height:1.06;letter-spacing:-0.035em;">${escapeHtml(params.headline)}</div>
      ${params.subcopy ? `<div style="max-width:85%;font-size:32px;line-height:1.32;">${escapeHtml(params.subcopy)}</div>` : ''}
    </div>
    <div style="border-top:1px solid currentColor;padding-top:24px;font-size:24px;">${escapeHtml(params.brandName)}</div>
  </div>`
  return { html, aspect: params.aspect }
}
