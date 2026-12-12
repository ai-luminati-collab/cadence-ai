// src/stores/brand.ts
import type { Offer, OfferSelection } from '@/lib/offers/catalog'
export type { Offer } from '@/lib/offers/catalog'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { loadFromServer, scheduleSave, flushBrandSync, onRemoteBrand, archiveBrandOnServer } from '@/lib/sync/brandSync'
import { mergeBrandThreeWay } from '@/lib/brand-merge'
import { reconcileStaleBrandPosts } from '@/lib/copy-jobs'
import { normalizeStrategy, normalizeSocialStrategy } from '@/lib/strategy-normalizer'

export interface Strategy {
  targetAudience: string
  persona: string
  coreNarratives: string

  // Legendary Marketer Extensions
  oneLineStrategy?: string
  strategyGrid?: string
  socialCreativeKit?: string
  socialMediaSpine?: string
  measurementPlan?: string
  riskOpportunityMap?: string
  competitorAnalysis?: string
  psychographicTriggers?: string

  // Platform Native Strategies
  platformPlaybooks?: Record<string, PlatformPlaybook>

  // Content Distribution
  pillars?: { title: string; val: string }[]
  competitors?: string[]

  // Content Pillars & Buckets (per-platform)
  contentPillars?: Record<string, ContentPillar[]> // keyed by platform name

  // Strategic Pattern Library
  strategicPatterns?: StrategicPattern[]

  // Compiled Brand OS — knowledge base baked in during strategy generation
  // so downstream calls (content, calendar, concepts) never load the full KB again.
  compiledBrandOS?: CompiledBrandOS

  lastRefreshed?: string // ISO string
}

export interface CompiledBrandOS {
  platformRules: Record<string, string>        // platform name → algorithm rules for THIS brand's platforms only
  categoryContext: {
    categoryName: string
    clichesToAvoid: string[]
    whitespaceOpportunities: string[]
    differentiationSignals: string[]
  }
  formatBlueprints: Record<string, string>     // format name → structural pattern (hook/body/CTA anatomy)
  antiPatternChecklist: Array<{
    pattern: string
    detectionMarker: string
    fix: string
  }>
  qualityRules: {
    bannedWords: string[]
    categoryCliches: string[]
    bossChecklist: string[]
  }
  compiledAt: string                            // ISO timestamp
}

export interface StrategicPattern {
  id: string       // e.g., "Pattern 01"
  name: string     // e.g., "Polarization-as-Positioning"
  family: string   // e.g., "Positioning Moves"
  description: string
  executionMarkers: string[]
}

// ── Content Pillars & Buckets ──
export interface ContentPillar {
  id: string
  name: string           // e.g. "Product Spotlight"
  description: string    // e.g. "Showcasing our core products in aspirational contexts"
  buckets: ContentBucket[]
}

export interface ContentBucket {
  id: string
  name: string           // e.g. "Hero Product Close-Ups"
  description: string    // e.g. "Macro shots of signature sandwiches with ingredient callouts"
  pillarId: string       // links back to ContentPillar.id
  suggestedMinPerMonth: number  // e.g. 2
  suggestedMaxPerMonth: number  // e.g. 4
  formats?: string[]     // e.g. ["Static", "Carousel"] — preferred formats for this bucket
}

export interface PlatformPlaybook {
  role: string // e.g. "Brand Awareness & Visual Lifestyle"
  mechanics: string // e.g. "70% high-contrast Reels, 30% Carousels. No static images."
  toneModifier: string // e.g. "Dial up the aesthetic aggression by 20%"
  cadence: string // e.g. "Post 2x a week, heavily indexed on Wednesday mornings."
}

export interface PredictedMetrics {
  reach: { value: string, trend: string }
  engagement: { value: string, trend: string }
  visits: { value: string, trend: string }
  roi: { value: string, status: string }
  growthData: { x: number, y: number }[]
}

// ── Product/Service Intelligence ──
export interface UploadedDoc {
  name: string
  type: 'pdf' | 'image' | 'doc' | 'url'
  url: string              // Supabase storage URL or local blob
  extractedContent?: string // AI-extracted text
}

// ── Visual Architecture & Brand Universe ──
export interface BrandUniverse {
  lightingCode: string       // e.g. "Harsh direct flash, high contrast"
  compositionCode: string    // e.g. "Subjects dead-center, extreme macro"
  colorGrading: string       // e.g. "Desaturated greens, warm amber highlights"
  textureCode: string        // e.g. "Heavy 35mm film grain, soft focus"
  tgRelatability: string     // e.g. "Use these elements to evoke late-night hustle for 25-34yo founders"
  negativeRules: string[]    // Top 3 absolute NEVERs for the image AI
}

// ── AI Evolution Tracking ──
export interface GenerationEvent {
  postId: string
  platform: string
  format: string
  contentIntent?: string
  generatedAt: string       // ISO date
  editDistanceScore?: number // 0.0 = rewritten, 1.0 = kept as-is
  regenerationCount: number
  timeToApprovalSeconds?: number
  status: 'generated' | 'approved' | 'edited' | 'regenerated' | 'deleted'
  qualityScore?: number     // 1-10 from quality scorer (audit mode)
}

export interface BrandInfo {
  imageProfile?: import('@/lib/image-profile').ImageProfile
  pricingPage?: string
  name: string
  industry: string
  industryCustom?: string
  website?: string

  // AI Copilot Mode
  aiResearchMode?: boolean

  // Strict Questionnaire Matrices
  primaryAudiences: string[]
  secondaryAudience?: string
  ageRange?: string
  psychographics?: string
  primaryGoals: string[]
  onboardingPlanBrief?: string
  onboardingPostingScope?: import('@/lib/brand-chat/posting-scope').PostingScope
  tone: string[] // e.g. ["Playful", "Disruptive"]
  communicationStyle: string

  // Strategic Depth
  platforms: string[] // e.g., ["Instagram", "LinkedIn", "Twitter", "TikTok"]
  contentFrequency?: Record<string, string> // Map platform to frequency text
  competitors?: string
  usp?: string

  // AGI Data Layer — Platform Handles & Competitor Tracking
  platformHandles?: Record<string, string>    // platform name → brand's own handle (e.g. { instagram: 'mybrand', x: 'mybrand' })
  competitorHandles?: CompetitorHandle[]      // structured competitor list for Apify scraping

  // Visual DNA
  visualDirective?: string // AI-generated visual art direction (e.g., "Premium, high-contrast photography with warm amber tones")
  primaryColorHex?: string
  secondaryColorHex?: string
  additionalColors?: string[]
  referenceUrls: string[]
  brandAssets?: string[] // Stores Supabase asset URLs

  extraNotes?: string

  // The Dynamic Brain (Legacy — flat rules, migrated to structured on first load)
  aiKnowledgeBase?: string[]
  pendingInsights?: string[]

  // Structured Knowledge Base (Evolution Engine)
  knowledgeRules?: import('@/lib/brand-os-evolution').KnowledgeRule[]
  learningPhase?: import('@/lib/brand-os-evolution').LearningPhase
  onboardedAt?: string // ISO date — used to compute window_day for convergence

  // Product/Service Intelligence
  coreProducts?: string[] // Anti-hallucination anchor: exact product/menu names the AI MUST use
  brandType?: 'product' | 'service' | 'hybrid'
  offers?: Offer[]
  offerFocusGuess?: boolean
  offerWebsite?: string
  offerWebsiteReviews?: Offer[]
  productPageUrls?: string[]       // Links the AI can scrape for product features
  uploadedDocs?: UploadedDoc[]     // Pitch decks, PDFs, feature lists

  // Brand Media Library
  brandReferences?: BrandAsset[]   // Moodboards, reference images, PPTs, docs
  productImages?: BrandAsset[]     // Product photos mapped to offers
  brandLogos?: BrandAsset[]        // Logo files (PNG, SVG, WebP)

  // Typography
  headingFont?: string             // e.g. "Playfair Display", "Montserrat Bold"
  bodyFont?: string                // e.g. "Inter", "Open Sans"
  fontSpecimenImages?: BrandAsset[] // Screenshots/samples of the brand fonts in use

  // Visual Guardrails (AI-derived + user-edited)
  visualGuardrails?: VisualGuardrail[]
  
  // The deeply extracted visual + psychological matrix
  brandUniverse?: BrandUniverse

  // Guided onboarding progress, taste test answers, and initial audit
  onboarding?: import('@/lib/onboarding-contracts').OnboardingProgress
  tasteAnswers?: import('@/lib/onboarding-contracts').TasteAnswer[]
  onboardingAudit?: import('@/lib/onboarding-contracts').OnboardingAudit
  onboardingOfferDrafts?: import('@/lib/offers/remember').OnboardingOfferDraft[]
}

export interface CompetitorHandle {
  id: string
  name: string                                // display name (e.g. "Nike")
  website?: string
  why?: string
  handles: Record<string, string>             // platform -> profile URL or handle
  addedAt: string                             // ISO date
  approvedAt?: string                         // ISO date once owner confirms
  lastScrapedAt?: string                      // ISO date
}

export interface BrandAsset {
  id: string
  name: string
  type: 'image' | 'pdf' | 'doc' | 'ppt' | 'webp' | 'other'
  url: string          // base64 data URL or blob URL
  thumbnailUrl?: string
  size?: number        // bytes
  addedAt: string      // ISO date
  linkedProductName?: string // for productImages: which product this belongs to
}

export interface PostReference {
  id: string
  category: 'product' | 'character' | 'scene' | 'aesthetic' | 'general'
  url: string          // base64 data URL
  name: string
}

export interface VisualGuardrail {
  id: string
  type: 'do' | 'dont'
  rule: string         // e.g. "Use warm golden lighting in food shots"
  source: 'ai' | 'user'
}

export type FeedAesthetic = 'pastel' | 'bright' | 'monochrome' | 'earthy' | 'neon' | 'minimal' | null

export interface VerifiedClaimItem {
  id: string
  claim: string
  source: 'founder' | 'scraped' | 'hypothesis'
  sourceUrl?: string
  approved: boolean
  createdAt: string
}

export interface VerificationIssue {
  severity: 'blocker' | 'warning'
  category:
    | 'unsupported_claim'
    | 'guardrail_violation'
    | 'invented_testimonial'
    | 'regulated_risk'
    | 'placeholder'
    | 'format'
  phrase: string
  reason: string
  suggestedFix: string
}

export interface VerificationReport {
  mediaHasOfferClaims?: boolean
  status?: import('@/lib/verification-status').VerificationStatus
  passed: boolean
  factualPassed: boolean
  guardrailPassed: boolean
  formatPassed: boolean
  checkedAt: string
  modelUsed?: string
  checkedTextHash?: string
  issues: VerificationIssue[]
}

export interface CalendarPost {
  id: string
  date: string // ISO Date string e.g., "toISOString().split('T')[0]"
  platform: string // e.g. "Instagram", "LinkedIn"
  format: 'Reel' | 'Carousel' | 'Static' | 'Story' | 'Text' | 'Thread'
  pillar: string
  topic: string
  offerSelection?: OfferSelection
  offerAvailableAt?: string
  offerSceneId?: string
  aiMadeVisual?: boolean
  reel?: import('@/lib/reels/types').ReelAsset
  reelOption?: string
  eventContext?: string // e.g., "Diwali Special", "Product Launch"

  // Content Bucket Tracking
  bucketId?: string     // links to ContentBucket.id
  bucketName?: string   // e.g. "Hero Product Close-Ups"

  // Stage 1 (Calendar Approval) & Stage 2 (Content Production) Fields
  platforms?: string[]  // Multi-platform badges e.g. ["Instagram", "LinkedIn"]
  conceptSummary?: string // Crisp 2-line concept shown in Stage 1 popup
  rationale?: string    // Optional 1-line hidden "Why this post?" note
  buyerStage?: 'awareness' | 'consideration' | 'conversion'
  cta?: string          // Explicit conversion or engagement CTA
  stage1Reviewed?: boolean // Separate from bulk stage1Approved so reviewed counts are honest
  stage1Approved?: boolean
  stage2Ready?: boolean
  productionStatus?: 'queued' | 'producing' | 'failed' | 'ready'
  productionError?: string | null
  copyJobId?: string
  copyJobStatus?: 'queued' | 'running' | 'ready' | 'questions' | 'failed'
  copyJobStartedAt?: string
  copyJobDeadlineAt?: string
  copyJobUpdatedAt?: string
  copyJobRequestId?: string
  copyJobInputHash?: string
  deliverableMode?: 'type_editorial' | 'photo_required' | 'text_only' | 'reel_shoot'
  assetBrief?: string   // For photo_required: exact real food/product/property shot needed
  uploadedPhotoUrl?: string // Founder-uploaded real photo for this post
  codeArtboardHtml?: string // Phase 2 Tier 1: Bespoke custom-coded HTML/CSS/SVG artboard
  codeArtboardAspect?: '4:5' | '1:1' | '16:9' | '9:16'
  codeArtboardDesignType?: string
  kitVersion?: string
  chatMonth?: import('@/lib/brand-chat/month').MonthPost
  finishedPictures?: import('@/lib/post-artwork').FinishedPictures
  pictureStatus?: 'making' | 'ready'
  pictureError?: string
  picturePlacement?: import('@/lib/image-profile').Placement
  /** The designed layout of each slide (lib/post-layouts). Posts without it keep the old photo-and-text look. */
  designPlan?: import('@/lib/post-layouts').SlidePlan[]
  /** Hash of the slide words `designPlan` was planned for, so changed words get a fresh layout plan. */
  designPlanHash?: string
  generatedImageUrl?: string
  generatedImageModel?: string
  hybridOverlayEnabled?: boolean // Phase 2 Tier 3: Real/AI photo + pixel-exact code typography overlay
  visualLayout?: 'editorial_proof' | 'comparison_split' | 'carousel_cover' | 'metric_receipt'
  innerCopyHeadline?: string
  innerCopySubcopy?: string
  carouselSlides?: import('@/lib/specialist-agents').CarouselSlideItem[]
  reelShootSheet?: import('@/lib/specialist-agents').ReelShootSheet
  outerCaption?: string
  /** Other versions of the caption the owner can swap in with one click. */
  captionOptions?: string[]
  platformCaptions?: Record<string, string>
  qcScore?: number
  qcPassed?: boolean
  verificationReport?: VerificationReport
  visualDataUrl?: string

  // Per-Post Marketing Intelligence (AI-generated)
  psychTrigger?: string // e.g. "Attacks the Nostalgia lever by evoking childhood kitchen memories"
  usageStory?: string // e.g. "Shows the product in a morning chai ritual context"
  strategicPatternId?: string // e.g. "Pattern 01"
  strategicPatternName?: string // e.g. "Polarization-as-Positioning"

  // Story-Specific Fields (only for format: 'Story')
  storyMediaType?: 'video' | 'static' // Video clip or static image
  storyFeature?: string // Instagram feature: Poll, Quiz, Question Box, Countdown, Emoji Slider, Link, Music, Mention
  storyCopy?: string // The actual text overlay copy for the story frame

  // Visual References (AI-found moodboard links)
  visualReferences?: VisualRef[]
  activeReferenceId?: string | null  // which reference is approved/selected
  referenceSearchQuery?: string      // the query used (for re-searching)

  // AGI Performance Tracking (Phase 1)
  publishedAt?: string          // ISO date - when user marked as published
  publishedUrl?: string         // actual post URL on the platform
  publishStatus?: 'draft' | 'published' | 'tracking'  // tracking = Apify scrape scheduled
  publishResults?: Record<string, import('@/lib/publish-contract').CalendarPublishEntry>
  performanceMetrics?: PostPerformanceMetrics
}

export interface PostPerformanceMetrics {
  likes: number
  comments: number
  shares: number
  saves: number
  views: number
  engagementRate: number        // (likes+comments+shares+saves) / followers * 100
  impressions?: number
  reach?: number
  uniqueViewers?: number
  lastUpdatedAt: string         // ISO date
  snapshots: MetricSnapshot[]   // time-series: 24h, 48h, 7d
}

export interface MetricSnapshot {
  type: '24h' | '48h' | '7d' | 'manual'
  capturedAt: string
  likes: number
  comments: number
  shares: number
  saves: number
  views: number
  engagementRate: number
}

export interface VisualRef {
  id: string
  title: string
  imageUrl: string       // direct image URL
  sourceUrl: string      // Pinterest/Insta page link
  sourcePlatform: string // 'pinterest' | 'instagram' | 'behance' | 'dribbble' | 'other'
  description: string    // why this reference matches
  status: 'suggested' | 'approved' | 'custom'  // custom = user pasted their own
}

export interface ContentDraft {
  // Legacy fields (backward compat - used by older drafts)
  hooks: string[]
  caption: string
  visualDescription: string
  hashtags: string

  // Platform-native fields (keyed by DraftField.key from platform-specs.ts)
  platformFields?: Record<string, string>

  // Visual generation
  generatedVisuals?: string[] // base64 image URLs

  // Hook selection
  approvedHookIndex?: number // which hook the user selected

  // Per-post reference images (categorized)
  postReferences?: PostReference[]
}

export interface ToneFingerprint {
  avgSentenceLength: number
  emojiFrequency: number // per 100 words
  hinglishRatio: number // 0-1
  questionFrequency: number // per post
  hashtagDensity: number // avg per post
  topWords: string[] // most used non-stop words
  punchiness: number // 1-10 scale
  analyzedAt: string // ISO date
  sampleSize: number // how many drafts analyzed
}

export interface NiksChatMessage {
  id: string
  mode: 'normal' | 'blanc'
  role: 'user' | 'niks' | 'system'
  deskLabel?: string
  content: string
  toolTrace?: Array<{ id: string; tool: string; summary: string; status: 'ok' | 'warning' }>
  generatedPresentation?: import('@/lib/presentation-agent').CustomPresentationDeck | null
  linkedTaskId?: string | null
  isVoice?: boolean
  createdAt: string
}

export interface BrandChatThread {
  id: string
  title: string
  scopeLabel?: string
  messages: NiksChatMessage[]
  createdAt: string
  updatedAt: string
}

export interface BrandVisualKit {
  font?: string
  fontUrl?: string
  logoName?: string
  logoDataUrl?: string
  logoPlacement?: string
  productShots: Array<{ id: string; name: string; dataUrl?: string }>
  styleScreenshots: Array<{
    id: string
    name: string
    dataUrl?: string
    pinUrl?: string
    look?: string
    source?: string
  }>
  lookSummary?: string
  lookNotUs?: string
  directionMode: 'hunt' | 'prompt'
  externalBrief?: string
  palette?: string[]
  colours?: import('@/lib/onboarding-contracts').BrandKitColour[]
  voice?: import('@/lib/onboarding-contracts').BrandKitVoice
  rules?: string[]
  missing?: string[]
  approvedAt?: string
  sampleVisualApproved?: boolean
}

export interface AgencySchedule {
  id: string
  name: string
  cadence: string
  owner: string
  nextRun: string
  active: boolean
  pipeline: string
  lastOutput: string
  lastRunAt?: string // ISO, set by the background job
}

export interface PendingApproval {
  id: string
  kind: string
  title: string
  detail: string
  actionType: 'post' | 'belief' | 'trend_slot'
  refId?: string
  statement?: string
  scope?: 'permanent' | 'platform' | 'campaign'
  conflictWithRuleId?: string | null
  conflictWithStatement?: string | null
  blockedByVerification?: boolean
  resolved: boolean
}

export interface TrendRadarItem {
  id: string
  source: string
  tag: string
  headline: string
  brandAngle: string
  added?: boolean
}

export interface PostComment {
  id: string
  author: string
  severity: 'minor' | 'major'
  text: string
  routedTo: string
  createdAt: string
}

export interface WorkspaceConnector {
  id: string
  name: string
  category: string
  connected: boolean
  detail: string
}

export interface BrandData {
  id: string
  hasOnboarded: boolean
  brandInfo: BrandInfo | null
  strategy: Strategy | null
  socialStrategyGenerated: boolean
  calendar: CalendarPost[] | null
  contentDrafts: Record<string, ContentDraft>
  draftHistory: Record<string, ContentDraft[]> // A/B Memory: previous variants per post
  predictedMetrics: PredictedMetrics | null
  onboardingPath: 'ai' | 'manual' | null
  researchData: import('@/actions/research').BrandResearch | null
  toneFingerprint: ToneFingerprint | null
  lastKbAudit: string | null // ISO date of last knowledge base audit
  generationEvents: GenerationEvent[] // AI evolution: tracks every generation + user action
  editEvents: EditEventRecord[]       // Pattern detection: tracks every content edit
  dismissedPatterns: string[]          // Pattern keys the user dismissed (don't nag again)
  // V2 BLANC Agency Suite state
  researchVerified?: boolean
  strategyApproved?: boolean
  strategyDeck?: import('@/actions/agencySuite').StrategySlideDeck | null
  onboardingStage?: 'research' | 'fork' | 'strategy' | 'visual_kit' | 'calendar' | 'live'
  visualKit?: BrandVisualKit
  chatOnboarding?: import('@/lib/brand-chat/workflow').ChatSetup
  schedules?: AgencySchedule[]
  approvals?: PendingApproval[]
  trendRadar?: TrendRadarItem[]
  postComments?: Record<string, PostComment[]>
  connectors?: WorkspaceConnector[]
  calendarExpandedToMonth?: boolean
  calendarPhase?: 'approval' | 'production'
  growthIntelDigest?: import('@/lib/specialist-agents').GrowthIntelDigest | null
  savedReelReferences?: Array<{ id: string; url: string; note: string; addedAt: string }>
  claimBank?: VerifiedClaimItem[]
  inhibitedClaims?: string[]
  rejectedBrainRules?: string[]
  netDiffBuffer?: import('@/lib/brain-curator').NetDiffRecord[]
  blancModeActive?: boolean
  agencyTasks?: import('@/lib/task-lifecycle').AgencyTask[]
  niksMessages?: NiksChatMessage[]
  chatThreads?: BrandChatThread[]
  activeChatThreadId?: string | null
  /** Set once this brand's posts live in per-row `public.posts`; prevents `brand_documents` calendar writes. */
  postsMigratedAt?: string
  /** Number of onboarding style picture sets generated. */
  onboardingPictures?: { setsUsed: number; attempts?: number; context?: string; since?: number; active?: { id: string; started: number } }
}

// Stored version of EditEvent (matches lib/edit-pattern-detector.ts but avoids circular import)
export interface EditEventRecord {
  id: string
  postId: string
  platform: string
  format: string
  fieldName: string
  editType: string
  originalText: string
  editedText: string
  timestamp: string
  similarity: number
}

interface BrandState {
  brands: Record<string, BrandData>
  activeBrandId: string | null

  createBrand: (id: string, info: BrandInfo) => void
  setActiveBrand: (id: string) => void
  clearActiveBrand: () => void
  deleteBrand: (id: string) => void

  // Actions for the active brand
  setBrandInfo: (info: BrandInfo) => void
  setStrategy: (strategy: Strategy) => void
  mergeSocialStrategy: (socialData: Partial<Strategy>) => void
  completeOnboarding: () => void

  setCalendar: (posts: CalendarPost[]) => void
  updateCalendarPost: (postId: string, postData: Partial<CalendarPost>) => void
  saveDraft: (postId: string, draft: ContentDraft) => void
  saveDraftVariant: (postId: string, draft: ContentDraft) => void // pushes current draft to history, saves new one
  resetActiveBrand: () => void
  setPredictedMetrics: (metrics: PredictedMetrics) => void
  setOnboardingPath: (path: 'ai' | 'manual') => void
  setResearchData: (data: import('@/actions/research').BrandResearch) => void
  addAiKnowledge: (fact: string) => void
  removeAiKnowledge: (fact: string) => void
  addRejectedBrainRule: (ruleStatement: string) => void
  setNetDiffBuffer: (buffer: import('@/lib/brain-curator').NetDiffRecord[]) => void
  addPendingInsight: (insight: string) => void
  approveInsight: (index: number) => void
  rejectInsight: (index: number) => void
  setToneFingerprint: (fp: ToneFingerprint) => void
  setLastKbAudit: (date: string) => void

  // AI Evolution Tracking
  trackGeneration: (event: GenerationEvent) => void
  logEditDistance: (postId: string, score: number) => void

  // Edit Pattern Detection
  addEditEvent: (event: EditEventRecord) => void
  dismissPattern: (patternKey: string) => void

  // Brand OS Evolution Engine
  addKnowledgeRule: (rule: import('@/lib/brand-os-evolution').KnowledgeRule) => void
  removeKnowledgeRule: (ruleId: string) => void
  updateKnowledgeRule: (ruleId: string, updates: Partial<import('@/lib/brand-os-evolution').KnowledgeRule>) => void
  setLearningPhase: (phase: import('@/lib/brand-os-evolution').LearningPhase) => void
  setOnboardedAt: (date: string) => void

  // AGI Data Layer
  setPlatformHandles: (handles: Record<string, string>) => void
  addCompetitor: (competitor: CompetitorHandle) => void
  removeCompetitor: (competitorId: string) => void
  updateCompetitorScrapedAt: (competitorId: string, date: string) => void

  // V2 BLANC Agency Suite
  setResearchVerified: (verified: boolean) => void
  setStrategyApproved: (approved: boolean) => void
  setStrategyDeck: (deck: import('@/actions/agencySuite').StrategySlideDeck | null) => void
  setOnboardingStage: (stage: BrandData['onboardingStage']) => void
  setVisualKit: (kit: BrandVisualKit) => void
  setSchedules: (schedules: AgencySchedule[]) => void
  setApprovals: (approvals: PendingApproval[]) => void
  setTrendRadar: (items: TrendRadarItem[]) => void
  setConnectors: (connectors: WorkspaceConnector[]) => void
  addPostComment: (postId: string, comment: PostComment) => void
  setCalendarExpandedToMonth: (expanded: boolean) => void
  setCalendarPhase: (phase: 'approval' | 'production') => void
  setGrowthIntelDigest: (digest: import('@/lib/specialist-agents').GrowthIntelDigest | null) => void
  addSavedReelReference: (ref: { url: string; note: string }) => void
  addClaimBankItems: (items: Array<Omit<VerifiedClaimItem, 'id' | 'createdAt'>>, brandId?: string) => void
  addInhibitedClaims: (claims: string[], brandId?: string) => void
  updateCalendarPostForBrand: (brandId: string, postId: string, patch: Partial<CalendarPost>) => void
  setStrategyForBrand: (brandId: string, strategy: Strategy) => void
  setStrategyApprovedForBrand: (brandId: string, approved: boolean) => void
  setStrategyDeckForBrand: (brandId: string, deck: import('@/actions/agencySuite').StrategySlideDeck | null) => void
  setOnboardingStageForBrand: (brandId: string, stage: BrandData['onboardingStage']) => void
  setCalendarForBrand: (brandId: string, calendar: CalendarPost[]) => void
  setCalendarPhaseForBrand: (brandId: string, phase: 'approval' | 'production') => void
  setCalendarExpandedToMonthForBrand: (brandId: string, expanded: boolean) => void
  setTrendRadarForBrand: (brandId: string, items: TrendRadarItem[]) => void
  setApprovalsForBrand: (brandId: string, items: PendingApproval[]) => void
  setSchedulesForBrand: (brandId: string, schedules: AgencySchedule[]) => void
  setGrowthIntelDigestForBrand: (brandId: string, digest: import('@/lib/specialist-agents').GrowthIntelDigest | null) => void
  setVisualKitForBrand: (brandId: string, kit: BrandVisualKit) => void
  setBrandInfoForBrand: (brandId: string, info: BrandInfo) => void
  setResearchDataForBrand: (brandId: string, data: import('@/actions/research').BrandResearch) => void
  setAgencyTasksForBrand: (brandId: string, tasks: import('@/lib/task-lifecycle').AgencyTask[]) => void
  upsertAgencyTaskForBrand: (brandId: string, task: import('@/lib/task-lifecycle').AgencyTask) => void
  appendNiksMessageForBrand: (brandId: string, msg: NiksChatMessage) => void
  createChatThreadForBrand: (brandId: string, opts?: { id?: string; title?: string; scopeLabel?: string; initialMessages?: NiksChatMessage[] }) => string
  setActiveChatThreadForBrand: (brandId: string, threadId: string | null) => void
  appendMessageToChatThread: (brandId: string, threadId: string, msg: NiksChatMessage) => void
  deleteChatThreadForBrand: (brandId: string, threadId: string) => void
  setNetDiffBufferForBrand: (brandId: string, buffer: import('@/lib/brain-curator').NetDiffRecord[]) => void
  addAiKnowledgeForBrand: (brandId: string, rule: string) => void
  removeAiKnowledgeForBrand: (brandId: string, rule: string) => void
  setBlancModeActive: (active: boolean) => void
  setAgencyTasks: (tasks: import('@/lib/task-lifecycle').AgencyTask[]) => void
  upsertAgencyTask: (task: import('@/lib/task-lifecycle').AgencyTask) => void
  appendNiksMessage: (msg: NiksChatMessage) => void
  markBrandPostsMigratedForBrand: (brandId: string, iso?: string) => void
}

const initialBrandData = (): Omit<BrandData, 'id'> => ({
  hasOnboarded: false,
  brandInfo: null,
  strategy: null,
  socialStrategyGenerated: false,
  calendar: null,
  contentDrafts: {},
  draftHistory: {},
  predictedMetrics: null,
  onboardingPath: null,
  researchData: null,
  toneFingerprint: null,
  lastKbAudit: null,
  generationEvents: [],
  editEvents: [],
  dismissedPatterns: []
})

export const useBrandStore = create<BrandState>()(
  persist(
    (set) => ({
      brands: {},
      activeBrandId: null,

      createBrand: (id, info) => set((state) => ({
        brands: { ...state.brands, [id]: { id, ...initialBrandData(), brandInfo: info } },
        activeBrandId: id
      })),

      setActiveBrand: (id) => set({ activeBrandId: id }),
      clearActiveBrand: () => set({ activeBrandId: null }),

      deleteBrand: (id) => {
        void archiveBrandOnServer(id)
        set((state) => {
          const newBrands = { ...state.brands }
          delete newBrands[id]
          return {
            brands: newBrands,
            activeBrandId: state.activeBrandId === id ? (Object.keys(newBrands)[0] || null) : state.activeBrandId
          }
        })
      },

      setBrandInfo: (info) => set((state) => {
        if (!state.activeBrandId) return state;
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...state.brands[state.activeBrandId], brandInfo: info }
          }
        }
      }),

      addAiKnowledge: (fact) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        if (!brand || !brand.brandInfo) return state;

        const currentKb = brand.brandInfo.aiKnowledgeBase || []
        const newKb = [fact, ...currentKb.filter((x) => x !== fact)].slice(0, 40)

        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              brandInfo: { ...brand.brandInfo, aiKnowledgeBase: newKb }
            }
          }
        }
      }),

      removeAiKnowledge: (fact) => set((state) => {
        if (!state.activeBrandId) return state
        const brand = state.brands[state.activeBrandId]
        if (!brand || !brand.brandInfo) return state
        const nextKb = (brand.brandInfo.aiKnowledgeBase || []).filter((x) => x !== fact)
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              brandInfo: { ...brand.brandInfo, aiKnowledgeBase: nextKb },
            },
          },
        }
      }),

      addRejectedBrainRule: (ruleStatement) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        const prev = brand.rejectedBrainRules || []
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              rejectedBrainRules: [ruleStatement, ...prev.filter((x) => x !== ruleStatement)].slice(0, 20),
            },
          },
        }
      }),

      setNetDiffBuffer: (buffer) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...brand, netDiffBuffer: buffer },
          },
        }
      }),

      addPendingInsight: (insight) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        if (!brand || !brand.brandInfo) return state;

        const currentPending = brand.brandInfo.pendingInsights || []
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              brandInfo: { ...brand.brandInfo, pendingInsights: [insight, ...currentPending] }
            }
          }
        }
      }),

      approveInsight: (index) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        if (!brand || !brand.brandInfo) return state;

        const pending = [...(brand.brandInfo.pendingInsights || [])]
        const insight = pending.splice(index, 1)[0]
        if (!insight) return state;

        const currentKb = brand.brandInfo.aiKnowledgeBase || []

        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              brandInfo: {
                ...brand.brandInfo,
                pendingInsights: pending,
                aiKnowledgeBase: [insight, ...currentKb].slice(0, 20)
              }
            }
          }
        }
      }),

      rejectInsight: (index) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        if (!brand || !brand.brandInfo) return state;

        const pending = [...(brand.brandInfo.pendingInsights || [])]
        pending.splice(index, 1)

        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              brandInfo: { ...brand.brandInfo, pendingInsights: pending }
            }
          }
        }
      }),

      setStrategy: (strategy) => set((state) => {
        if (!state.activeBrandId) return state;
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...state.brands[state.activeBrandId], strategy: normalizeStrategy(strategy) as unknown as Strategy }
          }
        }
      }),

      mergeSocialStrategy: (socialData: Partial<Strategy>) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        const mergedStrategy = normalizeStrategy({
          ...brand.strategy,
          ...normalizeSocialStrategy(socialData),
        }) as unknown as Strategy
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              strategy: mergedStrategy,
              socialStrategyGenerated: true,
            }
          }
        }
      }),

      completeOnboarding: () => set((state) => {
        if (!state.activeBrandId) return state;
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...state.brands[state.activeBrandId], hasOnboarded: true }
          }
        }
      }),

      setCalendar: (posts) => set((state) => {
        if (!state.activeBrandId) return state;
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...state.brands[state.activeBrandId], calendar: posts }
          }
        }
      }),

      updateCalendarPost: (postId, postData) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        if (!brand.calendar) return state;
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              calendar: brand.calendar.map(p => p.id === postId ? { ...p, ...postData } : p)
            }
          }
        }
      }),

      saveDraft: (postId, draft) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              contentDrafts: { ...brand.contentDrafts, [postId]: draft }
            }
          }
        }
      }),

      resetActiveBrand: () => set((state) => {
        if (!state.activeBrandId) return state;
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { id: state.activeBrandId, ...initialBrandData() }
          }
        }
      }),

      setPredictedMetrics: (metrics) => set((state) => {
        if (!state.activeBrandId) return state;
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...state.brands[state.activeBrandId], predictedMetrics: metrics }
          }
        }
      }),

      setOnboardingPath: (path) => set((state) => {
        if (!state.activeBrandId) return state;
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...state.brands[state.activeBrandId], onboardingPath: path }
          }
        }
      }),

      setResearchData: (data) => set((state) => {
        if (!state.activeBrandId) return state;
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...state.brands[state.activeBrandId], researchData: data }
          }
        }
      }),

      saveDraftVariant: (postId, draft) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        const currentDraft = brand.contentDrafts[postId]
        const currentHistory = brand.draftHistory?.[postId] || []

        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              contentDrafts: { ...brand.contentDrafts, [postId]: draft },
              draftHistory: {
                ...brand.draftHistory,
                [postId]: currentDraft
                  ? [...currentHistory, currentDraft].slice(-5) // Keep last 5 variants max
                  : currentHistory
              }
            }
          }
        }
      }),

      setToneFingerprint: (fp) => set((state) => {
        if (!state.activeBrandId) return state;
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...state.brands[state.activeBrandId], toneFingerprint: fp }
          }
        }
      }),

      setLastKbAudit: (date) => set((state) => {
        if (!state.activeBrandId) return state;
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...state.brands[state.activeBrandId], lastKbAudit: date }
          }
        }
      }),

      // ── AI Evolution Tracking ──
      trackGeneration: (event) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        const events = [...(brand.generationEvents || []), event].slice(-500)
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...brand, generationEvents: events }
          }
        }
      }),

      logEditDistance: (postId, score) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        const events = [...(brand.generationEvents || [])]
        for (let i = events.length - 1; i >= 0; i--) {
          if (events[i].postId === postId && events[i].status === 'generated') {
            events[i] = { ...events[i], editDistanceScore: score, status: score > 0.85 ? 'approved' : 'edited' }
            break
          }
        }
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...brand, generationEvents: events }
          }
        }
      }),

      // ── Edit Pattern Detection ──
      addEditEvent: (event) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        // Keep last 200 edit events per brand
        const events = [...(brand.editEvents || []), event].slice(-200)
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...brand, editEvents: events }
          }
        }
      }),

      dismissPattern: (patternKey) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        const dismissed = [...(brand.dismissedPatterns || []), patternKey]
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...brand, dismissedPatterns: dismissed }
          }
        }
      }),

      // ── Brand OS Evolution Engine ──

      addKnowledgeRule: (rule) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        if (!brand?.brandInfo) return state;
        const currentRules = brand.brandInfo.knowledgeRules || []
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              brandInfo: {
                ...brand.brandInfo,
                knowledgeRules: [...currentRules, rule]
              }
            }
          }
        }
      }),

      removeKnowledgeRule: (ruleId) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        if (!brand?.brandInfo) return state;
        const currentRules = brand.brandInfo.knowledgeRules || []
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              brandInfo: {
                ...brand.brandInfo,
                knowledgeRules: currentRules.filter(r => r.id !== ruleId)
              }
            }
          }
        }
      }),

      updateKnowledgeRule: (ruleId, updates) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        if (!brand?.brandInfo) return state;
        const currentRules = brand.brandInfo.knowledgeRules || []
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              brandInfo: {
                ...brand.brandInfo,
                knowledgeRules: currentRules.map(r =>
                  r.id === ruleId ? { ...r, ...updates } : r
                )
              }
            }
          }
        }
      }),

      setLearningPhase: (phase) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        if (!brand?.brandInfo) return state;
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              brandInfo: { ...brand.brandInfo, learningPhase: phase }
            }
          }
        }
      }),

      setOnboardedAt: (date) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        if (!brand?.brandInfo) return state;
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              brandInfo: { ...brand.brandInfo, onboardedAt: date }
            }
          }
        }
      }),

      // ── AGI Data Layer Actions ──

      setPlatformHandles: (handles) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        if (!brand?.brandInfo) return state;
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              brandInfo: { ...brand.brandInfo, platformHandles: handles }
            }
          }
        }
      }),

      addCompetitor: (competitor) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        if (!brand?.brandInfo) return state;
        const existing = brand.brandInfo.competitorHandles || []
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              brandInfo: { ...brand.brandInfo, competitorHandles: [...existing, competitor] }
            }
          }
        }
      }),

      removeCompetitor: (competitorId) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        if (!brand?.brandInfo) return state;
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              brandInfo: {
                ...brand.brandInfo,
                competitorHandles: (brand.brandInfo.competitorHandles || []).filter(c => c.id !== competitorId)
              }
            }
          }
        }
      }),

      updateCompetitorScrapedAt: (competitorId, date) => set((state) => {
        if (!state.activeBrandId) return state;
        const brand = state.brands[state.activeBrandId]
        if (!brand?.brandInfo) return state;
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              brandInfo: {
                ...brand.brandInfo,
                competitorHandles: (brand.brandInfo.competitorHandles || []).map(c =>
                  c.id === competitorId ? { ...c, lastScrapedAt: date } : c
                )
              }
            }
          }
        }
      }),

      setResearchVerified: (verified) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...brand, researchVerified: verified }
          }
        }
      }),

      setStrategyApproved: (approved) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              strategyApproved: approved,
              socialStrategyGenerated: approved ? true : brand.socialStrategyGenerated,
            }
          }
        }
      }),

      setStrategyDeck: (deck) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...brand, strategyDeck: deck }
          }
        }
      }),

      setOnboardingStage: (stage) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        return { brands: { ...state.brands, [state.activeBrandId]: { ...brand, onboardingStage: stage } } }
      }),

      setVisualKit: (kit) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        return { brands: { ...state.brands, [state.activeBrandId]: { ...brand, visualKit: kit } } }
      }),

      setSchedules: (schedules) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        return { brands: { ...state.brands, [state.activeBrandId]: { ...brand, schedules } } }
      }),

      setApprovals: (approvals) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        return { brands: { ...state.brands, [state.activeBrandId]: { ...brand, approvals } } }
      }),

      setTrendRadar: (items) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        return { brands: { ...state.brands, [state.activeBrandId]: { ...brand, trendRadar: items } } }
      }),

      setConnectors: (connectors) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        return { brands: { ...state.brands, [state.activeBrandId]: { ...brand, connectors } } }
      }),

      addPostComment: (postId, comment) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        const prevMap = brand.postComments || {}
        const prevList = prevMap[postId] || []
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              postComments: { ...prevMap, [postId]: [...prevList, comment] }
            }
          }
        }
      }),

      setCalendarExpandedToMonth: (expanded) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        return { brands: { ...state.brands, [state.activeBrandId]: { ...brand, calendarExpandedToMonth: expanded } } }
      }),

      setCalendarPhase: (phase) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...brand, calendarPhase: phase }
          }
        }
      }),

      setGrowthIntelDigest: (digest) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...brand, growthIntelDigest: digest }
          }
        }
      }),

      addSavedReelReference: (ref) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        const prev = brand.savedReelReferences || []
        const next = [
          { id: `reel_ref_${Date.now()}`, url: ref.url.trim(), note: ref.note.trim() || 'Saved Reel Reference', addedAt: new Date().toISOString() },
          ...prev.filter((r) => r.url !== ref.url.trim()),
        ].slice(0, 20)
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...brand, savedReelReferences: next }
          }
        }
      }),

      addClaimBankItems: (items, targetBrandId) => set((state) => {
        const bid = targetBrandId || state.activeBrandId
        if (!bid || !state.brands[bid]) return state
        const brand = state.brands[bid]
        const prev = brand.claimBank || []
        const existingNorm = new Set(prev.map((c) => c.claim.trim().toLowerCase()))
        const now = new Date().toISOString()
        const additions: VerifiedClaimItem[] = []
        items.forEach((item, idx) => {
          const clean = item.claim.trim()
          if (!clean || existingNorm.has(clean.toLowerCase())) return
          existingNorm.add(clean.toLowerCase())
          additions.push({
            id: `claim_${Date.now()}_${idx}`,
            claim: clean,
            source: item.source,
            sourceUrl: item.sourceUrl,
            approved: item.approved,
            createdAt: now,
          })
        })
        if (additions.length === 0) return state
        return {
          brands: {
            ...state.brands,
            [bid]: { ...brand, claimBank: [...additions, ...prev].slice(0, 120) },
          },
        }
      }),

      addInhibitedClaims: (claims, targetBrandId) => set((state) => {
        const bid = targetBrandId || state.activeBrandId
        if (!bid || !state.brands[bid]) return state
        const brand = state.brands[bid]
        const prev = brand.inhibitedClaims || []
        const existing = new Set(prev.map((c) => c.trim().toLowerCase()))
        const additions = claims
          .map((c) => c.trim())
          .filter((c) => c.length > 2 && !existing.has(c.toLowerCase()))
        if (additions.length === 0) return state
        return {
          brands: {
            ...state.brands,
            [bid]: { ...brand, inhibitedClaims: [...additions, ...prev].slice(0, 80) },
          },
        }
      }),

      updateCalendarPostForBrand: (brandId, postId, patch) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand || !brand.calendar) return state
        return {
          brands: {
            ...state.brands,
            [brandId]: {
              ...brand,
              calendar: brand.calendar.map((p) => (p.id === postId ? { ...p, ...patch } : p)),
            },
          },
        }
      }),

      setStrategyForBrand: (brandId, strategy) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        return {
          brands: {
            ...state.brands,
            [brandId]: { ...brand, strategy },
          },
        }
      }),

      setStrategyApprovedForBrand: (brandId, approved) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        return {
          brands: {
            ...state.brands,
            [brandId]: {
              ...brand,
              strategyApproved: approved,
              socialStrategyGenerated: approved ? true : brand.socialStrategyGenerated,
            },
          },
        }
      }),

      setStrategyDeckForBrand: (brandId, deck) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        return {
          brands: {
            ...state.brands,
            [brandId]: { ...brand, strategyDeck: deck },
          },
        }
      }),

      setOnboardingStageForBrand: (brandId, stage) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        return {
          brands: {
            ...state.brands,
            [brandId]: { ...brand, onboardingStage: stage },
          },
        }
      }),

      setCalendarForBrand: (brandId, calendar) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        return {
          brands: {
            ...state.brands,
            [brandId]: { ...brand, calendar },
          },
        }
      }),

      setCalendarPhaseForBrand: (brandId, phase) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        return {
          brands: {
            ...state.brands,
            [brandId]: { ...brand, calendarPhase: phase },
          },
        }
      }),

      setVisualKitForBrand: (brandId, kit) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        return {
          brands: {
            ...state.brands,
            [brandId]: { ...brand, visualKit: kit },
          },
        }
      }),

      setBrandInfoForBrand: (brandId, info) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        return {
          brands: {
            ...state.brands,
            [brandId]: { ...brand, brandInfo: info },
          },
        }
      }),

      setResearchDataForBrand: (brandId, data) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        return {
          brands: {
            ...state.brands,
            [brandId]: { ...brand, researchData: data },
          },
        }
      }),

      setAgencyTasksForBrand: (brandId, tasks) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        return {
          brands: {
            ...state.brands,
            [brandId]: { ...brand, agencyTasks: tasks },
          },
        }
      }),

      upsertAgencyTaskForBrand: (brandId, task) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        const prev = brand.agencyTasks || []
        const exists = prev.some((t) => t.id === task.id)
        const next = exists ? prev.map((t) => (t.id === task.id ? task : t)) : [...prev, task]
        return {
          brands: {
            ...state.brands,
            [brandId]: { ...brand, agencyTasks: next },
          },
        }
      }),

      appendNiksMessageForBrand: (brandId, msg) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        const prev = brand.niksMessages || []
        if (prev.some((m) => m.id === msg.id)) return state
        return {
          brands: {
            ...state.brands,
            [brandId]: { ...brand, niksMessages: [...prev.slice(-79), msg] },
          },
        }
      }),

      setNetDiffBufferForBrand: (brandId, buffer) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        return {
          brands: {
            ...state.brands,
            [brandId]: { ...brand, netDiffBuffer: buffer },
          },
        }
      }),

      addAiKnowledgeForBrand: (brandId, rule) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand || !brand.brandInfo) return state
        const clean = rule.trim()
        if (!clean) return state
        const prev = brand.brandInfo.aiKnowledgeBase || []
        if (prev.some((r) => r.trim().toLowerCase() === clean.toLowerCase())) return state
        return {
          brands: {
            ...state.brands,
            [brandId]: {
              ...brand,
              brandInfo: { ...brand.brandInfo, aiKnowledgeBase: [clean, ...prev].slice(0, 120) },
            },
          },
        }
      }),

      removeAiKnowledgeForBrand: (brandId, rule) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand || !brand.brandInfo) return state
        const key = rule.trim().toLowerCase()
        const prev = brand.brandInfo.aiKnowledgeBase || []
        return {
          brands: {
            ...state.brands,
            [brandId]: {
              ...brand,
              brandInfo: {
                ...brand.brandInfo,
                aiKnowledgeBase: prev.filter((r) => r.trim().toLowerCase() !== key),
              },
            },
          },
        }
      }),

      setBlancModeActive: (active) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...brand, blancModeActive: active }
          }
        }
      }),

      setAgencyTasks: (tasks) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...brand, agencyTasks: tasks }
          }
        }
      }),

      upsertAgencyTask: (task) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        const prev = brand.agencyTasks || []
        const exists = prev.some((t) => t.id === task.id)
        const next = exists ? prev.map((t) => (t.id === task.id ? task : t)) : [...prev, task]
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: { ...brand, agencyTasks: next }
          }
        }
      }),

      appendNiksMessage: (msg) => set((state) => {
        if (!state.activeBrandId || !state.brands[state.activeBrandId]) return state
        const brand = state.brands[state.activeBrandId]
        return {
          brands: {
            ...state.brands,
            [state.activeBrandId]: {
              ...brand,
              niksMessages: [...(brand.niksMessages || []), msg].slice(-120)
            }
          }
        }
      }),

      createChatThreadForBrand: (brandId, opts) => {
        const newId = opts?.id || `chat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        const now = new Date().toISOString()
        set((state) => {
          const brand = state.brands[brandId]
          if (!brand) return state
          const thread: BrandChatThread = {
            id: newId,
            title: (opts?.title || 'New Chat').slice(0, 64),
            scopeLabel: opts?.scopeLabel,
            messages: opts?.initialMessages || [],
            createdAt: now,
            updatedAt: now,
          }
          const existing = brand.chatThreads || []
          return {
            brands: {
              ...state.brands,
              [brandId]: {
                ...brand,
                chatThreads: [thread, ...existing].slice(0, 40),
                activeChatThreadId: newId,
              },
            },
          }
        })
        return newId
      },

      setActiveChatThreadForBrand: (brandId, threadId) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        return {
          brands: {
            ...state.brands,
            [brandId]: { ...brand, activeChatThreadId: threadId },
          },
        }
      }),

      appendMessageToChatThread: (brandId, threadId, msg) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        const existing = brand.chatThreads || []
        const now = new Date().toISOString()
        const hasThread = existing.some((t) => t.id === threadId)
        const nextThreads = hasThread
          ? existing.map((t) => {
              if (t.id !== threadId) return t
              const nextMessages = [...t.messages, msg].slice(-80)
              const autoTitle =
                (t.title === 'New Chat' || t.title.startsWith('Chat ')) && msg.role === 'user'
                  ? msg.content.trim().slice(0, 48)
                  : t.title
              return { ...t, title: autoTitle, messages: nextMessages, updatedAt: now }
            })
          : [
              {
                id: threadId,
                title: msg.role === 'user' ? msg.content.trim().slice(0, 48) : 'New Chat',
                messages: [msg],
                createdAt: now,
                updatedAt: now,
              },
              ...existing,
            ].slice(0, 40)
        return {
          brands: {
            ...state.brands,
            [brandId]: {
              ...brand,
              chatThreads: nextThreads,
              activeChatThreadId: threadId,
            },
          },
        }
      }),

      deleteChatThreadForBrand: (brandId, threadId) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        const nextThreads = (brand.chatThreads || []).filter((t) => t.id !== threadId)
        const nextActive =
          brand.activeChatThreadId === threadId ? (nextThreads[0]?.id || null) : brand.activeChatThreadId
        return {
          brands: {
            ...state.brands,
            [brandId]: {
              ...brand,
              chatThreads: nextThreads,
              activeChatThreadId: nextActive,
            },
          },
        }
      }),

      setCalendarExpandedToMonthForBrand: (brandId, expanded) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        return { brands: { ...state.brands, [brandId]: { ...brand, calendarExpandedToMonth: expanded } } }
      }),

      setTrendRadarForBrand: (brandId, items) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        return { brands: { ...state.brands, [brandId]: { ...brand, trendRadar: items } } }
      }),

      setApprovalsForBrand: (brandId, items) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        return { brands: { ...state.brands, [brandId]: { ...brand, approvals: items } } }
      }),

      setSchedulesForBrand: (brandId, schedules) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        return { brands: { ...state.brands, [brandId]: { ...brand, schedules } } }
      }),

      setGrowthIntelDigestForBrand: (brandId, digest) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand) return state
        return { brands: { ...state.brands, [brandId]: { ...brand, growthIntelDigest: digest } } }
      }),

      markBrandPostsMigratedForBrand: (brandId, iso) => set((state) => {
        const brand = state.brands[brandId]
        if (!brand || brand.postsMigratedAt) return state
        return {
          brands: {
            ...state.brands,
            [brandId]: { ...brand, postsMigratedAt: iso || new Date().toISOString() },
          },
        }
      }),
    }),
    {
      name: 'cadence-brand-storage',
      storage: {
        getItem: async (name) => {
          if (typeof window === 'undefined') return null
          const { get } = await import('idb-keyval')
          const key = await getUserStorageKey(name)
          if (!key) return null // signed out: nothing on this device belongs to anyone yet
          const val = await get(key)
          // Fallback: migrate from old un-keyed storage if exists
          if (!val) {
            const oldVal = await get(name)
            if (oldVal) {
              const { set, del } = await import('idb-keyval')
              await set(key, oldVal) // migrate to user-keyed
              if (key !== name) await del(name) // one owner only, never the next person on this browser
              return await withServerState(JSON.parse(oldVal as string))
            }
            // Also check localStorage
            if (typeof localStorage !== 'undefined') {
              const lsVal = localStorage.getItem(name)
              if (lsVal) {
                const { set } = await import('idb-keyval')
                await set(key, lsVal)
                localStorage.removeItem(name)
                return await withServerState(JSON.parse(lsVal))
              }
            }
          }
          const local = val ? JSON.parse(val as string) : null
          return await withServerState(local)
        },
        setItem: async (name, value) => {
          if (typeof window === 'undefined') return
          const { set } = await import('idb-keyval')
          const key = await getUserStorageKey(name)
          if (!key) return
          await set(key, JSON.stringify(value)) // local cache
          scheduleSave(brandsForServerDocumentSave(value.state.brands || {})) // server settings (never posts once migrated)
        },
        removeItem: async (name) => {
          if (typeof window === 'undefined') return
          const { del } = await import('idb-keyval')
          const key = await getUserStorageKey(name)
          if (key) await del(key)
        },
      },
      onRehydrateStorage: () => (state) => {
        if (!state?.brands) return
        for (const id of Object.keys(state.brands)) {
          const brand = state.brands[id]
          if (brand?.strategy) {
            brand.strategy = normalizeStrategy(brand.strategy) as unknown as Strategy
          }
        }
      },
    }
  )
)

/** Read explicit ?brandId= from URL so multi-brand tabs and refreshes NEVER switch to Brand A. */
function getUrlBrandId(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return new URLSearchParams(window.location.search).get('brandId')
  } catch {
    return null
  }
}

function isOnOnboardingRoute(): boolean {
  if (typeof window === 'undefined') return false
  return window.location.pathname.startsWith('/onboarding')
}

function mergeBrandDataSafe(serverBrand: BrandData | undefined, localBrand: BrandData | undefined): BrandData {
  if (!serverBrand) return localBrand!
  if (!localBrand) return serverBrand
  const mergedKb = Array.from(
    new Set([
      ...(localBrand.brandInfo?.aiKnowledgeBase || []),
      ...(serverBrand.brandInfo?.aiKnowledgeBase || []),
    ])
  ).slice(0, 120)
  const mergedInhibited = Array.from(
    new Set([
      ...(localBrand.inhibitedClaims || []),
      ...(serverBrand.inhibitedClaims || []),
    ])
  ).slice(0, 80)
  const seenClaims = new Set<string>()
  const mergedClaims: VerifiedClaimItem[] = []
  for (const item of [...(localBrand.claimBank || []), ...(serverBrand.claimBank || [])]) {
    const k = item.claim.trim().toLowerCase()
    if (k && !seenClaims.has(k)) {
      seenClaims.add(k)
      mergedClaims.push(item)
    }
  }
  return {
    ...serverBrand,
    ...localBrand,
    brandInfo: localBrand.brandInfo
      ? { ...localBrand.brandInfo, aiKnowledgeBase: mergedKb }
      : serverBrand.brandInfo
        ? { ...serverBrand.brandInfo, aiKnowledgeBase: mergedKb }
        : null,
    strategyDeck: localBrand.strategyDeck || serverBrand.strategyDeck || null,
    strategy: localBrand.strategy || serverBrand.strategy || null,
    calendar: (localBrand.calendar && localBrand.calendar.length > 0) ? localBrand.calendar : serverBrand.calendar || null,
    claimBank: mergedClaims.slice(0, 120),
    inhibitedClaims: mergedInhibited,
  }
}

function mergeBrandMaps(
  serverBrands: Record<string, BrandData>,
  localBrands: Record<string, BrandData>
): Record<string, BrandData> {
  const keys = new Set([...Object.keys(serverBrands || {}), ...Object.keys(localBrands || {})])
  const out: Record<string, BrandData> = {}
  for (const id of keys) {
    out[id] = mergeBrandDataSafe(serverBrands?.[id], localBrands?.[id])
  }
  return out
}

/**
 * Merge server brands with local brands without ever losing a freshly created
 * in-memory brand created while async hydration was in flight, and NEVER
 * snapping activeBrandId onto Brand A while creating a new brand.
 */
type PersistedBrands = { state: Pick<BrandState, 'brands' | 'activeBrandId'>; version?: number }

async function withServerState(local: PersistedBrands | null): Promise<PersistedBrands | null> {
  const localBrands = local?.state?.brands || {}
  const serverBrands = await loadFromServer(localBrands)
  if (!serverBrands) {
    if (!local?.state?.brands) return local
    const reconciled: Record<string, BrandData> = {}
    for (const [id, b] of Object.entries(local.state.brands)) {
      reconciled[id] = b ? reconcileStaleBrandPosts(b) : b
    }
    return { ...local, state: { ...local.state, brands: reconciled } }
  }

  // Also preserve any brand created in memory before hydration resolved
  const liveState: BrandState | null = typeof useBrandStore !== 'undefined' ? useBrandStore.getState() : null
  const mergedBrands = mergeBrandMaps(serverBrands, liveState?.brands || {})
  for (const id of Object.keys(mergedBrands)) {
    if (mergedBrands[id]) mergedBrands[id] = reconcileStaleBrandPosts(mergedBrands[id])
  }

  const urlBrandId = getUrlBrandId()
  const onOnboarding = isOnOnboardingRoute()
  const candidateActive: string | null =
    (urlBrandId && mergedBrands[urlBrandId] ? urlBrandId : null) ||
    liveState?.activeBrandId ||
    (onOnboarding ? null : local?.state?.activeBrandId || null)
  const firstId: string | null = onOnboarding ? null : Object.keys(mergedBrands)[0] || null
  const activeBrandId: string | null = candidateActive && mergedBrands[candidateActive] ? candidateActive : firstId

  return {
    version: local?.version ?? 0,
    state: {
      ...(local?.state || {}),
      brands: mergedBrands,
      activeBrandId,
    },
  }
}

// A teammate's concurrent edit was merged on save: show the merged copy.
// `snapshot` is what was being saved, so edits made since then are kept as well.
// For migrated brands (`postsMigratedAt`), keep the in-memory `posts`-table calendar intact.
onRemoteBrand((id, data, snapshot) => {
  useBrandStore.setState((state) => {
    const live = state.brands[id]
    const merged = live ? mergeBrandThreeWay(snapshot, live, data) : data
    const keepLivePosts = Boolean((live?.postsMigratedAt || data?.postsMigratedAt) && live?.calendar?.length)
    return {
      brands: {
        ...state.brands,
        [id]: keepLivePosts ? { ...merged, calendar: live!.calendar } : merged,
      },
    }
  })
})

/**
 * Strip `calendar` from migrated brands before syncing to `brand_documents`,
 * enforcing Phase 1 Item A: once migrated, nothing writes posts into the brand record again.
 */
export function brandsForServerDocumentSave(brands: Record<string, BrandData>): Record<string, BrandData> {
  const out: Record<string, BrandData> = {}
  for (const [id, brand] of Object.entries(brands || {})) {
    if (!brand) continue
    out[id] = brand.postsMigratedAt && brand.calendar?.length
      ? { ...brand, calendar: [] }
      : brand
  }
  return out
}

/** Flush brand settings to `brand_documents` while stripping `calendar` for migrated brands. */
export async function flushBrandSettingsSync(brands?: Record<string, BrandData>): Promise<boolean> {
  const source = brands ?? useBrandStore.getState().brands
  return flushBrandSync(brandsForServerDocumentSave(source || {}))
}

/**
 * Explicitly pull all brands from Supabase Postgres and merge any local unsynced
 * brands upward. Safe to call on /dashboard and /studio mount, and after login.
 */
export async function syncBrandsFromServer(): Promise<boolean> {
  if (typeof window === 'undefined') return false
  const live = useBrandStore.getState()
  const serverBrands = await loadFromServer(live.brands || {})
  if (!serverBrands) return false

  // `serverBrands` already contains `live`; add only what was edited while it was loading
  const latestLive = useBrandStore.getState()
  const mergedBrands: Record<string, BrandData> = { ...serverBrands }
  for (const [id, now] of Object.entries(latestLive.brands || {})) {
    if (!now) continue
    mergedBrands[id] = serverBrands[id]
      ? live.brands?.[id]
        ? mergeBrandThreeWay(live.brands[id], now, serverBrands[id])
        : mergeBrandDataSafe(serverBrands[id], now)
      : now
  }

  for (const id of Object.keys(mergedBrands)) {
    const brand = mergedBrands[id]
    const live = latestLive.brands?.[id]
    if (brand && (brand.postsMigratedAt || live?.postsMigratedAt) && live?.calendar?.length) {
      mergedBrands[id] = { ...brand, postsMigratedAt: brand.postsMigratedAt || live.postsMigratedAt, calendar: live.calendar }
    }
    if (mergedBrands[id]?.strategy) {
      mergedBrands[id].strategy = normalizeStrategy(mergedBrands[id].strategy) as unknown as Strategy
    }
    if (mergedBrands[id]) {
      mergedBrands[id] = reconcileStaleBrandPosts(mergedBrands[id])
    }
  }

  const urlBrandId = getUrlBrandId()
  const onOnboarding = isOnOnboardingRoute()
  const candidateActive =
    (urlBrandId && mergedBrands[urlBrandId] ? urlBrandId : null) ||
    latestLive.activeBrandId
  const firstId = onOnboarding ? null : Object.keys(mergedBrands)[0] || null
  const activeBrandId = candidateActive && mergedBrands[candidateActive] ? candidateActive : firstId

  useBrandStore.setState({
    brands: mergedBrands,
    activeBrandId,
  })
  return true
}

/** Get a user-specific storage key so each login gets isolated data */
async function getUserStorageKey(baseName: string): Promise<string | null> {
  if (typeof window === 'undefined') return baseName
  try {
    const { createBrowserClient } = await import('@supabase/ssr')
    const supabase = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    )
    // Reads the local session, so a network hiccup can never file one person's work under a shared key
    const { data } = await supabase.auth.getSession()
    if (data?.session?.user?.id) {
      return `${baseName}::${data.session.user.id}`
    }
  } catch {
    // Handled below
  }
  return process.env.NODE_ENV === 'production' ? null : baseName
}

/** Remove the signed-in account’s cache before clearing the browser session. */
export async function clearLocalBrandData() {
  const key = await getUserStorageKey('cadence-brand-storage')
  if (!key) return
  const { del } = await import('idb-keyval')
  await del(key)
}
