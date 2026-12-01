/**
 * BLANC Phase 2: Tier 2 fal.ai 4-Engine Visual Router
 *
 * Single FAL_KEY unified router covering every organic/photorealistic/stylized visual job:
 *   1. flux-2-pro     (fal-ai/flux-2-pro)              : Photorealistic humans, food, skincare, luxury spaces + multi-ref anchoring
 *   2. nano-banana-2  (fal-ai/nano-banana-2)           : Product-in-scene composites, exact prompt following & visual edits
 *   3. gpt-image      (fal-ai/gpt-image-1.5)           : Conceptual campaigns, surreal brand art & complex text-in-image ads
 *   4. recraft-v3     (fal-ai/recraft/v3/text-to-image): Clean flat editorial illustrations, brand icons & non-human vector art
 *
 * Never passes raw user topics straight to an image model; compiles camera/lighting grammar,
 * brand hex tokens, reference-photo anchoring, and strict anti-AI-slop guardrails.
 */

import type { BrandVisualKit } from '@/stores/brand'

const stripLongDashes = (s: string): string =>
  (s || '').replace(/\s*[\u2014\u2013]\s*/g, ', ').replace(/\s{2,}/g, ' ').trim()

export type FalEngineId = 'auto' | 'flux-2-pro' | 'nano-banana-2' | 'gpt-image' | 'recraft-v3'
export type ResolvedFalEngineId = Exclude<FalEngineId, 'auto'>

export interface FalEngineSpec {
  id: ResolvedFalEngineId
  label: string
  endpoint: string
  editEndpoint?: string
  bestFor: string
  approxCostUsd: string
  supportsRefImages: boolean
}

export const FAL_ENGINE_CATALOG: Record<ResolvedFalEngineId, FalEngineSpec> = {
  'flux-2-pro': {
    id: 'flux-2-pro',
    label: 'FLUX.2 Pro (Open-Weight Photorealism)',
    endpoint: 'fal-ai/flux-2-pro',
    editEndpoint: 'fal-ai/flux-2-pro/edit',
    bestFor: 'Humans, portraits, food, skincare, luxury architecture, multi-photo consistency',
    approxCostUsd: '~$0.03 to $0.05 / image',
    supportsRefImages: true,
  },
  'nano-banana-2': {
    id: 'nano-banana-2',
    label: 'Nano Banana 2 (Reference & Scene Conditioning)',
    endpoint: 'fal-ai/nano-banana-2',
    editEndpoint: 'fal-ai/nano-banana-2/edit',
    bestFor: 'Exact visual reference matching, product/UI placement, style transfer, ad composites',
    approxCostUsd: '~$0.067 / image',
    supportsRefImages: true,
  },
  'gpt-image': {
    id: 'gpt-image',
    label: 'GPT Image (Conceptual & Typography Ads)',
    endpoint: 'fal-ai/gpt-image-1.5',
    bestFor: 'Stylized creative campaigns, multi-object conceptual scenes, embedded ad typography',
    approxCostUsd: '~$0.04 to $0.08 / image',
    supportsRefImages: false,
  },
  'recraft-v3': {
    id: 'recraft-v3',
    label: 'Recraft V3 (Editorial Illustration & Vector)',
    endpoint: 'fal-ai/recraft/v3/text-to-image',
    bestFor: 'Non-human flat illustrations, brand artwork, crisp editorial SaaS visuals',
    approxCostUsd: '~$0.04 / image',
    supportsRefImages: false,
  },
}

/**
 * Creative Director Auto-Router: picks the optimal fal.ai model by job type
 * while always honoring an explicit user override.
 * IMPORTANT: Whenever real reference images are attached and requestedEngine === 'auto',
 * ALWAYS route to a true multi-reference `/edit` engine (`nano-banana-2` or `flux-2-pro`)
 * so reference photos/moodboards are ACTUALLY seen by the model instead of silently ignored!
 */
export function selectFalEngine(params: {
  requestedEngine?: FalEngineId
  industry: string
  prompt: string
  hasReferencePhotos?: boolean
  preferTextFreeForHybrid?: boolean
}): ResolvedFalEngineId {
  if (params.requestedEngine && params.requestedEngine !== 'auto') {
    return params.requestedEngine
  }
  const combined = `${params.industry || ''} ${params.prompt || ''}`.toLowerCase()

  // When reference images exist, prioritize true multi-reference conditioning models!
  if (params.hasReferencePhotos) {
    if (
      /\b(human|founder|portrait|person|people|food|sandwich|chai|coffee|restaurant|qsr|skincare|skin|serum|luxury|hotel|resort|architecture|interior|lifestyle|fashion)\b/i.test(
        combined
      ) &&
      !/\b(place|put|composite|scene|bottle on|product on|studio shot|packaging|edit|ui|screenshot|style)\b/i.test(
        combined
      )
    ) {
      return 'flux-2-pro'
    }
    return 'nano-banana-2'
  }

  if (/\b(illustration|vector|flat art|isometric|icon|editorial art|line art|minimalist drawing)\b/i.test(combined)) {
    return 'recraft-v3'
  }
  if (
    !params.preferTextFreeForHybrid &&
    /\b(poster|billboard|magazine cover|surreal|conceptual ad|typography|headline on image)\b/i.test(combined)
  ) {
    return 'gpt-image'
  }
  if (
    /\b(human|founder|portrait|person|people|food|sandwich|chai|coffee|restaurant|qsr|skincare|skin|serum|luxury|hotel|resort|architecture|interior|lifestyle|fashion)\b/i.test(
      combined
    )
  ) {
    return 'flux-2-pro'
  }
  return 'recraft-v3'
}

/**
 * Anti-Slop Art Direction Prompt Compiler.
 * Translates a raw marketing concept + BrandVisualKit into a crisp photography / design brief.
 */
export function compileAntiSlopVisualPrompt(params: {
  brandName: string
  industry: string
  subjectPrompt: string
  engine: ResolvedFalEngineId
  visualKit?: BrandVisualKit | null
  preferTextFree?: boolean
}): string {
  const paletteHint =
    params.visualKit?.palette && params.visualKit.palette.length > 0
      ? `Color palette anchored to ${params.visualKit.palette.slice(0, 4).join(', ')}.`
      : ''
  const styleBrief = params.visualKit?.externalBrief
    ? `Brand art direction: ${stripLongDashes(params.visualKit.externalBrief).slice(0, 220)}.`
    : ''

  const grammarByEngine: Record<ResolvedFalEngineId, string> = {
    'flux-2-pro':
      'Shot on 35mm editorial photography lens, natural directional lighting, authentic micro-textures, subtle film grain, true-to-life skin and material fidelity. Avoid plastic airbrushed skin, neon cyberpunk glow, stock-photo smiles, and oversaturated HDR.',
    'nano-banana-2':
      'Commercial studio composition with crisp physical lighting, accurate product geometry and proportions, realistic shadows and reflections. Avoid distorted packaging, extra artifacts, and generic AI glow.',
    'gpt-image':
      'High-craft editorial campaign art direction with intentional negative space, clean visual hierarchy, crisp typography if requested, and modern agency taste. Avoid cluttered layouts and generic clip-art.',
    'recraft-v3':
      'Clean flat editorial illustration with disciplined geometric shapes, balanced whitespace, refined modern print aesthetic. Avoid muddy 3D glowing spheres, generic tech gradients, and visual clutter.',
  }

  const textPolicy = params.preferTextFree
    ? 'Strictly ZERO embedded text, letters, watermarks, or logos inside the image so clean overlay typography can be composited on top.'
    : 'Zero watermarks, zero gibberish characters, zero misspelled labels.'

  return stripLongDashes(
    [
      `Editorial brand visual for ${params.brandName} (${params.industry}): ${params.subjectPrompt.trim()}.`,
      paletteHint,
      styleBrief,
      grammarByEngine[params.engine],
      textPolicy,
    ]
      .filter(Boolean)
      .join(' ')
  )
}

export interface FalVisualGenerationResult {
  imageUrl: string
  engine: ResolvedFalEngineId
  engineLabel: string
  endpoint: string
  compiledPrompt: string
  approxCostUsd: string
  usedReferenceCount: number
}

/**
 * Execute live generation on fal.ai using a single FAL_KEY env var.
 * Fails gracefully with a clear setup hint when FAL_KEY is not configured yet.
 */
export async function generateFalVisual(params: {
  brandName: string
  industry: string
  subjectPrompt: string
  requestedEngine?: FalEngineId
  aspect?: '4:5' | '1:1' | '16:9' | '9:16'
  visualKit?: BrandVisualKit | null
  referenceImageUrls?: string[]
  preferTextFree?: boolean
}): Promise<{ ok: true; data: FalVisualGenerationResult } | { ok: false; error: string; needsApiKey?: boolean }> {
  const apiKey = (process.env.FAL_KEY || process.env.FAL_API_KEY || '').trim()
  // Only pass raster images (png/jpeg/webp/https) to fal.ai edit endpoints; SVG data URLs are rejected by vision encoders
  const refs = (params.referenceImageUrls || [])
    .filter((u) => {
      if (!u || typeof u !== 'string') return false
      if (/^https?:\/\//i.test(u)) return !/\.svg(\?|$)/i.test(u)
      if (/^data:image\/(png|jpe?g|webp);base64,/i.test(u)) return true
      return false
    })
    .slice(0, 6)

  const engine = selectFalEngine({
    requestedEngine: params.requestedEngine,
    industry: params.industry,
    prompt: params.subjectPrompt,
    hasReferencePhotos: refs.length > 0,
    preferTextFreeForHybrid: params.preferTextFree,
  })
  const spec = FAL_ENGINE_CATALOG[engine]
  const useEditEndpoint = Boolean(spec.supportsRefImages && spec.editEndpoint && refs.length > 0)
  const resolvedEndpoint = useEditEndpoint && spec.editEndpoint ? spec.editEndpoint : spec.endpoint

  const basePrompt = compileAntiSlopVisualPrompt({
    brandName: params.brandName,
    industry: params.industry,
    subjectPrompt: params.subjectPrompt,
    engine,
    visualKit: params.visualKit,
    preferTextFree: params.preferTextFree,
  })
  const compiledPrompt = useEditEndpoint
    ? stripLongDashes(
        `CRITICAL VISUAL REFERENCE MATCH: Study the ${refs.length} attached reference image(s) closely and faithfully preserve their exact aesthetic direction, product/UI craft, composition restraint, lighting, surface texture, and palette. Do NOT invent generic stock imagery that ignores the references. ${basePrompt}`
      )
    : basePrompt

  if (!apiKey) {
    return {
      ok: false,
      needsApiKey: true,
      error: `FAL_KEY is not configured yet. Routed to ${spec.label} (${resolvedEndpoint}). Add FAL_KEY in Vercel / .env.local to render live fal.ai visuals, or use Code Artboard / Upload Real Photo right now.`,
    }
  }

  const sizeMap: Record<string, { image_size: string; aspect_ratio: string }> = {
    '4:5': { image_size: 'portrait_4_3', aspect_ratio: '4:5' },
    '1:1': { image_size: 'square_hd', aspect_ratio: '1:1' },
    '16:9': { image_size: 'landscape_16_9', aspect_ratio: '16:9' },
    '9:16': { image_size: 'portrait_16_9', aspect_ratio: '9:16' },
  }
  const sizing = sizeMap[params.aspect || '4:5'] || sizeMap['4:5']

  const payload: Record<string, unknown> = {
    prompt: compiledPrompt,
    num_images: 1,
    aspect_ratio: sizing.aspect_ratio,
    output_format: 'png',
  }
  if (engine === 'flux-2-pro' || engine === 'recraft-v3') {
    payload.image_size = sizing.image_size
  }
  if (useEditEndpoint) {
    payload.image_urls = refs
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 55000)

  try {
    const response = await fetch(`https://fal.run/${resolvedEndpoint}`, {
      method: 'POST',
      headers: {
        Authorization: `Key ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })

    if (!response.ok) {
      const errText = await response.text().catch(() => '')
      return {
        ok: false,
        error: `fal.ai (${spec.label} via ${resolvedEndpoint}) returned ${response.status}: ${stripLongDashes(errText.slice(0, 220) || 'Generation failed.')}`,
      }
    }

    const json = (await response.json()) as {
      images?: Array<{ url?: string }>
      image?: { url?: string }
      data?: { images?: Array<{ url?: string }> }
    }
    const imageUrl =
      json?.images?.[0]?.url ||
      json?.image?.url ||
      json?.data?.images?.[0]?.url ||
      ''

    if (!imageUrl) {
      return { ok: false, error: `fal.ai (${spec.label}) returned no image URL. Please retry.` }
    }

    return {
      ok: true,
      data: {
        imageUrl,
        engine,
        engineLabel: useEditEndpoint ? `${spec.label} (${refs.length} ref${refs.length === 1 ? '' : 's'} active)` : spec.label,
        endpoint: resolvedEndpoint,
        compiledPrompt,
        approxCostUsd: spec.approxCostUsd,
        usedReferenceCount: useEditEndpoint ? refs.length : 0,
      },
    }
  } catch (err) {
    const msg = err instanceof Error && err.name === 'AbortError'
      ? `fal.ai (${spec.label}) timed out after 55s. Please retry.`
      : stripLongDashes(err instanceof Error ? err.message : 'fal.ai generation failed.')
    return { ok: false, error: msg }
  } finally {
    clearTimeout(timeout)
  }
}
