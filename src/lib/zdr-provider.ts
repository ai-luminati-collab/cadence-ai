/**
 * Open-Source Model & Zero Data Retention (ZDR) Provider Layer
 *
 * BLANC runs on open-weight models by default (zero closed-source Claude/ChatGPT
 * dependency unless explicitly opted in via ALLOW_CLOSED_MODEL_FALLBACK=true).
 *
 * Supported open-source endpoints (OpenAI-compatible):
 *   1. Scaleway Generative APIs (Primary)
 *      - SCALEWAY_API_KEY (IAM Secret Key with GenerativeApisModelAccess attached)
 *      - SCALEWAY_PROJECT_ID (optional; if set, routes to https://api.scaleway.ai/<project_id>/v1)
 *      - SCALEWAY_BASE_URL (optional override; default https://api.scaleway.ai/v1)
 *      - SCALEWAY_MODEL (optional override; auto-discovers best open-weight model via GET /models)
 *   2. Generic OpenAI-Compatible Open-Weight Host (Together / Fireworks / Groq / OpenRouter / vLLM)
 *      - ZDR_API_KEY + ZDR_BASE_URL + ZDR_MODEL
 *   3. Optional Secondary ZDR Gateway
 *      - PREM_API_KEY + PREM_ZDR_BASE_URL
 */

import { ownerAi, reserveTextCall } from './billing/ai-usage'
import { agentBudget } from './agents/ai-budget'
import { monitorEvent, safeLog } from './monitoring/telemetry'
import OpenAI from 'openai'

const NO_DASH_SYSTEM_RULE =
  'STRICT WRITING RULES: (1) NEVER use em-dashes or en-dashes anywhere. Use commas, colons, periods, or parentheses. (2) ZERO AI slop cadence: avoid negative parallelisms ("Not X. Y."), antithetical aphorisms ("X is the floor, Y is the ceiling"), rule-of-three slogans ("One X, two Y, zero Z"), and hype buzzwords (elevate, seamless, supercharge, unleash, game-changer, delve). Write plain, specific, human English. (3) Never invent unverified product features.'

function stripLongDashes(text: string): string {
  if (!text || !/[\u2014\u2013]/.test(text)) return text
  return text
    .replace(/\s*[\u2014\u2013]\s*/g, ', ')
    .replace(/([.,:;!?])\s*,\s*/g, '$1 ')
    .replace(/\(\s*,\s*/g, '(')
    .replace(/\s+([.,:;!?])/g, '$1')
    .replace(/ {2,}/g, ' ')
    .trim()
}

export interface ZdrProviderConfig {
  provider: 'scaleway' | 'prem' | 'custom_zdr'
  apiKey: string
  baseURL: string
  preferredModel?: string
}

const DEFAULT_PREM_BASE_URL = 'https://gateway.prem.io/openai'
const DEFAULT_SCALEWAY_BASE_URL = 'https://api.scaleway.ai/v1'

export function isOpenModelsOnlyMode(): boolean {
  return process.env.ALLOW_CLOSED_MODEL_FALLBACK?.trim().toLowerCase() !== 'true'
}

export function getZdrConfig(): ZdrProviderConfig | null {
  // Primary: Scaleway Generative APIs (1M+ open-weight tokens, EU ZDR)
  const scwKey = process.env.SCALEWAY_API_KEY?.trim()
  if (scwKey) {
    const projectId = process.env.SCALEWAY_PROJECT_ID?.trim()
    const defaultUrl = projectId
      ? `https://api.scaleway.ai/${projectId}/v1`
      : DEFAULT_SCALEWAY_BASE_URL
    return {
      provider: 'scaleway',
      apiKey: scwKey,
      baseURL: (process.env.SCALEWAY_BASE_URL?.trim() || defaultUrl).replace(/\/+$/, ''),
      preferredModel: process.env.SCALEWAY_MODEL?.trim() || undefined,
    }
  }

  // Generic OpenAI-compatible open-weight host (Together, Fireworks, Groq, vLLM, etc.)
  const customKey = process.env.ZDR_API_KEY?.trim()
  const customBase = process.env.ZDR_BASE_URL?.trim()
  if (customKey && customBase) {
    return {
      provider: 'custom_zdr',
      apiKey: customKey,
      baseURL: customBase.replace(/\/+$/, ''),
      preferredModel: process.env.ZDR_MODEL?.trim() || undefined,
    }
  }

  // Optional Prem ZDR Gateway (only if key is configured)
  const premKey = process.env.PREM_API_KEY?.trim()
  if (premKey) {
    return {
      provider: 'prem',
      apiKey: premKey,
      baseURL: (process.env.PREM_ZDR_BASE_URL?.trim() || DEFAULT_PREM_BASE_URL).replace(/\/+$/, ''),
      preferredModel: process.env.PREM_MODEL?.trim() || undefined,
    }
  }

  return null
}

/** True when at least one open-source text LLM provider is configured (or closed fallback explicitly enabled). */
export function hasAnyTextAIKey(): boolean {
  if (getZdrConfig()) return true
  if (!isOpenModelsOnlyMode()) {
    return Boolean(
      (process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_API_KEY.includes('YOUR_KEY_HERE')) ||
      (process.env.OPENAI_API_KEY && !process.env.OPENAI_API_KEY.includes('YOUR_KEY_HERE'))
    )
  }
  return false
}

/** Strip <think>...</think> reasoning traces emitted by open-weight reasoning models (Qwen/DeepSeek/GLM/Kimi). */
export function stripReasoningTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
}

let cachedCatalog: { cacheKey: string; models: string[]; fetchedAt: number } | null = null
const MODEL_CACHE_TTL_MS = 10 * 60 * 1000

// Strictly open-weight model priority order (no closed-source models)
const OPEN_MODEL_PREFERENCE_PATTERNS = [
  /qwen3.*235|qwen3.*32|qwen.*72|qwen/i,
  /glm-5|glm-4/i,
  /kimi/i,
  /deepseek.*v3|deepseek.*r1|deepseek/i,
  /gpt-oss/i,
  /llama-3\.3-70|llama.*70|llama/i,
  /mistral-small-3|mistral-large|mistral/i,
  /gemma-3|gemma/i,
]

// Reliable open-weight fallbacks on Scaleway Generative APIs
const SCALEWAY_FALLBACK_MODELS = [
  'qwen3-235b-a22b-instruct-2507',
  'llama-3.3-70b-instruct',
  'deepseek-r1-distill-llama-70b',
  'mistral-small-3.2-24b-instruct-2506',
  'gemma-3-27b-it',
]

export function formatOpenProviderError(provider: string, err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err)
  if (/403|insufficient permissions/i.test(raw) && provider === 'scaleway') {
    return 'Scaleway returned 403 (insufficient permissions). Open Scaleway Console -> IAM -> Policies, attach "GenerativeApisModelAccess" to the Application/User that owns SCALEWAY_API_KEY (and set SCALEWAY_PROJECT_ID in Vercel if using a non-default project).'
  }
  if (/401|unauthorized|invalid.*key/i.test(raw)) {
    return `Authentication failed for ${provider}. Verify SCALEWAY_API_KEY in Vercel Environment Variables.`
  }
  return raw
}

export async function resolveOpenModelChain(cfg: ZdrProviderConfig): Promise<string[]> {
  const closed = /claude|gpt(?!-oss)|gemini|(?:^|\/)o[134](?:-|$)/i
  if (cfg.preferredModel && !closed.test(cfg.preferredModel)) {
    return [cfg.preferredModel, ...SCALEWAY_FALLBACK_MODELS.filter((m) => m !== cfg.preferredModel)]
  }

  const cacheKey = `${cfg.provider}:${cfg.baseURL}`
  if (cachedCatalog && cachedCatalog.cacheKey === cacheKey && Date.now() - cachedCatalog.fetchedAt < MODEL_CACHE_TTL_MS) {
    return cachedCatalog.models
  }

  try {
    const client = new OpenAI({ apiKey: cfg.apiKey, baseURL: cfg.baseURL })
    const list = await client.models.list()
    const rawIds = (list.data || [])
      .map((m) => m.id)
      .filter((id): id is string => Boolean(id) && !closed.test(id) && !/embed|whisper|bge|rerank|pixtral-embed/i.test(id))

    if (rawIds.length > 0) {
      const ranked: string[] = []
      for (const pat of OPEN_MODEL_PREFERENCE_PATTERNS) {
        for (const id of rawIds) {
          if (pat.test(id) && !ranked.includes(id)) ranked.push(id)
        }
      }
      for (const id of rawIds) {
        if (!ranked.includes(id)) ranked.push(id)
      }
      const chain = ranked.slice(0, 5)
      cachedCatalog = { cacheKey, models: chain, fetchedAt: Date.now() }
      console.log(`Open-Source (${cfg.provider}) ranked models: ${chain.join(' -> ')}`)
      return chain
    }
  } catch {
    console.warn(`Open model catalog lookup failed for ${cfg.provider}.`)
  }

  return cfg.provider === 'prem' ? ['glm-5-3', ...SCALEWAY_FALLBACK_MODELS] : SCALEWAY_FALLBACK_MODELS
}

export async function resolveZdrModel(cfg: ZdrProviderConfig): Promise<string> {
  const chain = await resolveOpenModelChain(cfg)
  return chain[0] || SCALEWAY_FALLBACK_MODELS[0]
}

const postJobs = ['copy_narrative', 'visual_reel_director', 'caption_options', 'verification_auditor', 'required_facts_review',
  'autonomous_plan', 'moments_scorer', 'moment_reference', 'required_facts', 'moment_safety', 'owner_edit', 'inbox_triage', 'inbox_reply'] as const

export function postModels(job?: string, provider = getZdrConfig()?.provider): string[] | undefined {
  const writer = process.env.BLANC_WRITER_MODEL?.trim() || 'deepseek-v4.1-flash-1017'
  const fallback = process.env.BLANC_WRITER_FALLBACK_MODEL?.trim() || 'qwen3.5-397b-a17b'
  const checker = process.env.BLANC_CHECKER_MODEL?.trim() || 'qwen3-235b-a22b-instruct-2507'
  const fast = process.env.BLANC_FAST_MODEL?.trim() || 'gemma-4-26b-a4b-it'
  const thinking = process.env.BLANC_THINKING_MODEL?.trim() || (provider === 'scaleway' ? 'glm-5.3' : writer)
  const chain = job === 'copy_narrative' || job === 'visual_reel_director' || job === 'caption_options' ? [writer, fallback]
    : (job === 'verification_auditor' || job === 'required_facts_review' || job === 'autonomous_plan') ? [checker]
    : job === 'moments_scorer' || job === 'moment_reference' ? [thinking]
    : job === 'required_facts' || job === 'moment_safety' || job === 'owner_edit' || job === 'inbox_triage' || job === 'inbox_reply' ? [fast] : undefined
  if (chain && ([writer, fallback].some(m => m.toLowerCase() === checker.toLowerCase()) ||
    chain.some(m => /claude|gpt|gemini/i.test(m) || !/^(deepseek|qwen|gemma|llama|glm|kimi|mistral)[\w.-]*$/i.test(m)))) {
    throw new Error('Choose open models and a separate checker.')
  }
  return chain
}

let startupModelsLogged = false
export function logPostModels() {
  if (startupModelsLogged) return
  startupModelsLogged = true
  const provider = getZdrConfig()?.provider
  const models = Object.fromEntries(postJobs.flatMap(job => {
    try {
      return [[job, postModels(job, provider)]]
    } catch {
      return []
    }
  }))
  console.info('BLANC job models', models)
}

export async function callZdrChat(params: {
  signal?: AbortSignal
  job?: string
  evidence?: string
  jsonSchema?: Record<string, unknown>
  system: string
  user: string
  maxTokens?: number
  temperature?: number
}): Promise<{ text: string; model: string; provider: string }> {
  if (params.job === 'art_director' || params.job === 'design_to_code') {
    throw new Error('Claude authors still-picture briefs and designs.')
  }
  const cfg = getZdrConfig()
  if (!cfg) {
    throw new Error('No open-source AI provider configured. Set SCALEWAY_API_KEY in Vercel Environment Variables.')
  }

  const automatic = agentBudget.getStore()
  const momentScoring = params.job === 'moments_scorer'
  const momentJudgement = momentScoring || params.job === 'moment_reference'
  const requestTimeout = momentScoring ? 180_000 : automatic ? 45_000 : 75_000
  const client = new OpenAI({ apiKey: cfg.apiKey, baseURL: cfg.baseURL,
    ...(automatic || momentJudgement ? { maxRetries: 0, timeout: requestTimeout } : {}) })
  const routed = postModels(params.job, cfg.provider)
  const modelChain = routed ?? await resolveOpenModelChain(cfg)
  let lastError: unknown = null

  for (const model of modelChain.slice(0, 3)) {
    params.signal?.throwIfAborted()
    const compactJob = params.job === 'caption_options'
    const maxTokens = compactJob
      ? (params.maxTokens ?? 1600)
      : Math.max(routed?.length === 2 || (cfg.provider === 'scaleway' && momentJudgement) ? 8000 : 0, params.maxTokens ?? 8192)
    const owner = ownerAi.getStore()
    if (automatic || owner) {
      if (automatic?.deadline && automatic.deadline - Date.now() < 1500) throw new Error('There is no time left in this agent run.')
      const bytes = Buffer.byteLength(params.system + params.user + (params.evidence || '') + JSON.stringify(params.jsonSchema || {}))
      await reserveTextCall(cfg.provider, model, bytes, maxTokens)
    }
    try {
      const response = await client.chat.completions.create({
        model,
        ...((params.job === 'required_facts' || params.job === 'moment_safety' || params.job === 'owner_edit' || params.job === 'inbox_triage' || params.job === 'inbox_reply') && cfg.provider === 'scaleway' && model.startsWith('gemma-4')
          ? { reasoning_effort: 'none' as const } : {}),
        ...(compactJob && cfg.provider === 'scaleway' && /^(?:deepseek-v4|gemma-4)/i.test(model)
          ? { reasoning_effort: 'none' as const } : {}),
        ...(compactJob && cfg.provider === 'scaleway' && /^(?:qwen3\.[568]|glm-5\.3)/i.test(model)
          ? { reasoning_effort: 'low' as const } : {}),
        ...(momentJudgement && cfg.provider === 'scaleway' && /^(?:qwen3\.[568]|deepseek-v4|glm-5\.3)/i.test(model)
          ? { reasoning_effort: 'low' as const } : {}),
        max_tokens: maxTokens,
        temperature: params.temperature ?? 0.65,
        ...(params.jsonSchema && cfg.provider === 'scaleway' ? {
          response_format: { type: 'json_schema' as const, json_schema: { name: 'post_requirements', schema: params.jsonSchema } },
        } : {}),
        messages: [
          { role: 'system', content: `${params.system}\n\n${NO_DASH_SYSTEM_RULE}` },
          ...(params.evidence ? [
            { role: 'user' as const, content: params.evidence },
            { role: 'assistant' as const, content: 'I will use those sources only for comparison. Please send the actual draft. I will flag violations in that draft only.' },
          ] : []),
          { role: 'user', content: params.user },
        ],
      }, { signal: params.signal, ...(params.signal ? { maxRetries: 0 } : {}), ...(automatic?.deadline ? { timeout: Math.max(1000, Math.min(requestTimeout, automatic.deadline - Date.now())) } : {}) })

      const raw = (response.choices[0]?.message?.content || '').replace(/(\d)[\u2013\u2014](?=\d)/g, params.job?.startsWith('required_facts') ? '$&' : '$1-')
      const cleaned = params.job?.startsWith('required_facts') ? stripReasoningTags(raw) : stripLongDashes(stripReasoningTags(raw))
      if (cleaned && (!routed || (response.choices[0]?.finish_reason !== 'length' && !/<think>/i.test(cleaned)))) {
        if (params.job === 'copy_narrative' || params.job === 'visual_reel_director') {
          const draft = JSON.parse(cleaned.slice(cleaned.indexOf('{'), cleaned.lastIndexOf('}') + 1))
          if (!draft.outerCaption?.trim()) throw new Error('Incomplete post.')
        }
        await monitorEvent('model_ok', cfg.provider)
        return { text: cleaned, model, provider: cfg.provider }
      }
      await monitorEvent('model_error', cfg.provider)
      lastError = new Error(`Open model (${cfg.provider}/${model}) returned empty content.`)
    } catch (err) {
      await monitorEvent('model_error', cfg.provider)
      lastError = err
      const msg = err instanceof Error ? err.message : String(err)
      // Do not waste retries across models if the API key itself lacks IAM permission
      if (/403|401|insufficient permissions|unauthorized/i.test(msg)) {
        throw new Error(formatOpenProviderError(cfg.provider, err))
      }
      safeLog('failed')
    }
  }

  throw new Error(formatOpenProviderError(cfg.provider, lastError || 'Open-source model request failed.'))
}
