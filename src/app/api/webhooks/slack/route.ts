import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { getAdmin } from '@/lib/server/admin'
import { verifySlackSignature } from '@/lib/server/slack-signature'
import { stripLongDashes } from '@/lib/text-hygiene'

/**
 * Slack: "@blanc link CODE" links a Slack workspace to one brand, and any other mention becomes a
 * PROPOSED Brand Brain note that a person must approve. Every request must be signed by Slack.
 */
export const POST = withApiTelemetry("api/webhooks/slack", async function POST(req: NextRequest) {
  const raw = await req.text()
  const valid = verifySlackSignature(
    raw,
    req.headers.get('x-slack-request-timestamp'),
    req.headers.get('x-slack-signature'),
    process.env.SLACK_SIGNING_SECRET?.trim()
  )
  if (!valid) return NextResponse.json({ error: 'Invalid Slack signature' }, { status: 401 })

  let payload: Record<string, unknown>
  try {
    payload = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  if (payload.type === 'url_verification') return NextResponse.json({ challenge: String(payload.challenge || '') })

  const event = (payload.event || {}) as Record<string, unknown>
  const admin = getAdmin()
  const teamId = String(payload.team_id || '')
  if (!admin || !teamId || event.type !== 'app_mention' || event.bot_id) return NextResponse.json({ ok: true })

  // Slack retries: each event is handled once
  if (payload.event_id) {
    const { error } = await admin.from('slack_events').insert({ event_id: String(payload.event_id) })
    if (error) return NextResponse.json({ ok: true, duplicate: error.code === '23505' })
  }

  const text = stripLongDashes(String(event.text || '').replace(/<@[^>]+>/g, '').trim()).slice(0, 600)
  const link = /^link\s+([0-9a-f]{10})$/i.exec(text)
  if (link) {
    const { data } = await admin
      .from('slack_link_codes')
      .delete()
      .eq('code', link[1].toUpperCase())
      .gt('expires_at', new Date().toISOString())
      .select('brand_id')
      .maybeSingle()
    if (data) {
      const record = { team_id: teamId, brand_id: data.brand_id, linked_at: new Date().toISOString() }
      const channel = typeof event.channel === 'string' && /^[CGD][A-Z0-9]+$/.test(event.channel) ? event.channel : null
      const saved = await admin.from('slack_links').upsert({ ...record, channel_id: channel })
      if (saved.error?.code === 'PGRST204' || saved.error?.code === '42703') await admin.from('slack_links').upsert(record)
    }
    return NextResponse.json({ ok: true, linked: Boolean(data) })
  }

  const { data: linked } = await admin.from('slack_links').select('brand_id').eq('team_id', teamId).maybeSingle()
  if (!linked || text.length < 6) return NextResponse.json({ ok: true, captured: false })
  const { data: belief } = await admin
    .from('beliefs')
    .insert({ brand_id: linked.brand_id, kind: 'lesson', polarity: 'neutral', statement: text, confidence: 0.6, status: 'proposed', origin: 'user', origin_key: `slack:${payload.event_id || crypto.randomUUID()}` })
    .select('id')
    .maybeSingle()
  if (belief) await admin.from('belief_evidence').insert({ belief_id: belief.id, source_type: 'conversation', source_ref: String(event.channel || ''), note: 'Slack mention' })
  return NextResponse.json({ ok: true, captured: Boolean(belief) })
})
