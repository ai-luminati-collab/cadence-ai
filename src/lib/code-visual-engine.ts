/**
 * BLANC Phase 2: Tier 1 Bespoke Code-Rendered Visual Engine & Tier 3 Hybrid Photo+Code Overlay
 *
 * Generates pixel-exact, bespoke HTML + inline CSS Grid/Flexbox + inline SVG social graphics
 * sized to exact social artboard dimensions (1080x1350, 1080x1080, 1200x675, 1080x1920)
 * using the brand's exact palette, typography, logo lockup, and Verified Claim Bank.
 *
 * Key guarantees:
 * 1. Strictly sanitized HTML/CSS (zero scripts, zero event handlers, zero external trackers).
 * 2. Runs on existing Scaleway open-source LLM (~$0.001/graphic, $0 fal.ai spend).
 * 3. Supports surgical founder code edits ("make column 2 wider", "switch to cream background").
 * 4. Tier 3 Hybrid mode composites pixel-exact code typography & badges over real or fal.ai photos.
 */

import { runSpecialistJson } from './agent-runtime'
import { DESIGN_JUDGEMENT, designSkill } from './art-director'
import { stripLongDashes } from './text-hygiene'
import { ARTBOARD_DIMENSIONS, sanitizeArtboardHtml, type ArtboardAspect } from './code-visual-utils'
import type { BrandVisualKit, VerifiedClaimItem } from '@/stores/brand'

export { ARTBOARD_DIMENSIONS, sanitizeArtboardHtml, buildHybridPhotoOverlayHtml, type ArtboardAspect } from './code-visual-utils'

export interface BespokeCodeVisualResult {
  html: string
  aspect: ArtboardAspect
  width: number
  height: number
  designType: string
  summary: string
  modelUsed: string
}

/**
 * Deterministic brand palette resolver from BrandVisualKit + industry cues.
 */
function resolveBrandTokens(brandName: string, industry: string, visualKit?: BrandVisualKit | null) {
  const prefersLight = /skincare|beauty|cosmetic|wellness|hospitality|hotel|resort|bakery|cafe|fashion|minimal/i.test(
    `${industry} ${visualKit?.externalBrief || ''}`
  )
  const palette = visualKit?.palette || []
  const bg = palette[0] || (prefersLight ? '#FAFAF8' : '#09090B')
  const surface = palette[1] || (prefersLight ? '#FFFFFF' : '#141418')
  const accent = palette[2] || (prefersLight ? '#111111' : '#FFFFFF')
  const ink = prefersLight ? '#0B0B0D' : '#F8F8FA'
  const muted = prefersLight ? '#52525B' : '#A1A1AA'
  const border = prefersLight ? 'rgba(11,11,13,0.12)' : 'rgba(255,255,255,0.12)'
  return { bg, surface, accent, ink, muted, border, prefersLight, brandUpper: brandName.toUpperCase() }
}

/**
 * Tier 1: Bespoke Design-to-Code Specialist.
 * Generates custom-coded, pixel-exact HTML + inline CSS Grid/Flexbox + inline SVG graphics
 * for informative, non-human social assets (diagrams, charts, matrices, checklists, UI cards).
 */
export async function generateBespokeCodeArtboard(params: {
  brandName: string
  industry: string
  platform: string
  format: string
  pillar: string
  topic: string
  headline: string
  subcopy: string
  caption?: string
  aspect?: ArtboardAspect
  visualKit?: BrandVisualKit | null
  claimBank?: VerifiedClaimItem[]
  existingHtml?: string
  editInstruction?: string
}): Promise<{ ok: true; data: BespokeCodeVisualResult } | { ok: false; error: string }> {
  const aspect: ArtboardAspect =
    params.aspect ||
    (params.platform.toLowerCase().includes('x') ? '16:9' : params.format === 'Story' ? '9:16' : '4:5')
  const { width, height } = ARTBOARD_DIMENSIONS[aspect]
  const tokens = resolveBrandTokens(params.brandName, params.industry, params.visualKit)

  const verifiedFacts = (params.claimBank || [])
    .filter((c) => c.approved && c.source !== 'hypothesis')
    .slice(0, 12)
    .map((c) => `- ${c.claim}`)
    .join('\n')

  const GRAPHIC_SKILLS = [designSkill('05'), designSkill('03')].filter(Boolean).join('\n\n---\n\n')
  const systemPrompt = `You are BLANC's Principal Design-to-Code Art Director.
Your job is to write BESPOKE, pixel-precise, agency-grade HTML + inline CSS + inline SVG for an informative, non-human social graphic sized strictly to ${width}px x ${height}px.

HOW TO WORK:
${DESIGN_JUDGEMENT}
Start from the content: what is the one idea, and what kind of graphic makes it land fastest for this brand's audience? Only then design.

STRICT VISUAL CRAFT RULES:
1. Root element MUST be a single <div> with exact inline dimensions:
   style="width:${width}px;height:${height}px;box-sizing:border-box;overflow:hidden;position:relative;display:flex;flex-direction:column;justify-content:space-between;padding:64px;background:${tokens.bg};color:${tokens.ink};font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;"
   Inside the root, DESIGN the background from the brand palette (a soft gradient between brand colours, a large accent shape bleeding off the edge, an oversized numeral or quotation mark, a subtle grain or paper texture via inline SVG). Pick what suits this post. Never a plain flat card with centred text.
2. Choose the BEST custom layout for the content (do NOT output a boring plain quote box if the topic deserves a structured diagram, 2-column comparison matrix, 3-step architecture flow, clean UI card, checklist grid, or inline SVG bar/step chart!):
   - Architecture / Workflow -> clean connected node cards with crisp SVG arrows
   - Comparison / Before vs After -> balanced 2-column matrix with sharp typography and clear contrast
   - Framework / Checklist -> numbered modular grid cards with subtle 1px borders (${tokens.border})
   - Spec / Ingredient / Feature Breakdown -> structured table or spec cards with monospace badges
3. TYPOGRAPHY & ZERO OVERFLOW:
   - Keep headlines bold, tight-tracked (48px to 68px, line-height 1.05, max 10 words).
   - Keep body/card copy scannable (20px to 26px, generous padding, plenty of breathing room).
   - NEVER overflow ${width}px x ${height}px! Leave at least 48px outer margin and clean top eyebrow + bottom footer bar with the brand wordmark "${tokens.brandUpper}".
   - ZERO INTERNAL METADATA ON GRAPHICS: NEVER print platform/format tags like "INSTAGRAM · STATIC", "LINKEDIN · CAROUSEL", or bracketed workflow tags like "[SCREEN RECORDING]" anywhere inside the rendered graphic! Keep the artboard 100% customer-facing.
4. STRICT SAFETY & FACTUALITY:
   - ZERO <script>, ZERO <iframe>, ZERO external <img src="http..."> URLs, ZERO CSS @import, ZERO em-dashes, ZERO en-dashes.
   - NEVER invent unverified numbers, percentages, or fake customer stats not present in the post or Verified Claim Bank.
   - Use ONLY inline CSS styles and clean inline <svg> icons/charts/connectors.

DESIGN SKILLS (judgement, not a checklist):
${GRAPHIC_SKILLS}

Return ONLY raw JSON:
{
  "thinking": "2 to 4 sentences: the one idea, who sees it, why this layout and background suit this post",
  "designType": "e.g. Architecture Diagram | Comparison Matrix | Spec Breakdown | Process Flow | Editorial Grid",
  "summary": "1 concise sentence explaining the visual hierarchy chosen",
  "html": "<div style=\\"...\\">...</div>"
}`

  const userPrompt = `${params.existingHtml && params.editInstruction
    ? `SURGICAL CODE EDIT REQUEST:\nApply this founder visual edit directly to the existing HTML/CSS artboard while preserving exact ${width}x${height} dimensions and brand tokens:\n- Edit instruction: "${params.editInstruction}"\n- Existing HTML:\n${params.existingHtml.slice(0, 7000)}`
    : `BUILD A BESPOKE ${width}x${height} CODE-RENDERED GRAPHIC FOR:`}

- Brand: ${params.brandName} (${params.industry})
- Platform & Format: ${params.platform} · ${params.format}
- Pillar: ${params.pillar}
- Topic: ${params.topic}
- Headline: ${params.headline}
- Subcopy: ${params.subcopy}
- Context Caption: ${(params.caption || '').slice(0, 500)}
- Brand Palette Tokens: bg=${tokens.bg}, surface=${tokens.surface}, ink=${tokens.ink}, muted=${tokens.muted}, accent=${tokens.accent}, border=${tokens.border}
- Visual Brief: ${params.visualKit?.externalBrief || 'Minimal, sharp editorial precision'}
- Verified Claim Bank (ONLY cite numbers listed here):
${verifiedFacts || '(No external numeric stats supplied; use qualitative clarity and real product structure only)'}`

  const res = await runSpecialistJson<{
    thinking?: string
    designType?: string
    summary?: string
    html?: string
  }>({
    specialist: 'design_to_code',
    system: systemPrompt,
    user: userPrompt,
    temperature: 0.35,
    maxTokens: 4200,
  })

  if (!res.ok) {
    return { ok: false, error: res.error }
  }

  const sanitized = sanitizeArtboardHtml(String(res.data.html || ''))
  if (!sanitized || !sanitized.includes('<div')) {
    return { ok: false, error: 'Design-to-Code specialist returned invalid artboard markup. Please retry.' }
  }

  return {
    ok: true,
    data: {
      html: sanitized,
      aspect,
      width,
      height,
      designType: stripLongDashes(String(res.data.designType || 'Bespoke Code Graphic')),
      summary: stripLongDashes(String(res.data.summary || `Custom-coded ${width}x${height} artboard.`)),
      modelUsed: res.model,
    },
  }
}
