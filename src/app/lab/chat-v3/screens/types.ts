export type BusinessSlug = 'grey-soul' | 'northline' | 'kora-clay'

export type SampleState =
  | 'normal'
  | 'first_week'
  | 'quiet'
  | 'failed'
  | 'held'
  | 'paused'

export type DeliveryMode =
  | 'auto_publish'
  | 'ready_to_share'
  | 'private_upload'
  | 'manual_only'

export type PostStatus =
  | 'preparing'
  | 'needs_review'
  | 'held'
  | 'scheduled'
  | 'ready_to_share'
  | 'sent_confirmed'
  | 'sent_manual'
  | 'failed'
  | 'shelved'

export type PlatformId =
  | 'instagram'
  | 'facebook'
  | 'whatsapp'
  | 'google_business'
  | 'linkedin'
  | 'youtube'
  | 'pinterest'
  | 'tiktok'
  | 'website'

export type AgentRole =
  | 'Strategist'
  | 'Writer'
  | 'Designer'
  | 'Trend scout'
  | 'Competitor watch'
  | 'Analyst'

export interface BrandIdentity {
  ownerFirstName?: string
  id: string
  slug: BusinessSlug | null
  name: string
  category: string
  location: string
  locale: string
  currency: string
  timeZone: string
  website: string
  handle: string
  logoMark: 'grey-soul' | 'northline' | 'kora-clay' | null
  logoUrl?: string
  brandColors: { primary: string; accent: string; surface: string }
}

export interface AskSubject {
  section: string
  itemId: string
  label: string
  summary?: string
}

export interface ActionReceipt {
  id: string
  summary: string
  why: string
  timestamp: string
  targetId?: string
  reversible?: boolean
  undone?: boolean
}

export interface MetricCardData {
  id: string
  label: string
  value: string
  rawValue: number | null
  trend: string
  trendDirection: 'up' | 'down' | 'flat' | 'pending'
  updatedAt: string
  source: string
  period: string
  comparison: string
  meaning: string
  blancTake: string
  missingReason?: string
  connectActionLabel?: string
  unavailable?: boolean
}

export interface SchedulePostItem {
  id: string
  deliveryId: string
  dayLabel: string
  dateLabel: string
  localTime: string
  title: string
  platform: PlatformId
  platformLabel: string
  format: string
  deliveryMode: DeliveryMode
  status: PostStatus
  thumbnail: string
  thumbnailAlt: string
  headlineOverlay?: string
  holdReason?: string
  holdDeadline?: string
  holdFallback?: string
  failureReason?: string
  liveUrl?: string
  canMove?: boolean
  nextAvailableSlot?: string
}

export interface PerformancePostSummary {
  id: string
  postId: string
  title: string
  publishedAt: string
  platformLabel: string
  thumbnail: string
  thumbnailAlt: string
  metricLabel: string
  metricValue: string
  comparisonNote: string
  reason: string
  source: string
  insufficientData?: boolean
  whenComparable?: string
}

export interface OwnerTaskItem {
  id: string
  priority: number
  title: string
  unlocks: string
  kind: 'answer' | 'approve' | 'fix' | 'confirm' | 'share'
  role: AgentRole
  deadline?: string
  safeDefault?: string
  targetId: string
  copyUrl?: string
  quickAnswers?: string[]
  canSkip: boolean
  doneLabel: string
}

export interface ConnectorSummary {
  id: string
  platform: PlatformId
  label: string
  handle: string
  readStatus: 'connected' | 'public_only' | 'disconnected' | 'unavailable'
  readDetail: string
  postStatus: 'direct' | 'share_only' | 'private_only' | 'needs_fix' | 'not_connected'
  postDetail: string
  lastChecked: string
  affectedPostsCount?: number
  affectedPostTitles?: string[]
  needsFixReason?: string
  limitationNote?: string
  nextCheck?: string
  canConnect?: boolean
  canDisconnect?: boolean
  isShareOnly?: boolean
}

export interface CompetitorHighlight {
  id: string
  rivalName: string
  platformLabel: string
  observedAt: string
  exampleTitle: string
  finding: string
  blancTake: string
  signal?: string
  deadline?: string
  sourceLabel: string
  thumbnail?: string
  thumbnailAlt?: string
  isQuiet?: boolean
  checkedChannels?: string[]
  nextCheck?: string
}

export interface TeamActivityItem {
  id: string
  role: AgentRole
  action: string
  outputLabel: string
  outputId: string
  completedAt: string
  nextRun: string
  failed?: boolean
  failureDetail?: string
}

export interface AgentControlItem {
  id: string
  role: AgentRole
  jobKey: string
  summary: string
  cadence: string
  lastOutput: string
  optional: boolean
  enabled: boolean
  constraintNote?: string
}

export interface ChatTurn {
  id: string
  actor: 'owner' | 'blanc'
  role?: AgentRole
  body: string
  timestamp: string
  links?: { href: string; label: string; role: AgentRole }[]
  emailPreview?: { subject: string; body: string }
  subject?: AskSubject
  receipt?: ActionReceipt
}

export interface PauseState {
  isPaused: boolean
  pausedUntil?: string
  pausedManually?: boolean
  reason?: string
  heldCount: number
  heldTitles: string[]
  resumePreview: string
  lastConfirmedAt: string
  failedSync?: boolean
}

export interface WhatsNextData {
  mode: 'post' | 'preparing' | 'held' | 'failed' | 'paused'
  postId?: string
  title: string
  dateTime: string
  channelLabel: string
  deliveryModeLabel: string
  detail: string
  thumbnail?: string
  thumbnailAlt?: string
  actionLabel: string
  secondaryActionLabel?: string
  holdOrFailureReason?: string
}

export interface HomeScreenProps {
  initialDraft?: string
  live?: boolean
  brand: BrandIdentity
  whatsNext: WhatsNextData
  schedule: {
    weekRange: string
    lastChecked: string
    failedToRefresh?: boolean
    posts: SchedulePostItem[]
  }
  last30Days: {
    periodLabel: string
    stageNote: string
    views: string[]
    activeView: string
    metrics: MetricCardData[]
    sourceDelayed?: boolean
    delayedDetail?: string
  }
  topPost: PerformancePostSummary
  quietestPost: PerformancePostSummary
  tasks: OwnerTaskItem[]
  connectors: ConnectorSummary[]
  competitor: CompetitorHighlight
  teamActivity: TeamActivityItem[]
  agents: AgentControlItem[]
  chat: {
    turns: ChatTurn[]
    openPoints: Array<{ id: string; prompt: string; role: AgentRole; unlocks: string }>
    sendFailed?: boolean
  }
  pauseState: PauseState
  onAskAbout: (subject: AskSubject) => void
  onOpenPost: (postId: string) => void
  onOpenWeek: () => void
  onOpenConnectors: (connectorId?: string) => void
  onDoneTask: (taskId: string, answer?: string) => void
  onSkipTask: (taskId: string) => void
  onUndo: (receiptId: string) => void
  onMakeMoreLikeThis: (postId: string) => void
  onAddExperiment: (postId: string) => void
  onCompetitorAction: (competitorId: string, action: 'make_ours' | 'not_for_us') => void
  onConnectorAction: (connectorId: string, action: 'connect' | 'fix' | 'share') => void
  onRetryJob: (activityId: string) => void
  onToggleAgent: (agentId: string, enabled: boolean) => void
  onSendMessage: (message: string, subject?: AskSubject) => void | Promise<void>
  onPause: (mode: 'until_date' | 'manual', untilDate?: string) => void
  onResume: () => void
  onShareNow: (postId: string) => void
  onMovePost: (postId: string, slot: string) => void
}

export interface KitEvidence {
  origin: string
  excerpt: string
  sourceUrl?: string
  observedDate: string
  confidence: 'High' | 'Medium' | 'Needs check'
  confirmed: boolean
  confirmedBy?: string
  confirmedAt?: string
  history?: string[]
}

export interface KitItem {
  id: string
  title: string
  guidance: string
  metaTag?: string
  goodExample?: string
  badExample?: string
  beforeText?: string
  afterText?: string
  ruleStatus?: 'active' | 'skipped' | 'undone'
  swatchHex?: string
  swatchJob?: string
  affectedPosts?: string[]
  evidence: KitEvidence
  needsReview?: boolean
  reviewPrompt?: string
}

export type KitSectionKey =
  | 'facts'
  | 'customers'
  | 'why_us'
  | 'voice'
  | 'look'
  | 'gold_examples'
  | 'archetypes'
  | 'calendar'
  | 'guardrails'
  | 'learned'

export interface KitSection {
  id: KitSectionKey
  number: number
  title: string
  summary: string
  status: 'ready' | 'needs_review' | 'empty'
  checkedCount: number
  totalCount: number
  emptyQuestion: string
  items: KitItem[]
}

export interface ProductLibraryItem {
  id: string
  name: string
  priceFormatted: string
  photo: string
  photoAlt: string
  isCurrent: boolean
  confirmed: boolean
  usedInPostsCount: number
  updatedAt: string
}

export interface BrandKitScreenProps {
  onUploadPhoto?: (file: File) => Promise<string>
  brand: BrandIdentity
  kitStatus: {
    ready: boolean
    version: string
    reviewedCount: number
    totalReviewCount: number
    lastUpdated: string
    pendingImpactNote?: string
    saveError?: string
  }
  sections: KitSection[]
  products: ProductLibraryItem[]
  voiceSpec?: {
    traits: string[]
    languageMix: string
    useWords: string[]
    avoidWords: string[]
  }
  lookSpec?: {
    displayFont: string
    bodyFont: string
    photoApproach: string
    swatches: Array<{ name: string; hex: string; job: string }>
  }
  onSelectSection: (sectionId: KitSectionKey) => void
  onAddItem: (sectionId: KitSectionKey, item: { title: string; guidance: string }) => void
  onEditItem: (sectionId: KitSectionKey, itemId: string, updated: { title: string; guidance: string }) => void
  onRemoveItem: (sectionId: KitSectionKey, itemId: string) => void
  onReviewDecision: (sectionId: KitSectionKey, itemId: string, decision: 'keep' | 'fix' | 'remove') => void
  onFinishReview: () => void
  onUndoRule: (itemId: string) => void
  onProductAction: (
    productId: string,
    action: 'confirm' | 'replace' | 'rename' | 'remove' | 'add',
    payload?: { name?: string; price?: string; photo?: string },
  ) => void | Promise<unknown>
  onAskAbout: (subject: AskSubject) => void
}

export interface WeeklyNoteData {
  id: string
  weekRange: string
  dateLabel: string
  isQuiet: boolean
  headline: string
  summary: string
  credits: AgentRole[]
  evidencePoints: Array<{ id: string; label: string; value: string; source: string }>
  read: boolean
  delayedInputsNote?: string
  nextCheckLabel: string
}

export interface WeeklyDecisionData {
  id: string
  question: string
  proposedAnswer: string
  reason: string
  deadline: string
  safeDefault: string
  affectedPostTitle?: string
  resolvedChoice?: 'accepted' | 'changed' | 'skipped'
  resolvedDetail?: string
}

export interface EditLessonCandidate {
  id: string
  postTitle: string
  editedAt: string
  before: string
  after: string
  proposedRule: string
  reason: string
  status: 'pending' | 'applied' | 'skipped' | 'undone'
}

export interface GoalTargetProgress {
  goalName: string
  signalLabel: string
  isProxy: boolean
  proxyNote?: string
  startingValue: string
  currentValue: string
  targetValue: string
  comparisonPeriod: string
  source: string
  pendingReason?: string
  impactNote: string
}

export interface WeekScreenProps {
  onRunTeam?: () => void
  brand: BrandIdentity
  weekRange: string
  isPaused?: boolean
  pausedNotice?: string
  days: SchedulePostItem[]
  weeklyNote: WeeklyNoteData
  decision: WeeklyDecisionData | null
  editLessons: EditLessonCandidate[]
  resultsAndTargets: GoalTargetProgress
  onOpenPost: (postId: string) => void
  onMovePost: (postId: string, nextSlot: string) => void
  onSharePost: (postId: string) => void
  onMarkNoteRead: (noteId: string) => void
  onDecisionAction: (decisionId: string, action: 'accept' | 'change' | 'skip', note?: string) => void
  onApplyLessonsBatch: (lessonIds: string[]) => void
  onSkipLessonsBatch: (lessonIds: string[]) => void
  onUndoLesson: (lessonId: string) => void
  onReviseGoal: (nextGoal: string) => void
  onAskAbout: (subject: AskSubject) => void
}

export type ReviewFlagType = 'face' | 'new_product' | 'price' | 'claim'

export interface ReviewFlagItem {
  id: string
  postId: string
  postTitle: string
  type: ReviewFlagType
  label: string
  detail: string
  proofOrConsent: string
  status: 'needs_check' | 'confirmed' | 'fixed' | 'left_held'
}

export interface MonthPlanRationale {
  id: string
  because: string
  doing: string
  source: string
  weekTheme: string
}

export interface MonthPostPreview {
  purpose?: string
  rationale?: string
  failureReason?: string
  id: string
  deliveryId: string
  dateLabel: string
  dayLabel: string
  localTime: string
  weekNumber: number
  title: string
  platform: PlatformId
  platformLabel: string
  format: string
  deliveryMode: DeliveryMode
  status: PostStatus
  thumbnail: string
  thumbnailAlt: string
  headline: string
  subline: string
  caption: string
  flags: ReviewFlagItem[]
  holdReason?: string
  holdDeadline?: string
  holdFallback?: string
  isRedo?: boolean
  layoutStyle: 'editorial' | 'strip' | 'split' | 'quote'
}

export interface MonthBriefIdea {
  id: string
  title: string
  source: string
  targetMonth: string
  note: string
  removed?: boolean
}

export interface RethinkProposal {
  remainingThisMonth: number
  proposedDirection: string
  samples: Array<{ id: string; title: string; format: string; thumbnail: string; thumbnailAlt: string; caption: string }>
}

export interface MonthScreenProps {
  live?: boolean
  brand: BrandIdentity
  monthLabel: string
  planSummary: {
    themes: Array<{ week: number; title: string; focus: string }>
    formatMix: string
    keyDates: string[]
    rationales: MonthPlanRationale[]
    stageNote?: string
  }
  posts: MonthPostPreview[]
  heldPosts: MonthPostPreview[]
  batchApproval: {
    readyCount: number
    heldCount: number
    redoCount: number
    deliverySummary: string
    approved: boolean
    firstPostSummary: string
    isFirstMonth?: boolean
    saveError?: string
  }
  rethink: RethinkProposal
  nextMonth: {
    monthLabel: string
    opensOn: string
    prepStep: string
    unapprovedNotice: string
    evergreenOptIn: boolean
    evergreenNote?: string
    readyToOpen?: boolean
  }
  ideas: MonthBriefIdea[]
  onApproveBatch: (postIds: string[]) => void | Promise<void>
  onUndoApproveBatch: () => void
  onResolveFlag: (flagId: string, action: 'confirm' | 'fix' | 'leave_held', note?: string) => void
  onOpenPost: (postId: string) => void
  onRethinkSubmit: (reason: string) => void
  onRethinkDecision: (decision: 'use_direction' | 'keep_existing') => void
  onIdeaAction: (ideaId: string, action: 'change' | 'remove' | 'undo', nextText?: string) => void
  onOpenNextMonth: () => void
  onAskAbout: (subject: AskSubject) => void
}

export interface NativePlatformVariant {
  platform: PlatformId
  platformLabel: string
  formatLabel: string
  aspectRatio: '1:1' | '4:5' | '9:16' | '16:9'
  dimensions: string
  supported: boolean
  unsupportedReason?: string
  fallbackExportLabel?: string
  image: string
  images?: string[]
  imageAlt: string
  headline: string
  caption: string
  deliveryMode: DeliveryMode
}

export interface PictureAlternative {
  id: string
  label: string
  src: string
  alt: string
  sourceNote: string
}

export interface PostDetailScreenProps {
  live?: boolean
  brand: BrandIdentity
  post: {
    id: string
    deliveryId: string
    title: string
    status: PostStatus
    dateLabel: string
    localTime: string
    revision: string
    deliveryMode: DeliveryMode
    variants: NativePlatformVariant[]
    whyThisPost: {
      goal: string
      observedNumbers: string
      kitFactsUsed: Array<{ id: string; label: string; source: string }>
      missingProof?: string
    }
    exceptionFlag?: ReviewFlagItem
    alternatives: PictureAlternative[]
    productPhotos: PictureAlternative[]
    eligibleSlots: Array<{ id: string; label: string; note: string }>
    shareHandoff: {
      channelLabel: string
      instructions: string[]
      assetFilename: string
      sharedConfirmed?: boolean
      sharedLink?: string
    }
    publishedResult?: {
      confirmedBy: 'provider' | 'owner_manual'
      liveUrl?: string
      publishedAt: string
      metricsLastChecked: string
      metrics: Array<{ label: string; value: string; source: string }>
      lesson: string
      delayedNote?: string
    }
    failureNote?: string
    copyFailed?: boolean
    pictureFailed?: boolean
  }
  onBack: () => void
  onApproveException: (postId: string) => void
  onOpenMonthApproval: () => void
  onSaveCaption: (postId: string, caption: string) => void | Promise<void>
  onRequestChange: (postId: string, requestText: string) => void
  onRetryCopy?: (postId: string) => Promise<void>
  onRetryPicture?: (postId: string) => void
  onResolveQuestion?: (answer?: string) => Promise<void>
  onSwapPicture: (postId: string, alternativeId: string) => void
  onUseMyPhoto: (postId: string, payload: { label: string; src: string; hasConsent: boolean }) => void
  onUploadPhoto?: (file: File) => Promise<string>
  onMoveSlot: (postId: string, slotId: string) => void
  onRemovePost: (postId: string) => void
  onRestorePost: (postId: string) => void
  onShareNow: (postId: string, liveUrl?: string) => void | Promise<void>
  onCarryLessonForward: (postId: string) => void
  onUndo: (actionId: string) => void
  onAskAbout: (subject: AskSubject) => void
}

export interface ConnectorCardDetail extends ConnectorSummary {
  capabilities: {
    readNumbers: { state: 'available' | 'public_only' | 'unavailable'; label: string }
    directPublish: { state: 'available' | 'private_only' | 'share_only' | 'unavailable'; label: string }
    manualShare: { state: 'available' | 'not_needed'; label: string }
  }
  expectedPermissions: string[]
  disconnectConsequences: string[]
  shareHandoffPreview?: {
    readyPostTitle: string
    captionSnippet: string
    steps: string[]
  }
}

export interface ConnectorsScreenProps {
  brand: BrandIdentity
  connectors: ConnectorCardDetail[]
  deleteBrandInfo: {
    isOwnerAuthorized: boolean
    authorityNote: string
    scheduledPostsCount: number
    connectedCount: number
    consequences: string[]
  }
  onConnect: (connectorId: string) => void
  onSkipConnect: (connectorId: string) => void
  onFix: (connectorId: string, resolution: 'reconnect' | 'switch_to_share' | 'check_platform') => void
  onUpdateHandle: (connectorId: string, handle: string) => void
  onShareHandoff: (connectorId: string, liveUrl?: string) => void
  onDisconnect: (connectorId: string) => void
  onDeleteBrand: (brandId: string) => void
  onAskAbout: (subject: AskSubject) => void
}
