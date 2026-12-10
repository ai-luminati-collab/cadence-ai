// BLANC v1 contract. Copied verbatim from briefs/v1-contract.md. Do not edit: ask the CTO.

export type Platform = 'instagram' | 'facebook' | 'linkedin' | 'x'
export type PostFormat = 'static' | 'carousel' | 'reel' | 'text'
export type PostSource = 'plan' | 'onboarding' | 'idea' | 'manual'
export type Lane = 'now' | 'tonight' | 'background'

/** What the owner sees on a post. Computed from facts every time, never stored as a flag. */
export type ScreenState =
  | 'being_made'      // a job is queued or running: show an honest time
  | 'needs_you'       // an open owner question is attached: show that question
  | 'ready'           // made, not yet approved
  | 'scheduled'       // approved, with a scheduled_posts row
  | 'posted'          // published, with a URL
  | 'couldnt_finish'  // a job failed after its retries: show the plain reason and "Try again"

export interface PostBrief {
  topic: string
  angle?: string
  productIds?: string[]
  mustUse?: string[]   // exact words, lines or facts to include
  avoid?: string[]
}

export interface PostRequest {
  brandId: string
  platform: Platform
  format: PostFormat
  source: PostSource
  brief: PostBrief
  scheduledFor?: string | null   // ISO time, or null for "no date yet"
  lane?: Lane                    // default 'now'
  ideaId?: string                // owner_questions.id when made from an idea
  planSlot?: string              // e.g. '2026-W51:instagram:2'
}

/** Phase 1 provides these. Phases 2 and 3 call them and never touch post internals. */
export type RequestPost = (req: PostRequest) => Promise<{ postId: string }>
export interface PostView {
  postId: string
  platform: Platform
  format: PostFormat
  state: ScreenState
  etaSeconds?: number
  questionId?: string
  plainError?: string
  previewUrl?: string
}

export interface PlanPlatform {
  platform: Platform
  postsPerWeek: number
  /** Posts per week of each format. They add up to postsPerWeek. */
  split: { static: number; carousel: number; reel: number; text: number }
}

export interface BrandPlan {
  brandId: string
  goal: 'more_orders' | 'launch' | 'look_premium' | 'stay_consistent' | 'more_followers' | 'other'
  goalNote?: string
  pushProducts: string[]
  platforms: PlanPlatform[]
  topicMix: Array<{ topic: string; share: number }>   // shares add up to 100
  reelSource: 'own_clips' | 'photos' | 'mixed'
  clipsPerWeek: number
  involvement: 'every_post' | 'weekly' | 'post_and_tell'
  updatedAt: string
}

/** Brain entries live in the existing `beliefs` table (write through src/actions/beliefs.ts). */
export type BeliefKind = 'fact' | 'lesson' | 'audience_trait' | 'user_preference' | 'plan_rationale' | 'rule' | 'constitution'
/** found = 'research', told by the owner = 'user', learned = 'edit_pattern' or 'results'.
 *  A guess has status 'proposed'. Confirmed has status 'active'. */
export type BeliefOrigin = 'research' | 'user' | 'edit_pattern' | 'results'

export type QuestionKind = 'question' | 'idea' | 'note'
export type QuestionSource =
  | 'onboarding' | 'post' | 'weekly' | 'monthly' | 'conflict' | 'trend' | 'competitor' | 'learning'

export interface OwnerQuestion {
  id: string
  brandId: string
  postId?: string | null
  kind: QuestionKind
  source: QuestionSource
  prompt: string                 // written like a person: see section 5
  why?: string
  answers: Array<{ label: string; value: string; imageUrl?: string }>
  multi: boolean
  allowText: boolean
  allowVoice: boolean
  action?: { makePost?: PostRequest; undo?: Record<string, unknown> }
  savesTo?: {
    belief?: { kind: BeliefKind; polarity: 'do' | 'avoid' | 'neutral' }
    plan?: keyof BrandPlan
    postField?: string
  }
  status: 'open' | 'answered' | 'skipped' | 'expired'
  answer?: { values?: string[]; text?: string }
  expiresAt?: string | null
  createdAt: string
}
