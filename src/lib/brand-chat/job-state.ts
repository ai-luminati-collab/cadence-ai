import type { CalendarPost } from '@/stores/brand'

export function chatJobDecision(brandId: string, post: Pick<CalendarPost, 'chatMonth'>) {
  if (!brandId.startsWith('brand_chat_')) return 'legacy'
  return post.chatMonth?.sessionId ? 'chat' : 'skip'
}

export function monthReadiness(expected: number, states: ('ready' | 'pending' | 'failed' | 'held')[]) {
  if (states.length !== expected || states.includes('pending')) return 'building'
  return states.includes('ready') ? 'review' : 'blocked'
}
