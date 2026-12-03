import type { Placement } from './image-profile'
import type { BrandVisualKit } from '@/stores/brand'

const stripLongDashes = (s: string): string =>
  (s || '').replace(/\s*[\u2014\u2013]\s*/g, ', ').replace(/\s{2,}/g, ' ').trim()

export type FalEngineId = 'auto' | 'gpt-image-2'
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
  'gpt-image-2': {
    id: 'gpt-image-2',
    label: 'GPT Image 2',
    endpoint: 'openai/gpt-image-2',
    editEndpoint: 'openai/gpt-image-2/edit',
    bestFor: 'Stylized creative campaigns, multi-object conceptual scenes, embedded ad typography',
    approxCostUsd: 'Token billed; varies with references, size and output quality',
    supportsRefImages: true,
  },
}

export function selectFalEngine(params: {
  requestedEngine?: FalEngineId
  industry: string
  prompt: string
  hasReferencePhotos?: boolean
  hasProductPhotos?: boolean
  preferTextFreeForHybrid?: boolean
}): ResolvedFalEngineId {
  void params // Legacy overrides cannot select a different model.
  return 'gpt-image-2'
}

/** App, software and online-service brands: their product is a screen, which AI cannot draw truthfully. */
export function isScreenProductBrand(industry: string): boolean {
  return /\b(apps?|saas|software|ai|mac|ios|android|productivity|developer|api)\b/i.test(industry || '')
}

/** One shootable moment, written by the art director (lib/art-director) before the picture is made. */
export interface SceneBrief extends Placement {
  copyIdea: string
  connection: string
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
  if (!subject || !place || !action) return ''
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

  const textPolicy = 'Strictly ZERO embedded text, letters, watermarks, or logos. Preserve markings on real products only. Never redraw the brand logo.'

  const patterns = params.stylePatterns
    ? `Take inspiration from the brand's style patterns (${params.stylePatterns}). Use them as a feel, not a template: the picture must be new.`
    : ''
  const realScene = isScreenProductBrand(params.industry)
    ? 'Show a real moment from life or objects that make the post idea visible. Include people only when the scene or brand calls for them. Do not draw app screens, interfaces, dashboards, phone or laptop screens with readable content.'
    : ''

  const sceneText = params.scene ? sceneBriefText(params.scene) : ''
  const avoid = (params.scene?.avoid || []).map(item => clean(item, 80)).filter(Boolean).slice(0, 8)
  // With a scene, the brand name stays out of the prompt so the model is not tempted to write it into the picture.
  const opening = sceneText
    ? `A real photograph for a ${params.industry} brand. ${sceneText}`
    : `Editorial picture for a ${params.industry || 'brand'} audience: ${params.subjectPrompt.trim()}.`

  return stripLongDashes(
    [
      opening,
      realScene,
      paletteHint,
      styleBrief,
      patterns,
      sceneText ? '' : 'Use 35mm editorial photography. Leave the lower third calm and empty. Show the idea through a visible action or an object specific to this post. Avoid stock poses.',
      avoid.length ? `Also avoid: ${avoid.join('; ')}.` : '',
      textPolicy,
    ]
      .filter(Boolean)
      .join(' ')
  )
}

export interface FalVisualGenerationResult {
  placement?: Placement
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
  const fakeBase = process.env.NODE_ENV === 'development' && process.env.SCALEWAY_BASE_URL === 'http://127.0.0.1:3199/v1' ? 'http://127.0.0.1:3199/images' : ''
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
  refs = refs.slice(0, 16)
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

  if (!apiKey && !fakeBase) {
    return {
      ok: false,
      needsApiKey: true,
      error: 'Pictures are not switched on yet. You can use your own photo meanwhile.',
    }
  }

  const sizes = { '4:5': [1024, 1280], '1:1': [1024, 1024], '16:9': [1536, 864], '9:16': [864, 1536] }
  const [width, height] = sizes[params.aspect || '4:5'] || sizes['4:5']
  const payload: Record<string, unknown> = {
    prompt: compiledPrompt, num_images: 1, output_format: 'png', quality: 'high', image_size: { width, height },
  }
  if (useEditEndpoint) {
    payload.image_urls = refs
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), params.timeoutMs || 55_000)

  try {
    const response = await fetch(`${fakeBase || 'https://fal.run'}/${resolvedEndpoint}`, {
      method: 'POST',
      headers: {
        ...(!fakeBase ? { Authorization: `Key ${apiKey}` } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })

    if (!response.ok) {
      return {
        ok: false,
        error: `The picture could not be made. Try again.`,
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
      return { ok: false, error: `No picture came back. Please retry.` }
    }

    return {
      ok: true,
      data: {
        placement: params.scene ? { layout: params.scene.layout, textSpace: params.scene.textSpace } : undefined,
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
      ? `The picture took too long. Please retry.`
      : 'The picture could not be made. Try again.'
    return { ok: false, error: msg }
  } finally {
    clearTimeout(timeout)
  }
}
