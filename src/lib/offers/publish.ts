import type { BrandData, CalendarPost } from '@/stores/brand'
import { addAgentItems } from '@/lib/agents/state'
import { sha256 } from '@/lib/server/secret-box'

export function noteOfferHold(brand: BrandData, post: CalendarPost, reason: string, now = Date.now()): BrandData {
  return addAgentItems(brand, [{ id: `offer-hold:${post.id}:${sha256(reason).slice(0, 16)}`, agent: 'safety',
    summary: reason, createdAt: new Date(now).toISOString(), postId: post.id }])
}
