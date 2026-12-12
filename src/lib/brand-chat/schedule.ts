import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData } from '@/stores/brand'
import { calendarPostFromRow, type PostRow } from '@/lib/posts/types'
import { resumeTimedChatPause, settleChatDeliverySlots } from './slot-recovery'
import { monthPostReady } from './month-runtime'
import { runChatTeam } from './weekly-team'
import { sendOwnerLoops } from './owner-loops'
import type { AgentItem } from '@/lib/agents/state'
import { deliverBrandChat } from './delivery'
import { chatRpc, productionChatWork } from './production'
import { readBrandDocument } from '@/lib/server/brand-document'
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
      if (doc?.chatOnboarding?.monthSession || doc?.chatOnboarding?.firstMonthApprovedAt) {
        const brandDoc = { ...doc, id: brand.id } as BrandData
        const states = await deliverChatBrandLoops(db, brandDoc, now).catch(() => [])
        delivered += states.filter(state => state === 'sent').length
        continue
      }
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

async function deliverChatBrandLoops(db: SupabaseClient, original: BrandData, now: Date, weeklyOnly = false) {
  const rpc = chatRpc(db)
  const resumed = await resumeTimedChatPause(db, original, now)
  const brand = resumed ? (await readBrandDocument(original.id, db))?.data || original : original
  if (!weeklyOnly && !brand.chatOnboarding?.pause && brand.chatOnboarding?.monthSession?.status === 'approved') {
    await rpc('expire_chat_shares', { p_brand: brand.id, p_now: now.toISOString() })
  }
  const since = new Date(now.getTime() - 8 * 86_400_000).toISOString()
  const { data, error } = await db.from('posts').select('*').eq('brand_id', brand.id)
    .like('plan_slot', 'chat:%').not('plan_slot', 'like', 'chat:rethink:%')
    .or('scheduled_for.gte.' + since + ',published_at.gte.' + since)
    .order('scheduled_for').limit(120)
  if (error) throw error
  const rows = data as PostRow[]
  const states = await sendOwnerLoops(rpc, {
    brand, now, weeklyOnly, items: brand.agentItems ?? [], posts: rows.map(row => {
      const post = calendarPostFromRow(row)
      return { post, version: row.version, slot: row.scheduled_for,
        approvedAt: row.approved_at, publishedAt: row.published_at, ready: monthPostReady(brand, post) }
    }),
  })
  if (!weeklyOnly) await settleChatDeliverySlots(db, brand, rows, now)
  return states
}

export async function runBrandChatTeamNow(db: SupabaseClient, brandId: string, now: Date) {
  if (!await runChatTeam(db, brandId, now, true)) return
  const brand = await readBrandDocument(brandId, db)
  if (brand) await deliverChatBrandLoops(db, brand.data, new Date(), true)
}

export async function runDueChatTeams(db: SupabaseClient, now: Date) {
  const brands = await db.from('brands').select('id,brand_documents(data)').eq('chat_enabled', true)
    .is('archived_at', null).order('id').limit(120)
  if (brands.error) throw brands.error
  const eligible = brands.data.filter(brand => {
    const doc = (Array.isArray(brand.brand_documents) ? brand.brand_documents[0] : brand.brand_documents)?.data as BrandData | undefined
    return doc?.chatOnboarding?.firstMonthApprovedAt
  }).slice(0, 6)
  return Promise.allSettled(eligible.map(brand => runChatTeam(db, brand.id, now)))
}
