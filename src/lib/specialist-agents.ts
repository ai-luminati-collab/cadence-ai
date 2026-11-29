/**
 * BLANC 5 Core Backend Specialists (Powered by Shared Open-Source Runtime)
 *
 * Every specialist runs on Scaleway open-source models via `agent-runtime.ts`,
 * receives the Universal Brand Core + its task-scoped READ-ONLY Brain slice,
 * and reports strictly up to BLANC (never mutating Brand Brain memory directly).
 *
 * Roster:
 *   1. Growth & Social Intelligence Agent (TRUE multi-step tool-calling agent:
 *      live web/competitor/Reel search + previous-month retrospective + 2-question filter
 *      + immediate escalation trigger when urgency === 'immediate')
 *   2. Calendar & Campaign Strategist (Stage 1 Calendar: formats, pillars, 2-line concepts)
 *   3. Copy & Narrative Specialist (Stage 2 Static inner copy, Carousel slides 1-5, Outer Caption)
 *   4. Visual & Reel Director (Art direction layout + 1-Page Reel Shoot & Edit Sheet, verified URLs only)
 *   5. Community & Engagement Specialist (Comment reply drafts + buyer objection mining)
 */

import type { ChatCompletionTool } from 'openai/resources/chat/completions'
import {
  buildScopedBrainContext,
  runSpecialistJson,
  runSpecialistToolLoop,
  type SpecialistTraceStep,
} from './agent-runtime'
import { getSelectiveSocialSkill } from './skills/social-first-skill'
import { runDeterministicQC, type QCReport } from './qc-gate'
import { sanitizeObjectNoDashes, stripLongDashes } from './text-hygiene'
import type { BrandInfo, CalendarPost, Strategy } from '@/stores/brand'
import type { StrategySlideDeck } from '@/actions/agencySuite'

export interface GrowthSignalItem {
  id: string
  category: 'competitor' | 'trend' | 'performance' | 'audience_objection' | 'reel_reference'
  headline: string
  whyUseful: string
  howRelevantToBrand: string
  urgency: 'immediate' | 'this_week' | 'next_month'
  relevanceScore: number // 1..10
  verifiedUrl?: string
  suggestedAction: string
}

export interface MonthlyRetroSummary {
  whatWorked: string[]
  whatFlopped: string[]
  nextMonthAdjustments: string[]
  platformNotes: Array<{ platform: string; summary: string }>
}

export interface GrowthIntelDigest {
  generatedAt: string
  modelUsed: string
  retrospective: MonthlyRetroSummary
  signals: GrowthSignalItem[]
  verifiedReelLinks: Array<{ url: string; title: string; whyItWorks: string }>
  immediateEscalations: GrowthSignalItem[]
  traces: SpecialistTraceStep[]
}

export interface CarouselSlideItem {
  slideNum: number
  headline: string
  body: string
  visualNote: string
}

export interface ReelShootSheet {
  referenceLinks: Array<{ url: string; label: string; verified: boolean }>
  shots: Array<{ timeWindow: string; visualAction: string; onScreenText: string; spokenLine: string }>
  shootSpecs: {
    locationAndLighting: string
    framingAndMovement: string
    editingPace: string
  }
  audioDirection: {
    voiceoverStyle: string
    musicVibe: string
    balanceNote: string
  }
}

export interface Stage2ProducedAsset {
  postId: string
  format: 'Static' | 'Carousel' | 'Reel' | 'Text' | 'Thread' | 'Story'
  visualLayout: 'editorial_proof' | 'comparison_split' | 'carousel_cover' | 'metric_receipt'
  innerCopyHeadline: string
  innerCopySubcopy: string
  carouselSlides?: CarouselSlideItem[]
  reelShootSheet?: ReelShootSheet
  outerCaption: string
  platformCaptions?: Record<string, string>
  qcReport: QCReport
  modelUsed: string
}

export interface CommunityReplyDraft {
  commentText: string
  platform: string
  authorHandle?: string
  suggestedReply: string
  toneNote: string
  extractedObjectionOrIdea?: string | null
  suggestNewPostTopic?: string | null
  modelUsed: string
}

export interface ImportedMemoryCandidate {
  id: string
  category: 'fact' | 'voice_rule' | 'never_do' | 'campaign' | 'audience_insight'
  statement: string
  rationale: string
  polarity: 'do' | 'avoid' | 'neutral'
  selectedByDefault: boolean
}

export interface ImportedClarifyingQuestion {
  id: string
  question: string
  inputType: 'mcq' | 'short' | 'long'
  options?: string[]
  placeholder?: string
  category: 'campaign' | 'positioning' | 'voice' | 'audience'
}

export interface ImportedMemoryExtraction {
  summary: string
  candidates: ImportedMemoryCandidate[]
  questions: ImportedClarifyingQuestion[]
  modelUsed: string
}

async function liveWebSearchWithUrls(query: string): Promise<Array<{ title: string; snippet: string; url: string }>> {
  const clean = query.trim().slice(0, 180)
  if (!clean) return []

  if (process.env.TAVILY_API_KEY) {
    try {
      const res = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: process.env.TAVILY_API_KEY,
          query: clean,
          max_results: 5,
        }),
        signal: AbortSignal.timeout(8000),
      })
      if (res.ok) {
        const json = await res.json()
        const list = Array.isArray(json?.results) ? json.results : []
        return list
          .filter((r: { url?: string }) => typeof r?.url === 'string' && r.url.startsWith('http'))
          .map((r: { title?: string; content?: string; url: string }) => ({
            title: stripLongDashes(String(r.title || 'Source')),
            snippet: stripLongDashes(String(r.content || '').slice(0, 220)),
            url: r.url,
          }))
      }
    } catch {
      // fall through
    }
  }

  try {
    const res = await fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(clean)}&format=json&no_html=1&skip_disambig=1`,
      { signal: AbortSignal.timeout(6000) }
    )
    if (res.ok) {
      const json = await res.json()
      const items: Array<{ title: string; snippet: string; url: string }> = []
      if (json?.AbstractURL && json?.AbstractText) {
        items.push({
          title: stripLongDashes(String(json.Heading || clean)),
          snippet: stripLongDashes(String(json.AbstractText).slice(0, 220)),
          url: String(json.AbstractURL),
        })
      }
      const related = Array.isArray(json?.RelatedTopics) ? json.RelatedTopics.slice(0, 4) : []
      for (const t of related) {
        if (typeof t?.FirstURL === 'string' && typeof t?.Text === 'string') {
          items.push({
            title: stripLongDashes(t.Text.slice(0, 70)),
            snippet: stripLongDashes(t.Text.slice(0, 200)),
            url: t.FirstURL,
          })
        }
      }
      return items
    }
  } catch {
    // ignore network failure
  }

  return []
}

/**
 * SPECIALIST #1: Growth & Social Intelligence Agent (TRUE Multi-Step Tool-Calling Agent)
 * Combines external live search + internal last-month performance retrospective,
 * enforces the 2-Question Relevance Filter (Useful? -> Relevant to THIS brand & HOW?),
 * never invents URLs, and flags immediate escalations for BLANC.
 */
export async function runGrowthIntelligenceSpecialist(params: {
  brandInfo: BrandInfo
  strategy?: Strategy | null
  deck?: StrategySlideDeck | null
  activeRules?: Array<{ kind?: string; polarity?: string; statement: string }>
  pastPosts: CalendarPost[]
  savedReelReferences?: Array<{ url: string; note: string }>
  focusPrompt?: string
}): Promise<{ ok: true; data: GrowthIntelDigest } | { ok: false; error: string }> {
  const scopedBrain = buildScopedBrainContext(
    {
      brandInfo: params.brandInfo,
      strategy: params.strategy,
      deck: params.deck,
      activeRules: params.activeRules,
    },
    'growth_intel'
  )

  const verifiedUrlsSeen = new Map<string, string>()
  for (const ref of params.savedReelReferences || []) {
    if (ref.url?.startsWith('http')) verifiedUrlsSeen.set(ref.url, ref.note || 'Saved brand reference')
  }

  const tools: ChatCompletionTool[] = [
    {
      type: 'function',
      function: {
        name: 'search_live_signals',
        description:
          'Search live internet for competitor announcements, social trends in this industry, or real Instagram/YouTube Reel reference examples.',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Focused search query (e.g. competitor launches or niche Reel examples).' },
          },
          required: ['query'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'read_past_month_performance',
        description:
          'Read last month posts, published status, platforms, formats, and approval patterns to diagnose what worked and what flopped.',
        parameters: { type: 'object', properties: {} },
      },
    },
  ]

  const system = `You are BLANC's Growth & Social Intelligence Specialist Agent (running strictly in the backend, reporting ONLY to BLANC).
${getSelectiveSocialSkill({ platform: params.brandInfo.platforms?.[0] || 'LinkedIn' })}

${scopedBrain}

YOUR MANDATE:
1. Call "read_past_month_performance" AND "search_live_signals" (1 to 2 targeted searches) BEFORE synthesizing your final JSON report.
2. Apply the strict 2-Question Filter to every signal:
   - Q1 (whyUseful): Is this a real, concrete signal (not generic marketing noise)?
   - Q2 (howRelevantToBrand): How specifically does this connect to ${params.brandInfo.name}'s buyers and products?
3. NEVER invent or guess any URL. Only put a URL in "verifiedUrl" or "verifiedReelLinks" if it literally appeared in a tool output or saved library.
4. Set urgency="immediate" ONLY if waiting until next week would miss a real opportunity (competitor move, breaking shift, viral follow-up, or urgent format fix).
5. Return ONLY raw valid JSON matching this schema:
{
  "retrospective": {
    "whatWorked": ["Concrete observation 1"],
    "whatFlopped": ["Concrete gap or weakness 1"],
    "nextMonthAdjustments": ["Specific pillar/format shift for next month"],
    "platformNotes": [{ "platform": "LinkedIn", "summary": "1 crisp platform takeaway" }]
  },
  "signals": [
    {
      "category": "competitor" | "trend" | "performance" | "audience_objection" | "reel_reference",
      "headline": "Short punchy signal headline",
      "whyUseful": "Answer Q1 in 1 sentence",
      "howRelevantToBrand": "Answer Q2 in 1 sentence",
      "urgency": "immediate" | "this_week" | "next_month",
      "relevanceScore": 9,
      "verifiedUrl": "ONLY exact URL from tool output or omit",
      "suggestedAction": "Exact 1-line proposal for BLANC"
    }
  ],
  "verifiedReelLinks": [
    { "url": "ONLY exact URL from tool output", "title": "Short label", "whyItWorks": "1-line pacing/hook note" }
  ]
}`

  const user = params.focusPrompt
    ? `Run a Growth & Social Intelligence pass for ${params.brandInfo.name} focused on: ${params.focusPrompt}`
    : `Run a full Growth & Social Intelligence pass for ${params.brandInfo.name} (${params.brandInfo.industry}): check last month's performance, scan competitors & niche trends, and surface any immediate opportunities for BLANC.`

  const loop = await runSpecialistToolLoop({
    specialist: 'growth_intelligence',
    system,
    user,
    tools,
    maxSteps: 4,
    executeTool: async (name, args) => {
      if (name === 'search_live_signals') {
        const q = String(args.query || `${params.brandInfo.industry} social media trends`)
        const results = await liveWebSearchWithUrls(q)
        for (const r of results) verifiedUrlsSeen.set(r.url, r.title)
        return {
          output: JSON.stringify({ query: q, results }),
          summary: `Searched "${q.slice(0, 48)}" (${results.length} verified link(s))`,
          status: results.length > 0 ? 'ok' : 'warning',
        }
      }
      if (name === 'read_past_month_performance') {
        const posts = params.pastPosts || []
        const byPlatform: Record<string, { total: number; published: number; formats: Record<string, number> }> = {}
        for (const p of posts) {
          const plat = p.platform || 'Unknown'
          if (!byPlatform[plat]) byPlatform[plat] = { total: 0, published: 0, formats: {} }
          byPlatform[plat].total += 1
          if (p.publishStatus === 'published') byPlatform[plat].published += 1
          byPlatform[plat].formats[p.format] = (byPlatform[plat].formats[p.format] || 0) + 1
        }
        return {
          output: JSON.stringify({
            totalPosts: posts.length,
            byPlatform,
            recentTopics: posts.slice(0, 10).map((p) => ({
              date: p.date,
              platform: p.platform,
              format: p.format,
              pillar: p.pillar,
              topic: p.topic,
              status: p.publishStatus || 'draft',
            })),
            savedReelReferences: params.savedReelReferences || [],
          }),
          summary: `Analyzed ${posts.length} past/scheduled post(s) across ${Object.keys(byPlatform).length || 1} platform(s)`,
          status: 'ok',
        }
      }
      return { output: '{"ok":false}', summary: `Unknown tool ${name}`, status: 'warning' }
    },
  })

  if (!loop.ok) return { ok: false, error: loop.error || 'Growth Intelligence Agent failed.' }

  let parsed: Record<string, unknown> = {}
  try {
    const clean = loop.finalText.replace(/```json/gi, '').replace(/```/g, '').trim()
    const start = clean.indexOf('{')
    const end = clean.lastIndexOf('}')
    parsed = start !== -1 && end > start ? JSON.parse(clean.slice(start, end + 1)) : {}
  } catch {
    parsed = {}
  }

  const rawRetro = (parsed.retrospective || {}) as Record<string, unknown>
  const retrospective: MonthlyRetroSummary = sanitizeObjectNoDashes({
    whatWorked: Array.isArray(rawRetro.whatWorked) && rawRetro.whatWorked.length
      ? rawRetro.whatWorked.map(String)
      : ['Verified product proof angles align strongly with founder voice.'],
    whatFlopped: Array.isArray(rawRetro.whatFlopped) && rawRetro.whatFlopped.length
      ? rawRetro.whatFlopped.map(String)
      : ['Not enough live published engagement data yet; start logging metrics after first live posts.'],
    nextMonthAdjustments: Array.isArray(rawRetro.nextMonthAdjustments) && rawRetro.nextMonthAdjustments.length
      ? rawRetro.nextMonthAdjustments.map(String)
      : ['Lead with high-save Carousels and short proof Statics before scaling Reels.'],
    platformNotes: Array.isArray(rawRetro.platformNotes)
      ? (rawRetro.platformNotes as Array<Record<string, unknown>>).map((n) => ({
          platform: String(n.platform || 'LinkedIn'),
          summary: String(n.summary || ''),
        }))
      : [],
  })

  // Strictly enforce verified URLs ONLY (strip any hallucinated URL!)
  const rawSignals = Array.isArray(parsed.signals) ? (parsed.signals as Array<Record<string, unknown>>) : []
  const signals: GrowthSignalItem[] = rawSignals.slice(0, 8).map((s, idx) => {
    const rawUrl = typeof s.verifiedUrl === 'string' ? s.verifiedUrl.trim() : ''
    const verifiedUrl = rawUrl && verifiedUrlsSeen.has(rawUrl) ? rawUrl : undefined
    const score = Math.max(1, Math.min(10, Number(s.relevanceScore) || 7))
    const urg = s.urgency === 'immediate' || s.urgency === 'next_month' ? s.urgency : 'this_week'
    return sanitizeObjectNoDashes({
      id: `sig_${Date.now()}_${idx + 1}`,
      category: (['competitor', 'trend', 'performance', 'audience_objection', 'reel_reference'].includes(String(s.category))
        ? String(s.category)
        : 'trend') as GrowthSignalItem['category'],
      headline: String(s.headline || 'Market signal'),
      whyUseful: String(s.whyUseful || 'Concrete shift spotted in live research.'),
      howRelevantToBrand: String(s.howRelevantToBrand || `Directly informs ${params.brandInfo.name}'s upcoming calendar.`),
      urgency: urg,
      relevanceScore: score,
      verifiedUrl,
      suggestedAction: String(s.suggestedAction || 'Discuss with BLANC to add a targeted slot.'),
    })
  })

  const rawReelLinks = Array.isArray(parsed.verifiedReelLinks)
    ? (parsed.verifiedReelLinks as Array<Record<string, unknown>>)
    : []
  const verifiedReelLinks = rawReelLinks
    .filter((r) => typeof r.url === 'string' && verifiedUrlsSeen.has(r.url.trim()))
    .map((r) =>
      sanitizeObjectNoDashes({
        url: String(r.url).trim(),
        title: String(r.title || verifiedUrlsSeen.get(String(r.url).trim()) || 'Reference link'),
        whyItWorks: String(r.whyItWorks || 'Strong pacing and 3-second visual hook.'),
      })
    )

  const immediateEscalations = signals.filter((s) => s.urgency === 'immediate' && s.relevanceScore >= 8)

  return {
    ok: true,
    data: {
      generatedAt: new Date().toISOString(),
      modelUsed: loop.model,
      retrospective,
      signals,
      verifiedReelLinks,
      immediateEscalations,
      traces: loop.traces,
    },
  }
}

/**
 * SPECIALISTS #3 & #4 COMBINED IN ONE FAST STAGE-2 PRODUCTION PASS:
 * Copy & Narrative + Visual & Reel Director (+ 0ms deterministic QC Gate).
 * Produces:
 * - Static: crisp short Inner Copy (headline + subcopy) + layout pick + ONE Outer Caption
 * - Carousel: 5 structured slides (Slide 1..5, tight word caps) + ONE Outer Caption
 * - Reel: 1-Page Shoot & Edit Sheet (verified refs only, shots, specs, audio) + ONE Outer Caption
 */
export async function produceStage2PostSpecialist(params: {
  brandInfo: BrandInfo
  strategy?: Strategy | null
  deck?: StrategySlideDeck | null
  activeRules?: Array<{ kind?: string; polarity?: string; statement: string }>
  post: CalendarPost
  savedReelReferences?: Array<{ url: string; note: string }>
  growthDigest?: GrowthIntelDigest | null
  revisionInstruction?: string
}): Promise<{ ok: true; data: Stage2ProducedAsset } | { ok: false; error: string }> {
  const { post, brandInfo } = params
  const format = post.format || 'Static'
  const isCarousel = format === 'Carousel'
  const isReel = format === 'Reel'
  const crossPlatforms = post.platforms && post.platforms.length > 1 ? post.platforms : [post.platform]

  const copyBrain = buildScopedBrainContext(
    {
      brandInfo,
      strategy: params.strategy,
      deck: params.deck,
      activeRules: params.activeRules,
      platform: post.platform,
    },
    'copy'
  )
  const visualBrain = buildScopedBrainContext(
    {
      brandInfo,
      strategy: params.strategy,
      deck: params.deck,
      activeRules: params.activeRules,
    },
    'visual_reel'
  )

  // Only verified Reel URLs (from brand's saved library or Growth Intel digest)
  const verifiedRefPool: Array<{ url: string; label: string }> = [
    ...(params.savedReelReferences || [])
      .filter((r) => r.url?.startsWith('http'))
      .map((r) => ({ url: r.url, label: r.note || 'Brand Saved Reel Reference' })),
    ...(params.growthDigest?.verifiedReelLinks || []).map((r) => ({
      url: r.url,
      label: r.title,
    })),
  ].slice(0, 4)

  const growthHint = params.growthDigest?.retrospective?.nextMonthAdjustments?.length
    ? `GROWTH INTELLIGENCE ADJUSTMENT: ${params.growthDigest.retrospective.nextMonthAdjustments.slice(0, 2).join(' | ')}`
    : ''

  const formatSchema = isCarousel
    ? `{
  "visualLayout": "carousel_cover" | "editorial_proof" | "comparison_split" | "metric_receipt",
  "innerCopyHeadline": "Slide 1 cover headline (MAX 10 words, punchy)",
  "innerCopySubcopy": "Slide 1 subtitle (MAX 16 words)",
  "carouselSlides": [
    { "slideNum": 1, "headline": "Cover hook (max 10 words)", "body": "1 short line (max 16 words)", "visualNote": "Exact visual framing" },
    { "slideNum": 2, "headline": "Slide 2 point (max 10 words)", "body": "Max 22 words, zero fluff", "visualNote": "Exact layout cue" },
    { "slideNum": 3, "headline": "Slide 3 point (max 10 words)", "body": "Max 22 words, zero fluff", "visualNote": "Exact layout cue" },
    { "slideNum": 4, "headline": "Slide 4 point (max 10 words)", "body": "Max 22 words, zero fluff", "visualNote": "Exact layout cue" },
    { "slideNum": 5, "headline": "Payoff + CTA (max 10 words)", "body": "Max 18 words", "visualNote": "Clean branded close" }
  ],
  "outerCaption": "ONE complete ready-to-post caption. Line 1 IS the scroll-stopping hook (do NOT label it 'Hook:'). Keep it tight, human, with 2-4 natural hashtags at the very end.",
  "platformCaptions": { ${crossPlatforms.map((p) => `"${p}": "Platform-adapted outer caption for ${p}"`).join(', ')} }
}`
    : isReel
    ? `{
  "visualLayout": "editorial_proof",
  "innerCopyHeadline": "Reel cover frame text (MAX 7 words)",
  "innerCopySubcopy": "Sub-label for cover thumbnail (MAX 10 words)",
  "reelShootSheet": {
    "shots": [
      { "timeWindow": "0-3s (Hook)", "visualAction": "Exact physical/screen action to film", "onScreenText": "Max 6 words bold overlay", "spokenLine": "Exact natural first sentence" },
      { "timeWindow": "3-15s (Proof/Body)", "visualAction": "Exact workflow/cut sequence", "onScreenText": "Key callout text", "spokenLine": "Concise spoken script" },
      { "timeWindow": "15-24s (Payoff & CTA)", "visualAction": "Final result frame", "onScreenText": "Clear takeaway", "spokenLine": "Direct closing line" }
    ],
    "shootSpecs": {
      "locationAndLighting": "Exact simple setup (e.g. desk daylight or crisp screen capture)",
      "framingAndMovement": "Camera angle & framing (e.g. chest-up eye-level or tight screen crop)",
      "editingPace": "Cut rhythm & caption style (e.g. hard cuts every 2.5s, minimal white subtitles)"
    },
    "audioDirection": {
      "voiceoverStyle": "Tone & pacing (e.g. calm conversational founder voice, zero salesy hype)",
      "musicVibe": "Exact music direction (e.g. subtle minimal lo-fi pulse, no cheesy corporate guitar)",
      "balanceNote": "Voice at 0dB, background bed at -18dB"
    }
  },
  "outerCaption": "ONE complete ready-to-post Reel caption. Line 1 IS the hook. Include 2-4 natural hashtags at the bottom.",
  "platformCaptions": { ${crossPlatforms.map((p) => `"${p}": "Platform-adapted caption for ${p}"`).join(', ')} }
}`
    : `{
  "visualLayout": "editorial_proof" | "comparison_split" | "metric_receipt" | "carousel_cover",
  "innerCopyHeadline": "Text ON the image: bold headline (MAX 11 words, crisp, zero paragraphs!)",
  "innerCopySubcopy": "Text ON the image: 1 supporting proof line (MAX 20 words, NEVER a long brief!)",
  "outerCaption": "ONE complete ready-to-post caption. Line 1 IS the scroll-stopping hook (never write 'Hook:'). Short paragraphs, zero fluff, 2-4 relevant hashtags at the very bottom.",
  "platformCaptions": { ${crossPlatforms.map((p) => `"${p}": "Platform-adapted caption for ${p}"`).join(', ')} }
}`

  const system = `You are BLANC's Stage 2 Production Specialists (Copy & Narrative + Visual & Reel Director).
${getSelectiveSocialSkill({ platform: post.platform, format })}

${copyBrain}

${visualBrain}

CRITICAL DISCIPLINE:
- NEVER put a long execution brief or paragraph onto an image ("innerCopyHeadline" <= 11 words, "innerCopySubcopy" <= 20 words).
- ONE unified "outerCaption" (Line 1 IS the hook; never output labels like "Opening Hook:" or "Caption:").
- Zero em-dashes, zero en-dashes, zero AI slop buzzwords.
- Return ONLY raw valid JSON.`

  const user = `PRODUCE THIS APPROVED STAGE-1 POST FOR STAGE-2 REVIEW:
- Date: ${post.date}
- Platform(s): ${crossPlatforms.join(', ')}
- Format: ${format}
- Pillar: ${post.pillar}
- Content Bucket: ${post.bucketName || 'Core Series'}
- Approved Title: ${post.topic}
- Approved 2-Line Concept: ${post.conceptSummary || post.usageStory || post.topic}
${growthHint}
${params.revisionInstruction ? `FOUNDER REVISION REQUEST: ${params.revisionInstruction}` : ''}

Return ONLY valid JSON matching:
${formatSchema}`

  const res = await runSpecialistJson<Record<string, unknown>>({
    specialist: isReel ? 'visual_reel_director' : 'copy_narrative',
    system,
    user,
    maxTokens: 3200,
    temperature: 0.55,
  })

  if (!res.ok) return { ok: false, error: res.error }

  const raw = res.data
  const validLayouts = new Set(['editorial_proof', 'comparison_split', 'carousel_cover', 'metric_receipt'])
  const visualLayout = (validLayouts.has(String(raw.visualLayout))
    ? String(raw.visualLayout)
    : isCarousel
    ? 'carousel_cover'
    : 'editorial_proof') as Stage2ProducedAsset['visualLayout']

  const innerCopyHeadline = stripLongDashes(String(raw.innerCopyHeadline || post.topic)).slice(0, 120)
  const innerCopySubcopy = stripLongDashes(String(raw.innerCopySubcopy || post.conceptSummary || '')).slice(0, 180)
  const outerCaption = stripLongDashes(String(raw.outerCaption || '')).trim()

  const carouselSlides: CarouselSlideItem[] | undefined = isCarousel && Array.isArray(raw.carouselSlides)
    ? (raw.carouselSlides as Array<Record<string, unknown>>).slice(0, 6).map((s, i) =>
        sanitizeObjectNoDashes({
          slideNum: Number(s.slideNum) || i + 1,
          headline: String(s.headline || `Slide ${i + 1}`).slice(0, 110),
          body: String(s.body || '').slice(0, 220),
          visualNote: String(s.visualNote || 'Clean monochrome editorial card'),
        })
      )
    : undefined

  let reelShootSheet: ReelShootSheet | undefined
  if (isReel && raw.reelShootSheet && typeof raw.reelShootSheet === 'object') {
    const rs = raw.reelShootSheet as Record<string, unknown>
    const rawShots = Array.isArray(rs.shots) ? (rs.shots as Array<Record<string, unknown>>) : []
    const specs = (rs.shootSpecs || {}) as Record<string, unknown>
    const audio = (rs.audioDirection || {}) as Record<string, unknown>
    reelShootSheet = sanitizeObjectNoDashes({
      // Strictly verified links only (zero hallucinated URLs)
      referenceLinks: verifiedRefPool.map((r) => ({ url: r.url, label: r.label, verified: true })),
      shots: rawShots.slice(0, 5).map((sh, i) => ({
        timeWindow: String(sh.timeWindow || `Beat ${i + 1}`),
        visualAction: String(sh.visualAction || ''),
        onScreenText: String(sh.onScreenText || ''),
        spokenLine: String(sh.spokenLine || ''),
      })),
      shootSpecs: {
        locationAndLighting: String(specs.locationAndLighting || 'Clean natural daylight or direct screen capture'),
        framingAndMovement: String(specs.framingAndMovement || 'Eye-level chest-up framing, steady mount'),
        editingPace: String(specs.editingPace || 'Tight cuts every 2.5 seconds, clean white captions'),
      },
      audioDirection: {
        voiceoverStyle: String(audio.voiceoverStyle || 'Direct conversational operator voice'),
        musicVibe: String(audio.musicVibe || 'Subtle low-key rhythmic underscore'),
        balanceNote: String(audio.balanceNote || 'Voice at 0dB, music bed at -18dB'),
      },
    })
  }

  const platformCaptionsRaw =
    raw.platformCaptions && typeof raw.platformCaptions === 'object'
      ? (raw.platformCaptions as Record<string, unknown>)
      : {}
  const platformCaptions: Record<string, string> = {}
  for (const p of crossPlatforms) {
    platformCaptions[p] = stripLongDashes(String(platformCaptionsRaw[p] || outerCaption))
  }

  const firstLine = outerCaption.split('\n').find((l) => l.trim().length > 0) || innerCopyHeadline
  const qcReport = runDeterministicQC({
    platform: post.platform,
    format,
    hook: firstLine,
    caption: outerCaption,
    coreProducts: brandInfo.coreProducts,
  })

  return {
    ok: true,
    data: {
      postId: post.id,
      format,
      visualLayout,
      innerCopyHeadline,
      innerCopySubcopy,
      carouselSlides,
      reelShootSheet,
      outerCaption,
      platformCaptions,
      qcReport,
      modelUsed: res.model,
    },
  }
}

/**
 * SPECIALIST #5: Community & Engagement Specialist
 * Drafts crisp, on-brand replies to real audience comments/DMs (for 1-click approval)
 * and mines audience objections into future post concepts.
 */
export async function draftCommunityReplySpecialist(params: {
  brandInfo: BrandInfo
  strategy?: Strategy | null
  deck?: StrategySlideDeck | null
  activeRules?: Array<{ kind?: string; polarity?: string; statement: string }>
  platform: string
  commentText: string
  authorHandle?: string
  postTopic?: string
}): Promise<{ ok: true; data: CommunityReplyDraft } | { ok: false; error: string }> {
  const scopedBrain = buildScopedBrainContext(
    {
      brandInfo: params.brandInfo,
      strategy: params.strategy,
      deck: params.deck,
      activeRules: params.activeRules,
      platform: params.platform,
    },
    'community'
  )

  const system = `You are BLANC's Community & Engagement Specialist.
${scopedBrain}

RULES:
- Reply like a sharp, helpful founder (1 to 3 concise sentences, NEVER corporate robotic "Thanks for reaching out!").
- Answer real questions directly using verified product facts only.
- Extract any real buyer objection or question that deserves a future social post.
- Zero em-dashes, zero en-dashes. Return ONLY raw valid JSON.`

  const user = `PLATFORM: ${params.platform}
POST TOPIC: ${params.postTopic || 'Brand post'}
COMMENT FROM ${params.authorHandle || 'audience member'}: "${params.commentText}"

Return ONLY valid JSON:
{
  "suggestedReply": "Crisp 1-3 sentence on-brand reply",
  "toneNote": "Why this reply builds trust/momentum",
  "extractedObjectionOrIdea": "Real buyer question/objection spotted, or null if casual praise",
  "suggestNewPostTopic": "Optional 6-10 word future post concept addressing this question, or null"
}`

  const res = await runSpecialistJson<Record<string, unknown>>({
    specialist: 'community_engagement',
    system,
    user,
    maxTokens: 900,
    temperature: 0.45,
  })

  if (!res.ok) return { ok: false, error: res.error }

  return {
    ok: true,
    data: sanitizeObjectNoDashes({
      commentText: params.commentText,
      platform: params.platform,
      authorHandle: params.authorHandle,
      suggestedReply: String(res.data.suggestedReply || ''),
      toneNote: String(res.data.toneNote || 'Direct founder tone'),
      extractedObjectionOrIdea: res.data.extractedObjectionOrIdea ? String(res.data.extractedObjectionOrIdea) : null,
      suggestNewPostTopic: res.data.suggestNewPostTopic ? String(res.data.suggestNewPostTopic) : null,
      modelUsed: res.model,
    }),
  }
}

/**
 * CLEAN-ROOM BRAND MEMORY IMPORT EXTRACTOR
 * Parses pasted/uploaded ChatGPT, Claude, or Markdown brand dumps into:
 * - Atomic candidate memories (explicit Yes/No review before touching 3D Brand Brain)
 * - Smart MCQ / Short / Long clarifying questions (launches, campaigns, pivots, guardrails)
 */
export async function extractImportedBrandMemory(params: {
  brandName: string
  industry: string
  rawMarkdown: string
}): Promise<{ ok: true; data: ImportedMemoryExtraction } | { ok: false; error: string }> {
  const system = `You are BLANC's Brand Brain Memory Gatekeeper.
Your job is to protect the founder's 3D Brand Brain from gibberish, fluff, or unverified assumptions.
Read the uploaded/pasted ChatGPT, Claude, or Markdown context and extract ONLY high-signal, atomic insights that the founder will individually approve (Yes/No).

RULES:
- Extract 5 to 10 crisp, concrete memory candidates tagged by category: "fact", "voice_rule", "never_do", "campaign", or "audience_insight".
- Ignore filler, rambling chat history, or generic marketing fluff.
- Generate 3 to 5 high-leverage clarifying questions to fill real gaps (especially: upcoming product launches or campaign dates, messaging pivots they are testing, hard topics to avoid, and preferred content vibe).
- Mix "mcq" (with 3-4 crisp clickable options), "short", and at most 1 "long" question so answering takes under 60 seconds.
- Zero em-dashes, zero en-dashes. Return ONLY raw valid JSON.`

  const user = `BRAND: ${params.brandName} (${params.industry})
IMPORTED CONTEXT (Markdown / ChatGPT / Claude Export):
"""
${params.rawMarkdown.slice(0, 14000)}
"""

Return ONLY raw valid JSON:
{
  "summary": "2 plain sentences summarizing what was extracted and what still needs clarification",
  "candidates": [
    {
      "category": "fact" | "voice_rule" | "never_do" | "campaign" | "audience_insight",
      "statement": "1 crisp concrete memory statement (max 22 words)",
      "rationale": "Why this matters for BLANC",
      "polarity": "do" | "avoid" | "neutral"
    }
  ],
  "questions": [
    {
      "question": "Crisp clarifying question",
      "inputType": "mcq" | "short" | "long",
      "options": ["Option A", "Option B", "Option C"],
      "placeholder": "Optional hint for short/long answers",
      "category": "campaign" | "positioning" | "voice" | "audience"
    }
  ]
}`

  const res = await runSpecialistJson<Record<string, unknown>>({
    specialist: 'growth_intelligence',
    system,
    user,
    maxTokens: 2800,
    temperature: 0.4,
  })

  if (!res.ok) return { ok: false, error: res.error }

  const rawCandidates = Array.isArray(res.data.candidates)
    ? (res.data.candidates as Array<Record<string, unknown>>)
    : []
  const rawQuestions = Array.isArray(res.data.questions)
    ? (res.data.questions as Array<Record<string, unknown>>)
    : []

  const candidates: ImportedMemoryCandidate[] = rawCandidates.slice(0, 12).map((c, idx) =>
    sanitizeObjectNoDashes({
      id: `imp_cand_${Date.now()}_${idx + 1}`,
      category: (['fact', 'voice_rule', 'never_do', 'campaign', 'audience_insight'].includes(String(c.category))
        ? String(c.category)
        : 'fact') as ImportedMemoryCandidate['category'],
      statement: String(c.statement || '').trim(),
      rationale: String(c.rationale || 'Extracted from uploaded context'),
      polarity: (c.polarity === 'do' || c.polarity === 'avoid' ? c.polarity : 'neutral') as ImportedMemoryCandidate['polarity'],
      selectedByDefault: true,
    })
  ).filter((c) => c.statement.length >= 6)

  const questions: ImportedClarifyingQuestion[] = rawQuestions.slice(0, 6).map((q, idx) =>
    sanitizeObjectNoDashes({
      id: `imp_q_${Date.now()}_${idx + 1}`,
      question: String(q.question || ''),
      inputType: (q.inputType === 'mcq' || q.inputType === 'long' ? q.inputType : 'short') as ImportedClarifyingQuestion['inputType'],
      options: Array.isArray(q.options) ? q.options.slice(0, 5).map(String) : undefined,
      placeholder: q.placeholder ? String(q.placeholder) : undefined,
      category: (['campaign', 'positioning', 'voice', 'audience'].includes(String(q.category))
        ? String(q.category)
        : 'campaign') as ImportedClarifyingQuestion['category'],
    })
  ).filter((q) => q.question.length >= 6)

  return {
    ok: true,
    data: {
      summary: stripLongDashes(String(res.data.summary || 'Extracted high-signal memory items for your review.')),
      candidates,
      questions,
      modelUsed: res.model,
    },
  }
}
