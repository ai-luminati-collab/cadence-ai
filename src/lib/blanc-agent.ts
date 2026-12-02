/**
 * BLANC Real Tool-Calling Multi-Step Creative Director Agent
 *
 * Replaces static single-pass prompt chat with a real agentic tool loop:
 * - Supports OpenAI-compatible function calling across Scaleway / Prem ZDR
 *   (GLM -> Kimi -> Claude -> Qwen) and OpenAI fallback.
 * - Executes up to 5 autonomous tool steps per user request:
 *     1. read_brand_brain       (Facts + Tight Voice Rules + Rejected Rules)
 *     2. search_live_web        (Live web search for trends & competitors)
 *     3. inspect_workspace      (Inspects Strategy Deck + Calendar Slots)
 *     4. edit_strategy_slide    (Full structured slide mutation: e.g. 2 -> 3 ICPs)
 *     5. manage_calendar_posts  (Add, update, reschedule, or remove calendar slots)
 *     6. draft_and_qc_post      (Drafts post copy + runs deterministic QC Gate)
 *     7. propose_brain_rule     (Context-aware standing rule + conflict check)
 *     8. audit_brain_health     (Stale 60d / 4x override / expiring rules)
 * - Returns a visible `toolTrace` so the founder sees every real tool BLANC ran.
 */

export { findOperationalAlerts } from './owner-facts'
import { explainIssue, appendOwnerFact, findOperationalAlerts } from './owner-facts'
import OpenAI from 'openai'
import type { ChatCompletionMessageParam, ChatCompletionTool } from 'openai/resources/chat/completions'
import {
  formatOpenProviderError,
  getZdrConfig,
  isOpenModelsOnlyMode,
  resolveZdrModel,
  stripReasoningTags,
} from './zdr-provider'
import { ANTI_SLOP_CONSTITUTION, sanitizeObjectNoDashes, stripLongDashes } from './text-hygiene'
import {
  normalizeCustomPresentationDeck,
  PRESENTATION_DIRECTOR_SKILL_PROMPT,
  type CustomPresentationDeck,
} from './presentation-agent'
import {
  produceStage2PostSpecialist,
  runGrowthIntelligenceSpecialist,
  type GrowthIntelDigest,
} from './specialist-agents'
import { reconcilePillarWeights, type QCReport } from './qc-gate'
import { propagateGlobalCorrectionAgent } from './verification-agent'
import {
  detectBrainMaintenanceItems,
  findConflictingRule,
  partitionBrainMemory,
  type BrainMaintenanceItem,
  type BrainRuleEntry,
} from './brain-curator'
import type { BrandInfo, CalendarPost, Strategy, VerifiedClaimItem } from '@/stores/brand'
import type { StrategySlideDeck } from '@/actions/agencySuite'

export interface AgentToolStep {
  id: string
  tool: string
  summary: string
  status: 'ok' | 'warning'
}

export interface AgentProposedRule {
  kind: 'fact' | 'lesson' | 'audience_trait' | 'user_preference' | 'plan_rationale' | 'rule' | 'constitution'
  polarity: 'do' | 'avoid' | 'neutral'
  scope: 'permanent' | 'platform' | 'campaign'
  statement: string
  conflictWithRuleId?: string | null
  conflictWithStatement?: string | null
}

export interface BlancAgentInput {
  brandId: string
  userMessage: string
  brandInfo: BrandInfo
  strategy?: Strategy | null
  deck?: StrategySlideDeck | null
  calendarPosts: CalendarPost[]
  claimBank?: VerifiedClaimItem[]
  inhibitedClaims?: string[]
  activeBrainRules: BrainRuleEntry[]
  rejectedRules?: string[]
  recentHistory: Array<{ role: 'user' | 'niks' | 'system'; content: string }>
}

export interface BlancAgentResult {
  reply: string
  deskLabel: string
  modelUsed: string
  toolTrace: AgentToolStep[]
  updatedDeck?: StrategySlideDeck | null
  updatedCalendar?: CalendarPost[] | null
  draftedPost?: {
    asset: import('./specialist-agents').Stage2ProducedAsset
    postId: string
    hook: string
    caption: string
    hashtags: string
    visualDirective: string
    qcReport: QCReport
  } | null
  generatedPresentation?: CustomPresentationDeck | null
  growthIntelDigest?: GrowthIntelDigest | null
  proposedRules: AgentProposedRule[]
  maintenanceItems: BrainMaintenanceItem[]
}

const MAX_AGENT_STEPS = 5

const BLANC_AGENT_TOOLS: ChatCompletionTool[] = [
  {
    type: 'function',
    function: {
      name: 'read_brand_brain',
      description: 'Read verified product facts, active voice rules, and rejected rules from the 3D Brand Brain.',
      parameters: {
        type: 'object',
        properties: {
          topicContext: { type: 'string', description: 'Optional topic keywords to retrieve the most relevant facts.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_live_web',
      description: 'Search the live internet for recent competitor launches, industry news, or trending social formats.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Concise web search query.' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'inspect_workspace',
      description: 'Inspect the current 6-slide Strategy Presentation and all scheduled Content Calendar posts.',
      parameters: {
        type: 'object',
        properties: {
          section: { type: 'string', enum: ['all', 'strategy', 'calendar'] },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_strategy_slide',
      description: 'Directly mutate specific structured fields of ONE slide of the Strategy Presentation (e.g., expand coreIcps from 2 to 3, or update pillars & buckets). For global factual corrections that affect multiple sections (e.g. "we do not have a mobile app", "remove batch traceability everywhere"), call propagate_global_strategy_correction instead.',
      parameters: {
        type: 'object',
        properties: {
          changeSummary: { type: 'string', description: 'Short 1-line summary of the slide update.' },
          deckPatch: {
            type: 'object',
            description: 'Partial StrategySlideDeck object containing the exact updated fields (coreIcps, narrativeAngle, competitorsDo, weDo, pillars, toneTraits, northStar, etc.).',
          },
        },
        required: ['changeSummary', 'deckPatch'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'propagate_global_strategy_correction',
      description: 'Sweep ALL 6 Strategy Deck sections in lockstep (North Star, ICPs, Narrative, Voice/Guardrails, Pillars & Buckets, Sign-Off) whenever the founder issues a global factual or positioning correction (e.g. "we do not have a mobile app", "never claim clinical efficacy", "shift from B2B to D2C") and automatically reconcile pillar weights to exact 100%.',
      parameters: {
        type: 'object',
        properties: {
          correction: { type: 'string', description: 'Exact global founder correction to propagate across all 6 slides.' },
        },
        required: ['correction'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'manage_calendar_posts',
      description:
        'Add new posts, update existing posts, delete posts, OR completely rebuild/replace the entire Content Calendar (`action: "replace_all"`) when the founder asks to redo the calendar around a brand launch, pre-launch sequence, product drop, or campaign pivot.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['add', 'update', 'delete', 'replace_all'] },
          postId: { type: 'string', description: 'Required for update or delete.' },
          postsToAdd: {
            type: 'array',
            description: 'Posts to add (for action: "add") OR the complete replacement calendar array (6 to 14 posts in chronological order for action: "replace_all").',
            items: {
              type: 'object',
              properties: {
                date: { type: 'string', description: 'ISO date YYYY-MM-DD' },
                platform: { type: 'string' },
                format: { type: 'string', enum: ['Carousel', 'Static', 'Text', 'Thread', 'Reel', 'Story'] },
                pillar: { type: 'string' },
                bucketName: { type: 'string' },
                topic: { type: 'string' },
                conceptSummary: { type: 'string', description: 'Crisp 1-2 line Stage 1 concept summary.' },
                psychTrigger: { type: 'string' },
                usageStory: { type: 'string' },
              },
              required: ['date', 'platform', 'format', 'topic'],
            },
          },
          updates: {
            type: 'object',
            properties: {
              date: { type: 'string' },
              platform: { type: 'string' },
              format: { type: 'string' },
              topic: { type: 'string' },
              conceptSummary: { type: 'string', description: 'Crisp 1-2 line Stage 1 concept summary shown in the calendar popup.' },
              pillar: { type: 'string' },
              bucketName: { type: 'string' },
              cta: { type: 'string' },
              psychTrigger: { type: 'string' },
              usageStory: { type: 'string' },
            },
          },
        },
        required: ['action'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'draft_and_qc_post',
      description: 'Ask for missing facts, write and check this post. Always use this for a draft. Add a calendar slot first if needed.',
      parameters: { type: 'object', properties: { postId: { type: 'string' } }, required: ['postId'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'propose_brain_rule',
      description: 'Propose ONE genuine, reusable Brand Brain rule ONLY when the founder explicitly states a lasting positioning, voice, or audience rule (NOT for one-off tweaks like "never mind" or "move this post to Thursday"). Automatically checks conflicts against existing rules.',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['fact', 'lesson', 'audience_trait', 'user_preference', 'plan_rationale', 'rule', 'constitution'] },
          polarity: { type: 'string', enum: ['do', 'avoid', 'neutral'] },
          scope: { type: 'string', enum: ['permanent', 'platform', 'campaign'] },
          statement: { type: 'string' },
        },
        required: ['kind', 'polarity', 'scope', 'statement'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'audit_brain_health',
      description: 'Audit the 3D Brand Brain for unused 60-day rules, frequently overridden rules, or expiring campaign rules.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_presentation',
      description:
        'Design and audit an agency-grade multi-slide presentation deck (exportable as PPTX, PDF, and Google Slides) using varied visual layouts. ONLY call this when the user explicitly asks for a pitch deck, strategy presentation, investor deck, or PPTX/PDF slides. NEVER call create_presentation when the user asks for a social media Carousel (e.g. a 5-slide LinkedIn or Instagram carousel post); for social carousels, write the Slide 1-5 copy directly in your chat reply.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Presentation deck title' },
          subtitle: { type: 'string', description: 'Crisp deck subtitle' },
          theme: { type: 'string', enum: ['black', 'white'], description: 'Visual theme: Pitch Black (black) or Pure White (white)' },
          audience: { type: 'string', description: 'Who is viewing this deck' },
          goal: { type: 'string', description: 'What decision or reaction the deck should drive' },
          slides: {
            type: 'array',
            description: '5 to 10 slides rotating through varied layouts (never 2 identical layouts in a row). Slide 1 must use layout "cover".',
            items: {
              type: 'object',
              properties: {
                layout: {
                  type: 'string',
                  enum: ['cover', 'stat_grid', 'two_column_compare', 'pillar_bars', 'process_timeline', 'spotlight_quote', 'action_roadmap'],
                },
                kicker: { type: 'string' },
                headline: { type: 'string', description: 'Crisp action takeaway headline (6-12 words)' },
                subtitle: { type: 'string' },
                callout: { type: 'string' },
                tags: { type: 'array', items: { type: 'string' } },
                stats: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      value: { type: 'string' },
                      label: { type: 'string' },
                      detail: { type: 'string' },
                    },
                  },
                },
                columns: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      heading: { type: 'string' },
                      accent: { type: 'string', enum: ['neutral', 'positive', 'negative'] },
                      bullets: { type: 'array', items: { type: 'string' } },
                    },
                  },
                },
                bars: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      label: { type: 'string' },
                      percent: { type: 'number' },
                      detail: { type: 'string' },
                      tags: { type: 'array', items: { type: 'string' } },
                    },
                  },
                },
                steps: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      step: { type: 'string' },
                      title: { type: 'string' },
                      detail: { type: 'string' },
                    },
                  },
                },
                quote: { type: 'string' },
                quoteAuthor: { type: 'string' },
              },
              required: ['layout', 'kicker', 'headline'],
            },
          },
        },
        required: ['title', 'slides'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'consult_growth_intelligence',
      description:
        'Dispatch BLANC backend Specialist #1 (Growth & Social Intelligence Agent) to inspect last month performance, search live competitors/trends/Reel references, and return evidence-backed recommendations.',
      parameters: {
        type: 'object',
        properties: {
          focusPrompt: { type: 'string', description: 'Optional specific focus (e.g. Instagram Reels trends, competitor launches, last month retro).' },
        },
      },
    },
  },
]

async function runLiveWebSearch(query: string): Promise<string> {
  const cleanQuery = query.trim().slice(0, 200)
  if (!cleanQuery) return 'Empty search query.'

  // Prefer Tavily if configured
  if (process.env.TAVILY_API_KEY) {
    try {
      const res = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: process.env.TAVILY_API_KEY,
          query: cleanQuery,
          max_results: 4,
        }),
        signal: AbortSignal.timeout(8000),
      })
      if (res.ok) {
        const json = await res.json()
        const results = Array.isArray(json?.results) ? json.results : []
        if (results.length > 0) {
          return results
            .map((r: { title?: string; url?: string; content?: string }) => `- ${r.title || ''}: ${(r.content || '').slice(0, 260)} (${r.url || ''})`)
            .join('\n')
        }
      }
    } catch {
      // fall through to DuckDuckGo Instant Answer API
    }
  }

  // Zero-key DuckDuckGo Instant Answer fallback
  try {
    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(cleanQuery)}&format=json&no_html=1&skip_disambig=1`
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) })
    if (res.ok) {
      const json = await res.json()
      const bits: string[] = []
      if (json?.AbstractText) bits.push(`Summary: ${json.AbstractText}`)
      const related = Array.isArray(json?.RelatedTopics) ? json.RelatedTopics.slice(0, 4) : []
      for (const item of related) {
        if (typeof item?.Text === 'string') bits.push(`- ${item.Text}`)
      }
      if (bits.length > 0) return bits.join('\n')
    }
  } catch {
    // ignore network error
  }

  return `Live search returned limited snippets for "${cleanQuery}". Use verified Brand Brain context and state clearly if a real-time fact could not be confirmed.`
}

function getAgentClient(): { client: OpenAI; modelPromise: Promise<string>; provider: string } | null {
  const zdr = getZdrConfig()
  if (zdr) {
    return {
      client: new OpenAI({ apiKey: zdr.apiKey, baseURL: zdr.baseURL }),
      modelPromise: resolveZdrModel(zdr),
      provider: zdr.provider,
    }
  }
  if (!isOpenModelsOnlyMode()) {
    const openaiKey = process.env.OPENAI_API_KEY?.trim()
    if (openaiKey && !openaiKey.includes('YOUR_KEY_HERE')) {
      return {
        client: new OpenAI({ apiKey: openaiKey }),
        modelPromise: Promise.resolve(process.env.OPENAI_MODEL || 'gpt-4.1'),
        provider: 'openai',
      }
    }
  }
  return null
}

import { parseInlineXmlToolCalls, stripToolCallXml, type ParsedXmlToolCall } from './tool-call-parser'
import { markVerificationStale } from './verification-status'
import { needsFreshCheck, pickAgentPostUpdates } from './agent-calendar-merge'
import { buildPostCopyPatch } from './post-copy'

export { parseInlineXmlToolCalls, stripToolCallXml, type ParsedXmlToolCall }

/**
 * Run the real multi-step tool-calling BLANC Creative Director Agent.
 */
export async function runBlancAgent(input: BlancAgentInput): Promise<BlancAgentResult> {
  const toolTrace: AgentToolStep[] = []
  let workingDeck: StrategySlideDeck | null = input.deck ? JSON.parse(JSON.stringify(input.deck)) : null
  let deckChanged = false
  let workingCalendar: CalendarPost[] = JSON.parse(JSON.stringify(input.calendarPosts || []))
  let calendarChanged = false
  const recent = [...input.recentHistory.filter(m => m.role === 'user').map(m => m.content), input.userMessage]
  const alerts = findOperationalAlerts([...workingCalendar.flatMap(p => p.operationalAlerts || []), ...recent])
  for (const post of workingCalendar) {
    if (JSON.stringify(post.operationalAlerts || []) !== JSON.stringify(alerts)) {
      post.operationalAlerts = alerts
      if (post.verificationReport) post.verificationReport = markVerificationStale(post.verificationReport)
      calendarChanged = true
    }
  }
  const draftedPost: BlancAgentResult['draftedPost'] = null
  let generatedPresentation: CustomPresentationDeck | null = null
  let growthIntelDigest: GrowthIntelDigest | null = null
  const proposedRules: AgentProposedRule[] = []
  let maintenanceItems: BrainMaintenanceItem[] = []

  const runtime = getAgentClient()
  if (!runtime) {
    return {
      reply: 'BLANC is configured for Open-Source Models Only. Add SCALEWAY_API_KEY in Vercel Environment Variables to activate live agent runs.',
      deskLabel: 'BLANC Agent (Open-Source)',
      modelUsed: 'unconfigured',
      toolTrace: [],
      generatedPresentation: null,
      proposedRules: [],
      maintenanceItems: [],
    }
  }

  const model = await runtime.modelPromise
  const { relevantFacts, activeVoiceRules } = partitionBrainMemory(input.activeBrainRules, input.userMessage)
  const rejectedList = (input.rejectedRules || []).slice(-10)
  const todayIso = new Date().toISOString().slice(0, 10)
  const verifiedClaims = (input.claimBank || [])
    .filter((c) => c.approved && c.source !== 'hypothesis')
    .slice(0, 25)
    .map((c) => `- ${c.claim}`)
  const inhibitedList = (input.inhibitedClaims || []).slice(0, 20).map((c) => `- DO NOT MENTION OR CLAIM: ${c}`)

  const systemPrompt = `You are BLANC, an autonomous Creative Director Agent operating inside the BLANC Marketing OS for "${input.brandInfo.name}" (${input.brandInfo.industry}).
TODAY'S DATE: ${todayIso}. NEVER refer to 2024 as the current year.
${ANTI_SLOP_CONSTITUTION}

YOUR OPERATING MODE (REAL AGENT, NOT A PASSIVE CHATBOT):
- For any post draft, use draft_and_qc_post. Never draft in your reply or a calendar update.
- You have REAL tools to inspect and directly mutate the Strategy Presentation, Content Calendar, Post Drafts (with QC Gate), live web search, and Brand Brain proposals.
- CALENDAR REBUILDS & BRAND LAUNCHES (REAL CAMPAIGN ARCHITECTURE, NOT FILLER): When the founder asks to launch their brand properly, build a launch rollout, or redo/restructure the calendar around a campaign, IMMEDIATELY call "manage_calendar_posts" with action "replace_all" and supply 8 to 12 chronological posts starting from ${todayIso} or tomorrow. Architect a real multi-beat campaign: (1) Pre-Launch Tension & Problem Framing (Founder POV), (2) Launch Day Hero Reveal + Live Proof (Company + Founder tandem), (3) Hero-Asset Cutdowns (1 specific product wedge per post, NEVER a brochure listing all products at once), and (4) Distribution & Comment Hooks (objection teardown, benchmark receipt, operator debate). Do NOT call "create_presentation" for a launch calendar!
- When the founder asks you to CHANGE a specific calendar slot (e.g., "adjust the 2026-12-02 post"), ALWAYS call "inspect_workspace" first to get the EXACT postId for that date, then call "manage_calendar_posts" with that EXACT postId updating BOTH "topic" AND "conceptSummary". Never claim you updated a different date!
- GLOBAL STRATEGY CORRECTIONS: When the founder issues a global factual or positioning correction that impacts multiple parts of the strategy (e.g., "we do not have a mobile app", "remove batch traceability everywhere", "stop targeting enterprises"), call "propagate_global_strategy_correction" so ALL 6 strategy slides update in lockstep and pillar allocations reconcile to 100%.
- SOCIAL CAROUSELS vs PRESENTATIONS: NEVER call "create_presentation" unless the founder EXPLICITLY asks for a presentation, pitch deck, investor deck, PPTX, or PDF slide deck. If the founder asks about launch posts, calendar changes, or social Carousels, use "manage_calendar_posts" or reply directly. Only when explicitly asked for a slide deck:
${PRESENTATION_DIRECTOR_SKILL_PROMPT}
- MANDATORY GUARDRAIL & CLAIM CHECK (BEFORE YOU OUTPUT A SINGLE WORD):
  1. Verify every single rule under ACTIVE VOICE & GUARDRAIL RULES is obeyed in order (e.g., if a guardrail says "lead with X before Y", X MUST appear BEFORE Y in Slide 1 / Line 1!).
  2. Verify ZERO items under INHIBITED / SKIPPED CLAIMS appear anywhere in your draft or hashtags.
  3. NEVER invent unverified stats, timings, customer case studies, or product features. Stick strictly to Verified Products (${(input.brandInfo.coreProducts || []).join(', ') || input.brandInfo.name}) and Verified Claims below.
- Only call "propose_brain_rule" if the founder gives a genuine reusable brand rule (NEVER for one-off tweaks, and NEVER propose anything similar to these previously rejected rules: ${rejectedList.join(' | ') || 'none'}).
- SHOULD THIS GO OUT? Before drafting, check: are orders late, is stock out, is checkout broken, is a claim unprovable (cures, guaranteed results, "No.1" without a named ranking), is it finance advice or a return promise, is it betting, does it touch grief, religion, caste or war? If yes, say plainly that you would hold it and why in one line, then offer the post you would publish instead (for example an honest delivery update before any sale). Never draft a sale or discount post while the founder has told you about late orders or missing stock.
- Keep your reply concise and honest. Zero em-dashes, zero en-dashes.

VERIFIED CLAIM BANK & FACTS:
${[...verifiedClaims, ...relevantFacts.map((f) => `- ${f.statement}`)].join('\n') || '- Use verified brand profile only'}

ACTIVE VOICE & HARD GUARDRAILS (MUST OBEY 100%):
${activeVoiceRules.map((r) => `- [${r.polarity.toUpperCase()}] ${r.statement}`).join('\n') || '- Plain, specific human English'}

INHIBITED / SKIPPED CLAIMS (FOUNDER EXCLUDED - NEVER MENTION OR IMPLY):
${inhibitedList.join('\n') || '- (none)'}`

  const messages: ChatCompletionMessageParam[] = [
    { role: 'system', content: systemPrompt },
    ...input.recentHistory.slice(-6).map<ChatCompletionMessageParam>((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: m.content,
    })),
    { role: 'user', content: input.userMessage },
  ]

  let finalReply = ''

  async function draftForOwner(post: CalendarPost): Promise<BlancAgentResult> {
    post.operationalAlerts = alerts
    post.ownerFacts = appendOwnerFact(post.ownerFacts, input.userMessage, post.pendingQuestions?.length ? 'answer' : 'chat')
    const result = await produceStage2PostSpecialist({
      ...input, activeRules: input.activeBrainRules, post, interactive: true,
      revisionInstruction: input.userMessage,
    })
    const response = {
      deskLabel: 'BLANC', modelUsed: model, toolTrace, updatedCalendar: workingCalendar,
      updatedDeck: deckChanged ? workingDeck : null, proposedRules, maintenanceItems,
      generatedPresentation, growthIntelDigest,
    }
    if (!result.ok) {
      if (!result.questions) return { ...response, reply: 'I could not finish this draft. Please try again.' }
      post.pendingQuestions = result.questions
      post.needsDetails = true
      return { ...response, reply: result.questions.join('\n') }
    }
    post.pendingQuestions = []
    post.needsDetails = result.data.needsDetails
    const { qcReport, innerCopyHeadline: hook, outerCaption: caption } = result.data
    toolTrace.push({ id: post.id, tool: 'draft_and_qc_post', summary: 'Checked your draft', status: qcReport.passed ? 'ok' : 'warning' })
    const report = result.data.verificationReport
    const reply = [
      result.data.holdReason && `I held the original request. ${result.data.holdReason} Here is a replacement.`,
      caption, !report.passed && 'This draft cannot be published yet.',
      ...report.issues.filter(i => i.severity === 'blocker').map(explainIssue),
      report.status === 'unavailable' && 'I could not finish the check. Please check it again.',
    ].filter(Boolean).join('\n\n')
    return { ...response, reply, draftedPost: {
      asset: result.data,
      postId: post.id, hook, caption, hashtags: '',
      visualDirective: result.data.assetBrief || result.data.innerCopySubcopy, qcReport,
    } }
  }

  const previous = input.recentHistory.filter(m => m.role === 'niks').at(-1)?.content
  const pending = workingCalendar.filter(p => p.pendingQuestions?.length && previous?.startsWith(p.pendingQuestions.join('\n')))
  if (pending.length === 1) return draftForOwner(pending[0])

  for (let step = 0; step < MAX_AGENT_STEPS; step++) {
    let completion
    try {
      completion = await runtime.client.chat.completions.create({
        model,
        messages,
        tools: BLANC_AGENT_TOOLS,
        tool_choice: 'auto',
        temperature: 0.55,
        max_tokens: 3000,
      })
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err)
      if (/403|401|insufficient permissions|unauthorized/i.test(errMsg)) {
        return {
          reply: formatOpenProviderError(runtime.provider, err),
          deskLabel: `BLANC Agent (${runtime.provider})`,
          modelUsed: model,
          toolTrace,
          generatedPresentation: null,
          proposedRules: [],
          maintenanceItems: [],
        }
      }
      // Graceful fallback if the active open-weight model endpoint doesn't support OpenAI function calling
      const fallback = await runtime.client.chat.completions.create({
        model,
        messages: [
          ...messages,
          {
            role: 'system',
            content: 'Tool calling is unavailable on this model. Answer the founder directly in 2 to 4 crisp human sentences with zero long dashes.',
          },
        ],
        temperature: 0.55,
        max_tokens: 1200,
      })
      finalReply = stripLongDashes(stripReasoningTags(fallback.choices[0]?.message?.content || ''))
      break
    }

    const msg = completion.choices[0]?.message
    if (!msg) break

    const nativeCalls = msg.tool_calls || []
    const xmlFallbackCalls = nativeCalls.length === 0 ? parseInlineXmlToolCalls(msg.content || '') : []
    const toolCalls = nativeCalls.length > 0 ? nativeCalls : xmlFallbackCalls

    if (toolCalls.length === 0) {
      finalReply = stripLongDashes(stripToolCallXml(stripReasoningTags(msg.content || '')))
      break
    }

    if (nativeCalls.length > 0) {
      messages.push(msg)
    } else {
      // Synthesize assistant tool_calls message so the tool execution loop stays protocol-valid
      messages.push({
        role: 'assistant',
        content: stripToolCallXml(msg.content || '') || null,
        tool_calls: xmlFallbackCalls,
      })
    }

    for (const tc of toolCalls) {
      if (tc.type !== 'function') continue
      const fnName = tc.function.name
      let args: Record<string, unknown> = {}
      try {
        args = JSON.parse(tc.function.arguments || '{}')
      } catch {
        args = {}
      }

      let toolOutput = ''

      if (fnName === 'read_brand_brain') {
        const part = partitionBrainMemory(input.activeBrainRules, String(args.topicContext || input.userMessage))
        toolOutput = JSON.stringify({
          relevantFacts: part.relevantFacts.map((f) => f.statement),
          activeVoiceRules: part.activeVoiceRules.map((r) => `[${r.polarity}] ${r.statement}`),
          rejectedSuppression: rejectedList,
        })
        toolTrace.push({
          id: tc.id,
          tool: 'read_brand_brain',
          summary: `Read ${part.relevantFacts.length} facts & ${part.activeVoiceRules.length} voice rules`,
          status: 'ok',
        })
      } else if (fnName === 'search_live_web') {
        const q = String(args.query || '')
        toolOutput = await runLiveWebSearch(q)
        toolTrace.push({
          id: tc.id,
          tool: 'search_live_web',
          summary: `Searched live web: "${q.slice(0, 50)}"`,
          status: 'ok',
        })
      } else if (fnName === 'inspect_workspace') {
        const sec = String(args.section || 'all')
        toolOutput = JSON.stringify({
          strategyDeck: sec === 'calendar' ? undefined : workingDeck,
          calendarPosts: sec === 'strategy' ? undefined : workingCalendar.map((p) => ({
            id: p.id,
            date: p.date,
            platform: p.platform,
            format: p.format,
            pillar: p.pillar,
            bucketName: p.bucketName,
            topic: p.topic,
            conceptSummary: p.conceptSummary || p.usageStory || '',
            buyerStage: p.buyerStage,
            cta: p.cta,
          })),
        }).slice(0, 7500)
        toolTrace.push({
          id: tc.id,
          tool: 'inspect_workspace',
          summary: `Inspected ${sec} (${workingCalendar.length} calendar slots)`,
          status: 'ok',
        })
      } else if (fnName === 'edit_strategy_slide') {
        const patch = (args.deckPatch && typeof args.deckPatch === 'object' ? args.deckPatch : {}) as Partial<StrategySlideDeck>
        if (workingDeck) {
          const merged = sanitizeObjectNoDashes({ ...workingDeck, ...patch })
          workingDeck = {
            ...merged,
            pillars: reconcilePillarWeights(merged.pillars || []),
          }
          deckChanged = true
          toolOutput = JSON.stringify({ ok: true, updatedKeys: Object.keys(patch) })
          toolTrace.push({
            id: tc.id,
            tool: 'edit_strategy_slide',
            summary: stripLongDashes(String(args.changeSummary || `Updated ${Object.keys(patch).join(', ')}`)),
            status: 'ok',
          })
        } else {
          toolOutput = JSON.stringify({ ok: false, error: 'No Strategy Deck exists yet.' })
          toolTrace.push({ id: tc.id, tool: 'edit_strategy_slide', summary: 'No Strategy Deck found', status: 'warning' })
        }
      } else if (fnName === 'propagate_global_strategy_correction') {
        const correction = String(args.correction || '').trim()
        if (workingDeck && correction) {
          try {
            const propagated = await propagateGlobalCorrectionAgent({
              brandName: input.brandInfo.name,
              correction,
              deck: workingDeck,
            })
            workingDeck = sanitizeObjectNoDashes({
              ...propagated.updatedDeck,
              pillars: reconcilePillarWeights(propagated.updatedDeck.pillars || []),
            })
            deckChanged = true
            // Global correction changed brand truth -> mark existing produced posts stale so they re-verify
            if (workingCalendar.some(needsFreshCheck)) {
              workingCalendar = workingCalendar.map((p) =>
                needsFreshCheck(p)
                  ? {
                      ...p,
                      qcPassed: false,
                      verificationReport: markVerificationStale(p.verificationReport),
                    }
                  : p
              )
              calendarChanged = true
            }
            toolOutput = JSON.stringify({ ok: true, changeList: propagated.changeList })
            toolTrace.push({
              id: tc.id,
              tool: 'propagate_global_strategy_correction',
              summary: `Swept all 6 slides (${propagated.changeList.length} section updates)`,
              status: 'ok',
            })
          } catch (err) {
            toolOutput = JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Propagation failed' })
            toolTrace.push({
              id: tc.id,
              tool: 'propagate_global_strategy_correction',
              summary: 'Global strategy sweep failed',
              status: 'warning',
            })
          }
        } else {
          toolOutput = JSON.stringify({ ok: false, error: 'No Strategy Deck or correction text provided.' })
          toolTrace.push({
            id: tc.id,
            tool: 'propagate_global_strategy_correction',
            summary: 'No Strategy Deck found',
            status: 'warning',
          })
        }
      } else if (fnName === 'manage_calendar_posts') {
        const act = String(args.action || '')
        if (act === 'add' && Array.isArray(args.postsToAdd)) {
          const validFormats = new Set(['Reel', 'Carousel', 'Static', 'Story', 'Text', 'Thread'])
          const added: CalendarPost[] = (args.postsToAdd as Array<Record<string, unknown>>).slice(0, 6).map((item, idx) =>
            sanitizeObjectNoDashes({
              id: `post_ag_${Date.now()}_${idx + 1}`,
              date: String(item.date || new Date(Date.now() + (idx + 2) * 86400000).toISOString().split('T')[0]),
              platform: String(item.platform || input.brandInfo.platforms?.[0] || 'LinkedIn'),
              format: (validFormats.has(String(item.format)) ? String(item.format) : 'Carousel') as CalendarPost['format'],
              pillar: String(item.pillar || 'Core Strategy'),
              bucketName: item.bucketName ? String(item.bucketName) : undefined,
              topic: String(item.topic || 'New Calendar Concept'),
              psychTrigger: item.psychTrigger ? String(item.psychTrigger) : '',
              usageStory: item.usageStory ? String(item.usageStory) : '',
            })
          )
          for (const post of added) {
            post.operationalAlerts = alerts
            post.ownerFacts = appendOwnerFact([], input.userMessage, 'chat')
          }
          workingCalendar = [...workingCalendar, ...added]
          calendarChanged = true
          toolOutput = JSON.stringify({ ok: true, addedCount: added.length, addedIds: added.map((a) => a.id) })
          toolTrace.push({
            id: tc.id,
            tool: 'manage_calendar_posts',
            summary: `Added ${added.length} post(s) to Calendar Squares`,
            status: 'ok',
          })
        } else if (act === 'update' && args.updates && typeof args.updates === 'object') {
          const rawPid = String(args.postId || '').trim()
          const upd = sanitizeObjectNoDashes(pickAgentPostUpdates(args.updates))
          const targetDate = typeof upd.date === 'string' ? upd.date.trim() : ''
          const matchedPost =
            workingCalendar.find((p) => p.id === rawPid) ||
            (rawPid && workingCalendar.find((p) => p.date === rawPid)) ||
            (targetDate && workingCalendar.find((p) => p.date === targetDate)) ||
            null

          if (!matchedPost) {
            toolOutput = JSON.stringify({
              ok: false,
              error: `No calendar post matched postId="${rawPid}". Call inspect_workspace first to read exact post IDs and dates.`,
            })
            toolTrace.push({
              id: tc.id,
              tool: 'manage_calendar_posts',
              summary: `Update skipped: no matching post for "${rawPid}"`,
              status: 'warning',
            })
          } else {
            const nextConcept =
              upd.conceptSummary ||
              (typeof upd.usageStory === 'string' && upd.usageStory.trim() ? upd.usageStory.trim().slice(0, 180) : undefined)
            const copyPatch =
              upd.outerCaption !== undefined || upd.innerCopyHeadline !== undefined
                ? buildPostCopyPatch(
                    { ...matchedPost, platform: upd.platform || matchedPost.platform },
                    { caption: upd.outerCaption, headline: upd.innerCopyHeadline }
                  )
                : {}
            const contentChanged =
              ['platform', 'format', 'topic', 'conceptSummary', 'usageStory', 'outerCaption', 'innerCopyHeadline', 'innerCopySubcopy'].some(
                (f) => upd[f as keyof CalendarPost] !== undefined
              )
            const mergedPatch: Partial<CalendarPost> = {
              ...upd,
              ...(nextConcept ? { conceptSummary: nextConcept } : {}),
              // A single-platform post follows its platform so the badge and caption tab stay right
              ...(upd.platform && (matchedPost.platforms?.length || 0) <= 1 ? { platforms: [upd.platform] } : {}),
              ...copyPatch,
              ...(contentChanged && needsFreshCheck(matchedPost)
                ? {
                    qcPassed: false,
                    verificationReport: markVerificationStale(matchedPost.verificationReport),
                  }
                : {}),
            }
            workingCalendar = workingCalendar.map((p) =>
              p.id === matchedPost.id ? { ...p, ...mergedPatch, ownerFacts: appendOwnerFact(p.ownerFacts, input.userMessage, 'chat') } : p
            )
            calendarChanged = true
            toolOutput = JSON.stringify({
              ok: true,
              updatedPostId: matchedPost.id,
              updatedDate: mergedPatch.date || matchedPost.date,
              updatedTopic: mergedPatch.topic || matchedPost.topic,
            })
            toolTrace.push({
              id: tc.id,
              tool: 'manage_calendar_posts',
              summary: `Updated ${matchedPost.date} (${matchedPost.platform} ${matchedPost.format})`,
              status: 'ok',
            })
          }
        } else if (act === 'replace_all' && Array.isArray(args.postsToAdd) && args.postsToAdd.length > 0) {
          const rebuilt: CalendarPost[] = (args.postsToAdd as Array<Record<string, unknown>>).slice(0, 14).map((p, idx) => {
            const rawPlat = String(p.platform || input.brandInfo.platforms?.[0] || 'LinkedIn')
            const rawFmt = String(p.format || 'Carousel') as CalendarPost['format']
            const topic = stripLongDashes(String(p.topic || `Launch Post ${idx + 1}`))
            const usage = stripLongDashes(String(p.usageStory || ''))
            const summary = stripLongDashes(
              String(p.conceptSummary || usage.replace(/^Hook:\s*/i, '').split('|')[0] || topic).slice(0, 180)
            )
            return {
              id: `post_agent_${Date.now()}_${idx + 1}`,
              date: String(p.date || todayIso),
              platform: rawPlat,
              platforms: [rawPlat],
              format: (['Carousel', 'Static', 'Text', 'Thread', 'Reel', 'Story'].includes(rawFmt)
                ? rawFmt
                : 'Carousel') as CalendarPost['format'],
              pillar: stripLongDashes(String(p.pillar || 'Brand Launch')),
              bucketName: p.bucketName ? stripLongDashes(String(p.bucketName)) : 'Launch Sequence',
              topic,
              operationalAlerts: alerts,
              ownerFacts: appendOwnerFact([], input.userMessage, 'chat'),
              conceptSummary: summary,
              psychTrigger: stripLongDashes(String(p.psychTrigger || 'First-impression launch momentum')),
              usageStory: usage,
              stage1Reviewed: false,
              stage1Approved: false,
              stage2Ready: false,
              productionStatus: 'queued' as const,
            }
          })
          workingCalendar = rebuilt
          calendarChanged = true
          toolOutput = JSON.stringify({
            ok: true,
            replacedCount: rebuilt.length,
            dates: rebuilt.map((r) => `${r.date}: ${r.platform} ${r.format} - ${r.topic}`),
          })
          toolTrace.push({
            id: tc.id,
            tool: 'manage_calendar_posts',
            summary: `Rebuilt entire Calendar (${rebuilt.length} chronological posts ready)`,
            status: 'ok',
          })
        } else if (act === 'delete' && args.postId) {
          const pid = String(args.postId)
          workingCalendar = workingCalendar.filter((p) => p.id !== pid)
          calendarChanged = true
          toolOutput = JSON.stringify({ ok: true, deletedPostId: pid })
          toolTrace.push({
            id: tc.id,
            tool: 'manage_calendar_posts',
            summary: `Removed calendar post ${pid}`,
            status: 'ok',
          })
        } else {
          toolOutput = JSON.stringify({ ok: false, error: 'Invalid calendar action parameters.' })
        }
      } else if (fnName === 'draft_and_qc_post') {
        const draftRef = String(args.postId || '').trim()
        const postsOnDate = workingCalendar.filter((p) => p.date === draftRef)
        const draftTarget =
          workingCalendar.find((p) => p.id === draftRef) || (postsOnDate.length === 1 ? postsOnDate[0] : undefined)
        if (!draftTarget) {
          // Never write a draft into whichever post happens to be first or open
          toolOutput = JSON.stringify({
            ok: false,
            error: `No calendar post has id "${draftRef}". Call inspect_workspace first and use the exact post id.`,
          })
          toolTrace.push({
            id: tc.id,
            tool: 'draft_and_qc_post',
            summary: 'Draft skipped: no matching post',
            status: 'warning',
          })
        } else {
          return draftForOwner(draftTarget)
        }
      } else if (fnName === 'propose_brain_rule') {
        const stmt = stripLongDashes(String(args.statement || '').trim())
        const conflict = findConflictingRule(stmt, input.activeBrainRules)
        if (stmt.length >= 6) {
          proposedRules.push({
            kind: (args.kind || 'rule') as AgentProposedRule['kind'],
            polarity: (args.polarity || 'do') as AgentProposedRule['polarity'],
            scope: (args.scope || 'permanent') as AgentProposedRule['scope'],
            statement: stmt,
            conflictWithRuleId: conflict?.id || null,
            conflictWithStatement: conflict?.statement || null,
          })
          toolOutput = JSON.stringify({
            queuedForApproval: true,
            conflictDetected: Boolean(conflict),
            conflictingRule: conflict?.statement || null,
          })
          toolTrace.push({
            id: tc.id,
            tool: 'propose_brain_rule',
            summary: conflict
              ? `Queued rule with conflict check vs. "${conflict.statement.slice(0, 36)}..."`
              : `Queued Brand Brain rule for approval`,
            status: conflict ? 'warning' : 'ok',
          })
        } else {
          toolOutput = JSON.stringify({ queuedForApproval: false })
        }
      } else if (fnName === 'audit_brain_health') {
        maintenanceItems = detectBrainMaintenanceItems(input.activeBrainRules)
        toolOutput = JSON.stringify({ maintenanceItems })
        toolTrace.push({
          id: tc.id,
          tool: 'audit_brain_health',
          summary: `Audited Brand Brain (${maintenanceItems.length} maintenance item(s))`,
          status: 'ok',
        })
      } else if (fnName === 'create_presentation') {
        const explicitlyAskedForDeck = /\b(presentation|slide\s*deck|pitch\s*deck|investor\s*deck|deck|slides|pptx|powerpoint|pdf\s*deck)\b/i.test(
          input.userMessage
        )
        if (!explicitlyAskedForDeck) {
          toolOutput = JSON.stringify({
            ok: false,
            error:
              'The founder did NOT ask for a slide presentation. If they asked about a launch rollout or calendar change, call manage_calendar_posts with action "replace_all" right now instead.',
          })
          toolTrace.push({
            id: tc.id,
            tool: 'create_presentation',
            summary: 'Skipped unwanted slide deck (routing to Calendar action instead)',
            status: 'warning',
          })
        } else {
          generatedPresentation = normalizeCustomPresentationDeck({
            raw: args,
            brandName: input.brandInfo.name,
            theme: args.theme === 'black' ? 'black' : 'white',
            audience: typeof args.audience === 'string' ? args.audience : undefined,
            goal: typeof args.goal === 'string' ? args.goal : undefined,
          })
          toolOutput = JSON.stringify({
            ok: true,
            slideCount: generatedPresentation.slides.length,
            craftScore: generatedPresentation.audit.score,
            layoutVarietyCount: generatedPresentation.audit.layoutVarietyCount,
            checks: generatedPresentation.audit.checks,
            warnings: generatedPresentation.audit.warnings,
          })
          toolTrace.push({
            id: tc.id,
            tool: 'create_presentation',
            summary: `Built ${generatedPresentation.slides.length}-slide deck (Presentation Director Craft ${generatedPresentation.audit.score}/10)`,
            status: generatedPresentation.audit.passed ? 'ok' : 'warning',
          })
        }
      } else if (fnName === 'consult_growth_intelligence') {
        const intel = await runGrowthIntelligenceSpecialist({
          brandInfo: input.brandInfo,
          strategy: input.strategy,
          deck: workingDeck,
          activeRules: input.activeBrainRules,
          pastPosts: workingCalendar,
          focusPrompt: typeof args.focusPrompt === 'string' ? args.focusPrompt : undefined,
        })
        if (intel.ok) {
          growthIntelDigest = intel.data
          toolOutput = JSON.stringify({
            ok: true,
            retrospective: intel.data.retrospective,
            signals: intel.data.signals.slice(0, 5),
            immediateEscalations: intel.data.immediateEscalations,
            verifiedReelLinksCount: intel.data.verifiedReelLinks.length,
          })
          toolTrace.push({
            id: tc.id,
            tool: 'consult_growth_intelligence',
            summary: `Growth Intelligence Agent surfaced ${intel.data.signals.length} signal(s) & ${intel.data.immediateEscalations.length} urgent alert(s)`,
            status: 'ok',
          })
        } else {
          toolOutput = JSON.stringify({ ok: false, error: intel.error })
          toolTrace.push({
            id: tc.id,
            tool: 'consult_growth_intelligence',
            summary: intel.error,
            status: 'warning',
          })
        }
      }

      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: toolOutput || '{"ok":true}',
      })
    }
  }

  const failedTraces = toolTrace.filter((t) => t.status === 'warning')
  const allToolsFailed = toolTrace.length > 0 && failedTraces.length === toolTrace.length
  const anyWorkspaceMutation = deckChanged || calendarChanged || Boolean(draftedPost) || Boolean(generatedPresentation)

  let safeReply = stripLongDashes(stripToolCallXml(finalReply))
  if (allToolsFailed && !anyWorkspaceMutation) {
    const reasonSummary = failedTraces.map((t) => `${t.tool}: ${t.summary}`).join('; ')
    if (!safeReply || /\b(done|updated your workspace|swept all 6|applied)\b/i.test(safeReply)) {
      safeReply = `Could not update your workspace yet (${reasonSummary}). Please compile your 6-slide Strategy Presentation first, then retry this command.`
    }
  } else if (!safeReply) {
    safeReply =
      toolTrace.length > 0 && anyWorkspaceMutation
        ? `Done. I ran ${toolTrace.map((t) => t.tool).join(', ')} and updated your workspace.`
        : toolTrace.length > 0
          ? `Checked ${toolTrace.map((t) => t.tool).join(', ')}. No workspace changes were required.`
          : 'Done.'
  }

  return {
    reply: safeReply,
    deskLabel: `BLANC Agent (${model})`,
    modelUsed: model,
    toolTrace,
    updatedDeck: deckChanged ? workingDeck : null,
    updatedCalendar: calendarChanged ? workingCalendar : null,
    draftedPost,
    generatedPresentation,
    growthIntelDigest,
    proposedRules,
    maintenanceItems,
  }
}
