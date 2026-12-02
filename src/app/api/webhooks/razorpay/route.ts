import { getAdmin } from '@/lib/server/admin'
import { handleBillingWebhook } from '@/lib/billing/webhook'

export const runtime = 'nodejs'

export async function POST(req: Request) {
  return handleBillingWebhook('razorpay', req, getAdmin())
}
