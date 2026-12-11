/**
 * Shared Specialist Agent Runtime (BLANC Hub-and-Spoke Architecture)
 *
 * One standardized workstation powering all 5 Core Backend Specialists:
 *   1. growth_intelligence  (External trends/competitors/Reel refs + Internal monthly retro)
 *   2. calendar_strategist  (Stage 1 Calendar Approval: dates, formats, pillars, 2-line concepts)
 *   3. copy_narrative       (Stage 2 Inner Copy, Carousel Slides 1-5, Outer Captions)
 *   4. visual_reel_director (Stage 2 Art Direction + 1-Page Reel Shoot & Edit Sheets)
 *   5. community_engagement (Comment replies + audience objection mining -> Growth Intel)
 *
 * Key guarantees:
 * - Strictly open-source Scaleway models by default (zero Claude/ChatGPT burn).
 * - Scoped Read-Only Brand Brain access: every specialist ALWAYS receives the tiny
 *   Universal Brand Core (~300 tokens: positioning, verified products, Never-Dos)
 *   plus ONLY the read-only Brain slice relevant to its specific job.
 * - Specialists NEVER mutate Brand Brain memory directly (write-gated through BLANC).
 */

import { reserveTextCall } from './billing/ai-usage'
import { monitorEvent } from './monitoring/telemetry'
import OpenAI from 'openai'
import type { ChatCompletionMessageParam, ChatCompletionTool } from 'openai/resources/chat/completions'
import {
  callZdrChat,
  formatOpenProviderError,
  getZdrConfig,
  isOpenModelsOnlyMode,
  resolveZdrModel,
  stripReasoningTags,
} from './zdr-provider'
import { stripLongDashes } from './text-hygiene'
import { parseInlineXmlToolCalls, stripToolCallXml } from './tool-call-parser'
import type { BrandInfo, BrandVisualKit, Strategy } from '@/stores/brand'
import { formatBrandKitForAgent } from './brand-kit'
import type { StrategySlideDeck } from '@/actions/agencySuite'

export type SpecialistId =
  | 'growth_intelligence'
  | 'calendar_strategist'
  | 'autonomous_plan'
  | 'moments_scorer'
  | 'moment_reference'
  | 'moment_safety'
  | 'required_facts'
  | 'required_facts_review'
  | 'copy_narrative'
  | 'visual_reel_director'
  | 'community_engagement'
  | 'verification_auditor'
  | 'memory_curator'
  | 'owner_edit'
  | 'inbox_triage'
  | 'inbox_reply'
  | 'design_to_code'

export type BrainScopeKey =
  | 'growth_intel'
  | 'calendar'
  | 'copy'
  | 'visual_reel'
  | 'community'

export interface ScopedBrainInput {
  brandInfo: BrandInfo
  strategy?: Strategy | null
  deck?: StrategySlideDeck | null
  visualKit?: BrandVisualKit | null
  activeRules?: Array<{ kind?: string; polarity?: string; statement: string }>
  platform?: string
}

export interface SpecialistTraceStep {
  specialist: SpecialistId
  tool: string
  summary: string
  status: 'ok' | 'warning'
}

/**
 * Compile a strictly scoped, read-only Brand Brain context block.
 * Prevents both context bloat (too many irrelevant rules) AND silo blind spots
 * (every specialist always gets the ~300-token Universal Brand Core).
 */
export function buildScopedBrainContext(input: ScopedBrainInput, scope: BrainScopeKey): string {
  const { brandInfo, strategy, deck, visualKit, activeRules = [], platform } = input
  const coreProducts = (deck?.coreProducts?.length ? deck.coreProducts : brandInfo.coreProducts || [brandInfo.name]).slice(0, 6)
  const bannedWords = Array.from(new Set([...(deck?.bannedWords || []), ...(visualKit?.voice?.neverWords || [])])).slice(0, 20)
  const kitBlock = formatBrandKitForAgent(visualKit, { scope: scope === 'visual_reel' ? 'art' : 'copy' })
  const avoidRules = activeRules
    .filter((r) => r.polarity === 'avoid' || /never|avoid|ban|don't/i.test(r.statement))
    .slice(0, 6)
    .map((r) => r.statement)

  const universalCore = [
    `UNIVERSAL BRAND CORE (READ-ONLY):`,
    `- Brand: ${brandInfo.name} (${brandInfo.industry})`,
    `- Positioning: ${stripLongDashes(deck?.northStar || strategy?.oneLineStrategy || brandInfo.usp || brandInfo.name)}`,
    `- Verified Products (NEVER invent others): ${coreProducts.join(', ')}`,
    `- Hard Never-Dos: ${avoidRules.length ? avoidRules.join(' | ') : 'Zero AI slop, zero fabricated claims, zero long dashes'}`,
    ...(scope === 'copy' ? (brandInfo.learnedEditRules || []).map(rule => `- Owner-approved rule: ${rule.statement}`) : []),
    bannedWords.length ? `- Banned Words: ${bannedWords.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  const sliceLines: string[] = [`SCOPED SPECIALIST SLICE (${scope.toUpperCase()} - READ-ONLY):`]

  if (scope === 'growth_intel') {
    const icps = (deck?.coreIcps || []).map((i) => `${i.name} (Pain: ${i.pain})`).join(' | ')
    sliceLines.push(`- Target ICPs: ${icps || strategy?.targetAudience || 'Core buyers'}`)
    sliceLines.push(`- Competitors: ${brandInfo.competitors || strategy?.competitorAnalysis || 'Category incumbents'}`)
    sliceLines.push(`- Active Platforms: ${(brandInfo.platforms || ['LinkedIn', 'Instagram']).join(', ')}`)
    sliceLines.push(`- North-Star Goals: ${(brandInfo.primaryGoals || ['Qualified inbound demand']).join(', ')}`)
    if (brandInfo.onboardingPlanBrief) sliceLines.push(`- First-month brief: ${brandInfo.onboardingPlanBrief}`)
    if (brandInfo.onboardingPostingScope) {
      sliceLines.push(`- Confirmed posting scope: ${JSON.stringify(brandInfo.onboardingPostingScope)}`)
    }
  } else if (scope === 'calendar') {
    const activePillars = (deck?.pillars || []).filter((p) => p.selected !== false)
    const pillarSummary = activePillars
      .map((p) => {
        const bks = (p.buckets || []).filter((b) => b.selected !== false).map((b) => `${b.name} [${b.formats.join('/')}]`)
        return `${p.title} (${p.ratio}): ${bks.join(', ') || p.summary}`
      })
      .join(' ; ')
    sliceLines.push(`- Selected Pillars & Buckets: ${pillarSummary || strategy?.coreNarratives || 'Core brand pillars'}`)
    sliceLines.push(`- Channel Mix: ${(deck?.platforms || []).map((p) => `${p.name} (${p.cadence})`).join(' | ') || (brandInfo.platforms || ['LinkedIn', 'Instagram']).join(', ')}`)
    sliceLines.push(`- Target ICPs: ${(deck?.coreIcps || []).map((i) => i.name).join(', ') || strategy?.targetAudience || 'Core ICPs'}`)
  } else if (scope === 'copy') {
    const doRules = activeRules
      .filter((r) => r.polarity !== 'avoid')
      .filter((r) => !platform || !/(linkedin|instagram|twitter| x )/i.test(r.statement) || r.statement.toLowerCase().includes(platform.toLowerCase()))
      .slice(0, 6)
      .map((r) => r.statement)
    sliceLines.push(`- Voice Traits: ${(deck?.toneTraits || brandInfo.tone || ['Direct', 'Credible']).join(', ')}`)
    if (deck?.sampleGoodLine) sliceLines.push(`- Voice Benchmark (Good): "${deck.sampleGoodLine}"`)
    if (deck?.sampleBadLine) sliceLines.push(`- Voice Reject (Bad): "${deck.sampleBadLine}"`)
    if (doRules.length) sliceLines.push(`- Active Copy Rules: ${doRules.join(' | ')}`)
  } else if (scope === 'visual_reel') {
    sliceLines.push(`- Visual Direction: ${brandInfo.visualDirective || 'Stark, clean, high-contrast editorial minimalism'}`)
    sliceLines.push(`- Audience Visual Taste: ${(deck?.coreIcps || []).map((i) => i.name).join(', ') || 'Modern operators & founders'}`)
    sliceLines.push(`- Tone Traits: ${(deck?.toneTraits || ['Direct', 'Credible']).join(', ')}`)
  } else if (scope === 'community') {
    sliceLines.push(`- Brand Voice: ${(deck?.toneTraits || ['Direct', 'Helpful', 'Sharp']).join(', ')}`)
    sliceLines.push(`- Narrative Edge: ${deck?.narrativeAngle || strategy?.oneLineStrategy || ''}`)
    sliceLines.push(`- Verified Offer / CTA: ${brandInfo.website || brandInfo.name}`)
  }

  return `${universalCore}${kitBlock ? `\n\nBRAND KIT (READ-ONLY):\n${kitBlock}` : ''}\n\n${sliceLines.join('\n')}`
}

/**
 * Fast structured JSON execution on the shared open-source runtime (1 call, ~6-12s).
 */
export async function runSpecialistJson<T = Record<string, unknown>>(params: {
  specialist: SpecialistId
  evidence?: string
  jsonSchema?: Record<string, unknown>
  system: string
  user: string
  maxTokens?: number
  temperature?: number
}): Promise<{ ok: true; data: T; model: string; provider: string } | { ok: false; error: string }> {
  try {
    const res = await callZdrChat({
      job: params.specialist,
      evidence: params.evidence,
      jsonSchema: params.jsonSchema,
      system: params.system,
      user: params.user,
      maxTokens: params.maxTokens ?? 4500,
      temperature: params.temperature ?? 0.5,
    })

    const cleaned = res.text.replace(/```json/gi, '').replace(/```/g, '').trim()
    const firstObj = cleaned.indexOf('{')
    const firstArr = cleaned.indexOf('[')
    const start = firstObj !== -1 && (firstArr === -1 || firstObj < firstArr) ? firstObj : firstArr
    if (start === -1) {
      return { ok: false, error: `${params.specialist} returned non-JSON output.` }
    }
    const end = cleaned[start] === '{' ? cleaned.lastIndexOf('}') : cleaned.lastIndexOf(']')
    const jsonSlice = end > start ? cleaned.slice(start, end + 1) : cleaned.slice(start)
    const parsed = JSON.parse(jsonSlice) as T
    return { ok: true, data: parsed, model: res.model, provider: res.provider }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, error: stripLongDashes(msg) }
  }
}

/**
 * True multi-step tool-calling loop on the shared open-source runtime.
 * Used by autonomous specialists (like Growth & Social Intelligence) that need to
 * search live sources, read historical data, and decide their own next step.
 */
export async function runSpecialistToolLoop(params: {
  specialist: SpecialistId
  system: string
  user: string
  tools: ChatCompletionTool[]
  executeTool: (name: string, args: Record<string, unknown>) => Promise<{ output: string; summary: string; status?: 'ok' | 'warning' }>
  maxSteps?: number
  maxTokens?: number
}): Promise<{
  ok: boolean
  finalText: string
  model: string
  provider: string
  traces: SpecialistTraceStep[]
  error?: string
}> {
  const cfg = getZdrConfig()
  if (!cfg) {
    if (isOpenModelsOnlyMode()) {
      return {
        ok: false,
        finalText: '',
        model: 'unconfigured',
        provider: 'scaleway',
        traces: [],
        error: 'BLANC runs on Open-Source Models Only. Add SCALEWAY_API_KEY in Vercel Environment Variables.',
      }
    }
  }

  if (!cfg) {
    return {
      ok: false,
      finalText: '',
      model: 'unconfigured',
      provider: 'none',
      traces: [],
      error: 'No AI provider configured.',
    }
  }

  const client = new OpenAI({ apiKey: cfg.apiKey, baseURL: cfg.baseURL })
  const model = await resolveZdrModel(cfg)
  const traces: SpecialistTraceStep[] = []
  const maxSteps = params.maxSteps ?? 4

  const messages: ChatCompletionMessageParam[] = [
    { role: 'system', content: params.system },
    { role: 'user', content: params.user },
  ]

  let finalText = ''

  for (let step = 0; step < maxSteps; step++) {
    await reserveTextCall(cfg.provider, model, Buffer.byteLength(JSON.stringify([messages, params.tools])), params.maxTokens ?? 2600)
    let completion
    try {
      completion = await client.chat.completions.create({
        model,
        messages,
        tools: params.tools,
        tool_choice: 'auto',
        temperature: 0.45,
        max_tokens: params.maxTokens ?? 2600,
      })
      await monitorEvent('model_ok', cfg.provider)
    } catch (err) {
      await monitorEvent('model_error', cfg.provider)
      const msg = err instanceof Error ? err.message : String(err)
      if (/403|401|insufficient permissions|unauthorized/i.test(msg)) {
        return {
          ok: false,
          finalText: '',
          model,
          provider: cfg.provider,
          traces,
          error: formatOpenProviderError(cfg.provider, err),
        }
      }
      // Graceful fallback if model endpoint does not support function calling
      try {
        const fb = await callZdrChat({
          system: params.system,
          user: params.user,
          maxTokens: params.maxTokens ?? 2600,
        })
        return { ok: true, finalText: fb.text, model: fb.model, provider: fb.provider, traces }
      } catch (fbErr) {
        return {
          ok: false,
          finalText: '',
          model,
          provider: cfg.provider,
          traces,
          error: formatOpenProviderError(cfg.provider, fbErr),
        }
      }
    }

    const msg = completion.choices[0]?.message
    if (!msg) break

    const nativeCalls = msg.tool_calls || []
    const xmlFallbackCalls = nativeCalls.length === 0 ? parseInlineXmlToolCalls(msg.content || '') : []
    const calls = nativeCalls.length > 0 ? nativeCalls : xmlFallbackCalls

    if (calls.length === 0) {
      finalText = stripLongDashes(stripToolCallXml(stripReasoningTags(msg.content || '')))
      break
    }

    if (nativeCalls.length > 0) {
      messages.push(msg)
    } else {
      messages.push({
        role: 'assistant',
        content: stripToolCallXml(msg.content || '') || null,
        tool_calls: xmlFallbackCalls,
      })
    }

    for (const tc of calls) {
      if (tc.type !== 'function') continue
      let args: Record<string, unknown> = {}
      try {
        args = JSON.parse(tc.function.arguments || '{}')
      } catch {
        args = {}
      }
      const res = await params.executeTool(tc.function.name, args)
      traces.push({
        specialist: params.specialist,
        tool: tc.function.name,
        summary: stripLongDashes(res.summary),
        status: res.status || 'ok',
      })
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: res.output,
      })
    }
  }

  return {
    ok: true,
    finalText,
    model,
    provider: cfg.provider,
    traces,
  }
}
