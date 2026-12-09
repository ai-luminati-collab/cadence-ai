// Shared contracts for onboarding (matching Section 5 and Section 6 of briefs/onboarding-brief.md).
// Competitor scan and audit types come directly from src/lib/competitors/scan and audit.

export type {
  CompetitorScan,
  FoundPages,
  Platform,
} from '@/lib/competitors/scan'

export type {
  AuditAccount,
  AuditPlatform,
  AuditPost,
  OnboardingAudit,
} from '@/lib/competitors/audit'

export type OnboardingProgress = {
  step: number
  done: string[]
  startedAt: string
  finishedAt?: string
}

export type TasteAnswerValue = 'love' | 'like' | 'no' | 'skip'

export type TasteAnswer = {
  cardId: string
  url: string
  tags: Record<string, string>
  answer: TasteAnswerValue
  at: string
}

export type TasteCard = {
  cardId: string
  url: string
  cluster: string
  promptHint?: string
  isContrast?: boolean
  tags: Record<string, string>
}

export type BrandKitColourJob = 'background' | 'text' | 'headline' | 'accent' | 'other'

export type BrandKitColour = {
  hex: string
  job: BrandKitColourJob
  note?: string
}

export type BrandKitVoice = {
  oneLine: string
  useWords: string[]
  neverWords: string[]
}
