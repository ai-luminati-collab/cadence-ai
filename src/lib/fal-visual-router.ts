/**
 * BLANC Phase 2: Tier 2 fal.ai 4-Engine Visual Router
 *
 * Single FAL_KEY unified router covering every organic/photorealistic/stylized visual job:
 *   1. flux-2-pro     (fal-ai/flux-2-pro)              : Photorealistic humans, food, skincare, luxury spaces + multi-ref anchoring
 *   2. nano-banana-2.1(google/nano-banana-2.1)           : Product-in-scene composites, exact prompt following & visual edits
 *   3. gpt-image-2    (openai/gpt-image-2)           : Conceptual campaigns, surreal brand art & complex text-in-image ads
 *   4. recraft-v3     (fal-ai/recraft/v3/text-to-image): Clean flat editorial illustrations, brand icons & non-human vector art
 *
 * Never passes raw user topics straight to an image model; compiles camera/lighting grammar,
 * brand hex tokens, reference-photo anchoring, and strict anti-AI-slop guardrails.
 */

import type { BrandVisualKit } from '@/stores/brand'

const stripLongDashes = (s: string): string =>
  (s || '').replace(/\s*[\u2014\u2013]\s*/g, ', ').replace(/\s{2,}/g, ' ').trim()

export type FalEngineId = 'auto' | 'flux-2-pro' | 'nano-banana-2.1' | 'gpt-image-2' | 'recraft-v3'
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
  'nano-banana-2.1': {
    id: 'nano-banana-2.1',
    label: 'Nano Banana 2.1 (Reference & Scene Conditioning)',
    endpoint: 'google/nano-banana-2.1',
    editEndpoint: 'google/nano-banana-2.1/edit',
    bestFor: 'Exact visual reference matching, product/UI placement, style transfer, ad composites',
    approxCostUsd: 'Token billed; varies with references, thinking and output resolution',
    supportsRefImages: true,
  },
  'gpt-image-2': {
    id: 'gpt-image-2',
    label: 'GPT Image 2 (Conceptual & Typography Ads)',
    endpoint: 'openai/gpt-image-2',
    editEndpoint: 'openai/gpt-image-2/edit',
    bestFor: 'Stylized creative campaigns, multi-object conceptual scenes, embedded ad typography',
    approxCostUsd: 'Token billed; varies with references, size and output quality',
    supportsRefImages: true,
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
 * ALWAYS route to a true multi-reference `/edit` engine (Nano Banana 2.1, GPT Image 2 or FLUX.2 Pro)
 * so reference photos/moodboards are ACTUALLY seen by the model instead of silently ignored!
 */
export function selectFalEngine(params: {
  requestedEngine?: FalEngineId
  industry: string
  prompt: string
  hasReferencePhotos?: boolean
  hasProductPhotos?: boolean
  preferTextFreeForHybrid?: boolean
}): ResolvedFalEngineId {
  if (params.requestedEngine && params.requestedEngine !== 'auto' && Object.hasOwn(FAL_ENGINE_CATALOG, params.requestedEngine)) {
    return params.requestedEngine
  }
  const combined = `${params.industry || ''} ${params.prompt || ''}`.toLowerCase()

  if (params.hasReferencePhotos && params.hasProductPhotos) {
    return /\b(?:text|label|typography|lettering|logo)\b/i.test(combined) ? 'gpt-image-2' : 'nano-banana-2.1'
  }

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
    return 'nano-banana-2.1'
  }

  if (/\b(illustration|vector|flat art|isometric|icon|editorial art|line art|minimalist drawing)\b/i.test(combined)) {
    return 'recraft-v3'
  }
  // App and software brands get a real photographic scene, not a flat illustration of a screen.
  if (isScreenProductBrand(params.industry)) return 'flux-2-pro'
  if (
    !params.preferTextFreeForHybrid &&
    /\b(poster|billboard|magazine cover|surreal|conceptual ad|typography|headline on image)\b/i.test(combined)
  ) {
    return 'gpt-image-2'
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
/** App, software and online-service brands: their product is a screen, which AI cannot draw truthfully. */
export function isScreenProductBrand(industry: string): boolean {
  return /\b(apps?|saas|software|ai|mac|ios|android|productivity|developer|api)\b/i.test(industry || '')
}

/** One shootable moment, written by the art director (lib/art-director) before the picture is made. */
export interface SceneBrief {
  /** The art director's reasoning; kept for the record, not sent to the image model. */
  thinking?: string
  /** The kind of picture chosen for this post. */
  approach?: string
  subject: string
  action: string
  place: string
  proofDetail: string
  composition: string
  textSpace: string
  camera: string
  light: string
  colour: string
  mood: string
  avoid: string[]
}

const clean = (value: unknown, max = 220) => typeof value === 'string' ? stripLongDashes(value).replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '').slice(0, max) : ''

/** Turns a scene brief into ordered photographer's sentences. Empty when the brief is too thin to trust. */
export function sceneBriefText(scene: SceneBrief): string {
  const subject = clean(scene.subject), action = clean(scene.action), place = clean(scene.place)
  if (!subject || !place) return ''
  const approach = clean(scene.approach, 80)
  return [
    approach && `Kind of picture: ${approach}.`,
    `${subject.charAt(0).toUpperCase()}${subject.slice(1)}${action ? `, ${action}` : ''}, ${place}.`,
    clean(scene.proofDetail) && `A true-to-life detail: ${clean(scene.proofDetail)}.`,
    clean(scene.composition) && `Composition: ${clean(scene.composition)}.`,
    clean(scene.textSpace) && `Keep ${clean(scene.textSpace)} calm and evenly toned, free of objects, for a headline added later.`,
    clean(scene.camera) && `Camera: ${clean(scene.camera)}.`,
    clean(scene.light) && `Light: ${clean(scene.light)}.`,
    clean(scene.colour) && `Colour: ${clean(scene.colour)}.`,
    clean(scene.mood) && `Mood: ${clean(scene.mood)}.`,
  ].filter(Boolean).join(' ')
}

export function compileAntiSlopVisualPrompt(params: {
  brandName: string
  industry: string
  subjectPrompt: string
  engine: ResolvedFalEngineId
  visualKit?: BrandVisualKit | null
  preferTextFree?: boolean
  stylePatterns?: string
  scene?: SceneBrief | null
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
    'nano-banana-2.1':
      'Commercial studio composition with crisp physical lighting, accurate product geometry and proportions, realistic shadows and reflections. Avoid distorted packaging, extra artifacts, and generic AI glow.',
    'gpt-image-2':
      'High-craft editorial campaign art direction with intentional negative space, clean visual hierarchy, crisp typography if requested, and modern agency taste. Avoid cluttered layouts and generic clip-art.',
    'recraft-v3':
      'Clean flat editorial illustration with disciplined geometric shapes, balanced whitespace, refined modern print aesthetic. Avoid muddy 3D glowing spheres, generic tech gradients, and visual clutter.',
  }

  const textPolicy = params.preferTextFree
    ? 'Strictly ZERO embedded text, letters, watermarks, or logos inside the image so clean overlay typography can be composited on top.'
    : 'Zero watermarks, zero gibberish characters, zero misspelled labels.'

  const patterns = params.stylePatterns
    ? `Take inspiration from the brand's style patterns (${params.stylePatterns}). Use them as a feel, not a template: the picture must be new.`
    : ''
  const realScene = isScreenProductBrand(params.industry)
    ? 'Show a real moment from life: real people, real places, real objects where this product helps. Do not draw app screens, interfaces, dashboards, phone or laptop screens with readable content.'
    : ''

  const sceneText = params.scene ? sceneBriefText(params.scene) : ''
  const avoid = (params.scene?.avoid || []).map(item => clean(item, 80)).filter(Boolean).slice(0, 8)
  // With a scene, the brand name stays out of the prompt so the model is not tempted to write it into the picture.
  const opening = sceneText
    ? `A real photograph for a ${params.industry} brand. ${sceneText}`
    : `Editorial brand visual for ${params.brandName} (${params.industry}): ${params.subjectPrompt.trim()}.`

  return stripLongDashes(
    [
      opening,
      realScene,
      paletteHint,
      styleBrief,
      patterns,
      grammarByEngine[params.engine],
      avoid.length ? `Also avoid: ${avoid.join('; ')}.` : '',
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
  /** Real photos the picture must keep exactly: the product, or the owner's own post photo. Sent to the model as images. */
  referenceImageUrls?: string[]
  /** Patterns read from the owner's style references (lib/style-patterns, server only). The references themselves never reach the image model. */
  stylePatterns?: string
  /** The art director's scene for this post (lib/art-director, server only). */
  scene?: SceneBrief | null
  preferTextFree?: boolean
  hasProductPhotos?: boolean
  timeoutMs?: number
}): Promise<{ ok: true; data: FalVisualGenerationResult } | { ok: false; error: string; needsApiKey?: boolean }> {
  const apiKey = (process.env.FAL_KEY || process.env.FAL_API_KEY || '').trim()
  // Only pass raster images (png/jpeg/webp/https) to fal.ai edit endpoints; SVG data URLs are rejected by vision encoders
  let refs = (params.referenceImageUrls || [])
    .filter((u) => {
      if (!u || typeof u !== 'string') return false
      if (/^https?:\/\//i.test(u)) return !/\.svg(\?|$)/i.test(u)
      if (/^data:image\/(png|jpe?g|webp);base64,/i.test(u)) return true
      return false
    })


  const engine = selectFalEngine({
    requestedEngine: params.requestedEngine,
    industry: params.industry,
    prompt: [params.subjectPrompt, params.scene?.subject, params.scene?.place].filter(Boolean).join(' '),
    hasReferencePhotos: refs.length > 0,
    hasProductPhotos: params.hasProductPhotos,
    preferTextFreeForHybrid: params.preferTextFree,
  })
  const spec = FAL_ENGINE_CATALOG[engine]
  refs = refs.slice(0, engine === 'nano-banana-2.1' ? 14 : engine === 'gpt-image-2' ? 16 : 6)
  const useEditEndpoint = Boolean(spec.supportsRefImages && spec.editEndpoint && refs.length > 0)
  const resolvedEndpoint = useEditEndpoint && spec.editEndpoint ? spec.editEndpoint : spec.endpoint

  const stylePatterns = params.stylePatterns?.trim() || ''
  const basePrompt = compileAntiSlopVisualPrompt({
    brandName: params.brandName,
    industry: params.industry,
    subjectPrompt: params.subjectPrompt,
    engine,
    visualKit: params.visualKit,
    preferTextFree: params.preferTextFree,
    stylePatterns,
    scene: params.scene,
  })
  const compiledPrompt = useEditEndpoint
    ? stripLongDashes(
        `The ${refs.length} attached photo(s) show the real product. Keep the product exactly as it is: shape, colour, material, label. Build a new scene around it; do not reuse the photo's background, crop or framing. ${basePrompt}`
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
    ...(engine === 'gpt-image-2' ? {} : { aspect_ratio: sizing.aspect_ratio }),
    output_format: 'png',
  }
  if (engine === 'gpt-image-2') {
    payload.image_size = params.aspect === '4:5' || !params.aspect ? { width: 1024, height: 1280 } : sizing.image_size
    payload.quality = 'high'
  } else if (engine === 'nano-banana-2.1') {
    payload.resolution = '1K'
  } else if (engine === 'flux-2-pro' || engine === 'recraft-v3') {
    payload.image_size = sizing.image_size
  }
  if (useEditEndpoint) {
    payload.image_urls = refs
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), params.timeoutMs || 55_000)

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
      return {
        ok: false,
        error: `fal.ai (${spec.label} via ${resolvedEndpoint}) returned ${response.status}. Generation failed.`,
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
