import type { SupabaseClient } from '@supabase/supabase-js'
import type { AgentItem } from '@/lib/agents/state'
import { deliverBrandChat } from './delivery'
import { chatRpc, productionChatWork } from './production'
import { runChatWork, type ChatSetup } from './workflow'

export async function drainBrandChat(db: SupabaseClient, brandId?: string) {
  const rpc = chatRpc(db)
  const work = productionChatWork(db)
  let count = 0
  const deadline = Date.now() + 40_000
  for (; count < 5 && Date.now() < deadline; count++) {
    if (!(await runChatWork(rpc, work, brandId))) break
  }
  return count
}

export async function deliverDueBrandChats(db: SupabaseClient, now: Date) {
  const rpc = chatRpc(db)
  const since = new Date(now.getTime() - 8 * 86_400_000).toISOString()
  let delivered = 0
  let afterId: string | undefined
  const deadline = Date.now() + 80_000
  while (Date.now() < deadline) {
    let query = db.from('brands').select('id,brand_documents(data)').eq('chat_enabled', true)
      .is('archived_at', null).order('id').limit(40)
    if (afterId) query = query.gt('id', afterId)
    const { data, error } = await query
    if (error) throw error
    if (!data.length) break
    for (const brand of data) {
      if (Date.now() >= deadline) break
      const doc = (Array.isArray(brand.brand_documents) ? brand.brand_documents[0] : brand.brand_documents)?.data as
        { chatOnboarding?: ChatSetup; agentItems?: AgentItem[] } | undefined
      if (doc?.chatOnboarding?.stage !== 'ready') continue
      const rows = await db.from('posts').select('id,platform,published_at,version,content').eq('brand_id', brand.id)
        .gte('published_at', since).lte('published_at', now.toISOString())
      if (rows.error) continue
      const states = await deliverBrandChat(rpc, {
        brandId: brand.id, timeZone: doc.chatOnboarding.timeZone, now, items: doc.agentItems ?? [],
        posts: rows.data.map(post => ({
          id: post.id, platform: post.platform, publishedAt: post.published_at,
          revision: post.version,
          views: post.content?.performanceMetrics?.availableMetrics?.includes('views')
            ? post.content.performanceMetrics.views : undefined,
        })),
      }).catch(() => [])
      delivered += states.filter(state => state === 'sent').length
    }
    if (data.length < 40) break
    afterId = data[data.length - 1].id
  }
  return delivered
}
