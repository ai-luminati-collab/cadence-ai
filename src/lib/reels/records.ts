import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData, CalendarPost, VerificationReport } from '@/stores/brand'
import { getVerificationStatus } from '@/lib/verification-status'
import { reelOffer, reelsEnabled, validReelSources } from './catalog'
import type { ReelAsset, ReelMode, ReelMotionAttempt } from './types'
import type { MotionModel } from './motion'

export interface ReelRequest {
  mode: ReelMode
  clipPaths: string[]
  endCard: boolean
  musicId?: string
  motionFrom?: string
  model?: MotionModel
  offerId?: string
  variantId?: string
  draftHash: string
}

export interface ReelJob {
  id: string
  brand_id: string
  post_id: string
  status: 'queued' | 'running' | 'ready' | 'held' | 'failed'
  request: ReelRequest
  artifact?: ReelAsset | null
  approved_at?: string | null
  verification?: VerificationReport | null
  motion_attempts?: ReelMotionAttempt[]
  note?: string | null
}

export const reelJobColumns = 'id,brand_id,post_id,status,request,artifact,approved_at,verification,motion_attempts,note'

export function savedReelForPost(row: ReelJob, brand: BrandData, post: CalendarPost): ReelAsset | null {
  if (row.status !== 'ready' || !row.artifact || row.artifact.id !== row.id ||
      row.request.offerId !== post.offerSelection?.offerId || row.request.variantId !== post.offerSelection?.variantId ||
      (row.post_id !== post.id && !(row.approved_at && reelOffer(brand, post)))) return null
  const reel = { ...row.artifact, approvedAt: row.approved_at || undefined }
  return validReelSources(brand, post, reel) ? reel : null
}

/** Browser documents can select a reel. Only the server's render record supplies media and approval. */
export async function checkedReelForPublish(admin: SupabaseClient, brand: BrandData, post: CalendarPost) {
  if (!reelsEnabled() || post.format !== 'Reel' || !post.reel?.id) return null
  const row = await admin.from('reel_jobs').select(reelJobColumns)
    .eq('id', post.reel.id).eq('brand_id', brand.id).maybeSingle()
  if (!row.data) return null
  const reel = savedReelForPost(row.data as ReelJob, brand, post)
  if (!reel || (reel.aiMade || reel.mode === 'owner') && !reel.approvedAt ||
      getVerificationStatus({ ...post, reel }) !== 'passed') return null
  return reel
}
