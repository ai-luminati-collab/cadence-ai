import { sendBillingNotices } from '@/lib/billing/notices'
import { sendDeletionConfirmations } from '@/lib/support/data-rights'
import { weeklyFeedbackDigest } from '@/lib/support/feedback'
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { runOperatorAlerts } from './alerts'
import { runIntegrationChecks } from './integrations'
import { withWorkerTelemetry } from './telemetry'

export const runMonitoring = withWorkerTelemetry('monitoring', async (db: SupabaseClient, now: Date) => {
  const claim = await db.rpc('claim_monitor_lease', { p_key: 'sweep', p_lease: randomUUID(), p_seconds: 240 })
  if (claim.error || !claim.data) return
  await Promise.all([
    runOperatorAlerts(db, now),
    runIntegrationChecks(db, now),
    weeklyFeedbackDigest(db, now),
    sendDeletionConfirmations(db),
    sendBillingNotices(db, now),
    db.from('monitor_events').delete().lt('created_at', new Date(+now - 30 * 86_400_000).toISOString()),
    db.from('monitor_leases').delete().lt('next_attempt_at', new Date(+now - 30 * 86_400_000).toISOString()),
  ])
})
