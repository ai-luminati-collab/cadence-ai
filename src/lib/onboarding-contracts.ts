// Shared contracts for onboarding (matching Section 5 and Section 6 of briefs/onboarding-brief.md).
// Kept separate from src/lib/competitors/ (which is owned by another contributor).

export type Platform = 'instagram' | 'linkedin' | 'facebook' | 'x'

export type FoundPages = {
  name: string
  website?: string
  why?: string
  handles: Partial<Record<Platform, string>>
}

export type CompetitorScan = {
  status: 'found' | 'none' | 'failed'
  competitors: FoundPages[]
}

export type AuditPost = {
  link: string
  date: string
  format: string
  firstLine?: string
  likes?: number
  comments?: number
  picture?: string
}

export type AuditAccount = {
  side: 'brand' | 'competitor'
  name: string
  platform: 'instagram' | 'linkedin' | 'facebook'
  status: 'read' | 'failed' | 'skipped'
  postsRead: number
  usual: number | null
  enoughData: boolean
  best: AuditPost[]
  worst: AuditPost[]
  tryThis: string[]
  note?: string
}

export type OnboardingAudit = {
  ranAt: string
  accounts: AuditAccount[]
}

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
