export const inboxEnabled = () => process.env.BLANC_INBOX_ENABLED === 'true'
export const inboxPlatforms = ['instagram', 'facebook', 'whatsapp', 'google_business_profile'] as const
export type InboxPlatform = typeof inboxPlatforms[number]
export type InboxSurface = 'comment' | 'message'
export const inboxTypes = ['price', 'availability', 'hours or location', 'booking', 'delivery', 'sizing', 'ingredients',
  'lead', 'compliment', 'complaint', 'refund or return', 'order problem', 'health or safety', 'abuse or harassment', 'spam', 'other', 'google review'] as const
export type InboxType = typeof inboxTypes[number]
export const autoTypes = ['price', 'availability', 'hours or location', 'booking', 'sizing', 'compliment', 'google review'] as const
export type AutoType = typeof autoTypes[number]
export const inboxHour = 3_600_000
export const inboxDay = 24 * inboxHour
export const inboxRetention = 90 * inboxDay

export type IncomingItem = {
  platform: InboxPlatform
  accountId: string
  businessId?: string
  surface: InboxSurface
  eventId: string
  customerId: string
  senderHandle?: string
  parentId?: string
  adId?: string
  receivedAt: string
  text: string
  stars?: number
  attribution?: string
  nonText?: boolean
}

export type InboxThread = {
  id: string
  brand_id: string
  platform: InboxPlatform
  account_id: string
  surface: InboxSurface
  last_inbound_at: string
  last_inbound_id: string | null
  human_requested_at: string | null
  consecutive_auto: number
}

export type InboxStatus = 'queued' | 'processing' | 'review' | 'sending' | 'sent' | 'skipped' | 'moderated' | 'uncertain'
export type InboxMessage = {
  id: string
  brand_id: string
  thread_id: string
  event_key: string
  received_at: string
  content_enc: string
  draft_enc: string | null
  sent_enc: string | null
  type: InboxType | null
  language: string | null
  urgency: 'low' | 'normal' | 'high' | null
  offer_id: string | null
  variant_id: string | null
  sales_post_id?: string | null
  owner_note: string | null
  delivery_mode: string | null
  learning_pending: boolean
  personal: boolean
  complaint: boolean
  status: InboxStatus
  thread: InboxThread
}

export const inboxSelect = '*, thread:inbox_threads!inner(*)'

export function requestsHuman(text: string) {
  const normalized = text.normalize('NFKC')
  return /\b(?:real person|live agent|human agent|no (?:more )?(?:bots?|automation)|stop(?: the)? (?:bot|auto|automated replies)|(?:talk|speak|chat|connect|transfer|put me).{0,26}\b(?:human|person|agent|representative|manager)|(?:human|person|agent|representative|manager)\s*(?:please|pls|[?!]|$))/iu.test(normalized) ||
    /(?:इंसान|किसी व्यक्ति से बात|insaan|aadmi se baat|agente humano|persona real|parler à un humain|موظف بشري)/iu.test(normalized)
}
