export type ReelMode = 'template' | 'owner' | 'motion'

export interface ReelCue { start: number; end: number; text: string }

export interface ReelMusic {
  id: string
  title: string
  creator: string
  url: string
  source: string
  license: 'CC0-1.0'
  licenseUrl: string
  sha256?: string
}

export interface ReelFrameVerdict {
  frame: number
  atSeconds: number
  passed: boolean
  issue?: string
}

export interface ReelMotionAttempt {
  model: string
  frames: ReelFrameVerdict[]
  issue?: string
}

export interface ReelAsset {
  id: string
  url: string
  coverUrl: string
  mode: ReelMode
  sourceUrls: string[]
  offerReference?: string
  onScreenText: string[]
  ownerTranscript?: string[]
  duration: number
  aiMade: boolean
  approvedAt?: string
  costClass: 'template' | 'owner' | 'motion'
  music?: ReelMusic
  motionAttempts: ReelMotionAttempt[]
  reusableMotion?: boolean
  motionText?: string[]
}
