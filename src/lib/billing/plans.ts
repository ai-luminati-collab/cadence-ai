// Plans live in config, not code. Prices are never invented here: they come from BLANC_PLANS_JSON.
// Without it, development shows "Pricing to be set" and every plan keeps its limits.
import { z } from 'zod'

export const billingEnabled = () => process.env.BLANC_BILLING_ENABLED === 'true'

const limits = z.object({
  brands: z.number().int().positive(),
  channels: z.number().int().positive(),
  monthlyAiBudgetEur: z.number().nonnegative(),
  reelsPerMonth: z.number().int().nonnegative(),
  inboxAutoSend: z.boolean(),
  boosts: z.boolean(),
  seats: z.number().int().positive(),
})
const price = z.object({ currency: z.string().regex(/^[A-Z]{3}$/), amount: z.number().positive(), interval: z.enum(['month', 'year']),
  razorpayPlanId: z.string().optional(), paddlePriceId: z.string().optional() })
const plan = z.object({ id: z.string().regex(/^[a-z][a-z0-9_-]{1,30}$/), name: z.string().min(1).max(40), limits, prices: z.array(price).default([]) })
const config = z.object({ trialDays: z.number().int().min(0).max(60), plans: z.array(plan).min(1) })
export type Plan = z.infer<typeof plan>
export type PlanLimits = z.infer<typeof limits>
export type PlanConfig = z.infer<typeof config>

// Placeholder limits only. Prices stay empty until the owner sets them.
const placeholder: PlanConfig = { trialDays: 14, plans: [
  { id: 'starter', name: 'Starter', prices: [], limits: { brands: 1, channels: 3, monthlyAiBudgetEur: 10, reelsPerMonth: 8, inboxAutoSend: false, boosts: false, seats: 1 } },
  { id: 'growth', name: 'Growth', prices: [], limits: { brands: 2, channels: 6, monthlyAiBudgetEur: 25, reelsPerMonth: 30, inboxAutoSend: true, boosts: true, seats: 3 } },
  { id: 'pro', name: 'Pro', prices: [], limits: { brands: 5, channels: 8, monthlyAiBudgetEur: 60, reelsPerMonth: 90, inboxAutoSend: true, boosts: true, seats: 10 } },
] }

export function planConfig(raw = process.env.BLANC_PLANS_JSON): PlanConfig {
  if (!raw?.trim()) return placeholder
  const parsed = config.safeParse(JSON.parse(raw))
  if (!parsed.success) throw new Error('BLANC_PLANS_JSON is not a valid plan configuration.')
  return parsed.data
}

export const findPlan = (id: string | null | undefined, cfg = planConfig()) => cfg.plans.find(item => item.id === id)
export const trialPlan = (cfg = planConfig()) => cfg.plans[cfg.plans.length - 1]

export function priceLabel(item: Plan) {
  return item.prices.length ? item.prices.map(entry => `${entry.currency} ${entry.amount}/${entry.interval}`).join(' · ') : 'Pricing to be set'
}

/** Maps a provider's plan or price id back to a BLANC plan. Unknown ids never grant access. */
export function planForProviderId(provider: 'razorpay' | 'paddle', providerId: string | undefined, cfg = planConfig()) {
  if (!providerId) return undefined
  return cfg.plans.find(item => item.prices.some(entry => (provider === 'razorpay' ? entry.razorpayPlanId : entry.paddlePriceId) === providerId))
}
