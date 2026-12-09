'use server'

import { createClient as createAdminClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { guardAI } from '@/lib/auth/session'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { findGoogleFont, matchWebsiteFont } from '@/lib/google-fonts'
import type { BrandResearch } from '@/actions/research'
import type { BrandKitColour } from '@/lib/onboarding-contracts'
import { stripLongDashes } from '@/lib/text-hygiene'

const BUCKET = 'brand-media'
const GENERIC_FAMILIES = new Set([
  'sans-serif',
  'serif',
  'monospace',
  'system-ui',
  '-apple-system',
  'blinkmacsystemfont',
  'segoe ui',
  'arial',
  'inherit',
  'initial',
  'unset',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'emoji',
  'math',
  'fangsong',
])

function isSafePublicUrl(raw: string): URL | null {
  try {
    const normalized = /^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`
    const url = new URL(normalized)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    const host = url.hostname.toLowerCase()
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^169\.254\./.test(host)
    ) {
      return null
    }
    return url
  } catch {
    return null
  }
}

function extractFirstRealFont(cssText: string): { font: string; stack: string } | null {
  // Prefer Google Fonts family param if present
  const gfMatch = cssText.match(/fonts\.googleapis\.com\/css2?\?[^"'<>]*family=([A-Za-z0-9+%\s-]+)/i)
  if (gfMatch) {
    const family = decodeURIComponent(gfMatch[1].replace(/\+/g, ' ')).split(':')[0].trim()
    if (family && !GENERIC_FAMILIES.has(family.toLowerCase())) {
      return { font: family, stack: family }
    }
  }
  const matches = cssText.matchAll(/font-family\s*:\s*([^;}{]+)[;}]/gi)
  for (const m of matches) {
    const stack = m[1].trim()
    const candidates = stack.split(',').map((s) => s.replace(/['"]/g, '').trim())
    for (const candidate of candidates) {
      if (!candidate || candidate.startsWith('var(')) continue
      if (GENERIC_FAMILIES.has(candidate.toLowerCase())) continue
      if (candidate.length > 60) continue
      return { font: candidate, stack }
    }
  }
  return null
}

function extractHexColours(htmlAndCss: string): BrandKitColour[] {
  const counts = new Map<string, number>()
  const themeMatch = htmlAndCss.match(/<meta[^>]+name=["']theme-color["'][^>]+content=["'](#[0-9a-f]{3,6})["']/i)
  const hexes = htmlAndCss.match(/#[0-9a-fA-F]{6}\b/g) || []
  for (const raw of hexes) {
    const hex = raw.toUpperCase()
    counts.set(hex, (counts.get(hex) || 0) + 1)
  }
  const ranked = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([hex]) => hex)
  const themeHex = themeMatch?.[1]?.toUpperCase()
  const unique = Array.from(new Set([themeHex, ...ranked].filter((x): x is string => Boolean(x && /^#[0-9A-F]{6}$/.test(x)))))
  if (unique.length === 0) return []

  const luminance = (hex: string) => {
    const r = parseInt(hex.slice(1, 3), 16)
    const g = parseInt(hex.slice(3, 5), 16)
    const b = parseInt(hex.slice(5, 7), 16)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }

  const bg = unique.find((h) => luminance(h) > 220) || unique[0]
  const text = unique.find((h) => h !== bg && luminance(h) < 70) || unique.find((h) => h !== bg)
  const accent = unique.find((h) => h !== bg && h !== text && luminance(h) > 40 && luminance(h) < 215)
  const extra = unique.find((h) => h !== bg && h !== text && h !== accent)

  const out: BrandKitColour[] = []
  if (bg) out.push({ hex: bg, job: 'background' })
  if (text) out.push({ hex: text, job: 'text' })
  if (accent) out.push({ hex: accent, job: 'accent' })
  if (extra) out.push({ hex: extra, job: 'headline' })
  return out
}

function extractLogoUrl(html: string, baseUrl: URL): string | undefined {
  const patterns = [
    /<img[^>]+(?:class|id|alt)=["'][^"']*logo[^"']*["'][^>]+src=["']([^"']+)["']/i,
    /<img[^>]+src=["']([^"']*logo[^"']+)["']/i,
    /<link[^>]+rel=["'][^"']*apple-touch-icon[^"']*["'][^>]+href=["']([^"']+)["']/i,
    /<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]+href=["']([^"']+)["']/i,
  ]
  for (const re of patterns) {
    const match = html.match(re)
    if (match?.[1]) {
      try {
        const resolved = new URL(match[1], baseUrl)
        if (resolved.protocol === 'https:' || resolved.protocol === 'http:') {
          return resolved.toString()
        }
      } catch {
        // ignore invalid relative URL
      }
    }
  }
  return undefined
}

export interface DetectedWebsiteBrandKit {
  logoDataUrl?: string
  logoName?: string
  colours: BrandKitColour[]
  detectedFont?: string
  matchedFont: string
  fontMatchNote?: string
  voice: { oneLine: string; useWords: string[]; neverWords: string[] }
  rules: string[]
  missing: string[]
}

/**
 * Reads a brand's website HTML and first linked stylesheet to detect font, logo, and colours,
 * combining with any finished research to draft the Brand Kit. Anything not found is listed
 * in `missing` rather than invented.
 */
export async function detectWebsiteBrandKitAction(params: {
  brandId: string
  brandName: string
  website?: string
  research?: BrandResearch | null
}): Promise<{ ok: true; data: DetectedWebsiteBrandKit } | { ok: false; error: string }> {
  await guardAI()
  const missing: string[] = []
  let html = ''
  let cssBundle = ''
  let foundLogo: string | undefined

  const safeUrl = params.website ? isSafePublicUrl(params.website) : null
  if (safeUrl) {
    try {
      const res = await fetch(safeUrl.toString(), {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BLANC-BrandKit/1.0)' },
        signal: AbortSignal.timeout(8000),
      })
      if (res.ok) {
        html = (await res.text()).slice(0, 200_000)
        foundLogo = extractLogoUrl(html, safeUrl)

        // Read inline <style> tags + up to 2 linked stylesheets
        const inlineStyles = Array.from(html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi), (m) => m[1]).join('\n')
        cssBundle = inlineStyles

        const hrefs = Array.from(
          html.matchAll(/<link[^>]+rel=["'][^"']*stylesheet[^"']*["'][^>]+href=["']([^"']+)["']/gi),
          (m) => m[1]
        ).slice(0, 2)
        for (const href of hrefs) {
          try {
            const cssUrl = new URL(href, safeUrl)
            if (isSafePublicUrl(cssUrl.toString())) {
              const cssRes = await fetch(cssUrl.toString(), { signal: AbortSignal.timeout(5000) })
              if (cssRes.ok) {
                cssBundle += '\n' + (await cssRes.text()).slice(0, 120_000)
              }
            }
          } catch {
            // ignore stylesheet timeout
          }
        }
      }
    } catch {
      // Website unreachable; record honestly below.
    }
  }

  const fontHit = extractFirstRealFont(`${html}\n${cssBundle}`)
  const fontMatch = fontHit
    ? matchWebsiteFont(fontHit.font, fontHit.stack)
    : { exact: false, detectedFont: '', matchedFont: 'Inter', category: 'sans' as const, note: undefined }
  if (!fontHit) missing.push('Website font could not be read; pick one from the list.')

  const colours = extractHexColours(`${html}\n${cssBundle}`)
  if (colours.length === 0) missing.push('Brand colours were not found on your website.')
  if (!foundLogo) missing.push('Logo was not found on your website. Upload one here.')
  missing.push('No product photos added yet (optional).')

  const research = params.research
  const toneLine = research?.communicationStyle
    ? stripLongDashes(
        `${research.communicationStyle}${research.suggestedTone?.length ? `, ${research.suggestedTone.slice(0, 2).join(' and ').toLowerCase()}` : ''}`
      )
    : ''
  if (!toneLine) missing.push('Brand voice line is not drafted yet.')

  const rules: string[] = []
  if (research?.visualDirective) {
    rules.push(stripLongDashes(research.visualDirective.split(/[.!?]/)[0]?.trim() || ''))
  }

  return {
    ok: true,
    data: {
      logoDataUrl: foundLogo,
      logoName: foundLogo ? 'Website logo' : undefined,
      colours,
      detectedFont: fontMatch.detectedFont || undefined,
      matchedFont: fontMatch.matchedFont,
      fontMatchNote: fontMatch.note,
      voice: {
        oneLine: toneLine,
        useWords: [],
        neverWords: [],
      },
      rules: rules.filter(Boolean),
      missing,
    },
  }
}

/**
 * Downloads the chosen Google Font (.woff2) from Google Fonts CSS and stores it in
 * Supabase Storage `brand-media` so every picture and export renders with that file.
 */
export async function selectGoogleFontAction(params: {
  brandId: string
  family: string
}): Promise<{ ok: true; font: string; fontUrl?: string } | { ok: false; error: string }> {
  await guardAI()
  const entry = findGoogleFont(params.family)
  if (!entry) {
    return { ok: false, error: 'Choose a font from the list or upload your own font file.' }
  }

  const access = await checkBrandAccess(params.brandId, 'edit')
  const safeUserId = ((access.ok && access.userId) || 'user').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36)
  const safeBrandId = (params.brandId || 'shared').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'shared'
  const slug = entry.family.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)

  try {
    const cssUrl = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(entry.family)}:wght@400;700&display=swap`
    const cssRes = await fetch(cssUrl, {
      headers: {
        // Modern Chrome UA so Google Fonts serves woff2.
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(10_000),
    })
    if (!cssRes.ok) {
      return { ok: true, font: entry.family }
    }
    const css = await cssRes.text()
    const woff2Urls = Array.from(css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.woff2)\)/g), (m) => m[1])
    const targetUrl = woff2Urls.at(-1)
    if (!targetUrl) {
      return { ok: true, font: entry.family }
    }

    const fontRes = await fetch(targetUrl, { signal: AbortSignal.timeout(10_000) })
    if (!fontRes.ok) {
      return { ok: true, font: entry.family }
    }
    const bytes = Buffer.from(await fontRes.arrayBuffer())
    const objectPath = `${safeUserId}/${safeBrandId}/fonts/${slug}-${Date.now()}.woff2`

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    if (supabaseUrl && serviceRoleKey) {
      const admin = createAdminClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
      await admin.storage.createBucket(BUCKET, { public: true }).catch(() => {})
      const { error: upErr } = await admin.storage.from(BUCKET).upload(objectPath, bytes, {
        contentType: 'font/woff2',
        upsert: true,
      })
      if (!upErr) {
        const { data } = admin.storage.from(BUCKET).getPublicUrl(objectPath)
        if (data?.publicUrl) {
          return { ok: true, font: entry.family, fontUrl: data.publicUrl }
        }
      }
    }

    try {
      const supabase = await createClient()
      const { error: userErr } = await supabase.storage.from(BUCKET).upload(objectPath, bytes, {
        contentType: 'font/woff2',
        upsert: true,
      })
      if (!userErr) {
        const { data } = supabase.storage.from(BUCKET).getPublicUrl(objectPath)
        if (data?.publicUrl) {
          return { ok: true, font: entry.family, fontUrl: data.publicUrl }
        }
      }
    } catch {
      // Fallback to direct gstatic URL when storage bucket is offline.
    }

    return { ok: true, font: entry.family, fontUrl: targetUrl }
  } catch {
    return { ok: true, font: entry.family }
  }
}
