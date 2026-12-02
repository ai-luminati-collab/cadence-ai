import { createHmac, timingSafeEqual } from 'node:crypto'
import { inboxRetention, type IncomingItem, type InboxPlatform } from './types'

type Webhook = 'meta' | 'whatsapp'
type RecordValue = Record<string, unknown>
const object = (value: unknown): RecordValue => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {}
const list = (value: unknown) => Array.isArray(value) ? value.map(object) : []
export const providerId = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9._=:+/-]{1,250}$/.test(value) ? value : ''
export const graphId = (value: unknown) => typeof value === 'string' && /^\d+(?:_\d+)?$/.test(value) ? value : ''
const bodyText = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 4000) : ''
const same = (left: Buffer, right: Buffer) => left.length === right.length && timingSafeEqual(left, right)
export const inboxFailure = () => Response.json({ error: 'BLANC could not process the inbox request.' }, { status: 503 })

export function validInboxSignature(raw: Buffer, signature: string | null, secret: string | undefined) {
  return Boolean(secret && signature && /^sha256=[\da-f]{64}$/i.test(signature) &&
    same(Buffer.from(signature.slice(7), 'hex'), createHmac('sha256', secret).update(raw).digest()))
}

export function verifySubscription(request: Request, token?: string) {
  const query = new URL(request.url).searchParams
  const challenge = query.get('hub.challenge')
  const supplied = query.get('hub.verify_token')
  if (query.get('hub.mode') !== 'subscribe' || !token || !supplied || !challenge || challenge.length > 256 ||
      !same(Buffer.from(token), Buffer.from(supplied))) return new Response(null, { status: 403 })
  return new Response(challenge, { headers: { 'Content-Type': 'text/plain' } })
}

function timestamp(value: unknown) {
  const numeric = (typeof value === 'number' || typeof value === 'string' && /^\d+$/.test(value)) ? Number(value) : NaN
  return Number.isFinite(numeric) ? (numeric < 1e12 ? 1000 * numeric : numeric) : typeof value === 'string' ? Date.parse(value) : NaN
}

export function normalizeInboxWebhook(provider: Webhook, payload: unknown, now: Date): IncomingItem[] {
  const envelope = object(payload)
  const platform: InboxPlatform | null = provider === 'whatsapp'
    ? envelope.object === 'whatsapp_business_account' ? 'whatsapp' : null
    : envelope.object === 'instagram' ? 'instagram' : envelope.object === 'page' ? 'facebook' : null
  if (!platform) return []
  const output: IncomingItem[] = []
  function add(accountId: string, surface: IncomingItem['surface'], customerId: string, eventId: string, at: unknown, text: string,
    parentId?: string, nonText = false, businessId?: string, senderHandle?: string, adId?: string) {
    const time = timestamp(at)
    if (!accountId || !customerId || customerId === accountId || !eventId || (!text && !nonText) ||
        !Number.isFinite(time) || time > +now + 60_000 || time < +now - inboxRetention) return
    output.push({ platform: platform!, accountId, surface, customerId, eventId, receivedAt: new Date(Math.min(+now, time)).toISOString(),
      text, ...(parentId ? { parentId } : {}), ...(nonText ? { nonText } : {}), ...(businessId ? { businessId } : {}),
      ...(senderHandle ? { senderHandle } : {}), ...(adId ? { adId } : {}) })
  }
  for (const entry of list(envelope.entry)) {
    const accountId = graphId(entry.id)
    if (platform !== 'whatsapp') {
      for (const event of list(entry.messaging)) {
        const message = object(event.message)
        if (message.is_echo || message.is_deleted || graphId(object(event.recipient).id) !== accountId) continue
        const referral = object(message.referral ?? event.referral)
        add(accountId, 'message', graphId(object(event.sender).id), providerId(message.mid), event.timestamp,
          bodyText(message.text), undefined, list(message.attachments).length > 0, undefined, undefined, graphId(referral.ad_id))
      }
    }
    for (const change of list(entry.changes)) {
      const value = object(change.value)
      if (platform === 'instagram' && change.field === 'comments') {
        const author = object(value.from)
        add(accountId, 'comment', graphId(author.id), graphId(value.id), value.timestamp ?? entry.time,
          bodyText(value.text), graphId(object(value.media).id), false, undefined, providerId(author.username))
      }
      if (platform === 'facebook' && change.field === 'feed' && value.item === 'comment' && value.verb === 'add') {
        add(accountId, 'comment', graphId(object(value.from).id), graphId(value.comment_id), value.created_time ?? entry.time,
          bodyText(value.message), graphId(value.post_id))
      }
      if (platform === 'whatsapp' && change.field === 'messages') {
        const phoneId = graphId(object(value.metadata).phone_number_id)
        for (const event of list(value.messages)) {
          if (event.type === 'system') continue
          const interactive = object(event.interactive)
          const choice = object(interactive.button_reply ?? interactive.list_reply ?? event.button)
          const text = bodyText(object(event.text).body ?? choice.title ?? choice.text)
          if (accountId) add(phoneId, 'message', graphId(event.from), providerId(event.id), event.timestamp, text, undefined, !text, accountId)
        }
      }
    }
  }
  return output
}

export async function receiveInboxWebhook(request: Request, provider: Webhook, secret: string | undefined,
  ingest: (item: IncomingItem) => Promise<unknown>, now = new Date()) {
  const signature = request.headers.get('x-hub-signature-256')
  if (!secret || !signature || !/^sha256=[\da-f]{64}$/i.test(signature)) return new Response(null, { status: 403 })
  const maximum = 1_048_576
  if (Number(request.headers.get('content-length')) > maximum) return new Response(null, { status: 413 })
  try {
    const reader = request.body?.getReader()
    if (!reader) return new Response(null, { status: 400 })
    const chunks: Uint8Array[] = []
    let size = 0
    for (;;) {
      const result = await reader.read()
      if (result.done) break
      size += result.value.length
      if (size > maximum) {
        await reader.cancel()
        return new Response(null, { status: 413 })
      }
      chunks.push(result.value)
    }
    const raw = Buffer.concat(chunks)
    if (!validInboxSignature(raw, signature, secret)) return new Response(null, { status: 403 })
    let payload: unknown
    try { payload = JSON.parse(raw.toString('utf8')) } catch { return new Response(null, { status: 400 }) }
    for (const item of normalizeInboxWebhook(provider, payload, now)) await ingest(item)
    return new Response('OK')
  } catch {
    return inboxFailure()
  }
}
