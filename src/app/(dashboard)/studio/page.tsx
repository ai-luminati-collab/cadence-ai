'use client'

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  ArrowLeft,
  MessageSquare,
  Presentation,
  Calendar,
  Brain,
  BarChart3,
  Settings,
  Send,
  Loader2,
  X,
  ArrowRight,
  CheckCircle2,
  Sparkles,
  FileText,
  Table2,
  AlertTriangle,
} from 'lucide-react'
import { useBrandStore, type BrandData, type BrandInfo, type Strategy } from '@/stores/brand'
import { flushBrandSync } from '@/lib/sync/brandSync'
import { detectSectorCartridge } from '@/lib/sector-cartridges'
import {
  applyTaskRevision,
  approveTask,
  deriveTeamStatuses,
  spawnPostTasksFromCalendar,
  type AgencyTask,
  type SpecialistRole,
} from '@/lib/task-lifecycle'
import {
  chatWithNiks,
  generatePresentationStrategyAction,
  generateStudioPostDraftAction,
  generateTwoWeekSprintCalendarAction,
  recordInlineTaskEdit,
  type StrategySlideDeck,
} from '@/actions/agencySuite'
import { generateStaticVisual } from '@/actions/imageGen'
import { sanitizeObjectNoDashes, stripLongDashes } from '@/lib/text-hygiene'
import { TeamBriefingStage } from '@/components/studio/TeamBriefingStage'
import { StrategyDeckPresenter } from '@/components/studio/StrategyDeckPresenter'
import { StudioCalendarView } from '@/components/studio/StudioCalendarView'
import { StudioPostWorkbench } from '@/components/studio/StudioPostWorkbench'
import { BrandBrainWorkspace } from '@/components/studio/BrandBrainWorkspace'
import { StudioPerformanceView } from '@/components/studio/StudioPerformanceView'
import { StudioSettingsView } from '@/components/studio/StudioSettingsView'

type StudioTab = 'blanc' | 'strategy' | 'calendar' | 'post' | 'brain' | 'performance' | 'settings'

/**
 * Convert a legacy Strategy object (from an older brand) into a clean
 * StrategySlideDeck so existing brands never crash or show empty decks.
 */
function buildDeckFromLegacyStrategy(brand: BrandData): StrategySlideDeck | null {
  if (brand.strategyDeck) return sanitizeObjectNoDashes(brand.strategyDeck)
  if (!brand.strategy) return null
  const s = brand.strategy
  const name = brand.brandInfo?.name || 'Brand'
  const industry = brand.brandInfo?.industry || 'General'
  const cartridge = detectSectorCartridge(industry, s.oneLineStrategy || brand.brandInfo?.usp)
  const platforms = s.platformPlaybooks
    ? Object.entries(s.platformPlaybooks).map(([pName, pb]) => ({
        name: pName,
        role: stripLongDashes(pb.role || 'Build high-signal demand and trust'),
        cadence: stripLongDashes(pb.cadence || '3x per week'),
        formats: ['Carousel', 'Static', 'Text'],
      }))
    : (brand.brandInfo?.platforms || ['Instagram', 'LinkedIn']).slice(0, 2).map((pName) => ({
        name: pName,
        role: 'Build brand trust and repeatable demand',
        cadence: '3x per week',
        formats: ['Carousel', 'Static'],
      }))

  const pillars = s.pillars?.length
    ? s.pillars.map((p) => ({
        title: stripLongDashes(p.title),
        ratio: stripLongDashes(p.val || '33%'),
        summary: 'Core narrative pillar from approved strategy',
      }))
    : [
        { title: 'Category Truth', ratio: '40%', summary: 'Expose real market friction with clear proof' },
        { title: 'Product Proof', ratio: '35%', summary: 'Show concrete outcomes with real examples' },
        { title: 'Founder Craft', ratio: '25%', summary: 'Behind the scenes decisions and clarity' },
      ]

  return sanitizeObjectNoDashes({
    brandTagline: `${name} Social Growth Playbook`,
    northStar: stripLongDashes(s.oneLineStrategy || brand.brandInfo?.usp || `Position ${name} as the sharpest choice in ${industry}.`),
    missionVision: stripLongDashes(brand.researchData?.summary || s.coreNarratives?.slice(0, 260) || `${name} delivers verified outcomes without generic category noise.`),
    coreProducts: brand.brandInfo?.coreProducts?.length ? brand.brandInfo.coreProducts : [name],
    coreIcps: [
      {
        name: 'Primary Buyer Segment',
        pain: stripLongDashes(s.targetAudience?.slice(0, 220) || 'Frustrated by generic, untrustworthy alternatives.'),
        trigger: stripLongDashes(s.psychographicTriggers?.slice(0, 180) || 'Clear proof over marketing hype.'),
      },
    ],
    testIcp: {
      name: 'Adjacent Early Adopters',
      hypothesis: 'Test 2 focused posts in Week 2 to measure organic share signal.',
    },
    narrativeAngle: stripLongDashes(s.coreNarratives?.slice(0, 320) || s.oneLineStrategy || ''),
    competitorsDo: ['Generic feature claims', 'Unverified hype', 'Stock templates'],
    weDo: ['Specific verifiable proof', 'Clear human point of view', 'Consistent editorial craft'],
    toneTraits: brand.brandInfo?.tone?.length ? brand.brandInfo.tone : ['Direct', 'Credible', 'Observant'],
    sampleGoodLine: stripLongDashes(`Stop guessing. See exact proof inside ${name}.`),
    sampleBadLine: 'Elevate your workflow with our seamless game-changing platform.',
    bannedWords: cartridge.categoryClichesToBan,
    platforms,
    pillars,
  })
}

function StudioInner() {
  const router = useRouter()
  const searchParams = useSearchParams()

  const {
    brands,
    activeBrandId,
    createBrand,
    setActiveBrand,
    setBrandInfo,
    setStrategy,
    setStrategyDeck,
    setStrategyApproved,
    setResearchVerified,
    setCalendar,
    updateCalendarPost,
    setAgencyTasks,
    upsertAgencyTask,
    appendNiksMessage,
    deleteBrand,
  } = useBrandStore()

  const [mounted, setMounted] = useState(false)
  const [activeTab, setActiveTab] = useState<StudioTab>('blanc')
  const [activePostTaskId, setActivePostTaskId] = useState<string | null>(null)
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false)

  // Live operational states (never stuck!)
  const [briefingPhase, setBriefingPhase] = useState<'strategy' | 'calendar' | null>(null)
  const [briefingError, setBriefingError] = useState<string | null>(null)
  const [activeRole, setActiveRole] = useState<SpecialistRole | null>(null)
  const [postBusy, setPostBusy] = useState(false)
  const [postBusyLabel, setPostBusyLabel] = useState<'copy' | 'visual' | null>(null)
  const [postError, setPostError] = useState<string | null>(null)
  const [calendarError, setCalendarError] = useState<string | null>(null)

  // Chat state
  const [chatInput, setChatInput] = useState('')
  const [chatSending, setChatSending] = useState(false)
  const [chatScopeLabel, setChatScopeLabel] = useState<string | null>(null)

  const autoKickoffRanRef = useRef<string | null>(null)
  const chatBottomRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setMounted(true)
  }, [])

  // Development-only QA fixture loader (?demo=1) for automated visual verification
  useEffect(() => {
    if (!mounted || process.env.NODE_ENV !== 'development') return
    if (searchParams.get('demo') !== '1') return
    if (brands['brand_qa_gist']) {
      if (activeBrandId !== 'brand_qa_gist') setActiveBrand('brand_qa_gist')
      return
    }
    const demoId = 'brand_qa_gist'
    createBrand(demoId, {
      name: 'Gist',
      industry: 'B2B SaaS & Tech',
      website: 'https://trygist.app',
      primaryAudiences: ['Analysts', 'Product Managers', 'Consultants'],
      primaryGoals: ['Build high-trust organic demand'],
      tone: ['Direct', 'Credible', 'Observant'],
      communicationStyle: 'Short & Punchy',
      platforms: ['LinkedIn', 'Instagram'],
      usp: 'Every bullet links directly to the exact source sentence with automatic number verification.',
      coreProducts: ['Gist Mac App', 'Source Sentence Linker', 'Auto Number Check'],
      referenceUrls: [],
    })
    setResearchVerified(true)
    const demoDeck: StrategySlideDeck = {
      brandTagline: 'Verifiable Brevity For People Who Cannot Afford To Be Wrong',
      northStar: 'Gist sells the right to say I checked: the only AI summary where every bullet links directly to the exact source sentence.',
      missionVision: 'Knowledge workers do not distrust AI speed; they distrust unverified summaries. Gist gives you a 30-word answer beside the source with automatic number checking.',
      coreProducts: ['Gist Mac App', 'Source Sentence Linker', 'Auto Number Check'],
      coreIcps: [
        {
          name: 'High-Stakes Analysts & Consultants',
          pain: 'Burned by a confidently hallucinated stat inside a client deck.',
          trigger: 'Seeing a live source-sentence highlight and corrected number retry in 3 seconds.',
        },
        {
          name: 'Product Managers & Founders',
          pain: 'Paying the copy-paste tax across PDFs, Slack, and long AI chat threads.',
          trigger: 'Double-Shift shortcut working inside any Mac app without spending chat quota.',
        },
      ],
      testIcp: {
        name: 'Neurodivergent & Heavy Research Readers',
        hypothesis: 'Test 2 Week-2 posts around strict 30-word caps with layered expansion.',
      },
      narrativeAngle: 'Selecting text to summarize is now free commodity software. Verifying every number and linking every bullet to its source sentence is the real moat.',
      competitorsDo: [
        'Hide errors behind tiny "AI may make mistakes" disclaimers',
        'Force copy-pasting into a cluttered browser sidebar',
        'Dump 400-word summaries that take as long to read as the original',
      ],
      weDo: [
        'Link every single summary bullet directly to the exact source sentence',
        'Run automatic number checking with corrected retry before showing output',
        'Enforce a hard 30-word cap with layered expansion on demand',
      ],
      toneTraits: ['Direct', 'Quietly Competent', 'Verifiable', 'Anti-Hype'],
      sampleGoodLine: 'Every other summarizer asks you to trust it. Gist lets you check the exact sentence in one click.',
      sampleBadLine: 'Elevate your workflow with our seamless game-changing AI platform.',
      bannedWords: ['elevate', 'seamless', 'game-changer', 'unleash', '10x', 'supercharge'],
      platforms: [
        { name: 'LinkedIn', role: 'Operator proof, benchmark teardowns, and founder POV', cadence: '3x per week', formats: ['Text', 'Carousel'] },
        { name: 'Instagram', role: '3-second side-by-side verification demos and crisp visual cards', cadence: '2x per week', formats: ['Carousel', 'Static'] },
      ],
      pillars: [
        { title: 'Proof Over Trust', ratio: '40%', summary: 'Expose silent AI summary errors vs. Gist source links' },
        { title: 'Death To Copy-Paste Tax', ratio: '35%', summary: 'Show Double-Shift speed across messy real workflows' },
        { title: 'Quiet Craft', ratio: '25%', summary: 'Founder engineering notes on number verification' },
      ],
    }
    setStrategyDeck(demoDeck)
    setStrategy({
      oneLineStrategy: demoDeck.northStar,
      targetAudience: 'High-stakes knowledge workers, consultants, PMs, and analysts',
      persona: 'Direct, quietly competent, verifiable, zero AI hype',
      coreNarratives: demoDeck.narrativeAngle,
      pillars: demoDeck.pillars.map((p) => ({ title: p.title, val: p.ratio })),
    })
    setStrategyApproved(false)
    const demoPosts = [
      { id: 'qa_p1', date: '2026-12-01', platform: 'LinkedIn', format: 'Carousel' as const, pillar: 'Proof Over Trust', topic: 'Why 45% of AI News Summaries Fail Fact Checks', psychTrigger: 'Credibility anxiety before a client meeting', usageStory: 'Side-by-side comparison showing a wrong stat caught by Gist auto number check.' },
      { id: 'qa_p2', date: '2026-12-03', platform: 'Instagram', format: 'Static' as const, pillar: 'Death To Copy-Paste Tax', topic: 'Stop Leaving Your Document To Summarize It', psychTrigger: 'Workflow friction from tab switching', usageStory: 'Minimal Mac UI card showing Double-Shift highlighting a PDF paragraph.' },
      { id: 'qa_p3', date: '2026-12-05', platform: 'LinkedIn', format: 'Text' as const, pillar: 'Quiet Craft', topic: 'Why We Built A Hard 30-Word Cap Into Gist', psychTrigger: 'Fatigue from bloated AI walls of text', usageStory: 'Founder breakdown of layered expansion vs. rambling summaries.' },
      { id: 'qa_p4', date: '2026-12-07', platform: 'Instagram', format: 'Carousel' as const, pillar: 'Proof Over Trust', topic: 'One Click Back To The Exact Source Sentence', psychTrigger: 'Desire to say I checked with total confidence', usageStory: '3-slide editorial teardown of tappable source links.' },
    ]
    setCalendar(demoPosts)
    const spawned = spawnPostTasksFromCalendar(demoId, demoPosts, 10)
    spawned[0] = {
      ...spawned[0],
      payload: {
        ...spawned[0].payload,
        hook: 'An EBU/BBC audit found significant errors in 45% of AI assistant answers. Nobody should gamble client trust on a guess.',
        caption: 'Most AI summarizers answer distrust with a tiny disclaimer at the bottom.\n\nGist takes the opposite route:\n1. Every bullet links back to the exact sentence in your source.\n2. Numbers are checked automatically with a corrected retry before you read them.\n3. Every answer respects a strict 30-word cap unless you tap to expand.\n\nSpeed is free now. Proof is the product.',
        hashtags: '#ProductDesign #AIWorkflow #KnowledgeWork #MacApps',
        visualDirective: 'Warm paper Swiss-grid carousel slide showing a highlighted source sentence connected by a crisp hairline to a 30-word verified summary card.',
      },
      status: 'needs_review',
    }
    setAgencyTasks(spawned)
    appendNiksMessage({
      id: 'qa_welcome',
      mode: 'normal',
      role: 'niks',
      deskLabel: 'BLANC',
      content: 'Your Strategy Presentation and 2-Week Calendar are live for Gist. Open any slide to refine with AI, or click any row in the calendar table to edit full post copy.',
      createdAt: new Date().toISOString(),
    })
  }, [mounted, searchParams, brands, activeBrandId, createBrand, setActiveBrand, setResearchVerified, setStrategyDeck, setStrategy, setStrategyApproved, setCalendar, setAgencyTasks, appendNiksMessage])

  // Ensure an active brand is selected if brands exist
  useEffect(() => {
    if (!mounted) return
    if (!activeBrandId) {
      const firstId = Object.keys(brands)[0]
      if (firstId) setActiveBrand(firstId)
    }
  }, [mounted, activeBrandId, brands, setActiveBrand])

  const brand = activeBrandId ? brands[activeBrandId] : null
  const brandInfo = brand?.brandInfo || null

  const cartridge = useMemo(
    () => detectSectorCartridge(brandInfo?.industry, brand?.strategy?.oneLineStrategy || brandInfo?.usp),
    [brandInfo?.industry, brand?.strategy?.oneLineStrategy, brandInfo?.usp]
  )

  const resolvedDeck = useMemo(() => (brand ? buildDeckFromLegacyStrategy(brand) : null), [brand])

  const postTasks = useMemo<AgencyTask[]>(() => {
    if (!brand) return []
    const existing = (brand.agencyTasks || []).filter((t) => t.stage === 'copy' || t.stage === 'visual')
    if (existing.length > 0) return existing
    if (brand.calendar && brand.calendar.length > 0) {
      return spawnPostTasksFromCalendar(brand.id, brand.calendar, 10)
    }
    return []
  }, [brand])

  // Sync ?tab= query param on load / route redirect
  useEffect(() => {
    if (!mounted) return
    const tabParam = searchParams.get('tab') as StudioTab | null
    if (tabParam && ['blanc', 'strategy', 'calendar', 'brain', 'performance', 'settings'].includes(tabParam)) {
      setActiveTab(tabParam)
    }
  }, [mounted, searchParams])

  // Keep postTasks hydrated into agencyTasks if calendar existed from legacy store
  useEffect(() => {
    if (!brand || !brand.calendar?.length) return
    const hasPostTasks = (brand.agencyTasks || []).some((t) => t.stage === 'copy' || t.stage === 'visual')
    if (!hasPostTasks) {
      const spawned = spawnPostTasksFromCalendar(brand.id, brand.calendar, 10)
      setAgencyTasks([...(brand.agencyTasks || []), ...spawned])
    }
  }, [brand, setAgencyTasks])

  const runStrategyBriefing = useCallback(async () => {
    if (!brand || !brandInfo) return
    setBriefingPhase('strategy')
    setBriefingError(null)
    setActiveRole('niks')
    try {
      const res = await generatePresentationStrategyAction(brand.id, brandInfo, brand.researchData)
      if (!res.success || !res.data) {
        setBriefingError(res.error || 'Could not prepare your Strategy Presentation. Please retry.')
        return
      }
      setStrategyDeck(res.data.deck)
      setStrategy(res.data.strategy)
      setStrategyApproved(false)
      appendNiksMessage({
        id: `blanc_strat_${Date.now()}`,
        mode: 'normal',
        role: 'niks',
        deskLabel: 'BLANC',
        content: `I have briefed Planner, Copywriter, Art Director, and QC Gate on ${brandInfo.name}. Your 6-slide Strategy Presentation is ready. Review any slide, use Edit with AI on any section you want to sharpen, or tell me here what to change.`,
        createdAt: new Date().toISOString(),
      })
      await flushBrandSync(useBrandStore.getState().brands).catch(() => {})
      setBriefingPhase(null)
      setActiveTab('strategy')
    } catch (err) {
      setBriefingError(stripLongDashes(err instanceof Error ? err.message : 'Strategy briefing failed.'))
    } finally {
      setActiveRole(null)
    }
  }, [brand, brandInfo, setStrategyDeck, setStrategy, setStrategyApproved, appendNiksMessage])

  const runCalendarBriefing = useCallback(async () => {
    if (!brand || !brandInfo) return
    const strategyToUse: Strategy = brand.strategy || {
      oneLineStrategy: resolvedDeck?.northStar || brandInfo.usp || '',
      targetAudience: resolvedDeck?.coreIcps.map((i) => `${i.name}: ${i.pain}`).join(' | ') || '',
      persona: resolvedDeck?.toneTraits.join(', ') || 'Direct and credible',
      coreNarratives: resolvedDeck?.narrativeAngle || '',
    }

    setStrategyApproved(true)
    setBriefingPhase('calendar')
    setBriefingError(null)
    setCalendarError(null)
    setActiveRole('planner')

    try {
      const res = await generateTwoWeekSprintCalendarAction(brand.id, brandInfo, strategyToUse, resolvedDeck)
      if (!res.success || !res.data || res.data.length === 0) {
        const msg = res.error || 'Planner could not build the 2-week calendar. Please retry.'
        setBriefingError(msg)
        setCalendarError(msg)
        return
      }
      const posts = res.data
      setCalendar(posts)
      const spawned = spawnPostTasksFromCalendar(brand.id, posts, 10)
      const nonPostTasks = (brand.agencyTasks || []).filter((t) => t.stage !== 'copy' && t.stage !== 'visual')
      setAgencyTasks([...nonPostTasks, ...spawned])

      appendNiksMessage({
        id: `blanc_cal_${Date.now()}`,
        mode: 'normal',
        role: 'niks',
        deskLabel: 'BLANC',
        content: `Strategy is locked into your Brand Brain and Planner has built your 2-Week Social Sprint (${posts.length} posts) in tabular format. Click any row to read the full post, draft copy, generate visuals, or tell me which slots to rework.`,
        createdAt: new Date().toISOString(),
      })
      await flushBrandSync(useBrandStore.getState().brands).catch(() => {})
      setBriefingPhase(null)
      setActiveTab('calendar')
    } catch (err) {
      const msg = stripLongDashes(err instanceof Error ? err.message : 'Calendar generation failed.')
      setBriefingError(msg)
      setCalendarError(msg)
    } finally {
      setActiveRole(null)
    }
  }, [brand, brandInfo, resolvedDeck, setStrategyApproved, setCalendar, setAgencyTasks, appendNiksMessage])

  // Auto-trigger BLANC team briefing when arriving fresh from Guided Brand Kickoff
  useEffect(() => {
    if (!mounted || !brand || !brandInfo) return
    const kickoff = searchParams.get('kickoff')
    const needsFirstDeck = brand.researchVerified && !resolvedDeck && !brand.strategy
    if ((kickoff === 'briefing' || needsFirstDeck) && autoKickoffRanRef.current !== brand.id) {
      autoKickoffRanRef.current = brand.id
      void runStrategyBriefing()
    }
  }, [mounted, brand, brandInfo, searchParams, resolvedDeck, runStrategyBriefing])

  // Scroll BLANC chat smoothly when messages arrive
  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [brand?.niksMessages?.length, chatSending])

  if (!mounted) {
    return <div className="min-h-screen" style={{ backgroundColor: 'var(--studio-bg)' }} />
  }

  if (!brand || !brandInfo) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6" style={{ backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink)' }}>
        <div className="max-w-md w-full rounded-3xl border p-8 text-center space-y-4" style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}>
          <Sparkles className="w-7 h-7 mx-auto opacity-70" />
          <h1 className="text-xl font-semibold">No brand selected</h1>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
            Choose an existing brand from your workspace or start a Guided Brand Kickoff.
          </p>
          <div className="flex justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => router.push('/dashboard')}
              className="px-4 py-2 rounded-xl border text-xs font-medium"
              style={{ borderColor: 'var(--studio-border-strong)' }}
            >
              All Brands
            </button>
            <button
              type="button"
              onClick={() => router.push('/onboarding/v2')}
              className="px-4 py-2 rounded-xl text-xs font-medium"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
            >
              Guided Brand Kickoff
            </button>
          </div>
        </div>
      </div>
    )
  }

  const activePostTask = postTasks.find((t) => t.id === activePostTaskId) || postTasks[0] || null
  const teamStatuses = deriveTeamStatuses(brand.agencyTasks || [], activeRole)
  const messages = brand.niksMessages || []

  const navigateTab = (tab: StudioTab) => {
    setBriefingPhase(null)
    setBriefingError(null)
    setActiveTab(tab)
    if (tab !== 'post') {
      window.history.replaceState(null, '', `/studio?tab=${tab}`)
    }
  }

  const handleOpenPost = (taskId: string) => {
    setActivePostTaskId(taskId)
    setPostError(null)
    setActiveTab('post')
  }

  const handleUpdateDeck = (nextDeck: StrategySlideDeck, summary: string) => {
    const cleanDeck = sanitizeObjectNoDashes(nextDeck)
    setStrategyDeck(cleanDeck)
    const updatedStrategy: Strategy = sanitizeObjectNoDashes({
      ...(brand.strategy || { targetAudience: '', persona: '', coreNarratives: '' }),
      oneLineStrategy: cleanDeck.northStar,
      targetAudience: cleanDeck.coreIcps.map((i) => `${i.name}: ${i.pain} (Trigger: ${i.trigger})`).join(' | '),
      persona: `${cleanDeck.toneTraits.join(', ')}. Example: "${cleanDeck.sampleGoodLine}". Avoid: ${cleanDeck.bannedWords.join(', ')}.`,
      coreNarratives: `${cleanDeck.narrativeAngle} Pillars: ${cleanDeck.pillars.map((p) => `${p.title} (${p.ratio}): ${p.summary}`).join(' | ')}`,
      competitorAnalysis: `Competitors do: ${cleanDeck.competitorsDo.join('; ')}. We do: ${cleanDeck.weDo.join('; ')}.`,
      pillars: cleanDeck.pillars.map((p) => ({ title: p.title, val: p.ratio })),
      lastRefreshed: new Date().toISOString(),
    })
    setStrategy(updatedStrategy)
    appendNiksMessage({
      id: `sys_deck_${Date.now()}`,
      mode: 'normal',
      role: 'system',
      content: stripLongDashes(summary),
      createdAt: new Date().toISOString(),
    })
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const handleDraftCopy = async (task: AgencyTask) => {
    setPostBusy(true)
    setPostBusyLabel('copy')
    setPostError(null)
    setActiveRole('copywriter')
    try {
      const p = task.payload || {}
      const res = await generateStudioPostDraftAction({
        brandId: brand.id,
        brandInfo,
        strategy: brand.strategy,
        post: {
          platform: String(p.platform || 'Instagram'),
          format: String(p.format || 'Carousel'),
          pillar: String(p.pillar || 'Brand'),
          topic: task.title,
          psychTrigger: typeof p.psychTrigger === 'string' ? p.psychTrigger : undefined,
          usageStory: typeof p.usageStory === 'string' ? p.usageStory : undefined,
        },
      })

      if (!res.success || !res.data) {
        setPostError(res.error || 'Could not draft copy right now. Please try again.')
        return
      }

      const nextPayload = sanitizeObjectNoDashes({
        ...p,
        hook: res.data.hook,
        caption: res.data.caption,
        hashtags: res.data.hashtags,
        visualDirective: res.data.visualDirective,
      })

      const revised = applyTaskRevision(task, {
        newPayload: nextPayload,
        authorRole: 'copywriter',
        changeSummary: 'Copywriter drafted full post copy and passed QC Gate',
        qcReport: res.data.qcReport,
        nextStatus: 'needs_review',
      })
      upsertAgencyTask(revised)
      await flushBrandSync(useBrandStore.getState().brands).catch(() => {})
    } catch (err) {
      setPostError(stripLongDashes(err instanceof Error ? err.message : 'Failed to draft post copy.'))
    } finally {
      setPostBusy(false)
      setPostBusyLabel(null)
      setActiveRole(null)
    }
  }

  const handleGenerateVisual = async (task: AgencyTask) => {
    setPostBusy(true)
    setPostBusyLabel('visual')
    setPostError(null)
    setActiveRole('art_director')
    try {
      const p = task.payload || {}
      const directive = String(p.visualDirective || p.usageStory || task.title)
      const strategyForImage: Strategy = brand.strategy || {
        targetAudience: resolvedDeck?.coreIcps.map((i) => i.name).join(', ') || '',
        persona: resolvedDeck?.toneTraits.join(', ') || 'Direct, editorial',
        coreNarratives: resolvedDeck?.narrativeAngle || '',
      }
      const res = await generateStaticVisual(
        {
          id: String(p.postId || task.id),
          date: String(p.date || ''),
          platform: String(p.platform || 'Instagram'),
          format: String(p.format || 'Static') as 'Static' | 'Carousel' | 'Reel' | 'Story' | 'Text' | 'Thread',
          pillar: String(p.pillar || 'Brand'),
          topic: task.title,
        },
        {
          hooks: [String(p.hook || task.title)],
          caption: String(p.caption || ''),
          visualDescription: directive,
          hashtags: String(p.hashtags || ''),
          platformFields: {
            creativeHeadline: String(p.hook || task.title),
            creativeBody: String(p.caption || '').slice(0, 140),
            visualDirective: directive,
          },
        },
        brandInfo,
        strategyForImage
      )

      if (!res.success || !res.imageUrl) {
        setPostError(res.error || 'Could not generate a visual right now. Verify your image provider key.')
        return
      }

      const existingImgs = Array.isArray(p.generatedVisuals) ? (p.generatedVisuals as string[]) : []
      const revised = applyTaskRevision(task, {
        newPayload: { ...p, generatedVisuals: [res.imageUrl, ...existingImgs].slice(0, 4) },
        authorRole: 'art_director',
        changeSummary: 'Art Director rendered a new brand visual',
        nextStatus: 'needs_review',
      })
      upsertAgencyTask(revised)
      await flushBrandSync(useBrandStore.getState().brands).catch(() => {})
    } catch (err) {
      setPostError(stripLongDashes(err instanceof Error ? err.message : 'Visual generation failed.'))
    } finally {
      setPostBusy(false)
      setPostBusyLabel(null)
      setActiveRole(null)
    }
  }

  const handleSavePostEdit = async (task: AgencyTask, field: string, before: string, after: string) => {
    const cleanAfter = stripLongDashes(after)
    const revised = applyTaskRevision(task, {
      newPayload: { ...(task.payload || {}), [field]: cleanAfter },
      authorRole: 'user',
      changeSummary: `Edited ${field}`,
    })
    upsertAgencyTask(revised)
    void recordInlineTaskEdit({
      brandId: brand.id,
      taskId: task.id,
      field,
      before,
      after: cleanAfter,
    }).catch(() => {})
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const handleApproveAndNextPost = (task: AgencyTask) => {
    const approved = approveTask(task)
    upsertAgencyTask(approved)
    void flushBrandSync(useBrandStore.getState().brands)

    const currentIndex = postTasks.findIndex((t) => t.id === task.id)
    const nextUnapproved =
      postTasks.slice(currentIndex + 1).find((t) => t.status !== 'approved') ||
      postTasks.find((t) => t.id !== task.id && t.status !== 'approved')

    if (nextUnapproved) {
      setActivePostTaskId(nextUnapproved.id)
    } else {
      navigateTab('calendar')
    }
  }

  const openChatWithScope = (label: string, starter?: string) => {
    setChatScopeLabel(label)
    if (starter) setChatInput(starter)
    if (activeTab !== 'blanc') {
      setChatDrawerOpen(true)
    }
  }

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault()
    const text = chatInput.trim()
    if (!text || chatSending) return
    setChatInput('')
    setChatSending(true)
    setActiveRole('niks')

    const now = new Date().toISOString()
    appendNiksMessage({
      id: `u_${Date.now()}`,
      mode: 'normal',
      role: 'user',
      content: text,
      createdAt: now,
    })

    try {
      // Determine active deliverable payload so BLANC can read & edit what the user is looking at
      let stage: 'research' | 'strategy' | 'calendar' | 'copy' | 'visual' = 'strategy'
      let title = chatScopeLabel || `${brandInfo.name} Strategy`
      let payload: Record<string, unknown> | null = resolvedDeck as unknown as Record<string, unknown> | null

      if (activeTab === 'post' && activePostTask) {
        stage = 'copy'
        title = activePostTask.title
        payload = activePostTask.payload
      } else if (activeTab === 'calendar') {
        stage = 'calendar'
        title = `${brandInfo.name} 2-Week Calendar`
        payload = { posts: postTasks.map((t) => ({ id: t.id, title: t.title, ...(t.payload || {}) })) }
      }

      const res = await chatWithNiks(
        {
          brandId: brand.id,
          mode: 'normal',
          userMessage: text,
          activeTaskStage: stage,
          activeTaskTitle: title,
          activeTaskPayload: payload,
          recentHistory: messages.slice(-8).map((m) => ({ role: m.role, content: m.content })),
        },
        brandInfo,
        brand.strategy
      )

      if (res.success && res.data) {
        const data = res.data
        // Apply live updates directly to Strategy Deck or Post if BLANC edited them
        if (data.updatedPayload) {
          if (stage === 'copy' && activePostTask) {
            const revised = applyTaskRevision(activePostTask, {
              newPayload: { ...(activePostTask.payload || {}), ...data.updatedPayload },
              authorRole: data.delegatedTo || 'niks',
              changeSummary: data.changeSummary || 'Updated by BLANC',
              qcReport: data.qcReport ?? activePostTask.qcReport,
              nextStatus: 'needs_review',
            })
            upsertAgencyTask(revised)
          } else if (stage === 'strategy' && resolvedDeck) {
            handleUpdateDeck(
              { ...resolvedDeck, ...(data.updatedPayload as Partial<StrategySlideDeck>) },
              data.changeSummary || 'BLANC updated your Strategy Presentation'
            )
          }
        }

        appendNiksMessage({
          id: `b_${Date.now()}`,
          mode: 'normal',
          role: 'niks',
          deskLabel: data.deskLabel || 'BLANC',
          content: data.reply,
          createdAt: new Date().toISOString(),
        })
        void flushBrandSync(useBrandStore.getState().brands)
      } else {
        appendNiksMessage({
          id: `err_${Date.now()}`,
          mode: 'normal',
          role: 'system',
          content: res.error || 'BLANC could not reply right now. Please try again.',
          createdAt: new Date().toISOString(),
        })
      }
    } finally {
      setChatSending(false)
      setActiveRole(null)
    }
  }

  const handleMarkPublished = (postId: string, url: string) => {
    updateCalendarPost(postId, {
      publishStatus: 'published',
      publishedAt: new Date().toISOString(),
      publishedUrl: url.trim() || undefined,
    })
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const handleSaveSettings = (nextInfo: BrandInfo) => {
    setBrandInfo(sanitizeObjectNoDashes(nextInfo))
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const handleDeleteCurrentBrand = () => {
    deleteBrand(brand.id)
    router.push('/dashboard')
  }

  const navItems: Array<{ id: StudioTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: string }> = [
    { id: 'blanc', label: 'BLANC', icon: MessageSquare },
    { id: 'strategy', label: 'Strategy Deck', icon: Presentation, badge: brand.strategyApproved ? 'Approved' : resolvedDeck ? 'Review' : undefined },
    { id: 'calendar', label: '2-Week Calendar', icon: Calendar, badge: postTasks.length ? `${postTasks.length}` : undefined },
    { id: 'brain', label: 'Brand Brain', icon: Brain },
    { id: 'performance', label: 'Performance', icon: BarChart3 },
    { id: 'settings', label: 'Team & Settings', icon: Settings },
  ]

  const renderChatComposer = () => (
    <form
      onSubmit={handleSendChat}
      className="p-4 border-t flex items-center gap-2"
      style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-surface)' }}
    >
      <input
        type="text"
        value={chatInput}
        onChange={(e) => setChatInput(e.target.value)}
        placeholder={
          chatScopeLabel
            ? `Tell BLANC what to adjust in "${chatScopeLabel}"...`
            : `Talk to BLANC about ${brandInfo.name}'s strategy, calendar, or posts...`
        }
        className="flex-1 rounded-xl border px-3.5 py-2.5 text-xs focus:outline-none"
        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
      />
      <button
        type="submit"
        disabled={chatSending || !chatInput.trim()}
        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-medium disabled:opacity-45"
        style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
      >
        {chatSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
        Send
      </button>
    </form>
  )

  return (
    <div
      className="h-screen flex overflow-hidden"
      style={{ backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink)' }}
    >
      {/* CLEAN LEFT NAVIGATION RAIL (Zero Legacy Links, Zero Broken Dark Pills!) */}
      <aside
        className="w-60 shrink-0 border-r flex flex-col justify-between overflow-y-auto"
        style={{ backgroundColor: 'var(--studio-rail)', borderColor: 'var(--studio-border)' }}
      >
        <div className="p-4 space-y-5">
          {/* Brand Switcher Header */}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => router.push('/dashboard')}
              className="inline-flex items-center gap-1.5 text-xs hover:opacity-75"
              style={{ color: 'var(--studio-ink-muted)' }}
            >
              <ArrowLeft className="w-3.5 h-3.5" /> All Brands
            </button>

            <div>
              <div className="text-base font-semibold tracking-tight truncate">{brandInfo.name}</div>
              <span
                className="inline-block mt-1 text-[11px] px-2.5 py-0.5 rounded-full border"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
              >
                {cartridge.label}
              </span>
            </div>
          </div>

          {/* Primary Navigation */}
          <nav className="space-y-1">
            {navItems.map((item) => {
              const isActive = activeTab === item.id || (item.id === 'calendar' && activeTab === 'post')
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTab(item.id)}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors"
                  style={
                    isActive
                      ? { backgroundColor: 'var(--studio-surface)', color: 'var(--studio-ink)', boxShadow: '0 1px 2px rgba(0,0,0,0.04)', border: '1px solid var(--studio-border)' }
                      : { color: 'var(--studio-ink-muted)', border: '1px solid transparent' }
                  }
                >
                  <span className="inline-flex items-center gap-2.5">
                    <item.icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge && (
                    <span
                      className="text-[10px] px-2 py-0.5 rounded-full border font-medium"
                      style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>

          {/* Compact Live Team Roster */}
          <div className="pt-4 border-t space-y-2.5" style={{ borderColor: 'var(--studio-border)' }}>
            <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--studio-ink-muted)' }}>
              <span>Your Team</span>
              <span>Active</span>
            </div>

            <div className="space-y-1.5">
              {([
                { key: 'niks' as SpecialistRole, name: 'BLANC', sub: 'Creative Director' },
                { key: 'planner' as SpecialistRole, name: 'Planner', sub: 'Calendar' },
                { key: 'copywriter' as SpecialistRole, name: 'Copywriter', sub: 'Hooks & Copy' },
                { key: 'art_director' as SpecialistRole, name: 'Art Director', sub: 'Visuals' },
                { key: 'qc_gate' as SpecialistRole, name: 'QC Gate', sub: 'Audit' },
              ]).map((member) => {
                const st = teamStatuses[member.key]
                return (
                  <div
                    key={member.key}
                    className="px-2.5 py-2 rounded-xl flex items-center justify-between gap-2"
                    style={{ backgroundColor: st.state === 'working' ? 'var(--studio-surface)' : 'transparent' }}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium leading-tight truncate">{member.name}</div>
                      <div className="text-[11px] truncate" style={{ color: 'var(--studio-ink-muted)' }}>
                        {st.state === 'working' ? st.label : member.sub}
                      </div>
                    </div>
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor:
                          st.state === 'working'
                            ? '#10B981'
                            : st.state === 'review'
                              ? '#F59E0B'
                              : 'var(--studio-border-strong)',
                      }}
                    />
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </aside>

      {/* MAIN WORKSPACE CANVAS */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Clean Contextual Top Bar */}
        <header
          className="px-6 py-3.5 border-b flex items-center justify-between gap-4 shrink-0"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
        >
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold">
              {briefingPhase
                ? 'BLANC Team Briefing'
                : activeTab === 'blanc'
                  ? 'BLANC Command Chat'
                  : activeTab === 'strategy'
                    ? 'Strategy Presentation'
                    : activeTab === 'calendar'
                      ? '2-Week Social Calendar'
                      : activeTab === 'post'
                        ? 'Post Studio'
                        : activeTab === 'brain'
                          ? 'Living Brand Brain'
                          : activeTab === 'performance'
                            ? 'Sprint Performance'
                            : 'Team & Settings'}
            </span>
            <span style={{ color: 'var(--studio-border-strong)' }}>/</span>
            <span style={{ color: 'var(--studio-ink-muted)' }}>{brandInfo.name}</span>
          </div>

          <div className="flex items-center gap-2">
            {activeTab !== 'blanc' && (
              <button
                type="button"
                onClick={() => setChatDrawerOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border text-xs font-medium hover:opacity-85"
                style={{
                  backgroundColor: chatDrawerOpen ? 'var(--studio-accent)' : 'var(--studio-bg)',
                  color: chatDrawerOpen ? 'var(--studio-surface)' : 'var(--studio-ink)',
                  borderColor: 'var(--studio-border-strong)',
                }}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                {chatDrawerOpen ? 'Close BLANC Chat' : 'Talk to BLANC'}
              </button>
            )}
          </div>
        </header>

        {/* SCROLLABLE BODY + OPTIONAL BLANC SLIDE-OVER CHAT */}
        <div className="flex-1 flex min-h-0 overflow-hidden relative">
          <main className="flex-1 overflow-y-auto">
            {/* BRIEFING STAGE (When BLANC is briefing the team!) */}
            {briefingPhase ? (
              <TeamBriefingStage
                brandName={brandInfo.name}
                cartridge={cartridge}
                phase={briefingPhase}
                error={briefingError}
                onRetry={() => (briefingPhase === 'strategy' ? void runStrategyBriefing() : void runCalendarBriefing())}
              />
            ) : activeTab === 'blanc' ? (
              /* TAB 1: BLANC CHAT-FIRST COMMAND WORKSPACE WITH INLINE DOCUMENT & TABLE CARDS */
              <div className="h-full flex flex-col max-w-4xl mx-auto">
                <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6 space-y-6">
                  {/* Live Deliverable Artifact Cards right inside BLANC */}
                  <div className="space-y-4">
                    <div className="text-xs uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
                      Active Deliverables for {brandInfo.name}
                    </div>

                    {/* 1. Strategy Document Card */}
                    <div
                      className="rounded-2xl border p-5 space-y-3"
                      style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <FileText className="w-4 h-4" />
                          <span className="text-sm font-semibold">Strategy Presentation &amp; Document</span>
                          {brand.strategyApproved && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
                              <CheckCircle2 className="w-3 h-3" /> Approved
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {resolvedDeck ? (
                            <button
                              type="button"
                              onClick={() => navigateTab('strategy')}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium"
                              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
                            >
                              Open Presentation <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void runStrategyBriefing()}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium"
                              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
                            >
                              <Sparkles className="w-3.5 h-3.5" /> Brief Team &amp; Build Strategy
                            </button>
                          )}
                        </div>
                      </div>
                      {resolvedDeck ? (
                        <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                          <strong style={{ color: 'var(--studio-ink)' }}>North Star:</strong> {resolvedDeck.northStar}
                        </p>
                      ) : (
                        <p className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                          Your verified research is ready. Click Brief Team &amp; Build Strategy to generate your 6-slide presentation.
                        </p>
                      )}
                    </div>

                    {/* 2. Inline Tabular Calendar Card (Clicking ANY row opens the full post!) */}
                    {postTasks.length > 0 && (
                      <div
                        className="rounded-2xl border overflow-hidden"
                        style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
                      >
                        <div className="px-5 py-3.5 border-b flex items-center justify-between gap-2" style={{ borderColor: 'var(--studio-border)' }}>
                          <div className="flex items-center gap-2 text-sm font-semibold">
                            <Table2 className="w-4 h-4" />
                            <span>2-Week Social Calendar ({postTasks.length} posts)</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => navigateTab('calendar')}
                            className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
                          >
                            Full Table View <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b text-[11px] uppercase tracking-wider" style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink-muted)' }}>
                                <th className="py-2.5 px-4 font-semibold">Date</th>
                                <th className="py-2.5 px-4 font-semibold">Channel</th>
                                <th className="py-2.5 px-4 font-semibold">Concept (Click to Open)</th>
                                <th className="py-2.5 px-4 font-semibold text-right">Status</th>
                              </tr>
                            </thead>
                            <tbody>
                              {postTasks.slice(0, 8).map((t) => (
                                <tr
                                  key={t.id}
                                  onClick={() => handleOpenPost(t.id)}
                                  className="cursor-pointer hover:bg-black/[0.02] border-t first:border-t-0"
                                  style={{ borderColor: 'var(--studio-border)' }}
                                >
                                  <td className="py-2.5 px-4 font-mono whitespace-nowrap" style={{ color: 'var(--studio-ink-muted)' }}>
                                    {String(t.payload?.date || '')}
                                  </td>
                                  <td className="py-2.5 px-4 whitespace-nowrap">
                                    {String(t.payload?.platform || '')} ({String(t.payload?.format || '')})
                                  </td>
                                  <td className="py-2.5 px-4 font-medium">{t.title}</td>
                                  <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                    {t.status === 'approved' ? (
                                      <span className="text-emerald-700 font-medium">Approved</span>
                                    ) : typeof t.payload?.caption === 'string' && t.payload.caption ? (
                                      <span>Drafted</span>
                                    ) : (
                                      <span style={{ color: 'var(--studio-ink-muted)' }}>Open Post</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Conversation Stream with BLANC */}
                  <div className="space-y-4 pt-2">
                    {messages.length === 0 ? (
                      <div
                        className="rounded-2xl border p-5 text-sm leading-relaxed"
                        style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
                      >
                        <div className="text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: 'var(--studio-ink-muted)' }}>
                          BLANC
                        </div>
                        I am ready on {brandInfo.name}. Tell me what you want to adjust in your strategy, ask me to rework any calendar post, or open any deliverable above directly.
                      </div>
                    ) : (
                      messages.map((m) => (
                        <div key={m.id} className={m.role === 'user' ? 'flex justify-end' : 'space-y-1'}>
                          {m.role === 'system' ? (
                            <div className="text-xs px-3 py-1.5 rounded-lg inline-block" style={{ backgroundColor: 'var(--studio-rail)', color: 'var(--studio-ink-muted)' }}>
                              {stripLongDashes(m.content)}
                            </div>
                          ) : (
                            <div
                              className="max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed"
                              style={
                                m.role === 'user'
                                  ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }
                                  : { backgroundColor: 'var(--studio-surface)', border: '1px solid var(--studio-border)' }
                              }
                            >
                              {m.role !== 'user' && (
                                <div className="text-[11px] font-semibold uppercase tracking-wider mb-1" style={{ color: 'var(--studio-ink-muted)' }}>
                                  BLANC
                                </div>
                              )}
                              <div className="whitespace-pre-wrap">{stripLongDashes(m.content)}</div>
                            </div>
                          )}
                        </div>
                      ))
                    )}

                    {chatSending && (
                      <div className="inline-flex items-center gap-2 text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> BLANC is reviewing and coordinating your team...
                      </div>
                    )}
                    <div ref={chatBottomRef} />
                  </div>
                </div>

                {renderChatComposer()}
              </div>
            ) : activeTab === 'strategy' ? (
              /* TAB 2: DESIGNED STRATEGY PRESENTATION & DOCUMENT */
              resolvedDeck ? (
                <StrategyDeckPresenter
                  brandId={brand.id}
                  brandName={brandInfo.name}
                  industry={brandInfo.industry}
                  sectorLabel={cartridge.label}
                  deck={resolvedDeck}
                  approved={Boolean(brand.strategyApproved)}
                  hasCalendar={postTasks.length > 0}
                  isBuildingCalendar={briefingPhase === 'calendar'}
                  onUpdateDeck={handleUpdateDeck}
                  onDiscussSlide={(slideTitle) => openChatWithScope(slideTitle)}
                  onApproveAndBuildCalendar={() => void runCalendarBriefing()}
                  onOpenCalendar={() => navigateTab('calendar')}
                />
              ) : (
                <div className="max-w-xl mx-auto py-16 px-6 text-center space-y-4">
                  <AlertTriangle className="w-8 h-8 mx-auto opacity-50" />
                  <h2 className="text-xl font-semibold">Strategy Presentation not built yet</h2>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                    Let BLANC brief Planner, Copywriter, Art Director, and QC Gate to build your 6-slide Strategy Presentation now.
                  </p>
                  <button
                    type="button"
                    onClick={() => void runStrategyBriefing()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-medium"
                    style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Brief Team &amp; Build Strategy
                  </button>
                </div>
              )
            ) : activeTab === 'calendar' ? (
              /* TAB 3: FULL-WIDTH TABULAR 2-WEEK CALENDAR */
              <StudioCalendarView
                brandName={brandInfo.name}
                postTasks={postTasks}
                isGenerating={briefingPhase === 'calendar'}
                error={calendarError}
                onOpenPost={handleOpenPost}
                onGenerateCalendar={() => void runCalendarBriefing()}
                onDiscussCalendar={() => openChatWithScope('2-Week Content Calendar')}
              />
            ) : activeTab === 'post' && activePostTask ? (
              /* TAB 4: FULL READABLE POST STUDIO */
              <StudioPostWorkbench
                brandId={brand.id}
                brandName={brandInfo.name}
                industry={brandInfo.industry}
                task={activePostTask}
                busy={postBusy}
                busyLabel={postBusyLabel}
                error={postError}
                onBackToCalendar={() => navigateTab('calendar')}
                onDraftCopy={(t) => void handleDraftCopy(t)}
                onGenerateVisual={(t) => void handleGenerateVisual(t)}
                onSaveEdit={(t, field, before, after) => void handleSavePostEdit(t, field, before, after)}
                onAskBlanc={(t) => openChatWithScope(t.title)}
                onApproveAndNext={handleApproveAndNextPost}
              />
            ) : activeTab === 'brain' ? (
              /* TAB 5: SPACIOUS LIVING BRAND BRAIN */
              <BrandBrainWorkspace
                brandId={brand.id}
                brandName={brandInfo.name}
                fallbackRules={brandInfo.aiKnowledgeBase || []}
              />
            ) : activeTab === 'performance' ? (
              /* TAB 6: NATIVE EDITORIAL PERFORMANCE VIEW */
              <StudioPerformanceView
                brand={brand}
                postTasks={postTasks}
                onOpenPost={handleOpenPost}
                onMarkPublished={handleMarkPublished}
                onOpenCalendar={() => navigateTab('calendar')}
              />
            ) : (
              /* TAB 7: NATIVE EDITORIAL TEAM & SETTINGS VIEW */
              <StudioSettingsView
                brand={brand}
                cartridge={cartridge}
                onSaveBrandInfo={handleSaveSettings}
                onDeleteBrand={handleDeleteCurrentBrand}
              />
            )}
          </main>

          {/* CONTEXTUAL BLANC SLIDE-OVER CHAT DRAWER (Accessible from Strategy, Calendar, Post, Brain!) */}
          {chatDrawerOpen && activeTab !== 'blanc' && (
            <aside
              className="w-96 max-w-full border-l flex flex-col shrink-0 shadow-xl"
              style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
            >
              <div className="px-4 py-3.5 border-b flex items-center justify-between gap-2" style={{ borderColor: 'var(--studio-border)' }}>
                <div className="min-w-0">
                  <div className="text-xs font-semibold">BLANC</div>
                  <div className="text-[11px] truncate" style={{ color: 'var(--studio-ink-muted)' }}>
                    {chatScopeLabel ? `Focused on: ${chatScopeLabel}` : 'Creative Director'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setChatDrawerOpen(false)}
                  className="p-1.5 rounded-lg border"
                  style={{ borderColor: 'var(--studio-border)' }}
                  aria-label="Close BLANC chat drawer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {messages.slice(-14).map((m) => (
                  <div key={m.id} className={m.role === 'user' ? 'flex justify-end' : ''}>
                    <div
                      className="max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap"
                      style={
                        m.role === 'user'
                          ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }
                          : { backgroundColor: 'var(--studio-bg)', border: '1px solid var(--studio-border)' }
                      }
                    >
                      {stripLongDashes(m.content)}
                    </div>
                  </div>
                ))}
                {chatSending && (
                  <div className="inline-flex items-center gap-1.5 text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> BLANC is working...
                  </div>
                )}
                <div ref={chatBottomRef} />
              </div>

              {renderChatComposer()}
            </aside>
          )}
        </div>
      </div>
    </div>
  )
}

export default function StudioPage() {
  return (
    <Suspense fallback={<div className="min-h-screen" style={{ backgroundColor: 'var(--studio-bg)' }} />}>
      <StudioInner />
    </Suspense>
  )
}
