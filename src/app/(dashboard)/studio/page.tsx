'use client'

import { postThreadId, postThreadMessages } from '@/lib/agents/post-thread'
import { AutonomySettings } from '@/components/studio/AutonomySettings'
import { baselineForEdit, captureUnconfirmedFactEdit, recordOwnerFeedback } from '@/lib/learning/owner-edits'
import { LearnedRulesPanel } from '@/components/studio/LearnedRulesPanel'
import { readOffers, selectedPrice, type Offer } from '@/lib/offers/catalog'
import { offerOnPost } from '@/lib/offers/checks'
import { applyPriceAnswerToOffer } from '@/lib/offers/remember'
import { activeAlertTexts, captureUneditedApproval } from '@/lib/agents/autonomy-rules'
import { CompetitorIntel } from '@/components/ui/CompetitorIntel'
import { BoostsView } from '@/components/studio/BoostsView'
import { InboxView } from '@/components/studio/InboxView'
import { AgentFyi } from '@/components/studio/AgentFyi'
import { appendOwnerFact, evidenceKey, findOperationalAlerts } from '@/lib/owner-facts'
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  ArrowLeft,
  MessageSquare,
  Inbox,
  Calendar,
  Brain,
  Send,
  Loader2,
  X,
  Sparkles,
  CalendarClock,
  Plug,
  FolderArchive,
  CheckSquare,
  Sun,
  Moon,
  Radar,
  CalendarPlus,
  Presentation,
  Palette,
  Settings,
  BarChart3,
  Plus,
  Trash2,
} from 'lucide-react'
import {
  useBrandStore,
  syncBrandsFromServer,
  type AgencySchedule,
  type BrandChatThread,
  type BrandData,
  type BrandInfo,
  type BrandVisualKit,
  type CalendarPost,
  type PendingApproval,
  type Strategy,
  type TrendRadarItem,
  type WorkspaceConnector,
} from '@/stores/brand'
import {
  flushBrandSync,
  subscribeSyncStatus,
  getSyncStatus,
  type SyncStatusSnapshot,
  getLastSavedBrand,
  isServerSyncEnabled,
} from '@/lib/sync/brandSync'
import { detectSectorCartridge } from '@/lib/sector-cartridges'
import { reconcilePillarWeights } from '@/lib/qc-gate'
import {
  applyTaskRevision,
  approveTask,
  getTaskPostId,
  reconcilePostTasks,
  spawnPostTasksFromCalendar,
  type AgencyTask,
  type SpecialistRole,
} from '@/lib/task-lifecycle'
import {
  generateFullMonthCalendarAction,
  generatePresentationStrategyAction,
  generateStudioPostDraftAction,
  generateTwoWeekSprintCalendarAction,
  ingestExistingStrategyAction,
  produceStage2PostAction,
  runBlancAgentAction,
  verifyPostAction,
  type LearnedInsightProposal,
  type StrategySlideDeck,
} from '@/actions/agencySuite'
import {
  displayPlatformName,
  getEffectivePublishEntry,
  isPublishAttemptSaved,
  localIsoDate,
  mergeCalendarPublishResult,
  normalizePublishPlatformKey,
  PUBLISH_CLIENT_TIMEOUT_MS,
  PUBLISH_SAVE_TIMEOUT_MS,
  restorePublishEntry,
} from '@/lib/publish-contract'
import { describeKeptPosts, mergeAgentCalendar, needsFreshCheck, type CalendarMergeResult } from '@/lib/agent-calendar-merge'
import { addPlannedPosts, nextFreeDate } from '@/lib/brand-merge'
import { useStudioTheme } from '@/hooks/useStudioTheme'
import { runStudioProduction } from '@/lib/studio-production-client'
import { ProductionQueue } from '@/lib/production-queue'
import { parallelCall } from '@/lib/parallel-call'
import { makePostPicture, usesPostPicture } from '@/lib/post-pictures'
import { imageProfile } from '@/lib/image-profile'
import { buildImageProfileAction } from '@/actions/agencySuite'
import { uploadPublishVisuals, type PublishVisual } from '@/lib/publish-media'
import type { ScheduledPost } from '@/lib/schedule-contract'
import { runPublishAttempt } from '@/lib/publish-attempt'
import { backfillCaptionsFromTasks, buildPostCopyPatch, composeCaption } from '@/lib/post-copy'
import {
  computePostTextFingerprint,
  getVerificationLabel,
  getVerificationStatus,
  markVerificationStale,
  reconcileVerificationResult,
} from '@/lib/verification-status'
import { findConflictingRule, type BrainRuleEntry } from '@/lib/brain-curator'
import { createBelief } from '@/actions/beliefs'
import { generateStaticVisual } from '@/actions/imageGen'
import { sanitizeObjectNoDashes, stripLongDashes } from '@/lib/text-hygiene'
import { withClientTimeout } from '@/lib/client-timeout'
import { TeamBriefingStage } from '@/components/studio/TeamBriefingStage'
import { StrategyDeckPresenter } from '@/components/studio/StrategyDeckPresenter'
import { StrategyForkStage } from '@/components/studio/StrategyForkStage'
import { VisualKitStage } from '@/components/studio/VisualKitStage'
import { StudioCalendarView } from '@/components/studio/StudioCalendarView'
import { Stage2ProductionModal, type PublishNoticeBanner } from '@/components/studio/Stage2ProductionModal'
import { StudioPostWorkbench } from '@/components/studio/StudioPostWorkbench'
import { BrandBrainWorkspace } from '@/components/studio/BrandBrainWorkspace'
import { TodayApprovalsView } from '@/components/studio/TodayApprovalsView'
import { SchedulesView } from '@/components/studio/SchedulesView'
import { isChannel } from '@/lib/channels/catalog'
import { ConnectorsMcpView } from '@/components/studio/ConnectorsMcpView'
import { ChatMessageBubble } from '@/components/studio/ChatMessageBubble'
import { StudioPerformanceView } from '@/components/studio/StudioPerformanceView'
import { SupportView } from '@/components/studio/SupportView'
import { BillingMessage } from '@/components/studio/BillingMessage'
import { BillingView, useBillingStatus } from '@/components/studio/BillingView'
import { StudioSettingsView } from '@/components/studio/StudioSettingsView'

type LiveWorkspaceTab = 'help' | 'billing' | 'boosts' | 'inbox' | 'calendar' | 'chat' | 'today' | 'schedules' | 'brain' | 'connectors' | 'onboarding' | 'post'
type OnboardingSubTab = 'fork' | 'strategy' | 'visual_kit' | 'calendar' | 'performance' | 'settings'

const emptySubscribe = () => () => {}

function defaultSchedules(brandName: string): AgencySchedule[] {
  return [
    {
      id: 'sch_monthly_cal',
      name: 'Monthly Content Calendar Drop',
      cadence: '20th of every month',
      owner: 'Planner + BLANC',
      nextRun: 'Paused (opt-in)',
      active: false,
      pipeline: 'Compile 30-day calendar -> Stage 1 Approval -> Stage 2 Production -> Publish',
      lastOutput: `Ready to enable when you want monthly calendars auto-queued for ${brandName}.`,
    },
    {
      id: 'sch_trend_3d',
      name: 'Automated Industry & Trend Research',
      cadence: 'Every 3 days',
      owner: 'Growth Intel + BLANC',
      nextRun: 'Paused (opt-in)',
      active: false,
      pipeline: 'Scan live web, competitors & verified Reel links -> Match Brand Brain -> Surface real angles',
      lastOutput: 'Toggle active whenever you want recurring 3-day market scans.',
    },
    {
      id: 'sch_comp_3d',
      name: 'Automated Competitor Study',
      cadence: 'Every 3 days',
      owner: 'Growth Intel + Verifier',
      nextRun: 'Paused (opt-in)',
      active: false,
      pipeline: 'Audit direct competitors and product launches -> Propose verified counter-angles',
      lastOutput: 'Paused by default until opted in.',
    },
    {
      id: 'sch_brain_weekly',
      name: '3D Brand Brain Consolidation',
      cadence: 'Every Sunday',
      owner: 'BLANC + Memory Curator',
      nextRun: 'Paused (opt-in)',
      active: false,
      pipeline: 'Synthesize approved posts, Slack @blanc notes & inline edits -> Propose permanent memory rules',
      lastOutput: 'Paused by default until opted in.',
    },
  ]
}

function defaultConnectors(): WorkspaceConnector[] {
  return [
    {
      id: 'conn_meta',
      name: 'Meta Graph API (Instagram & Facebook)',
      category: 'Publishing',
      connected: false,
      detail: 'Publish verified posts with up to 10 images to Instagram Business and Facebook Pages.',
    },
    {
      id: 'conn_linkedin',
      name: 'LinkedIn Profile',
      category: 'Publishing',
      connected: false,
      detail: 'Publish verified posts with up to 20 images to your personal LinkedIn profile.',
    },
    {
      id: 'conn_x',
      name: 'X API v2',
      category: 'Publishing',
      connected: false,
      detail: 'Not available yet. Copy the post and publish it on X yourself.',
    },
    {
      id: 'conn_slack',
      name: 'Slack @blanc Bot',
      category: 'Team Capture',
      connected: false,
      detail: 'Mention @blanc in Slack to propose a note for your Brand Brain. You approve it before it is used.',
    },
    {
      id: 'conn_mcp',
      name: 'BLANC Native MCP Server',
      category: 'AI Protocol',
      connected: false,
      detail: 'Let Claude or another MCP client read your brains and calendars, comment, and approve checked posts.',
    },
  ]
}

function buildDeckFromLegacyStrategy(brand: BrandData): StrategySlideDeck | null {
  if (brand.strategyDeck) {
    const clean = sanitizeObjectNoDashes(brand.strategyDeck)
    return { ...clean, pillars: reconcilePillarWeights(clean.pillars || []) }
  }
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
    : (brand.brandInfo?.platforms || ['LinkedIn', 'Instagram']).slice(0, 2).map((pName) => ({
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
        buckets: [
          { name: `${stripLongDashes(p.title)} Teardowns`, cadence: '3x / month', formats: ['Carousel', 'Text'], angle: 'Concrete operator breakdown' },
          { name: `${stripLongDashes(p.title)} Proof Cards`, cadence: '2x / month', formats: ['Static'], angle: `Direct proof from ${name}` },
        ],
      }))
    : [
        {
          title: 'Category Truth',
          ratio: '40%',
          summary: 'Expose real market friction with clear proof',
          buckets: [
            { name: 'Myth vs. Proof Audits', cadence: '3x / month', formats: ['Carousel'], angle: 'Contrast generic claims with hard facts' },
            { name: 'Zero-Fluff Benchmarks', cadence: '2x / month', formats: ['Static', 'Text'], angle: 'Single verifiable metric card' },
          ],
        },
        {
          title: 'Product Proof',
          ratio: '35%',
          summary: 'Show concrete outcomes with real examples',
          buckets: [
            { name: 'Live Workflow Crops', cadence: '3x / month', formats: ['Carousel'], angle: 'Step-by-step product proof' },
            { name: 'Customer Receipts', cadence: '2x / month', formats: ['Static'], angle: 'Real buyer trigger and result' },
          ],
        },
        {
          title: 'Founder Craft',
          ratio: '25%',
          summary: 'Behind the scenes decisions and clarity',
          buckets: [
            { name: 'Build Logs', cadence: '2x / month', formats: ['Text'], angle: 'Why we built a hard constraint' },
          ],
        },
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
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false)

  const {
    brands,
    activeBrandId,
    createBrand,
    setActiveBrand,
    setBrandInfo,
    setBrandInfoForBrand,
    setStrategy,
    setStrategyDeck,
    setStrategyApproved,
    setResearchVerified,
    setOnboardingStage,
    setVisualKit,
    setSchedules,
    setApprovals,
    setTrendRadar,
    setConnectors,
    addPostComment,
    setCalendarPhase,
    addSavedReelReference,
    addClaimBankItems,
    addInhibitedClaims,
    updateCalendarPostForBrand,
    setStrategyForBrand,
    setStrategyApprovedForBrand,
    setStrategyDeckForBrand,
    setOnboardingStageForBrand,
    setCalendarForBrand,
    setCalendarExpandedToMonthForBrand,
    setCalendarPhaseForBrand,
    setTrendRadarForBrand,
    setApprovalsForBrand,
    setSchedulesForBrand,
    setGrowthIntelDigestForBrand,
    setVisualKitForBrand,
    setAgencyTasksForBrand,
    upsertAgencyTaskForBrand,
    appendNiksMessageForBrand,
    addAiKnowledgeForBrand,
    removeAiKnowledgeForBrand,
    setCalendar,
    updateCalendarPost,
    addAiKnowledge,
    removeAiKnowledge,
    addRejectedBrainRule,
    setAgencyTasks,
    upsertAgencyTask,
    appendNiksMessage,
    createChatThreadForBrand,
    setActiveChatThreadForBrand,
    appendMessageToChatThread,
    deleteChatThreadForBrand,
    deleteBrand,
  } = useBrandStore()

  // Stark Monochrome theme: Default Pitch Black (#000000), 1-click Pure White (#FFFFFF)
  const [theme, setTheme] = useStudioTheme()
  const [activeTab, setActiveTab] = useState<LiveWorkspaceTab>(() => {
    const t = searchParams.get('tab')
    if (t === 'blanc') return 'calendar'
    if (t && ['calendar', 'chat', 'today', 'schedules', 'brain', 'connectors', 'onboarding', 'inbox', 'boosts', 'billing', 'help'].includes(t)) {
      return t as LiveWorkspaceTab
    }
    return 'calendar'
  })
  const [onboardingSubTab, setOnboardingSubTab] = useState<OnboardingSubTab>('strategy')
  const [activePostTaskId, setActivePostTaskId] = useState<string | null>(null)
  const [activeStage2PostId, setActiveStage2PostId] = useState<string | null>(null)
  const [producingPostIds, setProducingPostIds] = useState<string[]>([])
  const [verifyingPostIds, setVerifyingPostIds] = useState<string[]>([])
  const [stage2Publishing, setStage2Publishing] = useState(false)
  const [stage2PublishNotice, setStage2PublishNotice] = useState<PublishNoticeBanner | null>(null)
  const [stage2LearningNotice, setStage2LearningNotice] = useState<string | null>(null)
  const productionQueue = useRef(new ProductionQueue())
  const [bulkBrandId, setBulkBrandId] = useState<string | null>(null)
  const publishLocksRef = useRef<Set<string>>(new Set())
  const [scheduledPosts, setScheduledPosts] = useState<ScheduledPost[]>([])
  const [hydratingCloud, setHydratingCloud] = useState(true)
  const [storeHydrated, setStoreHydrated] = useState(() =>
    typeof window !== 'undefined' ? useBrandStore.persist.hasHydrated() : false
  )
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false)

  // Operational states
  const [briefingPhase, setBriefingPhase] = useState<'strategy' | 'calendar' | null>(null)
  const [briefingError, setBriefingError] = useState<string | null>(null)
  const [forkBusy, setForkBusy] = useState(false)
  const [forkError, setForkError] = useState<string | null>(null)
  const [postBusy, setPostBusy] = useState(false)
  const [postBusyLabel, setPostBusyLabel] = useState<'copy' | 'visual' | null>(null)
  const [postError, setPostError] = useState<string | null>(null)
  const [calendarError, setCalendarError] = useState<string | null>(null)
  const [expandingMonth, setExpandingMonth] = useState(false)
  const [runningScheduleId, setRunningScheduleId] = useState<string | null>(null)

  // Chat state
  const [chatInput, setChatInput] = useState('')
  const [chatSending, setChatSending] = useState(false)
  const [chatScopeLabel, setChatScopeLabel] = useState<string | null>(null)

  const autoKickoffRanRef = useRef<string | null>(null)
  const chatBottomRef = useRef<HTMLDivElement | null>(null)

  // Wait for IndexedDB Zustand persist hydration so direct navigation NEVER flashes "No brand selected"
  useEffect(() => {
    if (useBrandStore.persist.hasHydrated()) {
      setStoreHydrated(true)
      return
    }
    const unsubHydrate = useBrandStore.persist.onFinishHydration(() => {
      setStoreHydrated(true)
    })
    const safety = setTimeout(() => setStoreHydrated(true), 2500)
    return () => {
      clearTimeout(safety)
      unsubHydrate()
    }
  }, [])

  // Apply data-studio-theme on document root
  useEffect(() => {
    document.documentElement.setAttribute('data-studio-theme', theme)
  }, [theme])

  // Development-only QA fixture loader (?demo=1) for complete browser click-through verification
  useEffect(() => {
    if (!mounted || process.env.NODE_ENV !== 'development') return
    if (searchParams.get('demo') !== '1') return
    const demoId = 'brand_qa_gist'
    const forcedStage = searchParams.get('stage') as BrandData['onboardingStage'] | null

    if (brands[demoId]) {
      if (activeBrandId !== demoId) setActiveBrand(demoId)
      if (forcedStage && brands[demoId].onboardingStage !== forcedStage) {
        setOnboardingStage(forcedStage)
      }
      return
    }

    createBrand(demoId, {
      name: 'Gist',
      industry: 'B2B SaaS & Tech',
      website: 'https://trygist.app',
      primaryAudiences: ['Analysts', 'Product Managers', 'Consultants'],
      primaryGoals: ['Build high-trust organic demand'],
      tone: ['Direct', 'Credible', 'Observant'],
      communicationStyle: 'Short & Punchy',
      platforms: ['LinkedIn', 'Instagram', 'X'],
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
        {
          title: 'Source-Verified Proof',
          ratio: '35%',
          summary: 'Show real AI summary errors side-by-side with Gist exact source-sentence links',
          selected: true,
          buckets: [
            { name: 'AI Accuracy Breakdowns', cadence: '3x / month', formats: ['Screen Recording', 'Carousel'], angle: 'Real summary error vs. Gist clickable source link', selected: true },
            { name: 'Number-Check Proof Cards', cadence: '2x / month', formats: ['Static Proof Card'], angle: 'Auto number verification catching a wrong stat before a meeting', selected: true },
            { name: 'Public Benchmark Notes', cadence: '2x / month', formats: ['Text Post', 'Thread'], angle: 'Monthly accuracy test results including misses', selected: false },
          ],
        },
        {
          title: 'Faster Reading Workflows',
          ratio: '35%',
          summary: 'Show Double-Shift working inside real PDFs, Slack threads, and Mac apps without tab-switching',
          selected: true,
          buckets: [
            { name: '15-Second Workflow Screen Recordings', cadence: '3x / month', formats: ['Screen Recording', 'Short Video'], angle: 'Double-Shift inside PDFs, Notion, and Slack', selected: true },
            { name: 'Time-Saved Breakdowns', cadence: '2x / month', formats: ['Carousel', 'Static Proof Card'], angle: 'Daily copy-paste friction for analysts and PMs', selected: true },
            { name: 'Shortcut Tip Cards', cadence: '2x / month', formats: ['Static Proof Card'], angle: 'Mac power-user workflows', selected: false },
          ],
        },
        {
          title: 'Product & Engineering Notes',
          ratio: '30%',
          summary: 'Plain founder notes on why Gist enforces a 30-word cap and protects client confidentiality',
          selected: true,
          buckets: [
            { name: 'Design Decision Notes', cadence: '2x / month', formats: ['Text Post', 'Thread'], angle: 'Why a hard 30-word cap beats 400-word summaries', selected: true },
            { name: 'Privacy & Compliance Explainers', cadence: '2x / month', formats: ['Carousel', 'Text Post'], angle: 'How analysts verify confidential documents safely', selected: true },
          ],
        },
        {
          title: 'Customer Stories & Use Cases',
          ratio: 'Optional',
          summary: 'Real workflows from consultants, lawyers, and product managers using Gist before high-stakes calls',
          selected: false,
          buckets: [
            { name: 'Before-The-Meeting Workflows', cadence: '2x / month', formats: ['Carousel', 'Text Post'], angle: 'How an analyst preps a 60-page report in 4 minutes', selected: true },
            { name: 'Founder / User Clips', cadence: '2x / month', formats: ['Short Video'], angle: '20-second unscripted user quote on what Gist caught', selected: true },
          ],
        },
        {
          title: 'Reading & Research Habits',
          ratio: 'Optional',
          summary: 'Practical ways heavy readers process 20+ articles and PDFs a week without skimming past key facts',
          selected: false,
          buckets: [
            { name: 'Analyst Reading Playbooks', cadence: '2x / month', formats: ['Thread', 'Carousel'], angle: 'Concrete workflow for reading earnings calls or specs faster', selected: true },
            { name: 'Myth vs. Reality Notes', cadence: '2x / month', formats: ['Text Post'], angle: 'Why skimming summaries without citations backfires', selected: true },
          ],
        },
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
    setStrategyApproved(true)
    setVisualKit({
      logoName: 'gist-monogram.svg',
      logoPlacement: 'Bottom-right safe corner (24px margin)',
      productShots: [{ id: 'ps_1', name: 'gist-source-jump-ui.png' }],
      styleScreenshots: [{ id: 'ss_1', name: 'swiss-editorial-card-ref.png' }],
      directionMode: 'prompt',
      externalBrief: 'Stark Pitch Black & Pure White Swiss editorial grid. High-contrast typography, zero neon gradients, subtle hairline borders.',
      sampleVisualApproved: true,
    })
    const demoPosts = [
      { id: 'qa_p1', date: '2026-12-01', platform: 'LinkedIn', format: 'Carousel' as const, pillar: 'Proof Over Trust', bucketName: 'Hallucination Autopsies', topic: 'Why 45% of AI News Summaries Fail Fact Checks', psychTrigger: 'Credibility anxiety before a client meeting', usageStory: 'Side-by-side comparison showing a wrong stat caught by Gist auto number check.' },
      { id: 'qa_p2', date: '2026-12-03', platform: 'Instagram', format: 'Static' as const, pillar: 'Death To Copy-Paste Tax', bucketName: '3-Second Workflow Crops', topic: 'Stop Leaving Your Document To Summarize It', psychTrigger: 'Workflow friction from tab switching', usageStory: 'Minimal Mac UI card showing Double-Shift highlighting a PDF paragraph.' },
      { id: 'qa_p3', date: '2026-12-05', platform: 'LinkedIn', format: 'Text' as const, pillar: 'Quiet Craft', bucketName: 'Constraint Engineering', topic: 'Why We Built A Hard 30-Word Cap Into Gist', psychTrigger: 'Fatigue from bloated AI walls of text', usageStory: 'Founder breakdown of layered expansion vs. rambling summaries.' },
      { id: 'qa_p4', date: '2026-12-08', platform: 'Instagram', format: 'Carousel' as const, pillar: 'Proof Over Trust', bucketName: 'Number-Check Receipts', topic: 'One Click Back To The Exact Source Sentence', psychTrigger: 'Desire to say I checked with total confidence', usageStory: '3-slide editorial teardown of tappable source links.' },
      { id: 'qa_p5', date: '2026-12-10', platform: 'X', format: 'Thread' as const, pillar: 'Quiet Craft', bucketName: 'Local-First Privacy Notes', topic: 'Why Enterprise Readers Refuse Browser Extension Summarizers', psychTrigger: 'Compliance fear around confidential client decks', usageStory: 'Crisp 4-tweet breakdown of zero-retention verification.' },
      { id: 'qa_p6', date: '2026-12-12', platform: 'LinkedIn', format: 'Static' as const, pillar: 'Death To Copy-Paste Tax', bucketName: 'Tab-Tax Math', topic: 'The Hidden 42-Minute Daily Copy-Paste Tax', psychTrigger: 'Operational waste across PDFs and Slack', usageStory: 'Minimalist monochrome receipt comparing copy-paste vs. Double-Shift.' },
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
        visualDirective: 'Stark monochrome Swiss-grid carousel slide showing a highlighted source sentence connected by a crisp hairline to a 30-word verified summary card.',
      },
      status: 'needs_review',
    }
    setAgencyTasks(spawned)
    setSchedules(defaultSchedules('Gist'))
    setConnectors(defaultConnectors())
    setTrendRadar([])
    setApprovals([
      {
        id: 'app_post_1',
        kind: 'Post Sign-Off',
        title: 'Approve Dec 01 LinkedIn Carousel: Why 45% of AI News Summaries Fail Fact Checks',
        detail: 'Copywriter drafted full copy and QC Gate passed verification. Zero auto-approval enabled; awaiting your click.',
        actionType: 'post',
        refId: spawned[0].id,
        resolved: false,
      },
      {
        id: 'app_belief_1',
        kind: '3D Brand Brain',
        title: 'Lock new rule: Always pair every stat claim with a visible source-link callout',
        detail: 'Proposed by BLANC after Strategy Presentation calibration.',
        actionType: 'belief',
        statement: 'Always pair every stat claim with a visible source-link callout.',
        resolved: false,
      },
      {
        id: 'app_trend_1',
        kind: '3-Day Trend Radar',
        title: 'Add reactive slot: Raw proof screenshots beating polished infographics 2.4x on X',
        detail: 'Captured by automated 3-day Researcher scan across X and Reddit.',
        actionType: 'trend_slot',
        resolved: false,
      },
    ])
    setOnboardingStage(forcedStage || 'live')
    appendNiksMessage({
      id: 'qa_welcome',
      mode: 'normal',
      role: 'niks',
      deskLabel: 'BLANC',
      content: 'Onboarding is complete and archived under Onboarding in the left rail. Your 3D Volumetric Brand Brain, Calendar Squares, Slack @blanc listener, and Native MCP Server are live. Click any calendar square to drop a Minor/Major comment or approve, or click Complete Full-Month Calendar below.',
      createdAt: new Date().toISOString(),
    })
  }, [
    mounted,
    searchParams,
    brands,
    activeBrandId,
    createBrand,
    setActiveBrand,
    setResearchVerified,
    setStrategyDeck,
    setStrategy,
    setStrategyApproved,
    setVisualKit,
    setCalendar,
    setAgencyTasks,
    setSchedules,
    setConnectors,
    setTrendRadar,
    setApprovals,
    setOnboardingStage,
    appendNiksMessage,
  ])

  const billing = useBillingStatus(activeBrandId)
  const [inboxBrand, setInboxBrand] = useState<string | null>(null)
  useEffect(() => {
    if (!activeBrandId) return
    const controller = new AbortController()
    const query = new URLSearchParams({ brandId: activeBrandId, mode: 'capability' })
    void fetch('/api/inbox?' + query, { signal: controller.signal }).then(response => {
      if (!controller.signal.aborted) setInboxBrand(response.ok ? activeBrandId : null)
    }).catch(() => undefined)
    return () => controller.abort()
  }, [activeBrandId])
  const inboxAvailable = Boolean(activeBrandId && inboxBrand === activeBrandId)
  const [boostsBrand, setBoostsBrand] = useState<string | null>(null)
  useEffect(() => {
    if (!activeBrandId) return
    const controller = new AbortController()
    const query = new URLSearchParams({ brandId: activeBrandId, mode: 'capability' })
    void fetch('/api/boosts?' + query, { signal: controller.signal }).then(response => response.ok ? response.json() : null)
      .then(result => {
        if (!controller.signal.aborted) setBoostsBrand(result?.enabled ? activeBrandId : null)
      }).catch(() => undefined)
    return () => controller.abort()
  }, [activeBrandId])
  const boostsAvailable = Boolean(activeBrandId && boostsBrand === activeBrandId)

  const [syncSnap, setSyncSnap] = useState<SyncStatusSnapshot>(() => getSyncStatus())

  // Pull cloud brands on mount, honor explicit ?brandId= URL lock, and keep sync badge live (with 6s timeout guard so loader NEVER hangs)
  useEffect(() => {
    const unsub = subscribeSyncStatus(setSyncSnap)
    let cancelled = false
    const urlBrandId = searchParams.get('brandId')
    if (urlBrandId && useBrandStore.getState().brands[urlBrandId]) {
      setActiveBrand(urlBrandId)
    }
    const hydrateTimer = setTimeout(() => {
      if (!cancelled) setHydratingCloud(false)
    }, 6000)
    syncBrandsFromServer()
      .then(() => {
        if (cancelled) return
        const latest = useBrandStore.getState()
        if (urlBrandId && latest.brands[urlBrandId]) {
          setActiveBrand(urlBrandId)
        }
      })
      .catch(() => {})
      .finally(() => {
        clearTimeout(hydrateTimer)
        if (!cancelled) setHydratingCloud(false)
      })
    return () => {
      cancelled = true
      clearTimeout(hydrateTimer)
      unsub()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keep activeBrandId locked in URL (?brandId=...) so direct browser Refresh NEVER loses or switches brand
  useEffect(() => {
    if (!mounted) return
    const urlBrandId = searchParams.get('brandId')
    if (urlBrandId && brands[urlBrandId] && activeBrandId !== urlBrandId) {
      setActiveBrand(urlBrandId)
      return
    }
    if (!urlBrandId && !activeBrandId && !hydratingCloud) {
      const firstId = Object.keys(brands)[0]
      if (firstId) setActiveBrand(firstId)
      return
    }
    if (activeBrandId && brands[activeBrandId] && typeof window !== 'undefined' && window.location.pathname === '/studio') {
      const sp = new URLSearchParams(window.location.search)
      if (sp.get('brandId') !== activeBrandId && !urlBrandId) {
        sp.set('brandId', activeBrandId)
        window.history.replaceState(null, '', `${window.location.pathname}?${sp.toString()}`)
      }
    }
  }, [mounted, hydratingCloud, activeBrandId, brands, searchParams, setActiveBrand])

  // Immediately honor ?brandId= on render frame #1 so ZERO previous-brand content ever flashes across switches!
  const urlBrandParam = searchParams.get('brandId')
  const effectiveBrandId = urlBrandParam
    ? (brands[urlBrandParam] ? urlBrandParam : null)
    : activeBrandId
  const brand = effectiveBrandId ? brands[effectiveBrandId] : null
  const linkedPostId = searchParams.get('postId')
  const openedLink = useRef<string | null>(null)
  useEffect(() => {
    if (!brand || !linkedPostId || searchParams.get('brandId') !== brand.id) return
    const post = brand.calendar?.find(p => p.id === linkedPostId)
    if (!post || openedLink.current === brand.id + ':' + linkedPostId) return
    openedLink.current = brand.id + ':' + linkedPostId
    const thread = postThreadId(post.id)
    if (brand.chatThreads?.some(t => t.id === thread)) setActiveChatThreadForBrand(brand.id, thread)
    else createChatThreadForBrand(brand.id, {
      id: thread, title: post.topic,
      initialMessages: postThreadMessages(post, !!brand.agencyTasks?.some(t => t.status === 'approved' && getTaskPostId(t) === post.id)),
    })
  }, [brand, linkedPostId, searchParams, createChatThreadForBrand, setActiveChatThreadForBrand])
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

  const effectiveStage = useMemo<NonNullable<BrandData['onboardingStage']>>(() => {
    if (!brand) return 'fork'
    const urlTab = searchParams.get('tab')
    const returningFromOAuth =
      urlTab === 'connectors' ||
      Boolean(searchParams.get('meta')) ||
      Boolean(searchParams.get('meta_error')) ||
      Boolean(searchParams.get('linkedin')) ||
      Boolean(searchParams.get('li_error'))
    if (returningFromOAuth && (brand.onboardingStage === 'live' || postTasks.length > 0 || Boolean(resolvedDeck))) {
      return 'live'
    }
    if (brand.onboardingStage) return brand.onboardingStage
    if (brand.strategyApproved && postTasks.length > 0) return 'live'
    if (resolvedDeck) return 'strategy'
    return 'fork'
  }, [brand, postTasks.length, resolvedDeck, searchParams])

  const schedules = useMemo(
    () => (brand?.schedules?.length ? brand.schedules : defaultSchedules(brandInfo?.name || 'Brand')),
    [brand?.schedules, brandInfo?.name]
  )
  const connectors = useMemo(
    () => {
      const defaults = defaultConnectors()
      if (!brand?.connectors?.length) return defaults
      // Saved brands keep their connection state, but always show today's honest wording
      return brand.connectors.map((c) => {
        const current = defaults.find((d) => d.id === c.id)
        return current ? { ...c, name: current.name, detail: current.detail } : c
      })
    },
    [brand?.connectors]
  )
  const trendRadar = useMemo<TrendRadarItem[]>(
    () => (brand?.trendRadar?.length ? brand.trendRadar : []),
    [brand?.trendRadar]
  )
  const approvals = useMemo<PendingApproval[]>(() => brand?.approvals || [], [brand?.approvals])
  const unifiedApprovals = useMemo<PendingApproval[]>(() => {
    const explicit = approvals
    const existingRefIds = new Set(explicit.filter((a) => a.refId).map((a) => a.refId as string))
    const approvedTaskIds = new Set(postTasks.filter((t) => t.status === 'approved').map((t) => String(t.payload?.postId || t.id)))
    const pendingPosts: PendingApproval[] = (brand?.calendar || [])
      .filter((p) => (p.stage2Ready || Boolean(p.outerCaption)) && !approvedTaskIds.has(p.id) && !existingRefIds.has(p.id))
      .map((p) => {
        const verifStatus = getVerificationStatus(p)
        const isBlocked = verifStatus !== 'passed'
        const issueCount = p.verificationReport?.issues.length || 0
        return {
          id: `post_signoff_${p.id}`,
          kind: `${p.platform} ${p.format}`,
          title: `${p.date}: ${p.topic}`,
          detail: isBlocked
            ? `${getVerificationLabel(verifStatus, issueCount)}. Open this post and run verification before approving.`
            : (p.outerCaption || p.conceptSummary || 'Draft ready for founder sign-off.').slice(0, 180),
          actionType: 'post' as const,
          refId: p.id,
          blockedByVerification: isBlocked,
          resolved: false,
        }
      })
    return [...explicit, ...pendingPosts]
  }, [approvals, brand?.calendar, postTasks])

  // Keep postTasks hydrated into agencyTasks if calendar existed from legacy store
  useEffect(() => {
    if (!brand || !brand.calendar?.length) return
    const hasPostTasks = (brand.agencyTasks || []).some((t) => t.stage === 'copy' || t.stage === 'visual')
    if (!hasPostTasks) {
      const spawned = spawnPostTasksFromCalendar(brand.id, brand.calendar, 10)
      setAgencyTasks([...(brand.agencyTasks || []), ...spawned])
      return
    }
    const backfilled = backfillCaptionsFromTasks(brand.calendar, brand.agencyTasks || [])
    if (backfilled) setCalendarForBrand(brand.id, backfilled)
  }, [brand, setAgencyTasks, setCalendarForBrand])

  // What BLANC will publish later, or tried to, for this brand
  const scheduleBrandId = brand?.id
  useEffect(() => {
    if (!scheduleBrandId) return
    let active = true
    fetch(`/api/schedule?brandId=${encodeURIComponent(scheduleBrandId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => active && setScheduledPosts(json?.items || []))
      .catch(() => {})
    return () => {
      active = false
    }
  }, [scheduleBrandId])

  /**
   * Write back a calendar an AI call built from a snapshot, keeping everything that happened meanwhile:
   * posts published, edits, approvals, drafts, visuals and version history.
   */
  const applyAgentCalendar = useCallback(
    (targetBrandId: string, base: CalendarPost[], agentCalendar: CalendarPost[]): CalendarMergeResult => {
      const live = useBrandStore.getState().brands[targetBrandId]
      const merged = mergeAgentCalendar({ base, agent: agentCalendar, live: live?.calendar || [] })
      setCalendarForBrand(targetBrandId, merged.calendar)
      setAgencyTasksForBrand(
        targetBrandId,
        reconcilePostTasks(targetBrandId, live?.agencyTasks || [], merged.calendar, merged.removedIds)
      )
      return merged
    },
    [setCalendarForBrand, setAgencyTasksForBrand]
  )

  const runStrategyBriefing = useCallback(async () => {
    if (!brand || !brandInfo) return
    const targetBrandId = brand.id
    const targetBrandInfo = brandInfo
    const targetResearch = brand.researchData
    setBriefingPhase('strategy')
    setBriefingError(null)
    try {
      const res = await Promise.race([
        parallelCall<Awaited<ReturnType<typeof generatePresentationStrategyAction>>>('/api/studio/run', 'generatePresentationStrategyAction', targetBrandId, targetBrandInfo, targetResearch),
        new Promise<{ success: false; error: string }>((resolve) =>
          setTimeout(() => resolve({ success: false, error: 'The strategy took longer than 5 minutes. Click Retry to run it again.' }), BRIEFING_WAIT_MS)
        ),
      ])
      if (!res.success || !('data' in res) || !res.data) {
        if (useBrandStore.getState().activeBrandId === targetBrandId) {
          setBriefingError(res.error || 'Could not prepare your Strategy Presentation. Please retry.')
        }
        return
      }
      const reconciledDeck: StrategySlideDeck = sanitizeObjectNoDashes({
        ...res.data.deck,
        pillars: reconcilePillarWeights(res.data.deck.pillars || []),
      })
      setStrategyDeckForBrand(targetBrandId, reconciledDeck)
      setStrategyForBrand(targetBrandId, res.data.strategy)
      setStrategyApprovedForBrand(targetBrandId, false)
      setOnboardingStageForBrand(targetBrandId, 'strategy')
      appendNiksMessageForBrand(targetBrandId, {
        id: `blanc_strat_${Date.now()}`,
        mode: 'normal',
        role: 'niks',
        deskLabel: 'BLANC',
        content: `I have briefed Planner, Copywriter, Art Director, and QC Gate on ${targetBrandInfo.name}. Your 6-slide Strategy Presentation with Content Pillars and Content Buckets is ready.`,
        createdAt: new Date().toISOString(),
      })
      await flushBrandSync(useBrandStore.getState().brands).catch(() => {})
      if (useBrandStore.getState().activeBrandId === targetBrandId) {
        setBriefingPhase(null)
      }
    } catch (err) {
      if (useBrandStore.getState().activeBrandId === targetBrandId) {
        setBriefingError(stripLongDashes(err instanceof Error ? err.message : 'Strategy briefing failed.'))
      }
    }
  }, [brand, brandInfo, setStrategyDeckForBrand, setStrategyForBrand, setStrategyApprovedForBrand, setOnboardingStageForBrand, appendNiksMessageForBrand])

  const runCalendarBriefing = useCallback(async () => {
    if (!brand || !brandInfo) return
    const targetBrandId = brand.id
    const targetBrandInfo = brandInfo
    const targetDeck = resolvedDeck
    const targetStage = effectiveStage
    const baseCalendar = useBrandStore.getState().brands[targetBrandId]?.calendar || []
    const strategyToUse: Strategy = brand.strategy || {
      oneLineStrategy: targetDeck?.northStar || targetBrandInfo.usp || '',
      targetAudience: targetDeck?.coreIcps.map((i) => `${i.name}: ${i.pain}`).join(' | ') || '',
      persona: targetDeck?.toneTraits.join(', ') || 'Direct and credible',
      coreNarratives: targetDeck?.narrativeAngle || '',
    }

    setStrategyApprovedForBrand(targetBrandId, true)
    setBriefingPhase('calendar')
    setBriefingError(null)
    setCalendarError(null)

    try {
      // Strip heavy uploaded docs before sending to Server Action so payload stays tiny
      const lightBrandInfo: BrandInfo = {
        ...targetBrandInfo,
        uploadedDocs: undefined,
      }
      const res = await Promise.race([
        parallelCall<Awaited<ReturnType<typeof generateTwoWeekSprintCalendarAction>>>('/api/studio/run', 'generateTwoWeekSprintCalendarAction', targetBrandId, lightBrandInfo, strategyToUse, targetDeck),
        new Promise<{ success: false; error: string }>((resolve) =>
          setTimeout(() => resolve({ success: false, error: 'The calendar took longer than 5 minutes. Click Retry to run it again.' }), BRIEFING_WAIT_MS)
        ),
      ])
      if (!res.success || !('data' in res) || !res.data || res.data.length === 0) {
        const msg = res.error || 'Planner could not build the calendar. Please retry.'
        if (useBrandStore.getState().activeBrandId === targetBrandId) {
          setBriefingError(msg)
          setCalendarError(msg)
        }
        return
      }
      const posts = res.data
      const kept = describeKeptPosts(applyAgentCalendar(targetBrandId, baseCalendar, posts))
      if (targetStage !== 'live') setOnboardingStageForBrand(targetBrandId, 'calendar')

      appendNiksMessageForBrand(targetBrandId, {
        id: `blanc_cal_${Date.now()}`,
        mode: 'normal',
        role: 'niks',
        deskLabel: 'BLANC',
        content: `Planner has built your Calendar Squares (${posts.length} posts) with zero auto-approvals. Click any date square to inspect, comment, or approve.${kept ? ` ${kept}` : ''}`,
        createdAt: new Date().toISOString(),
      })
      await flushBrandSync(useBrandStore.getState().brands).catch(() => {})
      if (useBrandStore.getState().activeBrandId === targetBrandId) {
        setBriefingPhase(null)
      }
    } catch (err) {
      const msg = stripLongDashes(err instanceof Error ? err.message : 'Calendar generation failed.')
      if (useBrandStore.getState().activeBrandId === targetBrandId) {
        setBriefingError(msg)
        setCalendarError(msg)
      }
    }
  }, [brand, brandInfo, resolvedDeck, effectiveStage, setStrategyApprovedForBrand, applyAgentCalendar, setOnboardingStageForBrand, appendNiksMessageForBrand])

  // Honor ?kickoff=fork or ?kickoff=briefing ONLY for brand-new brands, then strip stale ?kickoff= from URL immediately
  useEffect(() => {
    if (!mounted || !brand || !brandInfo) return
    const kickoff = searchParams.get('kickoff')
    if (!kickoff) return
    if (kickoff === 'fork' && autoKickoffRanRef.current !== `${brand.id}_fork`) {
      autoKickoffRanRef.current = `${brand.id}_fork`
      if (!resolvedDeck && !(brand.calendar && brand.calendar.length > 0)) {
        setOnboardingStage('fork')
      }
    } else if (kickoff === 'briefing' && !resolvedDeck && autoKickoffRanRef.current !== brand.id) {
      autoKickoffRanRef.current = brand.id
      void runStrategyBriefing()
    }
    // Strip stale kickoff param from URL so future reloads / OAuth redirects never bounce back to fork
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search)
      if (sp.has('kickoff')) {
        sp.delete('kickoff')
        sp.set('brandId', brand.id)
        window.history.replaceState(null, '', `${window.location.pathname}?${sp.toString()}`)
      }
    }
  }, [mounted, brand, brandInfo, searchParams, resolvedDeck, setOnboardingStage, runStrategyBriefing])

  // Clear transient briefing/modal states immediately whenever switching brands so zero stale UI bleeds across brands
  useEffect(() => {
    setBriefingPhase(null)
    setBriefingError(null)
    setActiveStage2PostId(null)
    setStage2Publishing(false)
    setStage2PublishNotice(null)
    setStage2LearningNotice(null)
    setChatScopeLabel(null)
  }, [activeBrandId])

  // Scroll BLANC chat smoothly when messages arrive
  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [brand?.niksMessages?.length, chatSending])

  if (!mounted || !storeHydrated || (hydratingCloud && !brand)) {
    return (
      <div
        data-studio-theme={theme}
        className="min-h-screen flex items-center justify-center p-6"
        style={{ backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink)' }}
      >
        <div className="inline-flex items-center gap-2 text-xs font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
          <Loader2 className="w-4 h-4 animate-spin" /> Loading your BLANC workspace...
        </div>
      </div>
    )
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
              className="px-4 py-2 rounded-xl text-xs font-semibold"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
            >
              Guided Brand Kickoff
            </button>
          </div>
        </div>
      </div>
    )
  }

  const activePostTask = postTasks.find((t) => t.id === activePostTaskId) || postTasks[0] || null
  const legacyMessages = brand.niksMessages || []
  const chatThreads: BrandChatThread[] =
    brand.chatThreads && brand.chatThreads.length > 0
      ? brand.chatThreads
      : legacyMessages.length > 0
        ? [
            {
              id: 'legacy_main',
              title: legacyMessages.find((m) => m.role === 'user')?.content?.slice(0, 44) || 'BLANC Thread',
              messages: legacyMessages,
              createdAt: legacyMessages[0]?.createdAt || new Date().toISOString(),
              updatedAt: legacyMessages[legacyMessages.length - 1]?.createdAt || new Date().toISOString(),
            },
          ]
        : []
  const activeChatThread =
    chatThreads.find((t) => t.id === brand.activeChatThreadId) || chatThreads[0] || null
  const messages = activeChatThread ? activeChatThread.messages : legacyMessages
  const pendingApprovalCount = unifiedApprovals.filter((a) => !a.resolved).length
  const unapprovedPostsCount = postTasks.filter((t) => t.status !== 'approved').length

  const handleOpenPost = (taskId: string) => {
    setActivePostTaskId(taskId)
    setPostError(null)
    setActiveTab('post')
  }

  const handleUpdateDeck = (nextDeck: StrategySlideDeck, summary: string, explicitBrandId?: string) => {
    const targetBrandId = explicitBrandId || brand.id
    const targetBrand = useBrandStore.getState().brands[targetBrandId] || brand
    const cleanDeck = sanitizeObjectNoDashes({
      ...nextDeck,
      pillars: reconcilePillarWeights(nextDeck.pillars || []),
    })
    setStrategyDeckForBrand(targetBrandId, cleanDeck)
    const updatedStrategy: Strategy = sanitizeObjectNoDashes({
      ...(targetBrand.strategy || { targetAudience: '', persona: '', coreNarratives: '' }),
      oneLineStrategy: cleanDeck.northStar,
      targetAudience: cleanDeck.coreIcps.map((i) => `${i.name}: ${i.pain} (Trigger: ${i.trigger})`).join(' | '),
      persona: `${cleanDeck.toneTraits.join(', ')}. Example: "${cleanDeck.sampleGoodLine}". Avoid: ${cleanDeck.bannedWords.join(', ')}.`,
      coreNarratives: `${cleanDeck.narrativeAngle} Pillars: ${cleanDeck.pillars.map((p) => `${p.title} (${p.ratio}): ${p.summary}`).join(' | ')}`,
      competitorAnalysis: `Competitors do: ${cleanDeck.competitorsDo.join('; ')}. We do: ${cleanDeck.weDo.join('; ')}.`,
      pillars: cleanDeck.pillars.map((p) => ({ title: p.title, val: p.ratio })),
      lastRefreshed: new Date().toISOString(),
    })
    setStrategyForBrand(targetBrandId, updatedStrategy)
    appendNiksMessageForBrand(targetBrandId, {
      id: `sys_deck_${Date.now()}`,
      mode: 'normal',
      role: 'system',
      content: stripLongDashes(summary),
      createdAt: new Date().toISOString(),
    })
    if (/global correction/i.test(summary)) {
      const currentCal = useBrandStore.getState().brands[targetBrandId]?.calendar || []
      for (const p of currentCal) {
        if (needsFreshCheck(p)) {
          updateCalendarPostForBrand(targetBrandId, p.id, {
            qcPassed: false,
            verificationReport: markVerificationStale(p.verificationReport),
          })
        }
      }
    }
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const handleSubmitExistingStrategy = async (rawText: string, mode: 'exact' | 'discuss') => {
    const targetBrandId = brand.id
    const targetBrandInfo = brandInfo
    setForkBusy(true)
    setForkError(null)
    try {
      const res = await withClientTimeout(
        ingestExistingStrategyAction({
          brandId: targetBrandId,
          brandInfo: targetBrandInfo,
          rawStrategyText: rawText,
          mode,
        }),
        60000,
        'Strategy review timed out after 60s. Please retry.'
      )
      if (!res.success || !res.data) {
        if (useBrandStore.getState().activeBrandId === targetBrandId) {
          setForkError(res.error || 'Could not ingest your strategy right now.')
        }
        return
      }
      const cleanDeck: StrategySlideDeck = sanitizeObjectNoDashes({
        ...res.data.deck,
        pillars: reconcilePillarWeights(res.data.deck.pillars || []),
      })
      setStrategyDeckForBrand(targetBrandId, cleanDeck)
      setStrategyForBrand(targetBrandId, res.data.strategy)
      appendNiksMessageForBrand(targetBrandId, {
        id: `blanc_ingest_${Date.now()}`,
        mode: 'normal',
        role: 'niks',
        deskLabel: 'BLANC',
        content: res.data.blancNote,
        createdAt: new Date().toISOString(),
      })
      if (mode === 'exact') {
        setStrategyApprovedForBrand(targetBrandId, true)
        setOnboardingStageForBrand(targetBrandId, 'visual_kit')
      } else {
        setStrategyApprovedForBrand(targetBrandId, false)
        setOnboardingStageForBrand(targetBrandId, 'strategy')
        if (useBrandStore.getState().activeBrandId === targetBrandId) {
          setChatDrawerOpen(true)
        }
      }
      await flushBrandSync(useBrandStore.getState().brands).catch(() => {})
    } finally {
      setForkBusy(false)
    }
  }

  const isProducingBatch = bulkBrandId === brand.id

  const handleSaveVisualKit = async (kit: BrandVisualKit) => {
    const targetBrandId = brand.id
    setVisualKitForBrand(targetBrandId, sanitizeObjectNoDashes(kit))
    const result = await buildImageProfileAction(targetBrandId, brandInfo, kit).catch(() => null)
    useBrandStore.setState(state => {
      const live = state.brands[targetBrandId]
      if (!live?.brandInfo) return state
      return { brands: { ...state.brands, [targetBrandId]: {
        ...live, brandInfo: { ...live.brandInfo, imageProfile: result?.success ? result.profile : imageProfile(live.brandInfo, kit),
          visualDirective: kit.externalBrief || live.brandInfo.visualDirective },
      } } }
    })
    if (postTasks.length === 0) {
      await runCalendarBriefing()
    } else if (effectiveStage !== 'live') {
      setOnboardingStageForBrand(targetBrandId, 'calendar')
    } else {
      setActiveTab('calendar')
    }
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const handleApproveCalendarLaunch = () => {
    setOnboardingStage('live')
    if (!brand.schedules?.length) setSchedules(defaultSchedules(brandInfo.name))
    if (!brand.connectors?.length) setConnectors(defaultConnectors())
    setActiveTab('calendar')
    appendNiksMessage({
      id: `blanc_launch_${Date.now()}`,
      mode: 'normal',
      role: 'niks',
      deskLabel: 'BLANC',
      content: `Onboarding is now locked and archived under Onboarding in your left rail. Your Calendar is your home command center and runs autonomously. Start a new chat anytime under Chats in the left panel.`,
      createdAt: new Date().toISOString(),
    })
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const handleExpandFullMonth = async () => {
    if (expandingMonth) return
    const targetBrandId = brand.id
    const targetBrandInfo = brandInfo
    const targetBrand = useBrandStore.getState().brands[targetBrandId] || brand
    const targetDeck = buildDeckFromLegacyStrategy(targetBrand) || resolvedDeck
    setExpandingMonth(true)
    setCalendarError(null)
    try {
      const strategyToUse: Strategy = targetBrand.strategy || {
        oneLineStrategy: targetDeck?.northStar || targetBrandInfo.usp || '',
        targetAudience: '',
        persona: 'Direct and verifiable',
        coreNarratives: targetDeck?.narrativeAngle || '',
      }
      const res = await withClientTimeout(
        parallelCall<Awaited<ReturnType<typeof generateFullMonthCalendarAction>>>('/api/studio/run', 'generateFullMonthCalendarAction', targetBrandId, targetBrandInfo, strategyToUse, targetDeck),
        BRIEFING_WAIT_MS,
        'The full month took longer than 5 minutes. Nothing was changed. Please retry.'
      )
      if (!res.success || !res.data?.length) {
        throw new Error(res.error || 'Planner could not build the full month. Nothing was changed. Please retry.')
      }
      const liveBrand = useBrandStore.getState().brands[targetBrandId] || targetBrand
      const { calendar, added } = addPlannedPosts(liveBrand.calendar || [], res.data, localIsoDate())
      setCalendarForBrand(targetBrandId, calendar)
      setAgencyTasksForBrand(targetBrandId, reconcilePostTasks(targetBrandId, liveBrand.agencyTasks || [], calendar, []))
      setCalendarExpandedToMonthForBrand(targetBrandId, true)
      appendNiksMessageForBrand(targetBrandId, {
        id: `blanc_fullmonth_${Date.now()}`,
        mode: 'normal',
        role: 'niks',
        deskLabel: 'BLANC',
        content: `I added ${added.length} new ${added.length === 1 ? 'post' : 'posts'} to your month. Everything already in your calendar is unchanged, and nothing was auto-approved.`,
        createdAt: new Date().toISOString(),
      })
      void flushBrandSync(useBrandStore.getState().brands)
    } catch (err) {
      if (useBrandStore.getState().activeBrandId === targetBrandId) {
        setCalendarError(err instanceof Error ? err.message : 'Could not expand full-month calendar right now.')
      }
    } finally {
      setExpandingMonth(false)
    }
  }

  const handleRunTrendScan = () => setActiveTab('today')

  const handleUpdatePostSlot = (postId: string, patch: Partial<CalendarPost>, editSummary?: string) => {
    const cleanPatch = sanitizeObjectNoDashes(patch)
    if (Object.hasOwn(patch, 'reel')) cleanPatch.reel = patch.reel
    const before = (useBrandStore.getState().brands[brand.id]?.calendar || []).find((p) => p.id === postId)
    // Platform and format rules are part of the check, so changing either needs a fresh one
    const rulesChanged =
      Boolean(before && needsFreshCheck(before)) &&
      ((cleanPatch.platform !== undefined && cleanPatch.platform !== before?.platform) ||
        (cleanPatch.format !== undefined && cleanPatch.format !== before?.format))
    const baseline = baselineForEdit(before, cleanPatch)
    updateCalendarPost(postId, {
      ...cleanPatch,
      ...(baseline ? { draftEditBaseline: baseline } : {}),
      ...(rulesChanged ? { qcPassed: false, verificationReport: markVerificationStale(before?.verificationReport) } : {}),
    })

    const matchingTask = postTasks.find((t) => t.payload?.postId === postId || t.id === postId)
    if (matchingTask) {
      const nextPayload = sanitizeObjectNoDashes({
        ...(matchingTask.payload || {}),
        ...(cleanPatch.topic ? { topic: cleanPatch.topic } : {}),
        ...(cleanPatch.date ? { date: cleanPatch.date } : {}),
        ...(cleanPatch.format ? { format: cleanPatch.format } : {}),
        ...(cleanPatch.outerCaption ? { caption: cleanPatch.outerCaption } : {}),
        ...(cleanPatch.innerCopyHeadline ? { hook: cleanPatch.innerCopyHeadline } : {}),
      })
      upsertAgencyTask(
        applyTaskRevision(matchingTask, {
          newPayload: nextPayload,
          authorRole: 'user',
          changeSummary: editSummary || 'Founder updated post in Stage 1/2 Studio',
        })
      )
    }
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const writePost = async (postId: string, revisionInstruction?: string, ownerInput = false, automatic = false) => {
    const targetBrandId = brand.id
    const latestBrand = useBrandStore.getState().brands[targetBrandId]
    const targetPost = (latestBrand?.calendar || brand.calendar || []).find((p) => p.id === postId)
    if (!targetPost) return

    const brandAlerts = latestBrand ? activeAlertTexts(latestBrand) : []
    const operationalAlerts = findOperationalAlerts([
      ...(targetPost.operationalAlerts || []), ...(ownerInput && revisionInstruction ? [revisionInstruction] : []),
    ]).concat(brandAlerts)
    const ownerFacts = ownerInput && revisionInstruction
      ? appendOwnerFact(targetPost.ownerFacts, revisionInstruction, targetPost.pendingQuestions?.length ? 'answer' : 'brief')
      : targetPost.ownerFacts

    // If the post is linked to one offer and the owner just answered its sole price question,
    // remember the price on that offer (or selected variant) through POST /api/offers (initial: false).
    let rememberedOffers: Offer[] | undefined
    let updatedOfferSelection = targetPost.offerSelection
    if (ownerInput && revisionInstruction) {
      const currentOffers = readOffers(latestBrand?.brandInfo || brandInfo)
      const updatedOffer = applyPriceAnswerToOffer({
        post: targetPost,
        offers: currentOffers,
        answer: revisionInstruction,
      })
      if (updatedOffer) {
        rememberedOffers = [...currentOffers.filter((o) => o.id !== updatedOffer.id), updatedOffer]
        const latestInfo = latestBrand?.brandInfo || brandInfo
        setBrandInfoForBrand(targetBrandId, { ...latestInfo, offers: rememberedOffers })
        if (targetPost.offerSelection) {
          updatedOfferSelection = {
            ...targetPost.offerSelection,
            price: selectedPrice(updatedOffer, targetPost.offerSelection.variantId),
          }
        }
        await fetch('/api/offers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            brandId: targetBrandId,
            method: 'remember',
            offerId: updatedOffer.id,
            variantId: targetPost.offerSelection?.variantId,
            price: revisionInstruction.trim().slice(0, 500),
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((saved: { offer?: Offer } | null) => {
            if (saved?.offer) {
              const confirmedOffer = saved.offer
              const freshBrand = useBrandStore.getState().brands[targetBrandId]
              if (freshBrand?.brandInfo) {
                const prior = readOffers(freshBrand.brandInfo)
                rememberedOffers = prior.map((o) => (o.id === confirmedOffer.id ? confirmedOffer : o))
                setBrandInfoForBrand(targetBrandId, { ...freshBrand.brandInfo, offers: rememberedOffers })
              }
            }
          })
          .catch(() => {})
      }
    }

    updateCalendarPostForBrand(targetBrandId, postId, {
      ownerFacts, operationalAlerts,
      ...(updatedOfferSelection !== targetPost.offerSelection ? { offerSelection: updatedOfferSelection } : {}),
      ...(ownerInput ? { verificationReport: markVerificationStale(targetPost.verificationReport), qcPassed: false } : {}),
      productionStatus: 'producing',
      productionError: null,
    })
    setProducingPostIds((prev) => (prev.includes(postId) ? prev : [...prev, postId]))
    setCalendarError(null)
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      const lightBrandInfo: BrandInfo = {
        ...brandInfo,
        ...latestBrand?.brandInfo,
        ...(rememberedOffers ? { offers: rememberedOffers } : {}),
        uploadedDocs: undefined,
      }
      const produce = automatic ? (input: Parameters<typeof produceStage2PostAction>[0]) => runStudioProduction('copy', input) : produceStage2PostAction
      const res = await Promise.race([
        produce({
          brandId: targetBrandId,
          brandInfo: lightBrandInfo,
          strategy: latestBrand?.strategy || brand.strategy,
          deck: resolvedDeck,
          visualKit: latestBrand?.visualKit || brand.visualKit || null,
          interactive: !automatic && (!targetPost.pendingQuestions?.length || ownerInput) && (!revisionInstruction || ownerInput),
          post: { ...targetPost, offerSelection: updatedOfferSelection, ownerFacts, operationalAlerts },
          claimBank: latestBrand?.claimBank || brand.claimBank || [],
          inhibitedClaims: latestBrand?.inhibitedClaims || brand.inhibitedClaims || [],
          savedReelReferences: latestBrand?.savedReelReferences || brand.savedReelReferences || [],
          growthDigest: latestBrand?.growthIntelDigest || brand.growthIntelDigest || null,
          localFallbackRules: activeLocalBrainRules.map((r) => r.statement),
          revisionInstruction,
        }),
        new Promise<{ success: false; error: string }>((resolve) =>
          (timeout = setTimeout(() => resolve({ success: false, error: 'I could not finish the draft in time. Please retry.' }), 300000))
        ),
      ])

      const current = useBrandStore.getState().brands[targetBrandId]?.calendar?.find(p => p.id === postId)
      if (!current || evidenceKey(current) !== evidenceKey({ownerFacts, operationalAlerts})) {
        if (current) updateCalendarPostForBrand(targetBrandId, postId, { productionStatus: 'queued' })
        return
      }
      if ('questions' in res && res.questions?.length) {
        updateCalendarPostForBrand(targetBrandId, postId, {
          productionStatus: 'queued',
          pendingQuestions: res.questions,
          pendingQuestionFields: 'missingFacts' in res ? res.missingFacts : undefined,
          needsDetails: true,
        })
        return
      }
      if (!res.success || !('data' in res) || !res.data) {
        const errMsg = res.error || 'Could not produce Stage 2 content right now. Please retry.'
        updateCalendarPostForBrand(targetBrandId, postId, {
          productionStatus: 'failed',
          productionError: errMsg,
        })
        setCalendarError(errMsg)
        return
      }

      const produced = res.data
      const latestSlotBeforeWrite = (useBrandStore.getState().brands[targetBrandId]?.calendar || []).find(
        (p) => p.id === postId
      )
      const userEditedCaptionInFlight =
        !revisionInstruction &&
        Boolean(latestSlotBeforeWrite?.outerCaption) &&
        latestSlotBeforeWrite?.outerCaption !== targetPost.outerCaption

      updateCalendarPostForBrand(targetBrandId, postId, {
        stage1Approved: true,
        stage2Ready: true,
        productionStatus: 'ready',
        productionError: null,
        pendingQuestions: [], pendingQuestionFields: [], needsDetails: produced.needsDetails, holdReason: produced.holdReason, automaticMissingFacts: produced.automaticMissingFacts,
        ...(produced.offerSelection && !latestSlotBeforeWrite?.offerSelection ? { offerSelection: produced.offerSelection } : {}),
        deliverableMode: produced.deliverableMode,
        assetBrief: produced.assetBrief,
        visualLayout: produced.visualLayout,
        innerCopyHeadline: produced.innerCopyHeadline,
        innerCopySubcopy: produced.innerCopySubcopy,
        carouselSlides: produced.carouselSlides,
        reelShootSheet: produced.reelShootSheet,
        ...(userEditedCaptionInFlight
          ? {}
          : {
              outerCaption: produced.outerCaption,
              platformCaptions: produced.platformCaptions,
              qcScore: produced.qcReport.score,
              qcPassed: produced.qcReport.passed,
              verificationReport: produced.verificationReport,
            }),
      })

      const matchingTask = (useBrandStore.getState().brands[targetBrandId]?.agencyTasks || []).find(
        (t) => t.payload?.postId === postId || t.id === postId
      )
      if (matchingTask) {
        upsertAgencyTaskForBrand(
          targetBrandId,
          applyTaskRevision(matchingTask, {
            newPayload: sanitizeObjectNoDashes({
              ...(matchingTask.payload || {}),
              hook: produced.innerCopyHeadline,
              caption: produced.outerCaption,
              visualDirective: produced.innerCopySubcopy,
            }),
            authorRole: 'copywriter',
            changeSummary: revisionInstruction
              ? `BLANC revised post (${revisionInstruction.slice(0, 60)})`
              : `Stage 2 specialists produced ${produced.format} + Verified Caption (${produced.modelUsed})`,
            qcReport: produced.qcReport,
            nextStatus: 'needs_review',
          })
        )
      }

      if (revisionInstruction?.trim() && !automatic && !revisionInstruction.startsWith('AUTO_FIX_VERIFICATION:')) {
        const baseline = baselineForEdit(targetPost, { outerCaption: produced.outerCaption, innerCopyHeadline: produced.innerCopyHeadline,
          innerCopySubcopy: produced.innerCopySubcopy, platformCaptions: produced.platformCaptions })
        if (baseline) {
          updateCalendarPostForBrand(targetBrandId, postId, { draftEditBaseline: baseline })
          if (useBrandStore.getState().activeBrandId === targetBrandId) setStage2LearningNotice('BLANC will review this edit after you approve the draft.')
        }
      }

      void flushBrandSync(useBrandStore.getState().brands)
    } catch (err) {
      const errMsg = stripLongDashes(err instanceof Error ? err.message : 'Could not produce Stage 2 post. Please retry.')
      updateCalendarPostForBrand(targetBrandId, postId, {
        productionStatus: 'failed',
        productionError: errMsg,
      })
      if (useBrandStore.getState().activeBrandId === targetBrandId) {
        setCalendarError(errMsg)
      }
    } finally {
      clearTimeout(timeout)
      setProducingPostIds((prev) => prev.filter((id) => id !== postId))
    }
  }

  const handleProduceSinglePost = (postId: string, revisionInstruction?: string, ownerInput = false, automatic = false) => {
    const targetBrandId = brand.id
    const key = targetBrandId + ':' + postId
    const before = useBrandStore.getState().brands[targetBrandId]?.calendar?.find(post => post.id === postId)
    if (!before) return Promise.resolve()
    if (!productionQueue.current.has(key) && !before.stage2Ready && !before.pendingQuestions?.length) {
      updateCalendarPostForBrand(targetBrandId, postId, { productionStatus: 'queued' })
    }
    // A post the owner opened or clicked goes to the front of the line; automatic batch jobs keep their place.
    return productionQueue.current.add(key, async () => {
      if (!before.stage2Ready || before.productionStatus === 'failed' || !automatic || revisionInstruction) await writePost(postId, revisionInstruction, ownerInput, automatic)
      const live = useBrandStore.getState().brands[targetBrandId]
      const post = live?.calendar?.find(p => p.id === postId)
      if (!post?.stage2Ready || post.productionStatus === 'failed' || !usesPostPicture(post, live.brandInfo?.industry)
        || post.generatedImageUrl || post.uploadedPhotoUrl || post.codeArtboardHtml || post.pendingQuestions?.length || post.needsDetails) return
      updateCalendarPostForBrand(targetBrandId, postId, { pictureStatus: 'making', pictureError: undefined })
      try {
        const patch = await makePostPicture({ brandId: targetBrandId, info: live.brandInfo || brandInfo, visualKit: live.visualKit, post, background: automatic,
          sync: () => flushBrandSync(useBrandStore.getState().brands) })
        if (patch.offerSceneId) await syncBrandsFromServer()
        const current = useBrandStore.getState().brands[targetBrandId]?.calendar?.find(item => item.id === postId)
        if (current && !current.uploadedPhotoUrl && !current.generatedImageUrl) {
          updateCalendarPostForBrand(targetBrandId, postId, { ...patch, pictureStatus: 'ready' })
        } else if (current) updateCalendarPostForBrand(targetBrandId, postId, { pictureStatus: 'ready' })
      } catch (error) {
        updateCalendarPostForBrand(targetBrandId, postId, { pictureStatus: undefined,
          pictureError: error instanceof Error ? error.message : 'Could not make the picture. Try again.' })
      } finally {
        void flushBrandSync(useBrandStore.getState().brands)
      }
    }, { front: !automatic })
  }

  const needsProduction = (post: CalendarPost) => !post.pendingQuestions?.length && !post.needsDetails && (
    !post.stage2Ready || post.productionStatus === 'failed' || usesPostPicture(post, brandInfo.industry)
      && !post.generatedImageUrl && !post.uploadedPhotoUrl && !post.codeArtboardHtml
  )
  const handleApproveConcept = (postId: string) => {
    const post = useBrandStore.getState().brands[brand.id]?.calendar?.find(item => item.id === postId)
    if (!post) return
    updateCalendarPostForBrand(brand.id, postId, { stage1Approved: true, stage1Reviewed: true })
    if (needsProduction(post)) void handleProduceSinglePost(postId, undefined, false, true)
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const handleRetryFailedSlots = async () => {
    const posts = useBrandStore.getState().brands[brand.id]?.calendar || []
    await Promise.all(posts.filter(post => post.stage1Approved && needsProduction(post))
      .map(post => handleProduceSinglePost(post.id, undefined, false, true)))
  }

  const handleApproveCalendarAndProduce = async () => {
    const targetBrandId = brand.id
    const posts = useBrandStore.getState().brands[targetBrandId]?.calendar || []
    if (!posts.length || isProducingBatch) return
    for (const post of posts) updateCalendarPostForBrand(targetBrandId, post.id, { stage1Approved: true })
    setCalendarPhaseForBrand(targetBrandId, 'production')
    const jobs = posts.filter(needsProduction).map(post => handleProduceSinglePost(post.id, undefined, false, true))
    void flushBrandSync(useBrandStore.getState().brands)
    if (!jobs.length) return
    setBulkBrandId(targetBrandId)
    try { await Promise.all(jobs) }
    finally { setBulkBrandId(current => current === targetBrandId ? null : current) }
  }

  const handlePreviewSampleDraft = (postId: string) => {
    setStage2PublishNotice(null)
    setActiveStage2PostId(postId)
    const target = (brand.calendar || []).find((p) => p.id === postId)
    if (target && !target.pendingQuestions?.length && !target.stage2Ready) {
      void handleProduceSinglePost(postId)
    }
  }

  const handleOpenStage2Post = (postId: string) => {
    setStage2PublishNotice(null)
    setActiveStage2PostId(postId)
    const target = (useBrandStore.getState().brands[brand.id]?.calendar || brand.calendar || []).find((p) => p.id === postId)
    if (target && !target.pendingQuestions?.length && !producingPostIds.includes(postId)) {
      if (!target.stage2Ready) void handleProduceSinglePost(postId)
      else if (target.pictureStatus === 'making' && !target.generatedImageUrl) void handleProduceSinglePost(postId, undefined, false, true)
    }
  }

  const handleStartNewChat = (opts?: { title?: string; scopeLabel?: string; starter?: string }) => {
    const newId = createChatThreadForBrand(brand.id, {
      title: opts?.title || 'New Chat',
      scopeLabel: opts?.scopeLabel,
    })
    setActiveChatThreadForBrand(brand.id, newId)
    setChatScopeLabel(opts?.scopeLabel || null)
    if (opts?.starter) setChatInput(opts.starter)
    else setChatInput('')
    if (effectiveStage === 'live') {
      setActiveTab('chat')
    } else {
      setChatDrawerOpen(true)
    }
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const openPostThread = (post: CalendarPost) => {
    const thread = postThreadId(post.id)
    const live = useBrandStore.getState().brands[brand.id] || brand
    const approved = !!live.agencyTasks?.some(t => t.status === 'approved' && getTaskPostId(t) === post.id)
    const existing = live.chatThreads?.find(t => t.id === thread)
    const seed = postThreadMessages(post, approved)
    if (!existing) createChatThreadForBrand(brand.id, { id: thread, title: post.topic, scopeLabel: post.topic, initialMessages: seed })
    else {
      const known = new Set(existing.messages.map(m => m.id))
      for (const message of seed.filter(m => !known.has(m.id))) appendMessageToChatThread(brand.id, thread, message)
    }
    return thread
  }

  const handleChatWithBlancOnPost = (post: CalendarPost) => {
    setActiveStage2PostId(null)
    setActiveChatThreadForBrand(brand.id, openPostThread(post))
    setChatScopeLabel(post.topic)
    setChatInput('')
    if (effectiveStage === 'live') setActiveTab('chat')
    else setChatDrawerOpen(true)
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const openPostById = (postId: string) => {
    const post = useBrandStore.getState().brands[brand.id]?.calendar?.find(p => p.id === postId)
    if (post) handleChatWithBlancOnPost(post)
  }

  const handleVerifyPost = async (postId: string) => {
    const targetBrandId = brand.id
    const targetBrandInfo = brandInfo
    const liveBrandStart = useBrandStore.getState().brands[targetBrandId] || brand
    const targetPost = (liveBrandStart.calendar || []).find((p) => p.id === postId)
    if (!targetPost) return

    const verifyAlerts = activeAlertTexts(liveBrandStart, targetPost)
    const preCheckHash = computePostTextFingerprint(targetPost)
    setVerifyingPostIds((prev) => (prev.includes(postId) ? prev : [...prev, postId]))
    try {
      const lightBrandInfo: BrandInfo = { ...targetBrandInfo, uploadedDocs: undefined }
      const res = await withClientTimeout(
        parallelCall<Awaited<ReturnType<typeof verifyPostAction>>>('/api/studio/run', 'verifyPostAction', {
          brandId: targetBrandId,
          brandInfo: lightBrandInfo,
          visualKit: liveBrandStart.visualKit || brand.visualKit || null,
          post: { ...targetPost, operationalAlerts: verifyAlerts },
          claimBank: liveBrandStart.claimBank || [],
          inhibitedClaims: liveBrandStart.inhibitedClaims || [],
          localFallbackRules: activeLocalBrainRules.map((r) => r.statement),
        }),
        150_000,
        'The check took too long. Please try again.'
      )

      const liveBrandAfter = useBrandStore.getState().brands[targetBrandId]
      const livePostAfter = (liveBrandAfter?.calendar || []).find((p) => p.id === postId)
      if (!liveBrandAfter || !livePostAfter || evidenceKey(livePostAfter) !== evidenceKey(targetPost) ||
        JSON.stringify(activeAlertTexts(liveBrandAfter, livePostAfter)) !== JSON.stringify(verifyAlerts)) return

      const unavailableReport = {
        status: 'unavailable' as const,
        passed: false,
        factualPassed: false,
        guardrailPassed: false,
        formatPassed: false,
        checkedAt: new Date().toISOString(),
        checkedTextHash: preCheckHash,
        issues: [],
      }
      const incomingReport = res.success && res.data ? res.data.verificationReport : unavailableReport
      const reconciled = reconcileVerificationResult(livePostAfter, preCheckHash, incomingReport)

      if (!reconciled.accepted) {
        updateCalendarPostForBrand(targetBrandId, postId, {
          qcPassed: false,
          verificationReport: reconciled.report,
        })
        void flushBrandSync(useBrandStore.getState().brands)
        return
      }

      if (!res.success || !res.data) {
        updateCalendarPostForBrand(targetBrandId, postId, {
          qcPassed: false,
          verificationReport: reconciled.report,
        })
        void flushBrandSync(useBrandStore.getState().brands)
        return
      }

      const { verificationReport, qcReport } = res.data
      const offer = offerOnPost(readOffers(liveBrandAfter.brandInfo), livePostAfter)
      const confirmedPrice = offer && selectedPrice(offer, livePostAfter.offerSelection?.variantId)
      updateCalendarPostForBrand(targetBrandId, postId, {
        qcScore: qcReport.score,
        qcPassed: verificationReport.status === 'passed',
        operationalAlerts: verifyAlerts,
        verificationReport,
        ...(verificationReport.passed && livePostAfter.offerSelection ? {
          offerSelection: { ...livePostAfter.offerSelection, price: confirmedPrice },
        } : {}),
      })
      if (livePostAfter.draftEditBaseline && verificationReport.issues.some(issue => issue.severity === 'blocker' &&
        /price|timing|name|unsupported_claim/i.test(`${issue.category} ${issue.reason}`))) {
        useBrandStore.setState(state => {
          const live = state.brands[targetBrandId]
          return live ? { brands: { ...state.brands, [targetBrandId]: captureUnconfirmedFactEdit(live, postId, new Date()) } } : state
        })
      }

      const matchingTask = (liveBrandAfter?.agencyTasks || []).find(
        (t) => t.payload?.postId === postId || t.id === postId
      )
      if (matchingTask) {
        upsertAgencyTaskForBrand(targetBrandId, {
          ...matchingTask,
          qcReport,
          updatedAt: new Date().toISOString(),
        })
      }
      void flushBrandSync(useBrandStore.getState().brands)
    } catch {
      const liveBrandAfter = useBrandStore.getState().brands[targetBrandId]
      const livePostAfter = (liveBrandAfter?.calendar || []).find((p) => p.id === postId)
      if (livePostAfter && computePostTextFingerprint(livePostAfter) === preCheckHash) {
        updateCalendarPostForBrand(targetBrandId, postId, {
          qcPassed: false,
          verificationReport: {
            status: 'unavailable',
            passed: false,
            factualPassed: false,
            guardrailPassed: false,
            formatPassed: false,
            checkedAt: new Date().toISOString(),
            checkedTextHash: preCheckHash,
            issues: [],
          },
        })
        void flushBrandSync(useBrandStore.getState().brands)
      }
    } finally {
      setVerifyingPostIds((prev) => prev.filter((id) => id !== postId))
    }
  }

  const recordPostApprovalForBrand = (targetBrandId: string, postId: string, explicit = false) => {
    const liveBrand = useBrandStore.getState().brands[targetBrandId]
    const calPost = (liveBrand?.calendar || []).find((p) => p.id === postId)
    if (!calPost || getVerificationStatus(calPost) !== 'passed') return false
    updateCalendarPostForBrand(targetBrandId, postId, { stage1Approved: true })
    const matchingTask = (liveBrand?.agencyTasks || []).find(
      (t) => t.payload?.postId === postId || t.id === postId
    )
    if (matchingTask && matchingTask.status !== 'approved') {
      upsertAgencyTaskForBrand(targetBrandId, approveTask(matchingTask))
    }
    const existingApprovals = liveBrand?.approvals || []
    if (existingApprovals.some((a) => a.actionType === 'post' && (a.refId === postId || a.refId === matchingTask?.id))) {
      setApprovalsForBrand(
        targetBrandId,
        existingApprovals.map((a) =>
          a.actionType === 'post' && (a.refId === postId || a.refId === matchingTask?.id)
            ? { ...a, resolved: true }
            : a
        )
      )
    }
    if (explicit) useBrandStore.setState(state => {
      const live = state.brands[targetBrandId]
      if (!live) return state
      const captured = recordOwnerFeedback(live, postId, new Date())
      return { brands: { ...state.brands, [targetBrandId]: captured === live ? captureUneditedApproval(live, postId) : captured } }
    })
    return true
  }

  const handleApproveStage2Post = (postId: string) => {
    const targetBrandId = brand.id
    if (!recordPostApprovalForBrand(targetBrandId, postId, true)) {
      setStage2PublishNotice({
        tone: 'warn',
        message: 'Open the post to see what it needs before approval.',
      })
      return
    }
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const handleRejectStage2Post = (postId: string, reason: string) => {
    const targetBrandId = brand.id
    useBrandStore.setState(state => {
      const live = state.brands[targetBrandId]
      if (!live) return state
      const rejected = recordOwnerFeedback(live, postId, new Date(), reason)
      if (rejected === live) return state
      return { brands: { ...state.brands, [targetBrandId]: { ...rejected, agencyTasks: rejected.agencyTasks?.map(task =>
        getTaskPostId(task) === postId && task.status === 'approved' ? { ...task, status: 'needs_review' } : task) } } }
    })
    setStage2LearningNotice('Rejection saved. Revise the draft before checking it again.')
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const handlePublishPost = async (
    postId: string,
    platform: string,
    visuals: PublishVisual[],
    opts: { confirmedNotLive?: boolean } = {}
  ) => {
    const targetBrandId = brand.id
    const draft = brand.calendar?.find(post => post.id === postId)
    const offer = draft && offerOnPost(readOffers(brand.brandInfo), draft)
    const confirmAvailable = offer?.stock === 'one_of_a_kind'
    if (confirmAvailable && !window.confirm(`Is ${offer.name} still available?`)) return
    const lockKey = `${targetBrandId}:${postId}:${normalizePublishPlatformKey(platform)}`
    if (publishLocksRef.current.has(lockKey)) return
    publishLocksRef.current.add(lockKey)
    setStage2Publishing(true)
    setStage2PublishNotice(null)
    try {
      let imageUrls: string[]
      try {
        imageUrls = await uploadPublishVisuals(visuals, targetBrandId)
      } catch {
        if (useBrandStore.getState().activeBrandId === targetBrandId) {
          setStage2PublishNotice({ tone: 'failed', message: 'Could not prepare the images. Nothing was sent. Please retry.' })
        }
        return
      }
      await runPublishAttempt({
        platform,
        readPost: () =>
          (useBrandStore.getState().brands[targetBrandId]?.calendar || []).find((p) => p.id === postId),
        updatePost: (patch) => updateCalendarPostForBrand(targetBrandId, postId, patch),
        save: () =>
          withClientTimeout(
            flushBrandSync(useBrandStore.getState().brands),
            PUBLISH_SAVE_TIMEOUT_MS,
            'Saving timed out.'
          ).catch(() => false),
        isAttemptSaved: (startedAt) =>
          isPublishAttemptSaved({
            syncEnabled: isServerSyncEnabled(),
            syncState: getSyncStatus().state,
            savedPost: (getLastSavedBrand(targetBrandId)?.calendar || []).find((p) => p.id === postId),
            platform,
            startedAt,
          }),
        send: (text) =>
          withClientTimeout(
            fetch('/api/publish', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                brandId: targetBrandId,
                platform,
                caption: text,
                imageUrls,
                postId,
                confirmedNotLive: opts.confirmedNotLive === true,
                confirmedOfferAvailable: confirmAvailable,
              }),
            }).then(async (r) => ({ status: r.status, ok: r.ok, body: await r.text() })),
            PUBLISH_CLIENT_TIMEOUT_MS,
            'Publishing timed out.'
          ),
        onPublished: () => void recordPostApprovalForBrand(targetBrandId, postId),
        notify: (tone, message) => {
          if (useBrandStore.getState().activeBrandId === targetBrandId) setStage2PublishNotice({ tone, message })
        },
      })
    } finally {
      publishLocksRef.current.delete(lockKey)
      setStage2Publishing(publishLocksRef.current.size > 0)
    }
  }

  const handleSchedulePost = async (postId: string, platform: string, runAt: string, visuals: PublishVisual[]): Promise<string | null> => {
    const targetBrandId = brand.id
    try {
      // The server checks and schedules the SAVED post, so save first
      await withClientTimeout(flushBrandSync(useBrandStore.getState().brands), PUBLISH_SAVE_TIMEOUT_MS, 'Saving timed out.')
      const imageUrls = await uploadPublishVisuals(visuals, targetBrandId)
      const res = await fetch('/api/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId: targetBrandId, postId, platform, runAt, imageUrls }),
      })
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; item?: ScheduledPost }
      if (!json.ok || !json.item) return json.error || 'Could not schedule. Please retry.'
      const item = json.item
      if (useBrandStore.getState().activeBrandId === targetBrandId) setScheduledPosts((prev) => [item, ...prev])
      return null
    } catch {
      return 'Could not prepare this post for scheduling. Nothing was scheduled.'
    }
  }

  const handleCancelSchedule = async (id: string): Promise<string | null> => {
    const res = await fetch(`/api/schedule?brandId=${encodeURIComponent(brand.id)}&id=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null)
    const json = (await res?.json().catch(() => ({}))) as { ok?: boolean; error?: string } | undefined
    if (!json?.ok) return json?.error || 'Could not cancel. Please retry.'
    setScheduledPosts((prev) => prev.filter((x) => x.id !== id))
    return null
  }

  const handleConfirmUnknownPublish = async (
    postId: string,
    platform: string,
    isLive: boolean,
    visuals: PublishVisual[]
  ) => {
    const targetBrandId = brand.id
    const lockKey = `${targetBrandId}:${postId}:${normalizePublishPlatformKey(platform)}`
    if (publishLocksRef.current.has(lockKey)) return
    const targetPost = (useBrandStore.getState().brands[targetBrandId]?.calendar || []).find((p) => p.id === postId)
    if (!targetPost || getEffectivePublishEntry(targetPost, platform)?.status !== 'unknown') return

    if (isLive) {
      updateCalendarPostForBrand(
        targetBrandId,
        postId,
        mergeCalendarPublishResult(targetPost, platform, {
          status: 'published',
          at: new Date().toISOString(),
          externalId: null,
          url: null,
        })
      )
      recordPostApprovalForBrand(targetBrandId, postId)
      void fetch('/api/publish', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId: targetBrandId, postId, platform }),
      }).catch(() => {})
      await flushBrandSync(useBrandStore.getState().brands).catch(() => {})
      if (useBrandStore.getState().activeBrandId === targetBrandId) {
        setStage2PublishNotice({
          tone: 'published',
          message: `Marked published to ${displayPlatformName(platform)}.`,
        })
      }
      return
    }

    updateCalendarPostForBrand(targetBrandId, postId, restorePublishEntry(targetPost, platform, null))
    await handlePublishPost(postId, platform, visuals, { confirmedNotLive: true })
  }

  const handleAddTrendToCalendar = (item: TrendRadarItem) => {
    const nextDate = nextFreeDate(brand.calendar || [], localIsoDate())
    const newPost = {
      id: `post_trend_${Date.now()}`,
      date: nextDate,
      platform: brandInfo.platforms?.[0] || 'LinkedIn',
      format: 'Carousel' as const,
      pillar: '3-Day Trend Radar',
      bucketName: item.tag,
      topic: stripLongDashes(item.headline.slice(0, 72)),
      psychTrigger: `Timely moment from ${item.source}`,
      usageStory: stripLongDashes(item.brandAngle),
    }
    setCalendar([...(brand.calendar || []), newPost])
    const spawned = spawnPostTasksFromCalendar(brand.id, [newPost], 10)
    setAgencyTasks([...(brand.agencyTasks || []), ...spawned])
    setTrendRadar(trendRadar.map((t) => (t.id === item.id ? { ...t, added: true } : t)))
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const handleDraftCopy = async (task: AgencyTask) => {
    const targetBrandId = brand.id
    const targetPostId = getTaskPostId(task)
    const findPost = () =>
      (useBrandStore.getState().brands[targetBrandId]?.calendar || []).find((p) => p.id === targetPostId)
    const postAtStart = findPost()
    if (postAtStart && targetPostId) {
      setActiveStage2PostId(postAtStart.id)
      await handleProduceSinglePost(postAtStart.id)
      return
    }
    const textAtStart = postAtStart ? computePostTextFingerprint(postAtStart) : ''
    const showError = (message: string) => {
      if (useBrandStore.getState().activeBrandId === targetBrandId) setPostError(message)
    }
    setPostBusy(true)
    setPostBusyLabel('copy')
    setPostError(null)
    try {
      const p = task.payload || {}
      const res = await withClientTimeout(
        generateStudioPostDraftAction({
          brandId: targetBrandId,
          brandInfo,
          strategy: brand.strategy,
          post: {
            platform: String(postAtStart?.platform || p.platform || 'Instagram'),
            format: String(postAtStart?.format || p.format || 'Carousel'),
            pillar: String(p.pillar || 'Brand'),
            topic: task.title,
            psychTrigger: typeof p.psychTrigger === 'string' ? p.psychTrigger : undefined,
            usageStory: typeof p.usageStory === 'string' ? p.usageStory : undefined,
          },
        }),
        75000,
        'Drafting timed out after 75s. Please retry.'
      )
      if (!res.success || !res.data) {
        showError(res.error || 'Could not draft copy right now. Please try again.')
        return
      }
      const livePost = findPost()
      if (livePost && computePostTextFingerprint(livePost) !== textAtStart) {
        showError('You edited this post while it was being drafted, so your edit was kept. Draft again to replace it.')
        return
      }
      const draft = sanitizeObjectNoDashes(res.data)
      const liveTask =
        (useBrandStore.getState().brands[targetBrandId]?.agencyTasks || []).find((t) => t.id === task.id) || task
      const caption = livePost ? composeCaption(draft) : draft.caption
      if (livePost) {
        updateCalendarPostForBrand(
          targetBrandId,
          livePost.id,
          buildPostCopyPatch(livePost, { caption, headline: draft.hook })
        )
      }
      upsertAgencyTaskForBrand(
        targetBrandId,
        applyTaskRevision(liveTask, {
          newPayload: {
            ...(liveTask.payload || {}),
            hook: draft.hook,
            caption,
            hashtags: draft.hashtags,
            visualDirective: draft.visualDirective,
          },
          authorRole: 'copywriter',
          changeSummary: 'Copywriter drafted full post copy',
          qcReport: res.data.qcReport,
          nextStatus: 'needs_review',
        })
      )
      await flushBrandSync(useBrandStore.getState().brands).catch(() => {})
    } catch (err) {
      showError(stripLongDashes(err instanceof Error ? err.message : 'Failed to draft post copy.'))
    } finally {
      setPostBusy(false)
      setPostBusyLabel(null)
    }
  }

  const handleGenerateVisual = async (task: AgencyTask) => {
    setPostBusy(true)
    setPostBusyLabel('visual')
    setPostError(null)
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
    }
  }

  const handleSaveProgrammaticVisual = (task: AgencyTask, dataUrl: string) => {
    const p = task.payload || {}
    const existingImgs = Array.isArray(p.generatedVisuals) ? (p.generatedVisuals as string[]) : []
    const revised = applyTaskRevision(task, {
      newPayload: { ...p, generatedVisuals: [dataUrl, ...existingImgs].slice(0, 4) },
      authorRole: 'art_director',
      changeSummary: 'Rendered agency-grade monochrome visual with real brand logo',
      nextStatus: 'needs_review',
    })
    upsertAgencyTask(revised)
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const handleSavePostEdit = async (task: AgencyTask, field: string, before: string, after: string) => {
    const targetBrandId = brand.id
    const cleanAfter = stripLongDashes(after)
    const revised = applyTaskRevision(task, {
      newPayload: { ...(task.payload || {}), [field]: cleanAfter },
      authorRole: 'user',
      changeSummary: `Edited ${field}`,
    })
    upsertAgencyTaskForBrand(targetBrandId, revised)

    // The linked calendar post holds the text that gets checked and published, so edits land there too
    const linkedPostId = getTaskPostId(task)
    const linkedPost = linkedPostId
      ? (useBrandStore.getState().brands[targetBrandId]?.calendar || []).find((p) => p.id === linkedPostId)
      : undefined
    if (linkedPost && (field === 'hook' || field === 'caption')) {
      const patch = buildPostCopyPatch(linkedPost, field === 'hook' ? { headline: cleanAfter } : { caption: cleanAfter })
      const baseline = baselineForEdit(linkedPost, patch)
      updateCalendarPostForBrand(targetBrandId, linkedPost.id, { ...patch, ...(baseline ? { draftEditBaseline: baseline } : {}) })
    }

    void flushBrandSync(useBrandStore.getState().brands)
  }

  const handleAddPostComment = (task: AgencyTask, severity: 'minor' | 'major', text: string) => {
    const routedTo = severity === 'major' ? 'BLANC (Creative Director + 3D Brain)' : 'Copywriter & Art Director'
    addPostComment(task.id, {
      id: `cmt_${Date.now()}`,
      author: 'Founder',
      severity,
      text: stripLongDashes(text),
      routedTo,
      createdAt: new Date().toISOString(),
    })
    appendNiksMessage({
      id: `blanc_cmt_${Date.now()}`,
      mode: 'normal',
      role: 'niks',
      deskLabel: severity === 'major' ? 'BLANC (Major Pivot)' : 'Team Routing',
      content:
        severity === 'major'
          ? `Major comment logged on "${task.title}": "${stripLongDashes(text)}". I am revising the strategic angle directly and checking if this should become a permanent rule in your 3D Brand Brain.`
          : `Minor comment logged on "${task.title}": "${stripLongDashes(text)}". Passed directly to Copywriter and Art Director for fast turnaround.`,
      createdAt: new Date().toISOString(),
    })
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const handleApprovePost = (task: AgencyTask) => {
    const targetBrandId = brand.id
    const linkedPostId = String(task.payload?.postId || task.linkedPostId || task.id)
    if (!recordPostApprovalForBrand(targetBrandId, linkedPostId, true)) {
      setStage2PublishNotice({
        tone: 'warn',
        message: 'Open the post to see what it needs before approval.',
      })
      return
    }
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const activeLocalBrainRules: BrainRuleEntry[] = [
    ...(brandInfo.aiKnowledgeBase || []),
    resolvedDeck?.northStar || '',
    ...(resolvedDeck?.weDo || []),
    ...(resolvedDeck?.bannedWords || []).map((w) => `Never use the word "${w}"`),
  ]
    .filter(Boolean)
    .map((stmt, idx) => ({
      id: `local_${idx}`,
      kind: 'rule' as const,
      polarity: /never|avoid|ban|don't/i.test(stmt) ? ('avoid' as const) : ('do' as const),
      statement: stmt,
      status: 'active' as const,
    }))

  const handleProposedInsight = (
    insight: LearnedInsightProposal,
    sourceLabel: string,
    scope: 'permanent' | 'platform' | 'campaign' = 'permanent'
  ) => {
    const cleanStmt = stripLongDashes(insight.statement)
    const alreadyExists = approvals.some((a) => !a.resolved && a.statement === cleanStmt)
    if (alreadyExists) return
    const conflict = findConflictingRule(cleanStmt, activeLocalBrainRules)
    const nextItem: PendingApproval = {
      id: `app_learn_${Date.now()}`,
      kind: `Learned From ${sourceLabel}`,
      title: `Confirm Brand Brain rule: ${cleanStmt}`,
      detail: `BLANC distilled this reusable preference from your recent feedback (${insight.polarity.toUpperCase()} / ${insight.kind}). Confirm to wire it into your 3D Brand Brain.`,
      actionType: 'belief',
      statement: cleanStmt,
      scope,
      conflictWithRuleId: conflict?.id || null,
      conflictWithStatement: conflict?.statement || null,
      resolved: false,
    }
    setApprovals([nextItem, ...approvals])
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const handleApproveInboxItem = (id: string, resolution?: 'replace' | 'keep_both') => {
    const target = approvals.find((a) => a.id === id)
    if (!target) return
    if (target.actionType === 'post' && target.refId) {
      const targetBrandId = brand.id
      const task = postTasks.find((t) => t.id === target.refId || t.payload?.postId === target.refId)
      const postId = String(task?.payload?.postId || task?.linkedPostId || target.refId)
      if (!recordPostApprovalForBrand(targetBrandId, postId, true)) return
      setApprovalsForBrand(
        targetBrandId,
        approvals.map((a) => (a.id === id ? { ...a, resolved: true } : a))
      )
      void flushBrandSync(useBrandStore.getState().brands)
      return
    }
    setApprovals(approvals.map((a) => (a.id === id ? { ...a, resolved: true } : a)))
    if (target.actionType === 'belief' && target.statement) {
      const cleanStmt = stripLongDashes(target.statement)
      if (resolution === 'replace' && target.conflictWithStatement) {
        removeAiKnowledge(target.conflictWithStatement)
      }
      addAiKnowledge(cleanStmt)
      void createBelief(brand.id, {
        kind: 'rule',
        polarity: 'do',
        statement: cleanStmt,
        status: 'active',
        origin: 'user',
        confidence: 1.0,
      }).catch(() => {})
    } else if (target.actionType === 'trend_slot') {
      handleAddTrendToCalendar(trendRadar[0])
    }
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const handleDismissInboxItem = (id: string) => {
    const target = approvals.find((a) => a.id === id)
    if (!target) return
    setApprovals(approvals.filter((a) => a.id !== id))
    if (target.actionType === 'belief' && target.statement) {
      addRejectedBrainRule(target.statement)
    }
    void flushBrandSync(useBrandStore.getState().brands)
  }

  const handleRunScheduleNow = async (sch: AgencySchedule) => {
    const targetBrandId = brand.id
    setRunningScheduleId(sch.id)
    try {
      const runner = (async () => {
        if (sch.id.includes('trend') || sch.id.includes('comp')) {
          await handleRunTrendScan()
        } else if (sch.id.includes('cal')) {
          await handleExpandFullMonth()
        }
      })()
      await Promise.race([
        runner,
        new Promise<void>((resolve) => setTimeout(resolve, 35000)),
      ])
      const latestSchedules = useBrandStore.getState().brands[targetBrandId]?.schedules || schedules
      setSchedulesForBrand(
        targetBrandId,
        latestSchedules.map((s) =>
          s.id === sch.id
            ? { ...s, lastRunAt: new Date().toISOString(), lastOutput: 'Run by you.' }
            : s
        )
      )
      void flushBrandSync(useBrandStore.getState().brands)
    } finally {
      setRunningScheduleId(null)
    }
  }

  const openChatWithScope = (label: string, starter?: string) => {
    setChatScopeLabel(label)
    if (starter) setChatInput(starter)
    setChatDrawerOpen(true)
  }

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault()
    const text = chatInput
    if (!text.trim() || chatSending) return
    const targetBrandId = brand.id
    const targetBrandInfo = brandInfo
    setChatInput('')
    setChatSending(true)

    // Always read live Zustand state (never stale React closure!) so inspect_workspace & calendar stay 100% in sync
    const liveBrandStart = useBrandStore.getState().brands[targetBrandId] || brand

    // Ensure a real persisted chat thread exists for this conversation
    let threadId = liveBrandStart.activeChatThreadId || ''
    const hasExistingThread = (liveBrandStart.chatThreads || []).some((t) => t.id === threadId)
    if (!hasExistingThread) {
      threadId = createChatThreadForBrand(targetBrandId, {
        title: text.slice(0, 48),
        scopeLabel: chatScopeLabel || undefined,
      })
    }

    const userMsg = {
      id: `u_${Date.now()}`,
      mode: 'normal' as const,
      role: 'user' as const,
      content: text,
      createdAt: new Date().toISOString(),
    }
    appendMessageToChatThread(targetBrandId, threadId, userMsg)
    appendNiksMessageForBrand(targetBrandId, userMsg)

    try {
      const freshBrand = useBrandStore.getState().brands[targetBrandId] || liveBrandStart
      const freshDeck = buildDeckFromLegacyStrategy(freshBrand)
      const baseCalendar = freshBrand.calendar || []
      const threadHistory =
        (freshBrand.chatThreads || [])
          .find((t) => t.id === threadId)
          ?.messages.slice(-8)
          .map((m) => ({ role: m.role, content: m.content })) || []

      const res = await withClientTimeout(
        runBlancAgentAction({
          brandId: targetBrandId,
          userMessage: text,
          postId: threadId.startsWith('post:') ? threadId.slice(5) : undefined,
          brandInfo: freshBrand.brandInfo || targetBrandInfo,
          strategy: freshBrand.strategy,
          deck: freshDeck,
          calendarPosts: baseCalendar,
          claimBank: freshBrand.claimBank || [],
          inhibitedClaims: freshBrand.inhibitedClaims || [],
          localFallbackRules: activeLocalBrainRules.map((r) => r.statement),
          rejectedRules: freshBrand.rejectedBrainRules || [],
          recentHistory: threadHistory,
          brandAlerts: activeAlertTexts(freshBrand),
        }),
        300000,
        'I could not finish in time. Please try again.'
      )

      if (res.success && res.data) {
        const data = res.data
        if (data.updatedDeck) {
          handleUpdateDeck(data.updatedDeck, 'BLANC Agent updated your Strategy Presentation', targetBrandId)
        }
        const replyNotes: string[] = []
        const liveBeforeMerge = useBrandStore.getState().brands[targetBrandId]?.calendar || []
        if (data.updatedCalendar) {
          const merged = applyAgentCalendar(targetBrandId, baseCalendar, data.updatedCalendar)
          setCalendarExpandedToMonthForBrand(targetBrandId, merged.calendar.length >= 12)
          const kept = describeKeptPosts(merged)
          if (kept) replyNotes.push(kept)
        }
        if (data.draftedPost) {
          const drafted = sanitizeObjectNoDashes(data.draftedPost)
          const liveBrand = useBrandStore.getState().brands[targetBrandId]
          // The draft belongs to the post it names. It is never put into whichever post is open.
          const livePost = (liveBrand?.calendar || []).find((p) => p.id === drafted.postId)
          const basePost = baseCalendar.find((p) => p.id === drafted.postId)
          const postBeforeMerge = liveBeforeMerge.find((p) => p.id === drafted.postId)
          const editedMeanwhile =
            postBeforeMerge &&
            basePost &&
            (evidenceKey(postBeforeMerge) !== evidenceKey(basePost) ||
              computePostTextFingerprint(postBeforeMerge) !== computePostTextFingerprint(basePost))
          if (!livePost) {
            replyNotes.push('The post I drafted is no longer in your calendar, so I did not save the draft.')
          } else if (editedMeanwhile) {
            replyNotes.push('You edited that post while I was drafting, so I kept your version.')
          } else {
            const asset = drafted.asset
            const caption = asset.outerCaption
            updateCalendarPostForBrand(
              targetBrandId,
              livePost.id,
              {
                ...buildPostCopyPatch(livePost, { caption, headline: drafted.hook }),
                stage2Ready: true, productionStatus: 'ready', holdReason: asset.holdReason,
                innerCopyHeadline: asset.innerCopyHeadline, innerCopySubcopy: asset.innerCopySubcopy,
                carouselSlides: asset.carouselSlides, reelShootSheet: asset.reelShootSheet,
                assetBrief: asset.assetBrief, visualLayout: asset.visualLayout, deliverableMode: asset.deliverableMode,
                outerCaption: caption, platformCaptions: asset.platformCaptions,
                verificationReport: asset.verificationReport, qcPassed: asset.qcReport.passed, qcScore: asset.qcReport.score,
              }
            )
            const targetTask = (liveBrand?.agencyTasks || []).find((t) => getTaskPostId(t) === livePost.id)
            if (targetTask) {
              upsertAgencyTaskForBrand(
                targetBrandId,
                applyTaskRevision(targetTask, {
                  newPayload: {
                    ...(targetTask.payload || {}),
                    hook: drafted.hook,
                    caption,
                    hashtags: drafted.hashtags,
                    visualDirective: drafted.visualDirective,
                  },
                  authorRole: 'copywriter' as SpecialistRole,
                  changeSummary: 'BLANC Agent drafted post and ran QC Gate',
                  qcReport: drafted.qcReport,
                  nextStatus: 'needs_review',
                })
              )
            }
          }
        }
        for (const pr of data.proposedRules || []) {
          handleProposedInsight({ kind: pr.kind, polarity: pr.polarity, statement: pr.statement }, 'BLANC Agent', pr.scope)
        }
        if (data.growthIntelDigest) {
          setGrowthIntelDigestForBrand(targetBrandId, data.growthIntelDigest)
          if (data.growthIntelDigest.signals.length > 0) {
            setTrendRadarForBrand(
              targetBrandId,
              data.growthIntelDigest.signals.slice(0, 4).map((s) => ({
                id: s.id,
                source: s.verifiedUrl ? `${s.category.replace('_', ' ')} (Verified URL)` : s.category.replace('_', ' '),
                tag: s.urgency === 'immediate' ? 'Urgent Moment' : s.relevanceScore >= 8 ? 'High Priority' : 'Market Signal',
                headline: s.headline,
                brandAngle: `${s.howRelevantToBrand} Next move: ${s.suggestedAction}`,
              }))
            )
          }
        }
        const replyMsg = {
          id: `b_${Date.now()}`,
          mode: 'normal' as const,
          role: 'niks' as const,
          deskLabel: data.deskLabel || 'BLANC Agent',
          content: [data.reply, ...replyNotes].join('\n\n'),
          toolTrace: data.toolTrace,
          generatedPresentation: data.generatedPresentation || null,
          createdAt: new Date().toISOString(),
        }
        const post = data.threadPostId ? useBrandStore.getState().brands[targetBrandId]?.calendar?.find(p => p.id === data.threadPostId) : undefined
        if (post && threadId !== postThreadId(post.id) && useBrandStore.getState().activeBrandId === targetBrandId) {
          const postChatId = openPostThread(post)
          setActiveChatThreadForBrand(targetBrandId, threadId)
          appendMessageToChatThread(targetBrandId, postChatId, replyMsg)
          const link = { ...replyMsg, deskLabel: 'BLANC', linkedTaskId: post.id,
            content: 'I added the update to the post thread.', toolTrace: undefined }
          appendMessageToChatThread(targetBrandId, threadId, link)
          appendNiksMessageForBrand(targetBrandId, link)
        } else {
          appendMessageToChatThread(targetBrandId, threadId, replyMsg)
          appendNiksMessageForBrand(targetBrandId, replyMsg)
        }
        void flushBrandSync(useBrandStore.getState().brands)
      } else {
        const errMsg = {
          id: `err_${Date.now()}`,
          mode: 'normal' as const,
          role: 'system' as const,
          content: res.error || 'BLANC could not reply right now. Please try again.',
          createdAt: new Date().toISOString(),
        }
        appendMessageToChatThread(targetBrandId, threadId, errMsg)
        appendNiksMessageForBrand(targetBrandId, errMsg)
      }
    } catch (err) {
      const errMsg = {
        id: `err_${Date.now()}`,
        mode: 'normal' as const,
        role: 'system' as const,
        content: err instanceof Error ? err.message : 'BLANC could not reply right now. Please try again.',
        createdAt: new Date().toISOString(),
      }
      appendMessageToChatThread(targetBrandId, threadId, errMsg)
      appendNiksMessageForBrand(targetBrandId, errMsg)
    } finally {
      setChatSending(false)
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

  const liveNavItems: Array<{
    id: Exclude<LiveWorkspaceTab, 'post' | 'chat'>
    label: string
    icon: React.ComponentType<{ className?: string }>
    badge?: string
  }> = [
    { id: 'calendar', label: 'Calendar', icon: Calendar },
    { id: 'today', label: 'Today & Queue', icon: CheckSquare, badge: pendingApprovalCount ? `${pendingApprovalCount}` : undefined },
    ...(boostsAvailable ? [{ id: 'boosts' as const, label: 'Boosts', icon: CheckSquare }] : []),
    ...(inboxAvailable ? [{ id: 'inbox' as const, label: 'Inbox', icon: Inbox }] : []),
    { id: 'schedules', label: 'Schedules', icon: CalendarClock, badge: `${schedules.filter((s) => s.active).length}` },
    { id: 'brain', label: 'Brand Brain', icon: Brain },
    { id: 'connectors', label: 'Connectors & MCP', icon: Plug },
    ...(billing.status?.canManage ? [{ id: 'billing' as const, label: 'Billing', icon: CheckSquare }] : []),
    { id: 'onboarding', label: 'Onboarding', icon: FolderArchive },
    { id: 'help', label: 'Help & support', icon: MessageSquare },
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
            : `Talk to BLANC about ${brandInfo.name}'s strategy, calendar, trends, or posts...`
        }
        className="flex-1 rounded-xl border px-3.5 py-2.5 text-xs focus:outline-none"
        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
      />
      <button
        type="submit"
        disabled={chatSending || !chatInput.trim()}
        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold disabled:opacity-45"
        style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
      >
        {chatSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
        Send
      </button>
    </form>
  )

  return (
    <div
      data-studio-theme={theme}
      className="min-h-screen flex"
      style={{ backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink)' }}
    >
      {/* LEFT RAIL (Sticky so long Document Views never leave an empty black sidebar column) */}
      <aside
        className="w-60 shrink-0 border-r hidden md:flex flex-col justify-between sticky top-0 h-screen overflow-y-auto"
        style={{ backgroundColor: 'var(--studio-rail)', borderColor: 'var(--studio-border)' }}
      >
        <div className="p-4 space-y-5">
          {/* Brand Switcher & Monochrome Theme Toggle */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <a
                href="/dashboard"
                className="inline-flex items-center gap-1 text-[11px] hover:opacity-75"
                style={{ color: 'var(--studio-ink-muted)' }}
              >
                <ArrowLeft className="w-3 h-3" /> Brands
              </a>
              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'black' ? 'white' : 'black'))}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-mono"
                style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-surface)' }}
                title="Switch between Pitch Black and Pure White"
              >
                {theme === 'black' ? <Sun className="w-3 h-3" /> : <Moon className="w-3 h-3" />}
                {theme === 'black' ? 'White' : 'Black'}
              </button>
            </div>

            <div className="flex items-center gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/blanc-logo.svg" alt="BLANC" className="w-7 h-7 rounded-lg border shrink-0" style={{ borderColor: 'var(--studio-border-strong)' }} />
              <div className="min-w-0">
                <div className="text-sm font-semibold tracking-tight truncate">{brandInfo.name}</div>
                <div className="text-[11px] truncate" style={{ color: 'var(--studio-ink-muted)' }}>
                  {cartridge.label}
                </div>
              </div>
            </div>
          </div>

          {effectiveStage !== 'live' ? (
            /* LINEAR ONBOARDING STEPPER */
            <div className="space-y-1">
              <div className="px-2 pb-1 text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                Guided Setup
              </div>
              {([
                ['fork', '01. Strategy Fork'],
                ['strategy', '02. Strategy Deck'],
                ['visual_kit', '03. Logo & Visual Kit'],
                ['calendar', '04. Calendar Squares'],
              ] as const).map(([stageKey, label]) => {
                const active = effectiveStage === stageKey
                return (
                  <button
                    key={stageKey}
                    type="button"
                    onClick={() => setOnboardingStage(stageKey)}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium border transition-colors"
                    style={
                      active
                        ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)', borderColor: 'var(--studio-accent)' }
                        : { borderColor: 'transparent', color: 'var(--studio-ink-muted)' }
                    }
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          ) : (
            /* CONSOLIDATED WORKSPACE RAIL + DEDICATED CHATS SECTION UNDER ONBOARDING */
            <div className="space-y-4">
              <nav className="space-y-1">
                <div className="px-2 pb-1 text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                  Workspace
                </div>
                {liveNavItems.map((item) => {
                  const active = activeTab === item.id || (activeTab === 'post' && item.id === 'calendar')
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-studio-active={active ? 'true' : undefined}
                      onClick={() => {
                        setBriefingPhase(null)
                        setActiveTab(item.id)
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium"
                      style={
                        active
                          ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }
                          : { color: 'var(--studio-ink-muted)' }
                      }
                    >
                      <span className="inline-flex items-center gap-2">
                        <item.icon className="w-3.5 h-3.5" />
                        {item.label}
                      </span>
                      {item.badge && (
                        <span
                          className="text-[10px] font-mono px-1.5 py-0.5 rounded-md border"
                          style={
                            active
                              ? { borderColor: 'var(--studio-accent-ink)', color: 'var(--studio-accent-ink)' }
                              : { borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink)' }
                          }
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  )
                })}
              </nav>

              {/* Dedicated Multi-Thread Chats Section (like ChatGPT / Claude / Antigravity) */}
              <div className="pt-3 border-t space-y-1.5" style={{ borderColor: 'var(--studio-border)' }}>
                <div className="px-2 flex items-center justify-between">
                  <span className="text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                    Chats
                  </span>
                  <button
                    type="button"
                    onClick={() => handleStartNewChat()}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-medium hover:opacity-85"
                    style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink)' }}
                  >
                    <Plus className="w-3 h-3" /> New
                  </button>
                </div>

                {chatThreads.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => handleStartNewChat()}
                    className="w-full text-left px-3 py-2 rounded-xl border border-dashed text-[11px] hover:opacity-85"
                    style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
                  >
                    + Start a new BLANC chat
                  </button>
                ) : (
                  <div className="space-y-1 max-h-56 overflow-y-auto pr-0.5">
                    {chatThreads.map((t) => {
                      const isCurrentChat = activeTab === 'chat' && activeChatThread?.id === t.id
                      return (
                        <div
                          key={t.id}
                          data-studio-active={isCurrentChat ? 'true' : undefined}
                          className="group flex items-center gap-1 rounded-xl"
                          style={
                            isCurrentChat
                              ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }
                              : { color: 'var(--studio-ink-muted)' }
                          }
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setBriefingPhase(null)
                              setActiveChatThreadForBrand(brand.id, t.id)
                              setChatScopeLabel(t.scopeLabel || null)
                              setActiveTab('chat')
                            }}
                            className="flex-1 min-w-0 flex items-center gap-2 px-3 py-1.5 text-left text-xs font-medium truncate"
                          >
                            <MessageSquare className="w-3 h-3 shrink-0 opacity-75" />
                            <span className="truncate">{t.title || 'New Chat'}</span>
                          </button>
                          {t.id !== 'legacy_main' && (
                            <button
                              type="button"
                              aria-label={`Delete chat ${t.title}`}
                              onClick={() => {
                                deleteChatThreadForBrand(brand.id, t.id)
                                void flushBrandSync(useBrandStore.getState().brands)
                              }}
                              className="p-1.5 opacity-0 group-hover:opacity-75 hover:!opacity-100 shrink-0"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Status Anchor */}
        <div className="p-4 border-t text-[11px] space-y-1.5" style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}>
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold" style={{ color: 'var(--studio-ink)' }}>
              BLANC Autonomous OS
            </span>
            <button
              type="button"
              onClick={() => void flushBrandSync(useBrandStore.getState().brands)}
              className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                syncSnap.state === 'error'
                  ? 'border-red-500/40 text-red-400'
                  : syncSnap.state === 'saved'
                  ? 'border-emerald-500/30 text-emerald-400'
                  : 'border-white/20'
              }`}
              title={syncSnap.lastError || 'Click to sync brand state to cloud database'}
            >
              {syncSnap.state === 'syncing'
                ? 'Saving...'
                : syncSnap.state === 'saved'
                ? 'Cloud Saved'
                : syncSnap.state === 'error'
                ? 'Retry Sync'
                : 'Sync'}
            </button>
          </div>
          <div>Zero auto-approvals · 3D Brain Active</div>
        </div>
      </aside>

      {/* MAIN WORKSPACE CANVAS */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile Top Bar */}
        <header
          className="md:hidden px-4 py-3 border-b flex items-center justify-between gap-2"
          style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
        >
          <span className="text-sm font-semibold truncate">{brandInfo.name}</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'black' ? 'white' : 'black'))}
              className="px-2.5 py-1 rounded-lg border text-[11px] font-mono"
              style={{ borderColor: 'var(--studio-border-strong)' }}
            >
              {theme === 'black' ? 'White' : 'Black'}
            </button>
            {effectiveStage === 'live' && (
              <select
                value={activeTab === 'post' ? 'calendar' : activeTab}
                onChange={(e) => setActiveTab(e.target.value as LiveWorkspaceTab)}
                className="rounded-lg border px-2 py-1 text-xs"
                style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
              >
                {liveNavItems.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.label}
                  </option>
                ))}
                <option value="chat">Chats</option>
              </select>
            )}
          </div>
        </header>

        {(billing.status?.access === 'grace' || billing.status?.access === 'read_only') && (
          <div role="status" className="border-b border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
            {billing.status.reason}{' '}
            <a className="font-semibold underline" href={'/studio?' + new URLSearchParams({ tab: 'billing', brandId: brand.id })}
              onClick={event => { event.preventDefault(); setActiveTab('billing') }}>Fix billing</a>
          </div>
        )}
        <main className="flex-1 overflow-y-auto">
          {syncSnap.lastError?.endsWith('/studio?tab=billing') && <p role="alert" className="px-4 py-2 text-sm"><BillingMessage text={syncSnap.lastError} /></p>}
          {/* LIVE WAR-ROOM BRIEFING OVERLAY */}
          {briefingPhase ? (
            <TeamBriefingStage
              brandName={brandInfo.name}
              cartridge={cartridge}
              phase={briefingPhase}
              error={briefingError}
              onRetry={() => (briefingPhase === 'strategy' ? void runStrategyBriefing() : void runCalendarBriefing())}
            />
          ) : activeTab === 'help' ? (
            <SupportView key={brand.id} brandId={brand.id} />
          ) : activeTab === 'billing' ? (
            <BillingView key={brand.id} brandId={brand.id} status={billing.status} refresh={billing.refresh} />
          ) : activeTab === 'post' && activePostTask ? (
            <StudioPostWorkbench
              brandId={brand.id}
              brandName={brandInfo.name}
              industry={brandInfo.industry}
              coreProducts={brandInfo.coreProducts || []}
              activeBrainRules={activeLocalBrainRules}
              theme={theme}
              task={activePostTask}
              calendarPost={
                (brand.calendar || []).find(
                  (p) => p.id === String(activePostTask.payload?.postId || activePostTask.linkedPostId || '')
                ) || null
              }
              visualKit={brand.visualKit}
              comments={brand.postComments?.[activePostTask.id] || []}
              busy={postBusy}
              busyLabel={postBusyLabel}
              isVerifying={verifyingPostIds.includes(
                String(activePostTask.payload?.postId || activePostTask.linkedPostId || '')
              )}
              isPublishing={stage2Publishing}
              publishNotice={stage2PublishNotice}
              error={postError}
              onBackToCalendar={() => setActiveTab(effectiveStage === 'live' ? 'calendar' : 'onboarding')}
              onDraftCopy={(t) => void handleDraftCopy(t)}
              onGenerateVisual={(t) => void handleGenerateVisual(t)}
              onSaveProgrammaticVisual={handleSaveProgrammaticVisual}
              onSaveEdit={(t, f, b, a) => void handleSavePostEdit(t, f, b, a)}
              onAddComment={handleAddPostComment}
              onProposedInsight={handleProposedInsight}
              onAskBlanc={(t) => openChatWithScope(t.title)}
              onApproveAndNext={handleApprovePost}
              onVerifyPost={(pid) => handleVerifyPost(pid)}
              onPublishPost={(pid, plat, visuals) => handlePublishPost(pid, plat, visuals)}
              onConfirmUnknownPublish={(pid, plat, isLive, visuals) =>
                handleConfirmUnknownPublish(pid, plat, isLive, visuals)
              }
              onDismissPublishNotice={() => setStage2PublishNotice(null)}
            />
          ) : effectiveStage !== 'live' ? (
            /* ONBOARDING LINEAR FLOW */
            <>
              {effectiveStage === 'fork' && (
                <StrategyForkStage
                  brandName={brandInfo.name}
                  busy={forkBusy}
                  error={forkError}
                  onBuildFreshStrategy={() => void runStrategyBriefing()}
                  onSubmitExistingStrategy={(raw, mode) => void handleSubmitExistingStrategy(raw, mode)}
                />
              )}

              {effectiveStage === 'strategy' && (resolvedDeck ? (
                <StrategyDeckPresenter
                  key={brand.id}
                  brandId={brand.id}
                  brandName={brandInfo.name}
                  industry={brandInfo.industry}
                  sectorLabel={cartridge.label}
                  deck={resolvedDeck}
                  approved={Boolean(brand.strategyApproved)}
                  hasCalendar={postTasks.length > 0}
                  isBuildingCalendar={false}
                  onUpdateDeck={handleUpdateDeck}
                  onProposedInsight={handleProposedInsight}
                  onDiscussSlide={(slide) => openChatWithScope(slide)}
                  onApproveAndContinue={() => {
                    setStrategyApprovedForBrand(brand.id, true)
                    // The logo, colours, font and taste were set in onboarding, so approving goes straight to the
                    // calendar; the Logo & Visual Kit page stays in the sidebar for anyone who wants to change them.
                    if (brand.visualKit) void handleSaveVisualKit(brand.visualKit)
                    else {
                      setOnboardingStageForBrand(brand.id, 'visual_kit')
                      void flushBrandSync(useBrandStore.getState().brands)
                    }
                  }}
                  onOpenCalendar={() => setOnboardingStageForBrand(brand.id, 'calendar')}
                />
              ) : (
                <div className="max-w-xl mx-auto my-16 rounded-3xl border p-8 text-center space-y-4" style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}>
                  <Sparkles className="w-7 h-7 mx-auto opacity-80" />
                  <h2 className="text-lg font-semibold">No Strategy Presentation compiled yet for {brandInfo.name}</h2>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                    Build your 6-slide Strategy Presentation with Content Pillars and Content Buckets now.
                  </p>
                  <button
                    type="button"
                    onClick={() => void runStrategyBriefing()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold"
                    style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Build 6-Slide Strategy Presentation
                  </button>
                </div>
              ))}

              {effectiveStage === 'visual_kit' && (
                <VisualKitStage
                  brandId={brand.id}
                  brandName={brandInfo.name}
                  industry={brandInfo.industry}
                  deck={resolvedDeck}
                  initialKit={brand.visualKit}
                  onSaveAndContinue={(kit) => void handleSaveVisualKit(kit)}
                />
              )}

              {effectiveStage === 'calendar' && (
                <StudioCalendarView
                  brandName={brandInfo.name}
                  calendarPosts={brand.calendar || []}
                  postTasks={postTasks}
                  calendarPhase={brand.calendarPhase || 'approval'}
                  producingPostIds={producingPostIds}
                  isGenerating={briefingPhase === 'calendar'}
                  isProducingBatch={isProducingBatch}
                  isExpandingMonth={expandingMonth}
                  expandedToMonth={Boolean(brand.calendarExpandedToMonth)}
                  onboardingMode
                  error={calendarError}
                  onSwitchPhase={(phase) => {
                    setCalendarPhase(phase)
                    void flushBrandSync(useBrandStore.getState().brands)
                  }}
                  onUpdatePostSlot={handleUpdatePostSlot}
                  onApproveConcept={handleApproveConcept}
                  onApproveCalendarAndProduce={() => void handleApproveCalendarAndProduce()}
                  onRetryFailedSlots={() => void handleRetryFailedSlots()}
                  onPreviewSampleDraft={handlePreviewSampleDraft}
                  onOpenStage2Post={handleOpenStage2Post}
                  onChatWithBlancOnPost={handleChatWithBlancOnPost}
                  onGenerateCalendar={() => void runCalendarBriefing()}
                  onExpandFullMonth={() => void handleExpandFullMonth()}
                  onApproveCalendarLaunch={handleApproveCalendarLaunch}
                  onDiscussCalendar={() => openChatWithScope(`${brandInfo.name} Calendar`)}
                />
              )}
            </>
          ) : (
            /* POST-ONBOARDING CONSOLIDATED LIVE WORKSPACE */
            <>
              {activeTab === 'calendar' && (
                <div className="flex flex-col min-h-screen">
                  {/* Clean Autonomous Calendar Home Header (Zero chat clutter on home screen) */}
                  <div
                    className="px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3"
                    style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-surface)' }}
                  >
                    <div>
                      <div className="text-[11px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                        Autonomous Content Calendar
                      </div>
                      <h1 className="text-lg font-semibold tracking-tight">{brandInfo.name} · Command Center</h1>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!brand.calendarExpandedToMonth && (
                        <button
                          type="button"
                          onClick={() => void handleExpandFullMonth()}
                          disabled={expandingMonth}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold disabled:opacity-50"
                          style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }}
                        >
                          <CalendarPlus className="w-3.5 h-3.5" />
                          {expandingMonth ? 'Building Full Month...' : 'Complete Full-Month Calendar'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleRunTrendScan()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium disabled:opacity-50"
                        style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }}
                      >
                        <Radar className="w-3.5 h-3.5" />
                        Moments and competitors
                      </button>

                      <button
                        type="button"
                        onClick={() => handleStartNewChat({ title: `${brandInfo.name} Calendar`, scopeLabel: `${brandInfo.name} Calendar` })}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold"
                        style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                      >
                        <Plus className="w-3.5 h-3.5" /> New Chat
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 max-w-6xl w-full mx-auto px-5 sm:px-8 py-6 space-y-6">
                    {/* Verified Growth Signals Strip (only shown when live signals exist) */}
                    {trendRadar.length > 0 && (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                            Live Growth &amp; Competitor Signals
                          </span>
                          <span className="text-[11px] font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                            {trendRadar.length} verified signal(s)
                          </span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          {trendRadar.map((item) => (
                            <div
                              key={item.id}
                              className="rounded-2xl border p-4 flex flex-col justify-between space-y-3"
                              style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
                            >
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between text-[10px] font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                                  <span>{item.source}</span>
                                  <span className="px-1.5 py-0.5 rounded border" style={{ borderColor: 'var(--studio-border-strong)' }}>
                                    {item.tag}
                                  </span>
                                </div>
                                <div className="text-xs font-semibold leading-snug">{item.headline}</div>
                                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                                  <strong>{brandInfo.name} Angle:</strong> {item.brandAngle}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={item.added}
                                onClick={() => handleAddTrendToCalendar(item)}
                                className="w-full py-1.5 rounded-lg border text-[11px] font-semibold disabled:opacity-50"
                                style={
                                  item.added
                                    ? { borderColor: '#22c55e', color: '#22c55e' }
                                    : { borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }
                                }
                              >
                                {item.added ? 'Added To Calendar' : '+ Add Angle To Calendar'}
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Full-Width Autonomous Calendar Squares */}
                    <div className="rounded-3xl border overflow-hidden" style={{ borderColor: 'var(--studio-border)' }}>
                      <StudioCalendarView
                        brandName={brandInfo.name}
                        calendarPosts={brand.calendar || []}
                        postTasks={postTasks}
                        calendarPhase={brand.calendarPhase || 'production'}
                        producingPostIds={producingPostIds}
                        isGenerating={false}
                        isProducingBatch={isProducingBatch}
                        isExpandingMonth={expandingMonth}
                        expandedToMonth={Boolean(brand.calendarExpandedToMonth)}
                        error={calendarError}
                        onSwitchPhase={(phase) => {
                          setCalendarPhase(phase)
                          void flushBrandSync(useBrandStore.getState().brands)
                        }}
                        onUpdatePostSlot={handleUpdatePostSlot}
                        onApproveConcept={handleApproveConcept}
                  onApproveCalendarAndProduce={() => void handleApproveCalendarAndProduce()}
                        onRetryFailedSlots={() => void handleRetryFailedSlots()}
                        onPreviewSampleDraft={handlePreviewSampleDraft}
                        onOpenStage2Post={handleOpenStage2Post}
                        onChatWithBlancOnPost={handleChatWithBlancOnPost}
                        onGenerateCalendar={() => void runCalendarBriefing()}
                        onExpandFullMonth={() => void handleExpandFullMonth()}
                        onDiscussCalendar={() =>
                          handleStartNewChat({
                            title: 'Calendar Strategy Chat',
                            scopeLabel: `${brandInfo.name} Calendar`,
                            starter: 'Redo our calendar around a strong brand launch sequence (pre-launch teaser, launch day reveal, and follow-up proof posts).',
                          })
                        }
                      />
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'chat' && (
                <div className="flex flex-col min-h-screen">
                  {!activeChatThread?.id.startsWith('post:') && <AgentFyi key={brand.id} brandId={brand.id} hideMenus onOpenPost={openPostById} onMakePost={handleOpenStage2Post} />}
                  {/* Dedicated Chat Thread Top Bar */}
                  <div
                    className="px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3 sticky top-0 z-10"
                    style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-surface)' }}
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                        BLANC Chat Thread · {brandInfo.name}
                      </div>
                      <h1 className="text-base font-semibold tracking-tight truncate">
                        {activeChatThread?.title || 'New Chat'}
                      </h1>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab('calendar')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium"
                        style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }}
                      >
                        <Calendar className="w-3.5 h-3.5" /> View Calendar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStartNewChat()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold"
                        style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                      >
                        <Plus className="w-3.5 h-3.5" /> New Chat
                      </button>
                    </div>
                  </div>

                  {/* Thread Message Stream */}
                  <div className="flex-1 max-w-4xl w-full mx-auto px-5 sm:px-8 py-6 space-y-4">
                    {messages.length === 0 ? (
                      <div
                        className="rounded-3xl border border-dashed p-10 text-center space-y-4 my-8"
                        style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
                      >
                        <MessageSquare className="w-6 h-6 mx-auto opacity-70" />
                        <div className="space-y-1">
                          <h2 className="text-base font-semibold">Start a fresh conversation with BLANC</h2>
                          <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--studio-ink-muted)' }}>
                            Ask BLANC to rebuild your calendar for a brand launch, rewrite specific posts, run market research, or generate a presentation deck.
                          </p>
                        </div>
                        <div className="flex flex-wrap justify-center gap-2 pt-2">
                          {[
                            `Redo ${brandInfo.name}'s calendar around a proper brand launch sequence`,
                            `Write a 5-slide LinkedIn carousel introducing ${brandInfo.name}`,
                            `Scan competitors and suggest 3 sharper angles for this month`,
                          ].map((promptText) => (
                            <button
                              key={promptText}
                              type="button"
                              onClick={() => setChatInput(promptText)}
                              className="px-3 py-1.5 rounded-xl border text-xs hover:opacity-85"
                              style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }}
                            >
                              {promptText}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      messages.map((m) => (
                        <ChatMessageBubble
                          key={m.id}
                          message={m}
                          onOpenPost={openPostById}
                          onOpenVisual={handleOpenStage2Post}
                          onOpenCalendar={() => setActiveTab('calendar')}
                        >
                          {m.momentMenuId && <AgentFyi brandId={brand.id} menuId={m.momentMenuId} onOpenPost={openPostById} onMakePost={handleOpenStage2Post} />}
                        </ChatMessageBubble>
                      ))
                    )}
                    <div ref={chatBottomRef} />
                  </div>

                  {/* Sticky Bottom Composer */}
                  <div className="sticky bottom-0">{renderChatComposer()}</div>
                </div>
              )}

              {activeTab === 'today' && (
                <>
                <AgentFyi key={brand.id} brandId={brand.id} onOpenPost={openPostById} onMakePost={handleOpenStage2Post} />
                <TodayApprovalsView
                  brandName={brandInfo.name}
                  approvals={unifiedApprovals}
                  unapprovedPostCount={unapprovedPostsCount}
                  totalPostCount={postTasks.length}
                  onApproveItem={(id, resolution) => {
                    if (id.startsWith('post_signoff_')) {
                      const postId = id.replace('post_signoff_', '')
                      handleApproveStage2Post(postId)
                      return
                    }
                    handleApproveInboxItem(id, resolution)
                  }}
                  onDismissItem={handleDismissInboxItem}
                  onOpenPost={(postId) => {
                    const calPost = (brand.calendar || []).find((p) => p.id === postId)
                    if (calPost) {
                      handleOpenStage2Post(postId)
                    } else {
                      handleOpenPost(postId)
                    }
                  }}
                  onOpenBlanc={() => handleStartNewChat()}
                  onOpenCalendar={() => setActiveTab('calendar')}
                />
                </>
              )}

              {activeTab === 'schedules' && (
                <SchedulesView
                  brandId={brand.id}
                  brandName={brandInfo.name}
                  schedules={schedules}
                  runningScheduleId={runningScheduleId}
                  onToggleSchedule={(id) => {
                    setSchedules(schedules.map((s) => (s.id === id ? { ...s, active: !s.active } : s)))
                    void flushBrandSync(useBrandStore.getState().brands)
                  }}
                  onRunScheduleNow={(sch) => void handleRunScheduleNow(sch)}
                />
              )}

              {activeTab === 'brain' && (<><LearnedRulesPanel brandId={brand.id} rules={brandInfo.learnedEditRules || []} />
                <BrandBrainWorkspace
                  key={brand.id}
                  brandId={brand.id}
                  brandName={brandInfo.name}
                  industry={brandInfo.industry}
                  theme={theme}
                  visualKit={brand.visualKit}
                  onUpdateVisualKit={(nextKit) => {
                    setVisualKitForBrand(brand.id, nextKit)
                    void flushBrandSync(useBrandStore.getState().brands)
                  }}
                  fallbackRules={[
                    ...(brandInfo.aiKnowledgeBase || []),
                    resolvedDeck?.northStar || '',
                    ...(resolvedDeck?.weDo || []),
                    ...(resolvedDeck?.bannedWords || []).map((w) => `Never use the word "${w}"`),
                  ].filter(Boolean)}
                  inhibitedClaims={brand.inhibitedClaims || []}
                  onAddLocalRule={(stmt) => {
                    addAiKnowledgeForBrand(brand.id, stmt)
                    void flushBrandSync(useBrandStore.getState().brands)
                  }}
                  onRemoveLocalRule={(stmt) => {
                    removeAiKnowledgeForBrand(brand.id, stmt)
                    void flushBrandSync(useBrandStore.getState().brands)
                  }}
                  onAddInhibitedClaims={(claims) => {
                    addInhibitedClaims(claims, brand.id)
                    void flushBrandSync(useBrandStore.getState().brands)
                  }}
                />
              </>)}

              {activeTab === 'boosts' && boostsAvailable && <BoostsView key={brand.id} brandId={brand.id}
                startingPostId={searchParams.get('boostPost') || undefined} startingPlatform={searchParams.get('boostPlatform') || undefined} />}
              {activeTab === 'inbox' && inboxAvailable && <InboxView key={brand.id} brandId={brand.id} />}

              {activeTab === 'connectors' && (
                <>
                  <ConnectorsMcpView key={brand.id} brandId={brand.id} brandName={brandInfo.name} connectors={connectors} />
                  <AutonomySettings key={'autonomy:' + brand.id} brandId={brand.id} />
                  <CompetitorIntel key={'competitors:' + brand.id} brandId={brand.id} />
                </>
              )}

              {activeTab === 'onboarding' && (
                <div className="space-y-4">
                  {/* Consolidated Onboarding Archive Switcher */}
                  <div
                    className="px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3"
                    style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-surface)' }}
                  >
                    <div>
                      <div className="text-[11px] font-mono uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                        Consolidated Setup Archive
                      </div>
                      <h1 className="text-lg font-semibold tracking-tight">Onboarding &amp; Brand Settings</h1>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {([
                        ['strategy', 'Strategy Deck', Presentation],
                        ['visual_kit', 'Logo & Visual Kit', Palette],
                        ['fork', 'Strategy Fork', Sparkles],
                        ['calendar', 'Calendar Grid', Calendar],
                        ['performance', 'Performance', BarChart3],
                        ['settings', 'Brand Settings', Settings],
                      ] as const).map(([subKey, label, Icon]) => (
                        <button
                          key={subKey}
                          type="button"
                          onClick={() => setOnboardingSubTab(subKey)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium"
                          style={
                            onboardingSubTab === subKey
                              ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)', borderColor: 'var(--studio-accent)' }
                              : { borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }
                          }
                        >
                          <Icon className="w-3.5 h-3.5" /> {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {onboardingSubTab === 'strategy' && (resolvedDeck ? (
                    <StrategyDeckPresenter
                      key={brand.id}
                      brandId={brand.id}
                      brandName={brandInfo.name}
                      industry={brandInfo.industry}
                      sectorLabel={cartridge.label}
                      deck={resolvedDeck}
                      approved={Boolean(brand.strategyApproved)}
                      hasCalendar={postTasks.length > 0}
                      isBuildingCalendar={false}
                      onUpdateDeck={handleUpdateDeck}
                      onProposedInsight={handleProposedInsight}
                      onDiscussSlide={(slide) => openChatWithScope(slide)}
                      onApproveAndContinue={() => setOnboardingSubTab('visual_kit')}
                      onOpenCalendar={() => setActiveTab('calendar')}
                    />
                  ) : (
                    <div className="max-w-xl mx-auto my-12 rounded-3xl border p-8 text-center space-y-4" style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}>
                      <Sparkles className="w-7 h-7 mx-auto opacity-80" />
                      <h2 className="text-lg font-semibold">No Strategy Deck compiled yet for {brandInfo.name}</h2>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                        Generate your 6-slide Strategy Presentation with Content Pillars and Buckets in one click.
                      </p>
                      <button
                        type="button"
                        onClick={() => void runStrategyBriefing()}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold"
                        style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
                      >
                        <Sparkles className="w-3.5 h-3.5" /> Build 6-Slide Strategy Presentation
                      </button>
                    </div>
                  ))}

                  {onboardingSubTab === 'visual_kit' && (
                    <VisualKitStage
                      brandId={brand.id}
                      brandName={brandInfo.name}
                      industry={brandInfo.industry}
                      deck={resolvedDeck}
                      initialKit={brand.visualKit}
                      onSaveAndContinue={(kit) => void handleSaveVisualKit(kit)}
                    />
                  )}

                  {onboardingSubTab === 'fork' && (
                    <StrategyForkStage
                      brandName={brandInfo.name}
                      busy={forkBusy}
                      error={forkError}
                      onBuildFreshStrategy={() => void runStrategyBriefing()}
                      onSubmitExistingStrategy={(raw, mode) => void handleSubmitExistingStrategy(raw, mode)}
                    />
                  )}

                  {onboardingSubTab === 'calendar' && (
                    <StudioCalendarView
                      brandName={brandInfo.name}
                      calendarPosts={brand.calendar || []}
                      postTasks={postTasks}
                      calendarPhase={brand.calendarPhase || 'approval'}
                      producingPostIds={producingPostIds}
                      isGenerating={false}
                      isProducingBatch={isProducingBatch}
                      isExpandingMonth={expandingMonth}
                      expandedToMonth={Boolean(brand.calendarExpandedToMonth)}
                      error={calendarError}
                      onSwitchPhase={(phase) => {
                        setCalendarPhase(phase)
                        void flushBrandSync(useBrandStore.getState().brands)
                      }}
                      onUpdatePostSlot={handleUpdatePostSlot}
                      onApproveConcept={handleApproveConcept}
                  onApproveCalendarAndProduce={() => void handleApproveCalendarAndProduce()}
                      onRetryFailedSlots={() => void handleRetryFailedSlots()}
                      onPreviewSampleDraft={handlePreviewSampleDraft}
                      onOpenStage2Post={handleOpenStage2Post}
                      onChatWithBlancOnPost={handleChatWithBlancOnPost}
                      onGenerateCalendar={() => void runCalendarBriefing()}
                      onExpandFullMonth={() => void handleExpandFullMonth()}
                      onDiscussCalendar={() => openChatWithScope(`${brandInfo.name} Calendar`)}
                    />
                  )}

                  {onboardingSubTab === 'performance' && (
                    <StudioPerformanceView
                      brand={brand}
                      postTasks={postTasks}
                      onMarkPublished={handleMarkPublished}
                      onOpenPost={handleOpenPost}
                      onOpenCalendar={() => setActiveTab('calendar')}
                    />
                  )}

                  {onboardingSubTab === 'settings' && (
                    <StudioSettingsView
                      brand={brand}
                      cartridge={cartridge}
                      onSaveBrandInfo={handleSaveSettings}
                      onDeleteBrand={handleDeleteCurrentBrand}
                    />
                  )}
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* STAGE 2 CLEAN CONTENT PRODUCTION MODAL */}
      {(() => {
        const activeStage2Post = activeStage2PostId
          ? (brand.calendar || []).find((p) => p.id === activeStage2PostId) || null
          : null
        if (!activeStage2Post) return null
        const matchingTask = postTasks.find(
          (t) => t.payload?.postId === activeStage2Post.id || t.id === activeStage2Post.id
        )
        const isApproved = matchingTask?.status === 'approved'
        return (
          <Stage2ProductionModal
            key={brand.id + ':' + activeStage2Post.id}
            brandId={brand.id}
            brandName={brandInfo.name}
            industry={brandInfo.industry}
            website={brandInfo.website}
            visualDirective={brandInfo.visualDirective}
            post={activeStage2Post}
            visualKit={brand.visualKit}
            claimBank={brand.claimBank || []}
            approved={Boolean(isApproved)}
            isProducing={producingPostIds.includes(activeStage2Post.id)}
            isVerifying={verifyingPostIds.includes(activeStage2Post.id)}
            isPublishing={stage2Publishing}
            publishNotice={stage2PublishNotice}
            learningNotice={stage2LearningNotice}
            savedReelReferences={brand.savedReelReferences || []}
            onClose={() => {
              setActiveStage2PostId(null)
              setStage2PublishNotice(null)
              setStage2LearningNotice(null)
            }}
            onProduce={(rev, ownerInput) => handleProduceSinglePost(activeStage2Post.id, rev, ownerInput)}
            onVerifyPost={() => handleVerifyPost(activeStage2Post.id)}
            onUpdatePost={(patch, summary) => handleUpdatePostSlot(activeStage2Post.id, patch, summary)}
            onApprovePost={() => handleApproveStage2Post(activeStage2Post.id)}
            onRejectPost={reason => handleRejectStage2Post(activeStage2Post.id, reason)}
            onPublishPost={(platform, visuals) => handlePublishPost(activeStage2Post.id, platform, visuals)}
            onConfirmUnknownPublish={(platform, isLive, visuals) =>
              handleConfirmUnknownPublish(activeStage2Post.id, platform, isLive, visuals)
            }
            schedules={scheduledPosts.filter((x) => x.post_id === activeStage2Post.id)}
            onSyncChannelDraft={() => flushBrandSync(useBrandStore.getState().brands)}
            onSchedule={(platform, runAt, visuals) => handleSchedulePost(activeStage2Post.id, platform, runAt, visuals)}
            onCancelSchedule={handleCancelSchedule}
            onChatWithBlanc={handleChatWithBlancOnPost}
            onAddSavedReelRef={(url, note) => {
              addSavedReelReference({ url, note })
              void flushBrandSync(useBrandStore.getState().brands)
            }}
            onVerifyClaimIntoBank={(claim) => {
              addClaimBankItems([{ claim, source: 'founder', approved: true }], brand.id)
              void flushBrandSync(useBrandStore.getState().brands)
              void handleProduceSinglePost(activeStage2Post.id, `Keep verified claim "${claim}" (just confirmed in Claim Bank)`)
            }}
          />
        )
      })()}

      {/* SLIDE-OVER BLANC DRAWER (when discussing a slide or post outside BLANC tab) */}
      {chatDrawerOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex justify-end">
          <div
            className="w-full max-w-md h-full border-l flex flex-col"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
          >
            <div
              className="p-4 border-b flex items-center justify-between"
              style={{ borderColor: 'var(--studio-border)' }}
            >
              <div>
                <div className="text-xs font-semibold">BLANC</div>
                <div className="text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                  {chatScopeLabel || brandInfo.name}
                </div>
              </div>
              <button type="button" onClick={() => setChatDrawerOpen(false)} aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.slice(-15).map((m) => (
                <ChatMessageBubble
                  key={m.id}
                  message={m}
                  onOpenPost={openPostById}
                  compact
                  onOpenCalendar={() => {
                    setChatDrawerOpen(false)
                    setActiveTab('calendar')
                  }}
                />
              ))}
            </div>
            {renderChatComposer()}
          </div>
        </div>
      )}
    </div>
  )
}

// The server may take up to 5 minutes (maxDuration 300 in the dashboard layout); open models are slower than the
// old ones, so the screen waits as long as the server does instead of throwing away a result that is still coming.
const BRIEFING_WAIT_MS = 295_000

export default function StudioPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-black" />}>
      <StudioInner />
    </Suspense>
  )
}
