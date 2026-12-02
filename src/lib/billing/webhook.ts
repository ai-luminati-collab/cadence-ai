import type { SupabaseClient } from '@supabase/supabase-js'
import { applyBillingEvent } from './entitlements'
import { billingEnabled } from './plans'
import { paddleEvent, razorpayEvent, verifyPaddle, verifyRazorpay, type Provider } from './providers'

const empty = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } })

/** Verify first, parse second. Unknown or unrelated events are acknowledged so providers stop retrying. */
export async function handleBillingWebhook(provider: Provider, req: Request, admin: SupabaseClient | null, now = Date.now()) {
  if (!billingEnabled()) return empty(404)
  const raw = await req.text()
  if (raw.length > 1_000_000) return empty(413)
  const verified = provider === 'razorpay'
    ? verifyRazorpay(raw, req.headers.get('x-razorpay-signature'), process.env.RAZORPAY_WEBHOOK_SECRET)
    : verifyPaddle(raw, req.headers.get('paddle-signature'), process.env.PADDLE_WEBHOOK_SECRET, now)
  if (!verified) return empty(401)
  let body: unknown
  try { body = JSON.parse(raw) } catch { return empty(400) }
  const event = provider === 'razorpay'
    ? razorpayEvent(body as Parameters<typeof razorpayEvent>[0], req.headers.get('x-razorpay-event-id'))
    : paddleEvent(body as Parameters<typeof paddleEvent>[0])
  if (!event) return empty(200)
  if (!admin) return empty(503)
  try {
    await applyBillingEvent(admin, event, now)
    return empty(200)
  } catch {
    return empty(500)
  }
}
