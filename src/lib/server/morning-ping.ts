import type { SupabaseClient } from '@supabase/supabase-js'
import { getTaskPostId } from '@/lib/task-lifecycle'
import type { BrandData } from '@/stores/brand'

/** Produced posts that are neither approved nor published. */
export function countWaiting(doc: BrandData): number {
  const approved = new Set((doc.agencyTasks || []).filter((t) => t.status === 'approved').map(getTaskPostId))
  return (doc.calendar || []).filter(
    (p) => (p.stage2Ready || p.outerCaption) && !approved.has(p.id) && p.publishStatus !== 'published' && p.publishStatus !== 'tracking'
  ).length
}

export async function sendPing(waiting: Array<{ name: string; count: number }>, deliver = true): Promise<{ sent: string[]; previewMessage: string }> {
  if (waiting.length === 0) return { sent: [], previewMessage: 'Nothing is waiting, so BLANC stays silent.' }
  const app = (process.env.NEXT_PUBLIC_APP_URL || 'https://cadence-ai-one.vercel.app').replace(/\/+$/, '')
  const list = waiting.map((b) => `${b.name}: ${b.count}`).join(', ')
  const previewMessage = `Posts waiting for your review. ${list}. ${app}/studio?tab=today`
  const sent: string[] = []
  if (!deliver) return { sent, previewMessage }
  const post = (url: string, headers: Record<string, string>, body: object) =>
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) })
      .then((r) => r.ok)
      .catch(() => false)
  const slack = process.env.SLACK_WEBHOOK_URL?.trim()
  if (slack && (await post(slack, {}, { text: previewMessage }))) sent.push('Slack')
  const resend = process.env.RESEND_API_KEY?.trim()
  const to = process.env.MORNING_PING_EMAIL?.trim()
  if (resend && to && (await post('https://api.resend.com/emails', { Authorization: `Bearer ${resend}` }, {
    from: process.env.RESEND_FROM_EMAIL || 'BLANC <onboarding@resend.dev>', to: [to], subject: 'BLANC: posts waiting for your review', text: previewMessage,
  }))) sent.push('Email')
  return { sent, previewMessage }
}


// Verify the token's workspace before sending content to a channel from a signed link.
export async function sendBrandSlackFyi(admin: SupabaseClient, brandId: string, text: string, fetchFn = fetch) {
  const token = process.env.SLACK_BOT_TOKEN?.trim()
  if (!token) return false
  const links = await admin.from('slack_links').select('team_id, channel_id').eq('brand_id', brandId)
  if (links.error || !links.data?.length) return false
  const slack = async (method: string, body: Record<string, unknown> = {}) => {
    const result = await fetchFn('https://slack.com/api/' + method, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
    }).catch(() => null)
    return result?.ok ? result.json().catch(() => null) : null
  }
  const identity = await slack('auth.test')
  const link = links.data.find(row => row.team_id === identity?.team_id &&
    typeof row.channel_id === 'string' && /^[CGD][A-Z0-9]+$/.test(row.channel_id))
  if (!identity?.ok || !link) return false
  const result = await slack('chat.postMessage', {
    channel: link.channel_id, text, mrkdwn: false, unfurl_links: false, unfurl_media: false,
  })
  return result?.ok === true
}
