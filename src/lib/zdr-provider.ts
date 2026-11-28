/**
 * Zero Data Retention (ZDR) & OpenAI-Compatible Provider Layer
 *
 * Supports:
 *   1. Prem ZDR API (https://docs.prem.io/zdr)
 *      - PREM_API_KEY
 *      - PREM_ZDR_BASE_URL (default: https://gateway.prem.io/openai)
 *      - PREM_MODEL (optional, auto-discovered from GET /models if unset)
 *   2. Scaleway Generative APIs
 *      - SCALEWAY_API_KEY
 *      - SCALEWAY_BASE_URL (default: https://api.scaleway.ai/v1)
 *      - SCALEWAY_MODEL (optional, auto-discovered from GET /models if unset)
 *   3. Generic OpenAI-Compatible ZDR Endpoint
 *      - ZDR_API_KEY + ZDR_BASE_URL + ZDR_MODEL
 */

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
  provider: 'prem' | 'scaleway' | 'custom_zdr'
  apiKey: string
  baseURL: string
  preferredModel?: string
}

const DEFAULT_PREM_BASE_URL = 'https://gateway.prem.io/openai'
const DEFAULT_SCALEWAY_BASE_URL = 'https://api.scaleway.ai/v1'

export function getZdrConfig(): ZdrProviderConfig | null {
  // Primary: Scaleway Generative APIs
  const scwKey = process.env.SCALEWAY_API_KEY?.trim()
  if (scwKey) {
    return {
      provider: 'scaleway',
      apiKey: scwKey,
      baseURL: (process.env.SCALEWAY_BASE_URL || DEFAULT_SCALEWAY_BASE_URL).replace(/\/+$/, ''),
      preferredModel: process.env.SCALEWAY_MODEL?.trim() || undefined,
    }
  }

  // Secondary ZDR: Prem ZDR Gateway
  const premKey = process.env.PREM_API_KEY?.trim()
  if (premKey) {
    return {
      provider: 'prem',
      apiKey: premKey,
      baseURL: (process.env.PREM_ZDR_BASE_URL || DEFAULT_PREM_BASE_URL).replace(/\/+$/, ''),
      preferredModel: process.env.PREM_MODEL?.trim() || undefined,
    }
  }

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

  return null
}

/** True when at least one text LLM provider (Prem ZDR, Scaleway, Anthropic, or OpenAI) is configured. */
export function hasAnyTextAIKey(): boolean {
  return Boolean(
    getZdrConfig() ||
    (process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_API_KEY.includes('YOUR_KEY_HERE')) ||
    (process.env.OPENAI_API_KEY && !process.env.OPENAI_API_KEY.includes('YOUR_KEY_HERE'))
  )
}

/** Strip <think>...</think> reasoning traces emitted by open-weight reasoning models (Kimi/GLM/DeepSeek/Qwen). */
export function stripReasoningTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
}

let cachedResolvedModel: { cacheKey: string; model: string; fetchedAt: number } | null = null
const MODEL_CACHE_TTL_MS = 10 * 60 * 1000

const MODEL_PREFERENCE_PATTERNS = [
  /glm-5/i,
  /kimi/i,
  /claude/i,
  /qwen3.*235|qwen.*72|qwen/i,
  /deepseek.*r1|deepseek.*v3|deepseek/i,
  /gpt-5|gpt-4/i,
  /llama.*70|llama/i,
  /mistral/i,
]

export async function resolveZdrModel(cfg: ZdrProviderConfig): Promise<string> {
  if (cfg.preferredModel) return cfg.preferredModel

  const cacheKey = `${cfg.provider}:${cfg.baseURL}`
  if (cachedResolvedModel && cachedResolvedModel.cacheKey === cacheKey && Date.now() - cachedResolvedModel.fetchedAt < MODEL_CACHE_TTL_MS) {
    return cachedResolvedModel.model
  }

  try {
    const client = new OpenAI({ apiKey: cfg.apiKey, baseURL: cfg.baseURL })
    const list = await client.models.list()
    const ids = (list.data || []).map((m) => m.id).filter(Boolean)

    if (ids.length > 0) {
      let chosen = ids[0]
      for (const pat of MODEL_PREFERENCE_PATTERNS) {
        const hit = ids.find((id) => pat.test(id))
        if (hit) {
          chosen = hit
          break
        }
      }
      cachedResolvedModel = { cacheKey, model: chosen, fetchedAt: Date.now() }
      console.log(`🔒 ZDR (${cfg.provider}) auto-selected model: ${chosen} (from ${ids.length} available)`)
      return chosen
    }
  } catch (err) {
    console.warn(`⚠️ ZDR model catalog lookup failed for ${cfg.provider}:`, err instanceof Error ? err.message : err)
  }

  return cfg.provider === 'prem' ? 'glm-5-3' : 'qwen3-235b-a22b-instruct-2507'
}

export async function callZdrChat(params: {
  system: string
  user: string
  maxTokens?: number
  temperature?: number
}): Promise<{ text: string; model: string; provider: string }> {
  const cfg = getZdrConfig()
  if (!cfg) {
    throw new Error('No ZDR provider configured (set PREM_API_KEY or SCALEWAY_API_KEY).')
  }

  const client = new OpenAI({ apiKey: cfg.apiKey, baseURL: cfg.baseURL })
  const model = await resolveZdrModel(cfg)

  console.log(`🔒 Calling ZDR (${cfg.provider}) model=${model} via ${cfg.baseURL}...`)
  const response = await client.chat.completions.create({
    model,
    max_tokens: params.maxTokens ?? 8192,
    temperature: params.temperature ?? 0.65,
    messages: [
      { role: 'system', content: `${params.system}\n\n${NO_DASH_SYSTEM_RULE}` },
      { role: 'user', content: params.user },
    ],
  })

  const raw = response.choices[0]?.message?.content || ''
  const cleaned = stripLongDashes(stripReasoningTags(raw))
  if (!cleaned) {
    throw new Error(`ZDR (${cfg.provider}/${model}) returned empty content`)
  }

  return { text: cleaned, model, provider: cfg.provider }
}
