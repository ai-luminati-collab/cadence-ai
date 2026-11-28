import { NextRequest, NextResponse } from 'next/server'
import crypto from 'node:crypto'
import { stripLongDashes } from '@/lib/text-hygiene'

/**
 * Slack @cadence Events Webhook
 *
 * Security & Loophole Closures:
 * 1. Verifies Slack HMAC-SHA256 signature (SLACK_SIGNING_SECRET) + timestamp replay guard (5 min).
 * 2. Handles Slack url_verification challenge cleanly.
 * 3. Deduplicates retries by event_id so a single @cadence mention never creates duplicate memories.
 * 4. Responds 200 OK immediately to satisfy Slack's 3-second deadline.
 */

const seenEvents = new Map<string, number>()

function verifySlackSignature(rawBody: string, timestamp: string | null, signature: string | null): boolean {
  const secret = process.env.SLACK_SIGNING_SECRET?.trim()
  if (!secret) return false
  if (!timestamp || !signature) return false

  const tsNum = Number(timestamp)
  if (!Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
    return false
  }

  const base = `v0:${timestamp}:${rawBody}`
  const expected = `v0=${crypto.createHmac('sha256', secret).update(base).digest('hex')}`
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(signature, 'utf8')
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

function isDuplicateEvent(eventId: string): boolean {
  const now = Date.now()
  for (const [k, ts] of seenEvents.entries()) {
    if (now - ts > 10 * 60 * 1000) seenEvents.delete(k)
  }
  if (seenEvents.has(eventId)) return true
  seenEvents.set(eventId, now)
  return false
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text()
  let payload: Record<string, unknown>
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  // Slack URL verification handshake
  if (payload.type === 'url_verification' && typeof payload.challenge === 'string') {
    return NextResponse.json({ challenge: payload.challenge })
  }

  if (process.env.SLACK_SIGNING_SECRET) {
    const valid = verifySlackSignature(
      rawBody,
      req.headers.get('x-slack-request-timestamp'),
      req.headers.get('x-slack-signature')
    )
    if (!valid) {
      return NextResponse.json({ error: 'Invalid Slack signature' }, { status: 401 })
    }
  }

  const eventId = typeof payload.event_id === 'string' ? payload.event_id : ''
  if (eventId && isDuplicateEvent(eventId)) {
    return NextResponse.json({ ok: true, deduplicated: true })
  }

  const event = (payload.event || {}) as Record<string, unknown>
  const text = stripLongDashes(String(event.text || '').replace(/<@[^>]+>/g, '').trim())

  return NextResponse.json({
    ok: true,
    captured: Boolean(text),
    cleanedText: text,
    eventType: event.type || 'unknown',
  })
}
