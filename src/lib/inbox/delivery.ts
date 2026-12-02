import type { InboxAccount, WhatsAppTemplate } from './graph'
import { graphInbox } from './graph'
import { inboxDay, type InboxPlatform, type InboxSurface } from './types'
import { graphId } from './webhook'

export type InboxDeliveryMode = 'comment' | 'private' | 'message' | 'human' | 'template' | 'hide' | 'delete'
export type InboxAction = 'reply' | 'private' | 'hide' | 'delete' | 'template'

export function inboxDeliveryMode(input: {
  platform: InboxPlatform; surface: InboxSurface; action: InboxAction; approved: boolean; now: number; inboundAt: string; receivedAt: string
  template?: WhatsAppTemplate; templates?: WhatsAppTemplate[]
}): { mode: InboxDeliveryMode } | { error: string } {
  const { platform, surface, action, approved } = input
  const age = input.now - Date.parse(surface === 'comment' ? input.receivedAt : input.inboundAt)
  if (!Number.isFinite(age) || age < 0) return { error: 'The customer’s message time could not be confirmed.' }
  if (action === 'hide' || action === 'delete')
    return approved && surface === 'comment' && platform !== 'whatsapp' ? { mode: action } : { error: 'A person must approve comment moderation.' }
  if (surface === 'comment') {
    if (action === 'reply') return approved || age < inboxDay ? { mode: 'comment' } : { error: 'Automatic replies end after 24 hours.' }
    if (platform === 'instagram' && action === 'private' && approved && age < 7 * inboxDay) return { mode: 'private' }
    return { error: 'Instagram private replies require approval and a comment less than seven days old.' }
  }
  if (action === 'private') return { error: 'Choose a comment for a private reply.' }
  if (platform === 'whatsapp') {
    if (action === 'reply' && age < inboxDay) return { mode: 'message' }
    if (action === 'template' && approved && input.template && input.templates?.some(template =>
      template.name === input.template?.name && template.language === input.template?.language)) return { mode: 'template' }
    return { error: 'Outside 24 hours, choose a saved, approved WhatsApp template.' }
  }
  if (age >= 7 * inboxDay) return { error: 'The seven-day reply window has closed.' }
  if (action !== 'reply') return { error: 'Choose a message reply for this platform.' }
  if (age < inboxDay) return { mode: 'message' }
  return approved ? { mode: 'human' } : { error: 'A person must approve the reply after 24 hours.' }
}

type Target = { eventId: string; customerId: string }
type Sent = { id?: string; message_id?: string; messages?: Array<{ id?: string }>; success?: boolean }

export async function sendInboxDelivery(account: InboxAccount, platform: InboxPlatform, mode: InboxDeliveryMode,
  target: Target, text: string, template?: WhatsAppTemplate, transport?: typeof fetch) {
  if (!graphId(account.id) || !graphId(target.customerId) ||
      ['private', 'comment', 'hide', 'delete'].includes(mode) && !graphId(target.eventId))
    return { ok: false as const, ambiguous: false }

  const send = (path: string, body?: object, method?: 'DELETE') => graphInbox<Sent | boolean>(account.token, path, { body, method, transport })
  let result: Awaited<ReturnType<typeof send>>
  switch (mode) {
    case 'hide':
      result = await send(target.eventId, platform === 'instagram' ? { hide: true } : { is_hidden: true })
      break
    case 'delete':
      result = await send(target.eventId, undefined, 'DELETE')
      break
    case 'comment':
      result = await send(target.eventId + (platform === 'instagram' ? '/replies' : '/comments'),
        { message: text })
      break
    case 'private':
      result = await send(account.id + '/messages', { recipient: { comment_id: target.eventId }, message: { text } })
      break
    case 'template':
      if (platform !== 'whatsapp' || !template) return { ok: false as const, ambiguous: false }
      result = await send(account.id + '/messages', { messaging_product: 'whatsapp', to: target.customerId,
        type: 'template', template: { name: template.name, language: { code: template.language } } })
      break
    default:
      result = await send(account.id + '/messages', platform === 'whatsapp'
        ? { messaging_product: 'whatsapp', to: target.customerId, type: 'text', text: { body: text, preview_url: false } }
        : { recipient: { id: target.customerId }, message: { text },
          ...(mode === 'human' ? { messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' }
            : platform === 'facebook' ? { messaging_type: 'RESPONSE' } : {}) })
  }
  if (!result.ok) return result
  const data = result.data
  const confirmed = data === true || (data && typeof data === 'object' &&
    (data.success || data.id || data.message_id || data.messages?.[0]?.id))
  return confirmed ? { ok: true as const } : { ok: false as const, ambiguous: true }
}
