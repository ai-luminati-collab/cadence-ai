import { manualChatDelivery } from '@/lib/brand-chat/manual-delivery'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { CalendarPost } from '@/stores/brand'
import { scheduleHash } from '@/lib/server/scheduler'
import { nextYouTubeQuotaWindow } from './youtube'

export async function queueYouTube(admin: SupabaseClient, brandId: string, post: CalendarPost, actor: string | null, approval: string) {
  if (manualChatDelivery(brandId, Boolean(post.chatMonth))) return false
  if (!actor || !process.env.CRON_SECRET) return false
  const note = 'Waiting for the next YouTube daily quota reset.'
  const result = await admin.from('scheduled_posts').insert({ brand_id: brandId, post_id: post.id, platform: 'youtube',
    run_at: nextYouTubeQuotaWindow(new Date()), text_hash: scheduleHash(post, 'youtube'), note, image_urls: [],
    channel_approval: approval, created_by: actor }).select('id').maybeSingle()
  return !!result.data || result.error?.code === '23505'
}
