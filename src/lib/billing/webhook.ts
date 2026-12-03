import type { SupabaseClient } from '@supabase/supabase-js'
import { applyBillingEvent } from './entitlements'
import { billingEnabled } from './plans'
import { paddleEvent, razorpayEvent, verifyPaddle, verifyRazorpay, validPaddleProof, type Provider } from './providers'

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
    if (provider === 'paddle') {
      const data = (body as Parameters<typeof paddleEvent>[0]).data
      if (!validPaddleProof(event.workspaceId, data?.custom_data?.checkout_proof, process.env.PADDLE_API_KEY)) {
        // A key rotation must not break updates to an already-bound subscription.
        const known = await admin.from('workspace_subscriptions').select('workspace_id')
          .eq('workspace_id', event.workspaceId).eq('provider', 'paddle').eq('subscription_id', event.subscriptionId).maybeSingle()
        if (known.error) return empty(503)
        if (!known.data) return empty(200)
      }
    }
    await applyBillingEvent(admin, event, now)
    return empty(200)
  } catch {
    return empty(500)
  }
}
