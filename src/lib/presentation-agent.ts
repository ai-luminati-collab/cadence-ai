import type { StrategySlideDeck } from '@/actions/agencySuite'

/**
 * BLANC Presentation Director Agent & Slide Craft System
 *
 * Enforces agency-grade visual design (Pentagram / McKinsey Pyramid Principle):
 * - 7 distinct visual slide layouts so decks never look like repetitive bullet dumps
 * - Deterministic Craft Audit checking headline brevity, card density, layout variety,
 *   zero AI slop buzzwords, and zero long dashes
 * - Shared schema powering both Strategy Presentations and custom BLANC Chat decks
 */

export type PresentationSlideLayout =
  | 'cover'
  | 'stat_grid'
  | 'two_column_compare'
  | 'pillar_bars'
  | 'process_timeline'
  | 'spotlight_quote'
  | 'action_roadmap'

export interface SlideStatItem {
  value: string
  label: string
  detail?: string
}

export interface SlideBarItem {
  label: string
  percent: number // 0..100
  detail: string
  tags?: string[]
}

export interface SlideColumnBlock {
  heading: string
  accent?: 'neutral' | 'positive' | 'negative'
  bullets: string[]
}

export interface SlideStepItem {
  step: string
  title: string
  detail: string
}

export interface CustomPresentationSlide {
  num: string
  layout: PresentationSlideLayout
  kicker: string
  headline: string
  subtitle?: string
  callout?: string
  stats?: SlideStatItem[]
  columns?: SlideColumnBlock[]
  bars?: SlideBarItem[]
  steps?: SlideStepItem[]
  quote?: string
  quoteAuthor?: string
  tags?: string[]
}

export interface PresentationCraftAudit {
  score: number // 0..10
  passed: boolean
  layoutVarietyCount: number
  checks: string[]
  warnings: string[]
}

export interface CustomPresentationDeck {
  id: string
  title: string
  subtitle: string
  brandName: string
  theme: 'black' | 'white'
  accentHex?: string
  audience?: string
  goal?: string
  createdAt: string
  slides: CustomPresentationSlide[]
  audit: PresentationCraftAudit
}

const SLOP_TERMS = [
  'elevate',
  'seamless',
  'unleash',
  'supercharge',
  'game-changer',
  'delve',
  'tapestry',
  'synergy',
  'revolutionary',
]

function cleanNoDash(text: string): string {
  return String(text || '')
    .replace(/\s*[\u2014\u2013]\s*/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

function parsePercent(raw: string | undefined, fallback: number): number {
  const m = String(raw || '').match(/(\d{1,3})/)
  if (!m) return fallback
  return Math.max(10, Math.min(100, Number(m[1])))
}

/**
 * Deterministic Presentation Director Craft Audit.
 * Scores visual hierarchy, layout diversity, copy density, and anti-slop discipline.
 */
export function auditPresentationDeck(slides: CustomPresentationSlide[]): PresentationCraftAudit {
  const checks: string[] = []
  const warnings: string[] = []
  let score = 10

  const uniqueLayouts = new Set(slides.map((s) => s.layout))
  if (uniqueLayouts.size >= Math.min(4, slides.length)) {
    checks.push(`Visual diversity verified (${uniqueLayouts.size} distinct slide layouts)`)
  } else {
    score -= 1.0
    warnings.push('Add more layout variety across consecutive slides')
  }

  let backToBackRepeats = 0
  let longHeadlines = 0
  let slopCount = 0

  slides.forEach((s, idx) => {
    if (idx > 0 && slides[idx - 1].layout === s.layout) {
      backToBackRepeats += 1
    }
    const words = cleanNoDash(s.headline).split(/\s+/).filter(Boolean).length
    if (words > 14) longHeadlines += 1

    const flat = JSON.stringify(s).toLowerCase()
    for (const term of SLOP_TERMS) {
      if (new RegExp(`\\b${term}\\b`, 'i').test(flat)) slopCount += 1
    }
  })

  if (backToBackRepeats === 0) {
    checks.push('Zero consecutive duplicate slide templates')
  } else {
    score -= 0.6 * backToBackRepeats
    warnings.push(`${backToBackRepeats} consecutive duplicate layout(s) detected`)
  }

  if (longHeadlines === 0) {
    checks.push('Action headlines stay crisp and scannable')
  } else {
    score -= 0.4 * longHeadlines
    warnings.push(`${longHeadlines} headline(s) exceed 14 words`)
  }

  if (slopCount === 0) {
    checks.push('Anti-AI-Slop & Zero Long-Dash constitution passed')
  } else {
    score -= Math.min(2, slopCount * 0.5)
    warnings.push(`Detected ${slopCount} generic marketing cliché(s)`)
  }

  const finalScore = Math.max(5, Math.min(10, Math.round(score * 10) / 10))
  return {
    score: finalScore,
    passed: finalScore >= 8.0,
    layoutVarietyCount: uniqueLayouts.size,
    checks,
    warnings,
  }
}

/**
 * Convert BLANC's 6-slide Strategy Presentation into a rich 7-slide visual
 * CustomPresentationDeck with varied editorial layouts, ratio bars, and Craft Audit.
 */
export function convertStrategyDeckToCustomDeck(params: {
  brandName: string
  industry: string
  sectorLabel: string
  deck: StrategySlideDeck
  theme?: 'black' | 'white'
}): CustomPresentationDeck {
  const { brandName, industry, sectorLabel, deck, theme = 'black' } = params
  const cleanBrand = cleanNoDash(brandName || 'Brand')
  const selectedPillars = (deck.pillars || []).filter((p) => p.selected !== false)
  const activePillars = selectedPillars.length > 0 ? selectedPillars : deck.pillars || []
  const totalActiveBuckets = activePillars.reduce((acc, p) => {
    const activeB = (p.buckets || []).filter((b) => b.selected !== false)
    return acc + (activeB.length || (p.buckets || []).length)
  }, 0)

  const slides: CustomPresentationSlide[] = [
    {
      num: '00',
      layout: 'cover',
      kicker: `BLANC STRATEGY PRESENTATION  |  ${cleanNoDash(sectorLabel).toUpperCase()}`,
      headline: cleanBrand,
      subtitle: cleanNoDash(deck.brandTagline || `${cleanBrand} Social Growth Playbook`),
      callout: cleanNoDash(deck.northStar || ''),
      tags: [
        `Industry: ${cleanNoDash(industry || sectorLabel)}`,
        ...(deck.coreProducts || [cleanBrand]).slice(0, 4).map((p) => cleanNoDash(p)),
      ],
    },
    {
      num: '01',
      layout: 'spotlight_quote',
      kicker: 'POSITIONING & NORTH STAR',
      headline: `Why ${cleanBrand} wins in ${cleanNoDash(industry || sectorLabel)}`,
      quote: cleanNoDash(deck.northStar || ''),
      quoteAuthor: `${cleanBrand} Positioning Thesis`,
      columns: [
        {
          heading: 'Mission & Vision',
          accent: 'neutral',
          bullets: [cleanNoDash(deck.missionVision || `Build category authority for ${cleanBrand}.`)],
        },
        {
          heading: 'Verified Product Anchors',
          accent: 'positive',
          bullets: (deck.coreProducts || [cleanBrand]).slice(0, 5).map((p) => cleanNoDash(p)),
        },
      ],
    },
    {
      num: '02',
      layout: 'stat_grid',
      kicker: 'TARGET AUDIENCE & BUYING TRIGGERS',
      headline: 'Priority customer segments and conversion moments',
      subtitle: `Week 2 Experiment: ${cleanNoDash(deck.testIcp?.name || 'Adjacent Segment')} (${cleanNoDash(deck.testIcp?.hypothesis || '')})`,
      stats: (deck.coreIcps || []).slice(0, 4).map((icp, idx) => ({
        value: `ICP 0${idx + 1}`,
        label: cleanNoDash(icp.name),
        detail: `Pain: ${cleanNoDash(icp.pain)} | Trigger: ${cleanNoDash(icp.trigger)}`,
      })),
    },
    {
      num: '03',
      layout: 'two_column_compare',
      kicker: 'NARRATIVE & COMPETITIVE EDGE',
      headline: `Breaking out of ${cleanNoDash(sectorLabel)} noise`,
      callout: cleanNoDash(deck.narrativeAngle || ''),
      columns: [
        {
          heading: 'What Competitors Do (Category Noise)',
          accent: 'negative',
          bullets: (deck.competitorsDo || []).slice(0, 5).map((c) => cleanNoDash(c)),
        },
        {
          heading: `What ${cleanBrand} Does Instead`,
          accent: 'positive',
          bullets: (deck.weDo || []).slice(0, 5).map((w) => cleanNoDash(w)),
        },
      ],
    },
    {
      num: '04',
      layout: 'two_column_compare',
      kicker: 'VOICE & ANTI-SLOP CONSTITUTION',
      headline: 'Exact voice discipline and hard-banned clichés',
      tags: (deck.toneTraits || []).map((t) => cleanNoDash(t)),
      columns: [
        {
          heading: 'On-Brand Benchmark (Approve This)',
          accent: 'positive',
          bullets: [
            `"${cleanNoDash(deck.sampleGoodLine || '')}"`,
            `Locked Traits: ${(deck.toneTraits || []).map(cleanNoDash).join(', ')}`,
          ],
        },
        {
          heading: 'Rejected AI Slop (QC Gate Blocks)',
          accent: 'negative',
          bullets: [
            `"${cleanNoDash(deck.sampleBadLine || '')}"`,
            `Banned Terms: ${(deck.bannedWords || []).slice(0, 8).map(cleanNoDash).join(', ')}`,
          ],
        },
      ],
    },
    {
      num: '05',
      layout: 'pillar_bars',
      kicker: `CONTENT ARCHITECTURE  |  ${activePillars.length} PILLARS · ${totalActiveBuckets} BUCKETS`,
      headline: 'Selected content pillars, ratios, and channel playbooks',
      subtitle: (deck.platforms || [])
        .slice(0, 3)
        .map((pl) => `${cleanNoDash(pl.name)} (${cleanNoDash(pl.cadence)}): ${cleanNoDash(pl.role)}`)
        .join('  |  '),
      bars: activePillars.slice(0, 5).map((p, idx) => {
        const bks = (p.buckets || []).filter((b) => b.selected !== false)
        const chosenBks = bks.length ? bks : p.buckets || []
        return {
          label: cleanNoDash(p.title),
          percent: parsePercent(p.ratio, Math.round(100 / Math.max(1, activePillars.length)) + (idx === 0 ? 5 : 0)),
          detail: cleanNoDash(p.summary),
          tags: chosenBks.slice(0, 3).map((b) => cleanNoDash(b.name)),
        }
      }),
    },
    {
      num: '06',
      layout: 'process_timeline',
      kicker: 'EXECUTION PLAN & GOVERNANCE',
      headline: '30-day autonomous operating loop with zero auto-approvals',
      callout: `${activePillars.length} Active Pillars · ${totalActiveBuckets} Content Buckets · ${(deck.platforms || []).length} Priority Channels`,
      steps: [
        {
          step: '01',
          title: 'Visual Kit Lock',
          detail: 'Lock logo mark, monochrome editorial proof layouts, and visual references.',
        },
        {
          step: '02',
          title: '2-Week Sprint',
          detail: 'Generate calendar squares mapped directly to selected buckets with zero auto-approvals.',
        },
        {
          step: '03',
          title: 'QC & 3D Brain',
          detail: 'Run Anti-Slop QC Gate and capture founder edits into reversible Brand Brain rules.',
        },
        {
          step: '04',
          title: 'Direct Publish',
          detail: 'Approve posts in 60 seconds and publish directly via LinkedIn and Meta OAuth.',
        },
      ],
    },
  ]

  return {
    id: `deck_strategy_${Date.now()}`,
    title: `${cleanBrand}: Strategy Presentation`,
    subtitle: cleanNoDash(deck.brandTagline || ''),
    brandName: cleanBrand,
    theme,
    audience: 'Founders & Marketing Leadership',
    goal: 'Align on positioning, ICPs, voice, pillars, and 30-day execution',
    createdAt: new Date().toISOString(),
    slides,
    audit: auditPresentationDeck(slides),
  }
}

export const PRESENTATION_DIRECTOR_SKILL_PROMPT = `YOU ARE BLANC'S PRESENTATION DIRECTOR AGENT (PENTAGRAM + MCKINSEY SLIDE CRAFT).
RULES FOR CRAZY-GOOD, AGENCY-GRADE PRESENTATIONS:
1. PYRAMID PRINCIPLE HEADLINES: Every slide headline MUST be a crisp, decisive takeaway (6 to 12 words), NEVER a lazy label like "Overview" or "About Us".
2. LAYOUT DIVERSITY: Never use the same layout twice in a row. Rotate purposefully across:
   - "cover" (Slide 1 only: hero title, sharp subtitle, bold thesis callout, metadata tags)
   - "stat_grid" (3 to 4 oversized metrics/cards with punchy "value", "label", and 1-line "detail")
   - "two_column_compare" (sharp Left vs Right contrast with "negative" vs "positive" accents)
   - "pillar_bars" (3 to 5 horizontal percentage bars with "label", "percent" 15-100, "detail", and "tags")
   - "process_timeline" (3 to 4 numbered horizontal steps: "01", "02", "03", "04")
   - "spotlight_quote" (high-impact editorial pull-quote + 2 concise evidence columns below)
   - "action_roadmap" (clear next steps / ownership grid using "steps" or "columns")
3. SCANNABLE COPY: Max 3-4 bullets per card, max 16 words per bullet. Zero walls of text.
4. ZERO AI SLOP & ZERO LONG DASHES: Never use em-dashes, en-dashes, or banned buzzwords (elevate, seamless, unleash, game-changer, synergy, delve).
5. GROUNDED IN REAL BRAND FACTS: Use exact verified product names, real numbers, and audience language.`

export function normalizeCustomPresentationDeck(params: {
  raw: Record<string, unknown>
  brandName: string
  theme?: 'black' | 'white'
  audience?: string
  goal?: string
}): CustomPresentationDeck {
  const validLayouts = new Set<PresentationSlideLayout>([
    'cover',
    'stat_grid',
    'two_column_compare',
    'pillar_bars',
    'process_timeline',
    'spotlight_quote',
    'action_roadmap',
  ])

  const rawSlides = Array.isArray(params.raw.slides) ? (params.raw.slides as Array<Record<string, unknown>>) : []
  const cleanBrand = cleanNoDash(params.brandName || 'Brand')
  const slides: CustomPresentationSlide[] = rawSlides.slice(0, 12).map((s, idx) => {
    const rawLayout = String(s.layout || (idx === 0 ? 'cover' : 'stat_grid')) as PresentationSlideLayout
    const layout: PresentationSlideLayout = validLayouts.has(rawLayout)
      ? rawLayout
      : idx === 0
      ? 'cover'
      : 'stat_grid'

    const stats = Array.isArray(s.stats)
      ? (s.stats as Array<Record<string, unknown>>).slice(0, 4).map((st) => ({
          value: cleanNoDash(String(st.value || '')),
          label: cleanNoDash(String(st.label || '')),
          detail: st.detail ? cleanNoDash(String(st.detail)) : undefined,
        }))
      : undefined

    const columns = Array.isArray(s.columns)
      ? (s.columns as Array<Record<string, unknown>>).slice(0, 3).map((col) => ({
          heading: cleanNoDash(String(col.heading || '')),
          accent: (col.accent === 'positive' || col.accent === 'negative' ? col.accent : 'neutral') as
            | 'neutral'
            | 'positive'
            | 'negative',
          bullets: Array.isArray(col.bullets)
            ? (col.bullets as unknown[]).slice(0, 5).map((b) => cleanNoDash(String(b)))
            : [],
        }))
      : undefined

    const bars = Array.isArray(s.bars)
      ? (s.bars as Array<Record<string, unknown>>).slice(0, 5).map((bar) => ({
          label: cleanNoDash(String(bar.label || '')),
          percent: Math.max(10, Math.min(100, Number(bar.percent) || 35)),
          detail: cleanNoDash(String(bar.detail || '')),
          tags: Array.isArray(bar.tags) ? (bar.tags as unknown[]).slice(0, 4).map((t) => cleanNoDash(String(t))) : undefined,
        }))
      : undefined

    const steps = Array.isArray(s.steps)
      ? (s.steps as Array<Record<string, unknown>>).slice(0, 4).map((st, sIdx) => ({
          step: cleanNoDash(String(st.step || `0${sIdx + 1}`)),
          title: cleanNoDash(String(st.title || '')),
          detail: cleanNoDash(String(st.detail || '')),
        }))
      : undefined

    return {
      num: idx === 0 ? '00' : String(idx).padStart(2, '0'),
      layout,
      kicker: cleanNoDash(String(s.kicker || `${cleanBrand.toUpperCase()}  |  SLIDE ${String(idx + 1).padStart(2, '0')}`)),
      headline: cleanNoDash(String(s.headline || `Slide ${idx + 1}`)),
      subtitle: s.subtitle ? cleanNoDash(String(s.subtitle)) : undefined,
      callout: s.callout ? cleanNoDash(String(s.callout)) : undefined,
      stats,
      columns,
      bars,
      steps,
      quote: s.quote ? cleanNoDash(String(s.quote)) : undefined,
      quoteAuthor: s.quoteAuthor ? cleanNoDash(String(s.quoteAuthor)) : undefined,
      tags: Array.isArray(s.tags) ? (s.tags as unknown[]).slice(0, 6).map((t) => cleanNoDash(String(t))) : undefined,
    }
  })

  return {
    id: `deck_custom_${Date.now()}`,
    title: cleanNoDash(String(params.raw.title || `${cleanBrand} Presentation`)),
    subtitle: cleanNoDash(String(params.raw.subtitle || '')),
    brandName: cleanBrand,
    theme: params.theme || (params.raw.theme === 'white' ? 'white' : 'black'),
    audience: params.audience || (params.raw.audience ? cleanNoDash(String(params.raw.audience)) : undefined),
    goal: params.goal || (params.raw.goal ? cleanNoDash(String(params.raw.goal)) : undefined),
    createdAt: new Date().toISOString(),
    slides,
    audit: auditPresentationDeck(slides),
  }
}
