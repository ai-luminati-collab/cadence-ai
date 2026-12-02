import type { SupabaseClient } from '@supabase/supabase-js'

export async function automationPaused(db: SupabaseClient, brandId: string) {
  const state = await db.from('brands').select('automation_paused_at').eq('id', brandId).maybeSingle()
  if (state.error) {
    // Deployments can ship the application before applying the monitoring schema.
    return !['42703', 'PGRST204'].includes(state.error.code)
  }
  return Boolean(state.data?.automation_paused_at)
}
