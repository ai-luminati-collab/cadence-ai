import crypto from 'node:crypto'
import { getSceneDiagnostics, isScreenProductBrand, type Placement } from './image-profile'
import { formatBrandKitForAgent } from './brand-kit'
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

export { isScreenProductBrand } from './image-profile'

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

const clean = (value: unknown, max = 600) => typeof value === 'string' ? stripLongDashes(value).replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '').slice(0, max) : ''

/** Turns a scene brief into ordered photographer's sentences. Empty when the brief is too thin to trust. */
export function sceneBriefText(scene: SceneBrief): string {
  const subject = clean(scene.subject), action = clean(scene.action), place = clean(scene.place)
  if (!subject || !place || !action) return ''
  const approach = clean(scene.approach, 80)
  const lowerLead = (s: string) => s ? s.charAt(0).toLowerCase() + s.slice(1) : ''
  return [
    approach && `Kind of picture: ${approach}.`,
    `${subject.charAt(0).toUpperCase()}${subject.slice(1)}${action ? `, ${lowerLead(action)}` : ''}, ${lowerLead(place)}.`,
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
  const screenBrand = isScreenProductBrand(params.industry)
  const escapedBrand = (params.brandName || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const scrubBrand = (value: string): string =>
    value && escapedBrand.length >= 2
      ? value.replace(new RegExp(`\\b${escapedBrand}\\b`, 'gi'), 'the brand')
      : value
  const stripScreenDirectives = (value: string): string => {
    if (!screenBrand || !value) return value
    return value
      .split(/(?<=[.!?;])\s+/)
      .filter(part => !/\b(panel in context|hovering beside|app(?:s)? like|minimal ui|user interface|ui hierarchy|app screen|dashboard|mockup|screenshot|browser window|interface layout|sidebar|toolbar)\b/i.test(part))
      .join(' ')
      .replace(/\bvisual feel:\s*(?:;|$)/i, '')
      .replace(/\s*;\s*;/g, ';')
      .replace(/^[\s;]+|[\s;]+$/g, '')
      .trim()
  }

  const kitHexes = params.visualKit?.colours?.length
    ? params.visualKit.colours.map(c => c.hex).filter(Boolean)
    : params.visualKit?.palette || []
  const paletteHint =
    kitHexes.length > 0
      ? `Color palette anchored to ${kitHexes.slice(0, 6).join(', ')}.`
      : ''
  const rawKitBrief = formatBrandKitForAgent(params.visualKit, { scope: 'art' })
  const rawStyleBrief = rawKitBrief
    ? stripScreenDirectives(scrubBrand(rawKitBrief)).replace(/[.\s]+$/, '')
    : ''
  const styleBrief = rawStyleBrief ? `Brand art direction: ${rawStyleBrief}.` : ''

  const textPolicy = 'Strictly ZERO embedded text, letters, watermarks, or logos. Preserve markings on real products only. Never redraw the brand logo.'

  const stripRawJsonBlobs = (value: string): string => {
    let out = ''
    let i = 0
    while (i < value.length) {
      if (value[i] === '{') {
        let depth = 0
        let j = i
        let inString = false
        let escaped = false
        for (; j < value.length; j++) {
          const ch = value[j]
          if (escaped) { escaped = false; continue }
          if (ch === '\\' && inString) { escaped = true; continue }
          if (ch === '"') { inString = !inString; continue }
          if (inString) continue
          if (ch === '{') depth++
          else if (ch === '}') {
            depth--
            if (depth === 0) break
          }
        }
        const slice = value.slice(i, j + 1)
        if (depth === 0 && /"(?:palette|font|logos|history|lessons)"/.test(slice)) {
          i = j + 1
          continue
        }
      }
      out += value[i++]
    }
    return out.replace(/\s+/g, ' ').trim()
  }
  const cleanedStylePatterns = stripScreenDirectives(scrubBrand(stripRawJsonBlobs(params.stylePatterns || '')))
  const patterns = cleanedStylePatterns
    ? `Take inspiration from the brand's style patterns (${cleanedStylePatterns}). Use them as a feel, not a template: the picture must be new.`
    : ''
  const realScene = screenBrand
    ? 'Show a real moment from life or objects that make the post idea visible. Include people only when the scene or brand calls for them. Do not draw app screens, interfaces, dashboards, phone or laptop screens with readable content.'
    : ''

  const rawSceneText = params.scene ? sceneBriefText(params.scene) : ''
  const sceneText = scrubBrand(rawSceneText)
  const avoid = (params.scene?.avoid || []).map(item => clean(item, 80)).filter(Boolean).slice(0, 8)
  const nonPhotoApproach = Boolean(
    params.scene?.approach && /\b(?:illustration|illustrated|graphic|collage|print|risograph|woodcut|paper-?cut|diagram|editorial graphic)\b/i.test(params.scene.approach)
  )
  // With a scene, the brand name stays out of the prompt so the model is not tempted to write it into the picture.
  const opening = sceneText
    ? `${nonPhotoApproach ? 'An editorial visual' : 'A real photograph'} for a ${params.industry} brand. ${sceneText}`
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

export interface FalVisualQueuedJob {
  requestId: string
  statusUrl: string
  responseUrl: string
  placement?: Placement
  engine: ResolvedFalEngineId
  engineLabel: string
  endpoint: string
  compiledPrompt: string
  approxCostUsd: string
  usedReferenceCount: number
  aspect: string
  size: string
  startedAt: number
  hasScene: boolean
  sceneSummary?: Record<string, unknown> | null
}

export type FalVisualStartResult =
  | { ok: true; status: 'done'; data: FalVisualGenerationResult }
  | { ok: true; status: 'queued'; job: FalVisualQueuedJob }
  | { ok: false; error: string; needsApiKey?: boolean }

export type FalVisualPollResult =
  | { ok: true; status: 'pending' }
  | { ok: true; status: 'done'; data: FalVisualGenerationResult }
  | { ok: false; error: string }

const FAL_QUEUE_STATUS_RE = /^https:\/\/queue\.fal\.run\/openai\/gpt-image-2(?:\/edit)?\/requests\/[a-zA-Z0-9-]+\/status$/
const FAL_QUEUE_RESPONSE_RE = /^https:\/\/queue\.fal\.run\/openai\/gpt-image-2(?:\/edit)?\/requests\/[a-zA-Z0-9-]+$/
const FAL_JOB_MAX_AGE_MS = 15 * 60 * 1000

function falJobSigningKey(): Buffer {
  const secret =
    process.env.CONNECTION_ENC_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.FAL_KEY?.trim() ||
    process.env.FAL_API_KEY?.trim()
  if (!secret) throw new Error('No signing key available for picture jobs.')
  return Buffer.from(crypto.hkdfSync('sha256', secret, 'blanc', 'fal-visual-job-v1', 32))
}

/** Signs a queued fal.ai job payload bound to brandId so poll requests cannot tamper with job URLs or tenant metadata. */
export function signFalVisualJob(job: FalVisualQueuedJob, brandId: string): string {
  const payload = Buffer.from(JSON.stringify(job), 'utf8').toString('base64url')
  const mac = crypto
    .createHmac('sha256', falJobSigningKey())
    .update(`v1:${brandId}:${payload}`)
    .digest('base64url')
  return `v1.${payload}.${mac}`
}

/** Verifies a signed job token for brandId and checks URL allowlists and expiration. */
export function verifyFalVisualJob(token: string, brandId: string): FalVisualQueuedJob | null {
  try {
    if (typeof token !== 'string' || !brandId) return null
    const parts = token.split('.')
    if (parts.length !== 3 || parts[0] !== 'v1') return null
    const [, payload, mac] = parts
    const expected = crypto
      .createHmac('sha256', falJobSigningKey())
      .update(`v1:${brandId}:${payload}`)
      .digest('base64url')
    const a = Buffer.from(mac, 'utf8')
    const b = Buffer.from(expected, 'utf8')
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as FalVisualQueuedJob
    if (!parsed || typeof parsed.requestId !== 'string') return null
    if (!FAL_QUEUE_STATUS_RE.test(parsed.statusUrl) || !FAL_QUEUE_RESPONSE_RE.test(parsed.responseUrl)) return null
    const age = Date.now() - Number(parsed.startedAt || 0)
    if (!Number.isFinite(age) || age < -60_000 || age > FAL_JOB_MAX_AGE_MS) return null
    return parsed
  } catch {
    return null
  }
}

function extractFalImageUrl(body: unknown): string {
  const obj = body as {
    images?: Array<{ url?: string }>
    image?: { url?: string }
    data?: { images?: Array<{ url?: string }> }
  } | null
  return obj?.images?.[0]?.url || obj?.image?.url || obj?.data?.images?.[0]?.url || ''
}

function logFalPicture(payload: Record<string, unknown>) {
  if (process.env.NODE_ENV === 'test') return
  const { compiledPrompt: _prompt, scene: _scene, errorReason, ...safe } = payload
  const reason = typeof errorReason === 'string'
    ? /timeout/i.test(errorReason) ? 'timeout' : /no image/i.test(errorReason) ? 'missing_output' : 'provider_error'
    : null
  console.info('[BLANC:picture]', JSON.stringify({ ...safe, reason }))
}

function buildSceneSummary(scene?: SceneBrief | null) {
  if (!scene) return null
  const sceneDiag = getSceneDiagnostics(scene)
  return {
    layout: scene.layout,
    approach: scene.approach || '',
    thinking: scene.thinking || '',
    copyIdea: scene.copyIdea || '',
    connection: scene.connection || '',
    textSpace: scene.textSpace || '',
    critic: sceneDiag ? {
      copy: sceneDiag.criticCopy ?? null,
      brand: sceneDiag.criticBrand ?? null,
      note: sceneDiag.criticNote || '',
      rewritten: sceneDiag.rewritten,
      elapsedMs: sceneDiag.elapsedMs,
      timedOut: Boolean(sceneDiag.timedOut),
    } : null,
  }
}

/**
 * Submit a GPT Image 2 job to fal.ai Queue API without holding a long-lived HTTP connection open.
 * Returns status='done' immediately when a local fake/mock returns images directly, or status='queued'
 * with short-lived polling coordinates for real fal.ai renders.
 */
export async function startFalVisualJob(params: Parameters<typeof generateFalVisual>[0]): Promise<FalVisualStartResult> {
  const fakeBase = process.env.NODE_ENV === 'development' && process.env.SCALEWAY_BASE_URL === 'http://127.0.0.1:3199/v1' ? 'http://127.0.0.1:3199/images' : ''
  const apiKey = (process.env.FAL_KEY || process.env.FAL_API_KEY || '').trim()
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
  const tastePrompt = () => compileAntiSlopVisualPrompt({
    brandName: params.brandName,
    industry: params.industry,
    subjectPrompt: params.subjectPrompt,
    engine,
    visualKit: params.visualKit,
    preferTextFree: true,
    stylePatterns: params.stylePatterns,
  })
  const compiledPrompt = params.basePhotoPrompt || (useEditEndpoint
    ? "Keep the product exactly as it is in the attached photos; do not reuse the photo's background. " + tastePrompt()
    : tastePrompt())

  if (!apiKey && !fakeBase) {
    return {
      ok: false,
      needsApiKey: true,
      error: 'Pictures are temporarily unavailable.',
    }
  }

  const aspect = params.aspect || '4:5'
  const sizes = { '4:5': [1024, 1280], '1:1': [1024, 1024], '16:9': [1536, 864], '9:16': [864, 1536] }
  const [width, height] = sizes[aspect] || sizes['4:5']
  const size = `${width}x${height}`
  const payload: Record<string, unknown> = {
    prompt: compiledPrompt, num_images: 1, output_format: 'png', quality: 'high', image_size: { width, height },
  }
  if (useEditEndpoint) payload.image_urls = refs

  let settleRejectedPicture: Awaited<ReturnType<typeof import('./brand-chat/picture-spend').reserveChatPicture>> = null
  if (!fakeBase && params.brandId?.startsWith('brand_chat_')) {
    try {
      const { reserveChatPicture } = await import('./brand-chat/picture-spend')
      settleRejectedPicture = await reserveChatPicture(params.brandId, resolvedEndpoint, refs.length, compiledPrompt)
    } catch {
      return { ok: false, error: 'I can’t use the picture budget right now.' }
    }
  }

  const startedAt = Date.now()
  const sceneSummary = buildSceneSummary(params.scene)
  const placement = params.scene ? { layout: params.scene.layout, textSpace: params.scene.textSpace } : undefined
  const engineLabel = useEditEndpoint ? `${spec.label} (${refs.length} ref${refs.length === 1 ? '' : 's'} active)` : spec.label
  const usedReferenceCount = useEditEndpoint ? refs.length : 0

  const controller = new AbortController()
  const submitTimeout = setTimeout(() => controller.abort(), Math.min(params.timeoutMs || 30_000, 45_000))
  try {
    const submitBase = fakeBase || 'https://queue.fal.run'
    const response = await fetch(`${submitBase}/${resolvedEndpoint}`, {
      method: 'POST',
      headers: {
        ...(!fakeBase ? { Authorization: `Key ${apiKey}` } : {}),
        'Content-Type': 'application/json',
        'x-app-fal-disable-fallback': 'true',
        'X-Fal-No-Retry': 'true',
        'X-Fal-Store-IO': '0',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        await settleRejectedPicture?.(0, { httpStatus: response.status }).catch(() => undefined)
      }
      const errBody = await response.text().catch(() => '')
      logFalPicture({ ok: false, httpStatus: response.status, errorReason: errBody.slice(0, 240) || `HTTP ${response.status}`, elapsedMs: Date.now() - startedAt, engine, endpoint: resolvedEndpoint, aspect, size, quality: 'high', usedReferenceCount, hasScene: Boolean(params.scene), scene: sceneSummary, compiledPrompt })
      return { ok: false, error: 'The picture could not be made. Try again.' }
    }

    const json = (await response.json()) as Record<string, unknown>
    const requestId = typeof json?.request_id === 'string' ? json.request_id : response.headers.get('x-fal-request-id') || ''
    if (requestId) await settleRejectedPicture?.noteRun(requestId).catch(() => undefined)
    const directUrl = extractFalImageUrl(json)
    if (directUrl) {
      logFalPicture({ ok: true, httpStatus: 200, errorReason: null, queueId: typeof json?.request_id === 'string' ? json.request_id : null, elapsedMs: Date.now() - startedAt, engine, endpoint: resolvedEndpoint, aspect, size, quality: 'high', usedReferenceCount, hasScene: Boolean(params.scene), scene: sceneSummary, compiledPrompt })
      return {
        ok: true,
        status: 'done',
        data: { placement, imageUrl: directUrl, engine, engineLabel, endpoint: resolvedEndpoint, compiledPrompt, approxCostUsd: spec.approxCostUsd, usedReferenceCount },
      }
    }

    const statusUrl = typeof json?.status_url === 'string' ? json.status_url : ''
    const responseUrl = typeof json?.response_url === 'string' ? json.response_url : ''
    if (!fakeBase && requestId && FAL_QUEUE_STATUS_RE.test(statusUrl) && FAL_QUEUE_RESPONSE_RE.test(responseUrl)) {
      return {
        ok: true,
        status: 'queued',
        job: {
          requestId, statusUrl, responseUrl, placement, engine, engineLabel, endpoint: resolvedEndpoint,
          compiledPrompt, approxCostUsd: spec.approxCostUsd, usedReferenceCount, aspect, size, startedAt,
          hasScene: Boolean(params.scene), sceneSummary,
        },
      }
    }

    logFalPicture({ ok: false, errorReason: 'No image URL or queue handle in response', elapsedMs: Date.now() - startedAt, engine, endpoint: resolvedEndpoint, aspect, size, quality: 'high', usedReferenceCount, hasScene: Boolean(params.scene), scene: sceneSummary, compiledPrompt })
    return { ok: false, error: 'No picture came back. Please retry.' }
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError'
    logFalPicture({ ok: false, errorReason: isAbort ? 'Submit timeout' : (err instanceof Error ? err.message.slice(0, 180) : 'Unknown error'), elapsedMs: Date.now() - startedAt, engine, endpoint: resolvedEndpoint, aspect, size, quality: 'high', usedReferenceCount, hasScene: Boolean(params.scene), scene: sceneSummary, compiledPrompt })
    return { ok: false, error: isAbort ? 'The picture took too long. Please retry.' : 'The picture could not be made. Try again.' }
  } finally {
    clearTimeout(submitTimeout)
  }
}

/** Check a queued fal.ai GPT Image 2 job once (~200ms). Strictly restricted to fal.ai GPT Image 2 queue URLs. */
export async function pollFalVisualJob(job: FalVisualQueuedJob): Promise<FalVisualPollResult> {
  const apiKey = (process.env.FAL_KEY || process.env.FAL_API_KEY || '').trim()
  if (!apiKey) return { ok: false, error: 'Pictures are temporarily unavailable.' }
  if (!FAL_QUEUE_STATUS_RE.test(job.statusUrl) || !FAL_QUEUE_RESPONSE_RE.test(job.responseUrl)) {
    return { ok: false, error: 'The picture could not be made. Try again.' }
  }
  const logMeta = {
    queueId: job.requestId,
    elapsedMs: Date.now() - (Number(job.startedAt) || Date.now()),
    engine: job.engine,
    endpoint: job.endpoint,
    aspect: job.aspect,
    size: job.size,
    quality: 'high',
    usedReferenceCount: job.usedReferenceCount,
    hasScene: job.hasScene,
    scene: job.sceneSummary ?? null,
    compiledPrompt: job.compiledPrompt,
  }
  try {
    const statusRes = await fetch(job.statusUrl, {
      method: 'GET',
      headers: { Authorization: `Key ${apiKey}` },
      signal: AbortSignal.timeout(15_000),
    })
    if (!statusRes.ok) {
      const errBody = await statusRes.text().catch(() => '')
      logFalPicture({ ...logMeta, ok: false, httpStatus: statusRes.status, errorReason: `Queue status HTTP ${statusRes.status}: ${errBody.slice(0, 180)}` })
      return { ok: false, error: 'The picture could not be made. Try again.' }
    }
    const statusJson = (await statusRes.json()) as { status?: string; error?: string }
    const status = String(statusJson?.status || '').toUpperCase()
    if (status === 'COMPLETED') {
      const finalRes = await fetch(job.responseUrl, {
        method: 'GET',
        headers: { Authorization: `Key ${apiKey}` },
        signal: AbortSignal.timeout(20_000),
      })
      if (!finalRes.ok) {
        const errBody = await finalRes.text().catch(() => '')
        logFalPicture({ ...logMeta, ok: false, httpStatus: finalRes.status, errorReason: `Queue result HTTP ${finalRes.status}: ${errBody.slice(0, 180)}` })
        return { ok: false, error: 'The picture could not be made. Try again.' }
      }
      const finalJson = (await finalRes.json()) as Record<string, unknown>
      const imageUrl = extractFalImageUrl(finalJson)
      if (!imageUrl) {
        logFalPicture({ ...logMeta, ok: false, errorReason: 'No image URL in queue result' })
        return { ok: false, error: 'No picture came back. Please retry.' }
      }
      logFalPicture({ ...logMeta, ok: true, httpStatus: 200, errorReason: null })
      return {
        ok: true,
        status: 'done',
        data: {
          placement: job.placement,
          imageUrl,
          engine: job.engine,
          engineLabel: job.engineLabel,
          endpoint: job.endpoint,
          compiledPrompt: job.compiledPrompt,
          approxCostUsd: job.approxCostUsd,
          usedReferenceCount: job.usedReferenceCount,
        },
      }
    }
    if (status === 'FAILED' || status === 'CANCELLED') {
      logFalPicture({ ...logMeta, ok: false, errorReason: `Queue ${status}: ${String(statusJson?.error || '').slice(0, 180)}` })
      return { ok: false, error: 'The picture could not be made. Try again.' }
    }
    return { ok: true, status: 'pending' }
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError'
    if (isAbort) return { ok: true, status: 'pending' }
    logFalPicture({ ...logMeta, ok: false, errorReason: err instanceof Error ? err.message.slice(0, 180) : 'Poll error' })
    return { ok: false, error: 'The picture could not be made. Try again.' }
  }
}

/**
 * Execute live generation on fal.ai using a single FAL_KEY env var.
 * Fails gracefully with a clear setup hint when FAL_KEY is not configured yet.
 */
export async function generateFalVisual(params: {
  brandId?: string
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
  /** Validated, overlay-free scene fields from the still-picture entry point. */
  basePhotoPrompt?: string
}): Promise<{ ok: true; data: FalVisualGenerationResult } | { ok: false; error: string; needsApiKey?: boolean }> {
  const started = await startFalVisualJob(params)
  if (!started.ok) return started
  if (started.status === 'done') return { ok: true, data: started.data }

  const deadline = Date.now() + (params.timeoutMs || 180_000)
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 2500))
    const polled = await pollFalVisualJob(started.job)
    if (!polled.ok) return polled
    if (polled.status === 'done') return { ok: true, data: polled.data }
  }
  return { ok: false, error: 'The picture took too long. Please retry.' }
}
