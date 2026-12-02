/**
 * Client-safe, zero-dependency utilities for BLANC's Tier 1 Code-Rendered Artboards
 * and Tier 3 Hybrid Photo + Pixel-Exact Code Overlay.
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

/**
 * Tier 3: Hybrid Mode (Real Brand Photo or fal.ai Photo + Pixel-Exact Code Overlay).
 * Composites crisp, pixel-accurate code typography, gradient scrim, and brand wordmark
 * over a clean text-free photograph so AI image models NEVER mangle text.
 */
export function buildHybridPhotoOverlayHtml(params: {
  photoUrl: string
  brandName: string
  platform: string
  format: string
  pillar?: string
  headline: string
  subcopy?: string
  aspect?: ArtboardAspect
  logoDataUrl?: string
}): { html: string; width: number; height: number; aspect: ArtboardAspect } {
  const aspect: ArtboardAspect = params.aspect || '4:5'
  const { width, height } = ARTBOARD_DIMENSIONS[aspect]
  const safePhoto = params.photoUrl.replace(/"/g, '&quot;')
  const brandUpper = escapeHtml(params.brandName.toUpperCase())
  const cleanPillar = (params.pillar || params.brandName || 'BRAND')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\b(?:instagram|linkedin|twitter|facebook|youtube|static|carousel|thread|reel|story)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 28)
  const eyebrow = escapeHtml((cleanPillar || params.brandName).toUpperCase())
  const headline = escapeHtml(params.headline)
  const subcopy = escapeHtml(params.subcopy || '')

  const logoBadge = params.logoDataUrl
    ? `<img src="${params.logoDataUrl.replace(/"/g, '&quot;')}" alt="${brandUpper}" style="height:36px;max-width:160px;object-fit:contain;" />`
    : `<div style="padding:10px 18px;border-radius:10px;background:#FFFFFF;color:#09090B;font-size:15px;font-weight:700;letter-spacing:2px;">${brandUpper}</div>`

  const html = `<div style="width:${width}px;height:${height}px;box-sizing:border-box;position:relative;overflow:hidden;background:#09090B;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#FFFFFF;">
  <img src="${safePhoto}" alt="${brandUpper}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;" />
  <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(9,9,11,0.52) 0%,rgba(9,9,11,0.08) 38%,rgba(9,9,11,0.45) 68%,rgba(9,9,11,0.92) 100%);"></div>
  <div style="position:relative;z-index:2;width:100%;height:100%;box-sizing:border-box;padding:56px 64px;display:flex;flex-direction:column;justify-content:space-between;">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;">
      <div style="padding:8px 16px;border-radius:999px;background:rgba(9,9,11,0.55);border:1px solid rgba(255,255,255,0.22);font-family:ui-monospace,Menlo,monospace;font-size:15px;letter-spacing:2px;color:rgba(255,255,255,0.92);">${eyebrow}</div>
      ${logoBadge}
    </div>
    <div style="display:flex;flex-direction:column;gap:20px;max-width:920px;">
      <div style="font-size:${aspect === '16:9' ? '48px' : '60px'};font-weight:700;line-height:1.06;letter-spacing:-1.8px;color:#FFFFFF;text-shadow:0 4px 24px rgba(0,0,0,0.45);">${headline}</div>
      ${subcopy ? `<div style="font-size:24px;line-height:1.4;color:rgba(255,255,255,0.86);max-width:780px;">${subcopy}</div>` : ''}
      <div style="padding-top:18px;border-top:1px solid rgba(255,255,255,0.22);display:flex;align-items:center;justify-content:flex-end;font-family:ui-monospace,Menlo,monospace;font-size:15px;letter-spacing:1.8px;color:rgba(255,255,255,0.72);">
        <span>${brandUpper}</span>
      </div>
    </div>
  </div>
</div>`

  return { html, width, height, aspect }
}
