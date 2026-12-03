import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { billingEnabled } from './plans'
import { notifyOnce, sendEmail } from '@/lib/monitoring/alerts'

export async function sendBillingNotices(db: SupabaseClient, now: Date) {
  if (!billingEnabled() || !process.env.RESEND_API_KEY || !process.env.NEXT_PUBLIC_APP_URL) return
  const start = new Date(+now - 30 * 86_400_000).toISOString()
  const url = new URL('/studio?tab=billing', process.env.NEXT_PUBLIC_APP_URL)
  for (let offset = 0; ; offset += 50) {
    const rows = await db.from('workspace_subscriptions').select('workspace_id,grace_until')
      .eq('status', 'past_due').gte('grace_until', start).order('workspace_id').range(offset, offset + 49)
    if (rows.error || !rows.data?.length) return
    for (const row of rows.data) {
      const expired = Date.parse(row.grace_until) <= +now
      const [admins, brand] = await Promise.all([
        db.from('workspace_members').select('email').eq('role', 'admin').eq('workspace_id', row.workspace_id),
        db.from('brands').select('id').eq('workspace_id', row.workspace_id).is('archived_at', null)
          .order('created_at').limit(1).maybeSingle(),
      ])
      if (admins.error || brand.error) continue
      if (brand.data) url.searchParams.set('brandId', brand.data.id)
      else url.searchParams.delete('brandId')
      const subject = expired ? 'Your BLANC workspace is read-only' : 'Update your BLANC payment method'
      const message = expired
        ? 'The payment grace period has ended. You can still view and export your data. Update your billing to publish again.'
        : 'Your last payment failed. Update your billing before ' + row.grace_until.slice(0, 10) + ' UTC to avoid read-only access.'
      const text = message + '\n' + url.toString()
      await Promise.all((admins.data ?? []).map(async ({ email }) => {
        if (typeof email !== 'string' || !email) return
        const key = 'billing-notice:' + createHash('sha256').update(JSON.stringify([
          row.workspace_id, row.grace_until, expired, email,
        ])).digest('hex')
        await notifyOnce(db, { key, text }, 32 * 86_400,
          () => sendEmail(email, subject, text, key))
      }))
    }
    if (rows.data.length < 50) return
  }
}
