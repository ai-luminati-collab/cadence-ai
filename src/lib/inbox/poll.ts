import type { SupabaseClient } from '@supabase/supabase-js'
import { graphInbox, inboxAccount } from './graph'
import { resolveInboxBrand, storeInboxItem } from './intake'
import { inboxDay, type IncomingItem } from './types'
import { graphId } from './webhook'

type GraphComment = { id?: string; from?: { id?: string; username?: string }; message?: string; text?: string; timestamp?: string; created_time?: string }
type GraphPage<T> = { data?: T[]; paging?: { next?: string; cursors?: { after?: string } } }

export async function pollInboxComments(admin: SupabaseClient, brand: string, now: Date, deadline: number) {
  const webhooks = (process.env.BLANC_INBOX_COMMENT_WEBHOOKS || '').split(',').map(value => value.trim())
  const platforms = (['instagram', 'facebook'] as const).filter(platform => !webhooks.includes(platform))
  if (!platforms.length) return
  const ledger = await admin.from('publish_ledger').select('external_id,platform').eq('brand_id', brand).eq('status', 'published')
    .in('platform', platforms).gte('finished_at', new Date(+now - 30 * inboxDay).toISOString())
    .order('finished_at', { ascending: false }).limit(24)
  for (const platform of platforms) {
    const posts = (ledger.data || []).filter(post => post.platform === platform && graphId(post.external_id))
    if (!posts.length || Date.now() >= deadline) continue
    const account = await inboxAccount(admin, brand, platform)
    if (!account) continue
    const fields = platform === 'instagram' ? 'id,from{id,username},text,timestamp' : 'id,from,message,created_time'
    for (const post of posts) {
      let after: string | undefined
      for (let page = 0; page < 3 && Date.now() < deadline; page++) {
        const query: URLSearchParams = new URLSearchParams({ fields, limit: '50', ...(after ? { after } : {}) })
        const response = await graphInbox<GraphPage<GraphComment>>(account.token, post.external_id + '/comments?' + query)
        if (!response.ok) break
        for (const comment of response.data.data || []) {
          const customerId = graphId(comment.from?.id)
          const eventId = graphId(comment.id)
          const time = Date.parse(comment.timestamp || comment.created_time || '')
          const text = (comment.text || comment.message || '').trim().slice(0, 4000)
          if (customerId && customerId !== account.id && eventId && time <= +now && time >= +now - 7 * inboxDay && text) {
            const item: IncomingItem = { platform, accountId: account.id, surface: 'comment', customerId, eventId,
              parentId: post.external_id, receivedAt: new Date(time).toISOString(), text, senderHandle: comment.from?.username }
            if (await resolveInboxBrand(admin, item) === brand) await storeInboxItem(admin, brand, item)
          }
        }
        if (!response.data.paging?.next || !response.data.paging.cursors?.after) break
        after = response.data.paging.cursors.after
      }
    }
  }
}
