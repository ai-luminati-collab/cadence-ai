import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cronHealth } from './health'

type Signals = {
  publishFailures: number; publishBrands: number; signature: Record<string, number>
  modelErrors: number; modelTotal: number; budgetCaps: number; expiringTokens: number
}
export type OperatorAlert = { key: string; text: string }

export function operatorAlerts(data: Signals, missed: string[]): OperatorAlert[] {
  const alerts: OperatorAlert[] = []
  if (data.publishBrands >= 2 && data.publishFailures >= 5) alerts.push({ key: 'publish', text: 'Publishing recorded at least five failures across multiple brands in the past hour.' })
  for (const provider of ['meta', 'whatsapp', 'shopify', 'razorpay', 'paddle']) {
    if (data.signature[provider] >= 10) alerts.push({ key: 'signature:' + provider, text: 'Webhook signature failures spiked for ' + provider + ' in the past hour.' })
  }
  for (const job of missed) alerts.push({ key: 'cron:' + job, text: 'Cron ' + job + ' is more than two intervals overdue.' })
  if (data.modelTotal >= 10 && data.modelErrors / data.modelTotal >= 0.2) alerts.push({ key: 'model', text: 'At least 20% of recorded model attempts failed in the past hour.' })
  if (data.budgetCaps > 0) alerts.push({ key: 'budget', text: 'At least one AI budget cap was reached in the past hour.' })
  if (data.expiringTokens > 0) alerts.push({ key: 'expiry', text: 'One or more channel authorizations expire within seven days.' })
  return alerts
}

export async function sendEmail(to: string, subject: string, text: string, idempotencyKey?: string, transport = fetch, replyTo?: string) {
  const key = process.env.RESEND_API_KEY?.trim()
  if (!key || !to.trim()) return false
  return transport('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
    body: JSON.stringify({ from: process.env.RESEND_FROM_EMAIL || 'BLANC <onboarding@resend.dev>', to: [to], subject, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
  }).then(response => response.ok).catch(() => false)
}

export async function sendOperatorText(text: string, transport = fetch) {
  const slack = process.env.SLACK_WEBHOOK_URL?.trim()
  if (slack) {
    const sent = await transport(slack, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, mrkdwn: false }), signal: AbortSignal.timeout(8000) })
      .then(response => response.ok).catch(() => false)
    if (sent) return true
  }
  return sendEmail(process.env.BLANC_OPERATOR_EMAIL || '', 'BLANC operator notice', text, undefined, transport)
}

export async function notifyOnce(db: SupabaseClient, alert: OperatorAlert, seconds: number,
  deliver: (text: string) => Promise<boolean> = sendOperatorText) {
  const lease = randomUUID()
  const claim = await db.rpc('claim_monitor_lease', { p_key: alert.key, p_lease: lease, p_seconds: seconds })
  if (claim.error || claim.data !== true) return false
  const sent = await deliver(alert.text).catch(() => false)
  if (!sent) {
    // Retain a short cooldown when a transport is failing.
    await db.from('monitor_leases').update({ next_attempt_at: new Date(Date.now() + 300_000).toISOString() })
      .eq('key', alert.key).eq('lease_id', lease)
  }
  return sent
}

export async function runOperatorAlerts(db: SupabaseClient, now: Date) {
  if (!process.env.SLACK_WEBHOOK_URL?.trim() && !(process.env.RESEND_API_KEY?.trim() && process.env.BLANC_OPERATOR_EMAIL?.trim())) return
  const since = new Date(+now - 3_600_000).toISOString()
  const [signals, crons] = await Promise.all([
    db.rpc('monitor_signals', { p_since: since, p_until: new Date(+now + 7 * 86_400_000).toISOString() }),
    db.from('monitor_crons').select('job,watch_since,last_run,last_status'),
  ])
  if (signals.error || crons.error || !signals.data) return
  const missed = cronHealth(crons.data || [], +now).filter(row => row.status === 'missed').map(row => row.job)
  await Promise.all(operatorAlerts(signals.data as Signals, missed).map(alert =>
    notifyOnce(db, alert, alert.key === 'expiry' ? 86_400 : 3600)))
}
