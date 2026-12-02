import OpenAI from 'openai'
import Anthropic from '@anthropic-ai/sdk'
import fs from 'fs'
import path from 'path'
import { createClient } from '@supabase/supabase-js'
import { getZdrConfig, callZdrChat, isOpenModelsOnlyMode } from './zdr-provider'
import { NO_DASH_SYSTEM_RULE, stripLongDashes } from './text-hygiene'

// ═══════════════════════════════════════════════════════════════
// ERROR SANITIZATION — Never leak raw API errors to users
//
// Maps known API error patterns (billing, auth, rate limits,
// model errors, network failures) to clean, user-friendly
// messages. Unknown errors get a generic fallback.
// ═══════════════════════════════════════════════════════════════

const USER_FRIENDLY_ERRORS: { pattern: RegExp; message: string }[] = [
  { pattern: /credit balance is too low/i,           message: 'AI service temporarily unavailable. Please try again later.' },
  { pattern: /insufficient.?funds/i,                 message: 'AI service temporarily unavailable. Please try again later.' },
  { pattern: /billing/i,                             message: 'AI service temporarily unavailable. Please try again later.' },
  { pattern: /rate.?limit/i,                         message: 'AI engine is busy. Please wait a moment and try again.' },
  { pattern: /overloaded/i,                          message: 'AI engine is under heavy load. Please try again in a minute.' },
  { pattern: /too many requests/i,                   message: 'AI engine is busy. Please wait a moment and try again.' },
  { pattern: /invalid.?api.?key/i,                   message: 'AI service configuration error. Please contact support.' },
  { pattern: /authentication/i,                      message: 'AI service configuration error. Please contact support.' },
  { pattern: /permission/i,                          message: 'AI service configuration error. Please contact support.' },
  { pattern: /context.?length|too.?long|token.?limit/i, message: 'Content too large for AI processing. Try reducing your input and try again.' },
  { pattern: /timeout|timed?\s*out|ETIMEDOUT/i,      message: 'AI request timed out. Please try again.' },
  { pattern: /ECONNREFUSED|ENOTFOUND|network/i,      message: 'Network error connecting to AI service. Check your connection and try again.' },
  { pattern: /internal.?server.?error|500/i,          message: 'AI service encountered an internal error. Please try again.' },
  { pattern: /service.?unavailable|503/i,             message: 'AI service is temporarily unavailable. Please try again later.' },
  { pattern: /not valid JSON|Unexpected token/i,      message: 'AI returned an unexpected response. Please try again.' },
]

/** Sanitize error messages so raw API details never reach the user */
function sanitizeAIError(err: any): string {
  const rawMsg = typeof err === 'string'
    ? err
    : err?.message || err?.error?.message || String(err)

  // Log the full error server-side for debugging
  console.error('🔴 Raw AI Error (sanitized before client):', rawMsg)

  for (const { pattern, message } of USER_FRIENDLY_ERRORS) {
    if (pattern.test(rawMsg)) return message
  }

  // Fallback: if the message looks like raw JSON or an API dump, hide it
  if (rawMsg.startsWith('{') || rawMsg.startsWith('4') || rawMsg.startsWith('5') || rawMsg.length > 200) {
    return 'AI request failed. Please try again.'
  }

  return 'AI request failed. Please try again.'
}

// ═══════════════════════════════════════════════════════════════
// MODEL HIERARCHY
//
// TIER 1 — Brand OS / Research / Knowledge Base:
//   Claude 4.7 Opus → the absolute top for brand intelligence,
//   research synthesis, Brand OS updates, knowledge base mods.
//
// TIER 2 — Everything Else (strategy, calendar, content):
//   Workers: GPT 5.5 Thinking (draft generation)
//   Boss: Claude Opus 4.6 (review & upgrade)
// ═══════════════════════════════════════════════════════════════

// Tier 2 Boss: Claude 4.6 Opus for reviewing/upgrading worker drafts
const CLAUDE_BOSS_MODELS = [
  'claude-opus-4-6',              // Opus 4.6 — Boss tier
  'claude-sonnet-4-6',            // Sonnet 4.6 — fast fallback
  'claude-opus-4-5-20251101',     // Opus 4.5 — older fallback
  'claude-sonnet-4-5-20250929',   // Sonnet 4.5 — last resort
]

// Tier 1 Brain: Claude 4.7 Opus for Brand OS, research, knowledge base
const CLAUDE_BRAIN_MODELS = [
  'claude-opus-4-7',              // Opus 4.7 - absolute top tier (Brand OS brain)
  'claude-opus-4-6',              // Opus 4.6 - fallback if 4.7 not available
  'claude-sonnet-4-6',            // Sonnet 4.6 - emergency fallback
]

// Fast Structured JSON tier: Claude Sonnet 4.6 (8-16s, stays well under Vercel 60s limit)
const CLAUDE_FAST_MODELS = [
  'claude-sonnet-4-6',
  'claude-sonnet-4-5-20250929',
  'claude-opus-4-6',
]

let zdr403CooldownUntil = 0

/** Try each model in the fallback chain until one works */
async function callClaudeWithFallback(
  anthropic: Anthropic,
  params: { system: string; messages: Anthropic.MessageParam[]; max_tokens: number },
  modelChain: string[] = CLAUDE_BOSS_MODELS
): Promise<string | null> {
  for (const model of modelChain) {
    try {
      console.log(`🔄 Trying Claude model: ${model}`)
      const stream = await anthropic.messages.stream({
        model,
        max_tokens: params.max_tokens,
        system: `${params.system}\n\n${NO_DASH_SYSTEM_RULE}`,
        messages: params.messages,
      })
      const response = await stream.finalMessage()
      const text = response.content[0]?.type === 'text' ? stripLongDashes(response.content[0].text) : null
      if (text) {
        console.log(`✅ Claude responded via model: ${model}`)
        return text
      }
    } catch (err: any) {
      const status = err?.status || err?.error?.status
      const msg = err?.message || ''
      if (status === 404 || msg.includes('not_found')) {
        console.warn(`⚠️ Model ${model} not found (404), trying next...`)
        continue
      }
      // For non-404 errors, throw with sanitized message
      throw new Error(sanitizeAIError(err))
    }
  }
  console.error('❌ All Claude models failed')
  return null
}

// Cache the knowledge base in memory directly on the server
let cachedKnowledgeBase: string | null = null

function getKnowledgeBaseContext() {
   if (cachedKnowledgeBase) return cachedKnowledgeBase

   try {
      const kbDirPath = path.join(process.cwd(), 'src/core/knowledge')
      if (!fs.existsSync(kbDirPath)) return ""

      const files = fs.readdirSync(kbDirPath).filter(f => f.endsWith('.md'))
      const fileContents = files.map(file => {
         const content = fs.readFileSync(path.join(kbDirPath, file), 'utf-8')
         return `--- File: ${file} ---\n${content}\n`
      })

      // The checked rules come first and win where playbooks disagree.
      const checkedPath = path.join(process.cwd(), 'src/knowledge-base/00-checked-craft-rules.md')
      const checked = fs.existsSync(checkedPath) ? `--- File: 00-checked-craft-rules.md ---\n${fs.readFileSync(checkedPath, 'utf-8')}\n` : ''
      cachedKnowledgeBase = [checked, ...fileContents].join('\n')
      return cachedKnowledgeBase
   } catch (e) {
      console.error("Failed to read knowledge base files:", e)
      return ""
   }
}

// ═══════════════════════════════════════════════════════════════
// LIVE ALGORITHM STATE — Fetched from Supabase with TTL cache
// ═══════════════════════════════════════════════════════════════
let cachedAlgoState: string | null = null
let algoStateFetchedAt: number = 0
const ALGO_CACHE_TTL_MS = 5 * 60 * 1000 // 5 minutes

async function getLiveAlgorithmState(): Promise<string> {
   // Return from memory cache if fresh
   if (cachedAlgoState && (Date.now() - algoStateFetchedAt) < ALGO_CACHE_TTL_MS) {
      return cachedAlgoState
   }

   try {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
      const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
      if (!supabaseUrl || !supabaseKey) return ''

      const supabase = createClient(supabaseUrl, supabaseKey)
      const { data, error } = await supabase
         .from('global_algorithm_state')
         .select('rules, last_updated')
         .eq('id', 1)
         .single()

      if (error || !data || !data.rules || Object.keys(data.rules).length === 0) {
         console.warn('⚠️ No live algorithm state found in Supabase. Skipping injection.')
         cachedAlgoState = ''
         algoStateFetchedAt = Date.now()
         return ''
      }

      const rules = data.rules as any
      const lastUpdated = data.last_updated
         ? new Date(data.last_updated).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
         : 'Unknown'

      // Format the rules into a clean, injectable prompt section
      let formatted = `### 🔴 LIVE ALGORITHM INTELLIGENCE (Last Updated: ${lastUpdated})\n`
      formatted += `Use these verified, data-backed rules to optimize content for current platform algorithms.\n\n`

      if (rules.platforms) {
         for (const [platform, platformRules] of Object.entries(rules.platforms)) {
            const ruleList = platformRules as any[]
            if (ruleList && ruleList.length > 0) {
               formatted += `**${platform.toUpperCase()}:**\n`
               for (const r of ruleList) {
                  formatted += `- [${r.confidence?.toUpperCase() || 'MEDIUM'}] ${r.rule}\n`
               }
               formatted += '\n'
            }
         }
      }

      if (rules.cross_platform && rules.cross_platform.length > 0) {
         formatted += `**CROSS-PLATFORM RULES:**\n`
         for (const r of rules.cross_platform) {
            formatted += `- [${r.confidence?.toUpperCase() || 'MEDIUM'}] ${r.rule}\n`
         }
         formatted += '\n'
      }

      if (rules.scout_summary) {
         formatted += `**SCOUT SUMMARY:** ${rules.scout_summary}\n`
      }

      cachedAlgoState = formatted
      algoStateFetchedAt = Date.now()
      console.log(`📡 Live Algorithm State loaded (${formatted.length} chars, updated ${lastUpdated})`)
      return formatted
   } catch (e) {
      console.error('Failed to fetch live algorithm state:', e)
      cachedAlgoState = ''
      algoStateFetchedAt = Date.now()
      return ''
   }
}

/**
 * TIER 2: Two-Tier AI Pipeline — Worker → Boss
 *
 * Stage 1 (WORKER): GPT 5.5 Thinking generates the draft (~5-12s)
 * Stage 2 (BOSS):   Claude Opus 4.6 reviews, fixes, and upgrades (~5-15s)
 *
 * Used for: Strategy generation, calendar, content, image prompts.
 * NOT used for: Brand OS, research, knowledge base (those use Tier 1 / 4.7 Opus)
 *
 * Why Claude as Boss: Produces 70-80% less "AI smog" natively, follows
 * constraint sets (banned words, format rules, anti-patterns) more reliably,
 * and excels at structured JSON output at large sizes.
 */
export async function askExpertAgent(prompt: string, skipReview = false, knowledgeOverride?: string | null) {
  const zdr = getZdrConfig()

  if (!zdr && !process.env.OPENAI_API_KEY) {
     throw new Error("Missing AI API key (set SCALEWAY_API_KEY, PREM_API_KEY, or OPENAI_API_KEY).")
  }

  // If knowledgeOverride is explicitly provided (even ''), use it instead of loading the full KB.
  // undefined/null = legacy behaviour (load everything).
  const knowledgeContext = knowledgeOverride !== undefined && knowledgeOverride !== null
    ? knowledgeOverride
    : getKnowledgeBaseContext()

  const liveAlgoState = await getLiveAlgorithmState()

  const systemInstructions = knowledgeContext
    ? `You are Cadence, an elite top-tier marketing strategist.
You will be prompted to generate highly technical, data-driven content strategies and content calendars for brands.
CRITICAL INSTRUCTION: Use the following Digital Marketing Playbooks to formulate your strategies. The file 00-checked-craft-rules.md comes first and wins wherever the playbooks disagree. Numbers in the other playbooks are rough guides: never present them to the user as facts or statistics unless 00-checked-craft-rules.md gives the same number with a source.

${liveAlgoState}

### DIGITAL MARKETING PLAYBOOKS KNOWLEDGE BASE:
${knowledgeContext}
`
    : `You are Cadence, an elite top-tier marketing strategist.
${liveAlgoState}
`

  // Primary: Scaleway / ZDR first — automatically falls back to OpenAI if unavailable
  if (zdr) {
     try {
        const res = await callZdrChat({
           system: systemInstructions,
           user: prompt,
           maxTokens: 12000,
        })
        return { success: true, data: res.text }
     } catch (e: any) {
        console.warn(`⚠️ Primary ZDR (${zdr.provider}) failed, checking OpenAI secondary:`, e?.message || e)
        if (!process.env.OPENAI_API_KEY) {
           throw new Error(sanitizeAIError(e))
        }
     }
  }

  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })

  try {
     // ═══════════════════════════════════════════════
     // STAGE 1: WORKER (GPT 5.5) — Draft
     // ═══════════════════════════════════════════════
     console.log("⚡ Stage 1: Worker drafting with GPT 5.5...")
     const startWorker = Date.now()

     const workerResponse = await openai.chat.completions.create({
        model: "gpt-5.5",
        messages: [
           { role: "system", content: `${systemInstructions}\n\n${NO_DASH_SYSTEM_RULE}` },
           { role: "user", content: prompt }
        ]
     })

     const rawDraft = workerResponse.choices[0]?.message?.content
     const draft = rawDraft ? stripLongDashes(rawDraft) : rawDraft
     const workerTime = ((Date.now() - startWorker) / 1000).toFixed(1)
     console.log(`✅ Stage 1 complete in ${workerTime}s`)

     if (!draft) {
        throw new Error("Worker returned empty draft")
     }

     // For lightweight tasks (trends, simple lookups), skip the boss review
     if (skipReview) {
        console.log("⏩ Boss review skipped (lightweight task)")
        return { success: true, data: draft }
     }

     // ═══════════════════════════════════════════════════════════
     // STAGE 2: BOSS (Claude Opus 4.6) — Real Review & Rewrite
     //
     // Claude is NOT a rubber stamp. It must:
     //   1. DIAGNOSE specific problems in the worker draft
     //   2. REWRITE sections that are weak, generic, or smoggy
     //   3. REJECT entire outputs that are unsalvageable (triggers re-draft)
     //   4. APPROVE only when the output is genuinely world-class
     // ═══════════════════════════════════════════════════════════
     console.log("🎯 Stage 2: Boss reviewing with Claude Opus 4.6 (TIER 2)...")
     const startBoss = Date.now()

     if (!process.env.ANTHROPIC_API_KEY) {
        console.warn("⚠️ ANTHROPIC_API_KEY not set — falling back to worker draft")
        return { success: true, data: draft }
     }

     const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

     const finalOutput = await callClaudeWithFallback(anthropic, {
        max_tokens: 16000,
        system: `You are the Ruthless Creative Director at a top-tier culture-led agency.
A junior strategist (GPT) just generated a draft. Your job is to tear it apart and rebuild it better.

You are NOT a proofreader. You are NOT here to polish. You are here to TRANSFORM mediocre into magnetic.

YOUR REVIEW PROTOCOL:
1. READ the entire draft critically. Judge it like a $50K client is paying for this.
2. DIAGNOSE: What's weak? What's generic? What sounds like AI wrote it? What would a real human scroll past?
3. REWRITE: Don't just flag problems — FIX THEM. Replace every weak line with a stronger one. Replace every generic phrase with something specific, gritty, and human.
4. KILL "THE SMOG": Words like "Elevate," "Unlock," "Empower," "Revolutionize," "Seamless," "Experience," "Leverage," "Synergy," "Curate," "Journey," "Delve" are BANNED. If you see them, rip them out and write something a real person would say.
5. ENFORCE BREVITY: If the draft used 3 sentences where 1 punchy line would hit harder — cut it. No filler. No throat-clearing. No "In today's digital landscape..." garbage.
6. CULTURAL NATIVE TEST: Read every line and ask — "Would a 28-year-old brand manager screenshot this and send it to their team?" If the answer is no, rewrite it until the answer is yes.
7. TONE LOCK: Match the brand persona exactly. If it says "Short & Punchy" — be aggressive. Every extra word is a failure.
8. JSON INTEGRITY: The output MUST be valid JSON with the exact same keys/structure as the draft. Do NOT add new keys, remove keys, or change the schema. Only improve the VALUES.

YOUR DECISION:
- If the draft is 70%+ good: Fix the weak parts, keep the strong parts. Return the improved version.
- If the draft is fundamentally generic (reads like any brand could have written it): Rewrite aggressively. Keep the structure but replace most of the copy.
- If the JSON is malformed or missing critical fields: Fix the structure AND improve the content.

CRITICAL: Return ONLY the final improved output. Same JSON format. No commentary, no "Here's my review", no preamble. Just the upgraded output, ready to ship.`,
        messages: [
           { role: "user", content: `Here is the junior strategist's draft. Review it ruthlessly and return the improved version:\n\n${draft}` }
        ]
     })
     const bossTime = ((Date.now() - startBoss) / 1000).toFixed(1)
     console.log(`✅ Stage 2 (Claude Boss) complete in ${bossTime}s`)
     console.log(`📊 Total pipeline: ${((Date.now() - startWorker) / 1000).toFixed(1)}s (Worker/GPT: ${workerTime}s + Boss/Claude: ${bossTime}s)`)

     if (finalOutput) {
        return { success: true, data: finalOutput }
     } else {
        // If boss fails, fall back to worker draft
        console.warn("⚠️ Boss returned empty — falling back to worker draft")
        return { success: true, data: draft }
     }

  } catch (e: any) {
     console.error("Agentic Pipeline Failed:", e)
     throw new Error(sanitizeAIError(e))
  }
}

/**
 * TIER 1: Brand OS Brain — Claude 4.7 Opus
 *
 * Used EXCLUSIVELY for Brand OS, research synthesis, and knowledge base operations.
 * This is the highest-tier model — maximum reasoning for brand intelligence.
 * No worker draft — Claude 4.7 Opus generates from scratch with full context.
 */
export async function askExpertAgentPremium(prompt: string, knowledgeOverride?: string | null) {
  const zdr = getZdrConfig()

  if (!zdr && !process.env.ANTHROPIC_API_KEY && !process.env.OPENAI_API_KEY) {
     throw new Error("Missing AI API key (set SCALEWAY_API_KEY, PREM_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY).")
  }

  const knowledgeContext = knowledgeOverride !== undefined && knowledgeOverride !== null
    ? knowledgeOverride
    : getKnowledgeBaseContext()

  const liveAlgoState = await getLiveAlgorithmState()

  const systemInstructions = knowledgeContext
    ? `You are Cadence, an elite top-tier marketing strategist. You are also a ruthless creative director — you do NOT produce generic, safe, or AI-sounding output.
You will be prompted to generate highly technical, data-driven content strategies and content calendars for brands.
CRITICAL INSTRUCTION: Use the following Digital Marketing Playbooks to formulate your strategies. The file 00-checked-craft-rules.md comes first and wins wherever the playbooks disagree. Numbers in the other playbooks are rough guides: never present them to the user as facts or statistics unless 00-checked-craft-rules.md gives the same number with a source.

QUALITY STANDARDS YOU ENFORCE ON YOURSELF:
- ZERO AI SMOG: Never use "Elevate," "Unlock," "Empower," "Seamless," "Journey," "Delve," "Leverage," "Curate." Write like a human who's actually good at their job.
- SPECIFICITY OVER GENERICS: Every strategy, every concept, every hook must be specific to THIS brand. If it could apply to any brand in the industry, it's too generic — rewrite.
- BREVITY IS RESPECT: Say more with less. No throat-clearing. No filler paragraphs.
- CULTURAL NATIVE: Content must sound like it was written by someone who lives on the platform, not someone who read a blog about it.

${liveAlgoState}

### DIGITAL MARKETING PLAYBOOKS KNOWLEDGE BASE:
${knowledgeContext}
`
    : `You are Cadence, an elite top-tier marketing strategist. You are also a ruthless creative director — you do NOT produce generic, safe, or AI-sounding output.

QUALITY STANDARDS YOU ENFORCE ON YOURSELF:
- ZERO AI SMOG: Never use "Elevate," "Unlock," "Empower," "Seamless," "Journey," "Delve," "Leverage," "Curate." Write like a human who's actually good at their job.
- SPECIFICITY OVER GENERICS: Every output must be specific to THIS brand. Generic = failure.
- BREVITY IS RESPECT: Say more with less.
- CULTURAL NATIVE: Sound like someone who lives on the platform.

${liveAlgoState}
`

  // Primary: Open-source Scaleway / ZDR (strictly enforced by default unless ALLOW_CLOSED_MODEL_FALLBACK=true)
  if (zdr) {
     try {
        const res = await callZdrChat({
           system: systemInstructions,
           user: prompt,
           maxTokens: 16000,
        })
        return { success: true, data: res.text }
     } catch (e: any) {
        const msg = String(e?.message || e)
        if (isOpenModelsOnlyMode()) {
           throw new Error(msg)
        }
        if (/403|401|insufficient permissions/i.test(msg)) {
           zdr403CooldownUntil = Date.now() + 10 * 60 * 1000
        }
        console.warn(`⚠️ Primary open-source (${zdr.provider}) failed, trying opted-in closed fallback:`, msg)
        if (!process.env.OPENAI_API_KEY && !process.env.ANTHROPIC_API_KEY) {
           throw new Error(sanitizeAIError(e))
        }
     }
  } else if (isOpenModelsOnlyMode()) {
     throw new Error('BLANC is set to Open-Source Models Only mode. Add SCALEWAY_API_KEY in Vercel Environment Variables.')
  }

  // Secondary: OpenAI fallback when Scaleway fails or is unset
  if (!process.env.ANTHROPIC_API_KEY && process.env.OPENAI_API_KEY) {
     const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
     try {
        const resp = await openai.chat.completions.create({
           model: 'gpt-5.4',
           messages: [
              { role: 'system', content: systemInstructions },
              { role: 'user', content: prompt },
           ],
        })
        const content = resp.choices[0]?.message?.content
        if (content) return { success: true, data: content }
     } catch (e: any) {
        console.error("OpenAI Secondary Pipeline Failed:", e)
        throw new Error(sanitizeAIError(e))
     }
  }

  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

  try {
     console.log("🧠 Running Brand OS Brain with Claude 4.7 Opus (TIER 1)...")
     const start = Date.now()

     const finalOutput = await callClaudeWithFallback(anthropic, {
        max_tokens: 32000,
        system: systemInstructions,
        messages: [
           { role: "user", content: prompt }
        ]
     }, CLAUDE_BRAIN_MODELS) // ← TIER 1: Uses 4.7 Opus chain
     const time = ((Date.now() - start) / 1000).toFixed(1)
     console.log(`✅ Brand OS Brain (Claude 4.7 Opus) complete in ${time}s`)

     if (finalOutput) {
        return { success: true, data: finalOutput }
     } else {
        throw new Error("Premium returned empty output")
     }
  } catch (e: any) {
     console.error("Premium Pipeline Failed:", e)
     throw new Error(sanitizeAIError(e))
  }
}

/**
 * Fast, reliable structured JSON agent using Claude Sonnet 4.6 (8-16s) so calendar
 * sprints, full-month calendars, and strategy decks finish comfortably inside
 * Vercel serverless timeout windows without ever triggering "Failed to fetch".
 */
export async function askFastStructuredAgent(prompt: string, maxTokens = 8000) {
  const zdr = getZdrConfig()
  const openOnly = isOpenModelsOnlyMode()

  if (!zdr && openOnly) {
    throw new Error('BLANC runs on Open-Source Models Only. Add SCALEWAY_API_KEY in Vercel Environment Variables.')
  }

  if (!zdr && !process.env.ANTHROPIC_API_KEY && !process.env.OPENAI_API_KEY) {
    throw new Error('Missing AI API key (set SCALEWAY_API_KEY in Vercel Environment Variables).')
  }

  const systemInstructions = `You are BLANC, an elite senior creative director and marketing strategist.
QUALITY STANDARDS:
- ZERO AI SLOP: Never use "Elevate", "Unlock", "Empower", "Seamless", "Journey", "Delve", "Leverage", "Curate".
- SPECIFICITY OVER GENERICS: Every strategy slide, calendar brief, and hook must be deeply specific to THIS brand.
- BREVITY IS RESPECT: Clear, sharp, concrete operator copy.
- ZERO LONG DASHES: Never use em-dashes or en-dashes.
- STRICT JSON: Return ONLY raw valid JSON with no markdown prose outside the JSON.`

  if (zdr) {
    try {
      const start = Date.now()
      const res = await callZdrChat({
        system: systemInstructions,
        user: prompt,
        maxTokens,
      })
      const elapsed = ((Date.now() - start) / 1000).toFixed(1)
      console.log(`✅ BLANC Open-Source (${res.provider}/${res.model}) complete in ${elapsed}s`)
      return { success: true, data: res.text }
    } catch (e: any) {
      const msg = String(e?.message || e)
      if (openOnly) {
        throw new Error(msg)
      }
      if (/403|401|insufficient permissions/i.test(msg)) {
        zdr403CooldownUntil = Date.now() + 10 * 60 * 1000
      }
      console.warn(`⚠️ Primary open-source (${zdr.provider}) failed in Fast pipeline, falling back:`, msg)
    }
  }

  // Closed-source fallbacks run ONLY if ALLOW_CLOSED_MODEL_FALLBACK=true is explicitly set
  if (!openOnly && process.env.ANTHROPIC_API_KEY) {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
    try {
      const start = Date.now()
      const output = await callClaudeWithFallback(
        anthropic,
        {
          max_tokens: maxTokens,
          system: systemInstructions,
          messages: [{ role: 'user', content: prompt }],
        },
        CLAUDE_FAST_MODELS
      )
      const elapsed = ((Date.now() - start) / 1000).toFixed(1)
      console.log(`✅ BLANC Opted-In Closed Fallback (Sonnet) complete in ${elapsed}s`)
      if (output) return { success: true, data: output }
    } catch (e: any) {
      console.warn('⚠️ Closed fallback failed:', e?.message || e)
      if (!process.env.OPENAI_API_KEY) {
        throw new Error(sanitizeAIError(e))
      }
    }
  }

  if (!openOnly && process.env.OPENAI_API_KEY) {
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
    try {
      const resp = await openai.chat.completions.create({
        model: 'gpt-4o',
        max_tokens: Math.min(maxTokens, 8000),
        messages: [
          { role: 'system', content: `${systemInstructions}\n\n${NO_DASH_SYSTEM_RULE}` },
          { role: 'user', content: prompt },
        ],
      })
      const content = resp.choices[0]?.message?.content
      if (content) return { success: true, data: stripLongDashes(content) }
    } catch (e: any) {
      console.error('OpenAI Fallback Failed:', e)
      throw new Error(sanitizeAIError(e))
    }
  }

  throw new Error('AI returned empty output. Please retry.')
}
