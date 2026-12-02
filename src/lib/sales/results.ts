import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData, CalendarPost } from '@/stores/brand'
import type { AgentItem } from '@/lib/agents/state'
import { readOffers } from '@/lib/offers/catalog'

const dayMs = 86_400_000
const million = BigInt(1_000_000)
type Counts = { offer_id: string; post_id: string | null; day: string }
type Click = Counts & { clicks: number; bookings: number }
type Lead = Counts & { leads: number }
type Order = Counts & { orders: number; revenue_orders: number; revenue: string | null; currency: string }
export type SalesActivity = { clicks: Click[]; leads: Lead[]; orders: Order[] }
export const emptySales = (): SalesActivity => ({ clicks: [], leads: [], orders: [] })

export async function readSalesActivity(admin: SupabaseClient, brandId: string, now: Date, days = 7): Promise<SalesActivity> {
  const from = new Date(now.getTime() - days * dayMs)
  const result = await admin.rpc('sales_activity', { p_brand: brandId, p_from: from.toISOString(), p_to: now.toISOString() })
  return result.error || !result.data ? emptySales() : result.data as SalesActivity
}

const count = (value: number, unit: string) => value.toLocaleString('en') + ' ' + unit
const tracked = (value: number, unit: string) => count(value, unit) + ' (tracked)'
const usable = (value: number | undefined): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0
function decimalMicro(value: string) {
  const [whole, rest = ''] = value.split('.')
  return BigInt(whole) * million + BigInt(rest.padEnd(6, '0'))
}
function formatRevenue(micro: bigint, currency: string) {
  const formatter = new Intl.NumberFormat('en', { style: 'currency', currency })
  const min = formatter.resolvedOptions().minimumFractionDigits ?? 2
  const fraction = String(micro % million).padStart(6, '0').replace(/0+$/, '').padEnd(min, '0')
  const parts = formatter.formatToParts(micro / million).filter(part => !['decimal', 'fraction'].includes(part.type))
  const last = parts.findLastIndex(part => part.type === 'integer')
  if (fraction) parts.splice(last + 1, 0, { type: 'literal', value: '.' + fraction })
  return parts.map(part => part.value).join('')
}

function reachAndEngagement(post: CalendarPost) {
  const metrics = post.performanceMetrics
  if (!metrics) return ['reach untracked', 'engagement untracked']
  const available = metrics.availableMetrics
  const reach = usable(metrics.reach) && (metrics.reach > 0 || available?.length)
    ? count(metrics.reach, 'reached') + ' (estimated by the platform)'
    : usable(metrics.uniqueViewers) ? count(metrics.uniqueViewers, 'unique viewers') + ' (estimated by the platform)' : 'reach untracked'
  const names = ['likes', 'comments', 'shares', 'saves'] as const
  const sums = names.flatMap(name => usable(metrics[name]) && (!available || available.includes(name)) ? [metrics[name]] : [])
  const engagement = sums.length
    ? count(sums.reduce((sum, value) => sum + value, 0), sums.length < names.length ? 'reported interactions' : 'interactions') +
      (available ? ' (tracked)' : ' (estimated from saved metrics)') : 'engagement untracked'
  return [reach, engagement]
}

export function postSalesResult(post: CalendarPost, activity: SalesActivity, optedOut = false) {
  const lines = reachAndEngagement(post)
  if (optedOut) return lines
  const offerId = post.offerSelection?.offerId
  const matches = (row: Counts) => row.post_id === post.id && row.offer_id === offerId
  const clicks = activity.clicks.filter(matches).reduce((sum, row) => sum + row.clicks, 0)
  const bookings = activity.clicks.filter(matches).reduce((sum, row) => sum + row.bookings, 0)
  const leads = activity.leads.filter(matches).reduce((sum, row) => sum + row.leads, 0)
  if (clicks) lines.push(tracked(clicks, clicks === 1 ? 'click' : 'clicks'))
  if (bookings) lines.push(tracked(bookings, bookings === 1 ? 'booking-link click' : 'booking-link clicks'))
  if (leads) lines.push(tracked(leads, leads === 1 ? 'inbox lead' : 'inbox leads'))
  const orders = activity.orders.filter(matches)
  const total = orders.reduce((sum, row) => sum + row.orders, 0)
  if (total) {
    lines.push(count(total, total === 1 ? 'order' : 'orders') + ' (tracked via Shopify)')
    const currencies = new Map<string, { amount: bigint; orders: number }>()
    for (const order of orders) {
      if (!order.revenue || !/^\d+(?:\.\d{1,6})?$/.test(order.revenue) || !order.revenue_orders) continue
      const saved = currencies.get(order.currency) || { amount: BigInt(0), orders: 0 }
      currencies.set(order.currency, { amount: saved.amount + decimalMicro(order.revenue), orders: saved.orders + order.revenue_orders })
    }
    for (const [currency, saved] of currencies) {
      lines.push(formatRevenue(saved.amount, currency) + ' gross order value for ' +
        count(saved.orders, saved.orders === 1 ? 'order' : 'orders') + ' (tracked via Shopify)')
    }
  }
  return lines
}

export function weeklySalesItems(brand: BrandData, activity: SalesActivity, now: Date): AgentItem[] {
  const offers = new Map(readOffers(brand.brandInfo).map(offer => [offer.id, offer]))
  const recent = new Set([...activity.clicks, ...activity.leads, ...activity.orders].flatMap(row => row.post_id ? [row.post_id] : []))
  const cutoff = +now - 7 * dayMs
  const at = now.toISOString()
  return (brand.calendar || []).flatMap(post => {
    const settled = Object.values(post.publishResults || {}).filter(item => item.status === 'published')
    const date = Date.parse(settled.map(item => item.at).sort().at(-1) || post.publishedAt || '')
    if (!(settled.length || post.publishStatus === 'published' || post.publishStatus === 'tracking') ||
      !((date >= cutoff && date <= +now) || recent.has(post.id))) return []
    const offer = offers.get(post.offerSelection?.offerId || '')
    return [{ id: 'weekly-sales:' + at.slice(0, 10) + ':' + post.id, agent: 'learning' as const, createdAt: at, postId: post.id,
      weeklyResult: true, summary: post.topic + ' → ' + postSalesResult(post, activity, Boolean(offer?.noTracking)).join(' → ') }]
  })
}

export function offerSalesSignals(activity: SalesActivity) {
  const offers = new Map<string, { clicks: number; leads: number; orders: number }>()
  const at = (id: string) => {
    const current = offers.get(id) || { clicks: 0, leads: 0, orders: 0 }
    offers.set(id, current)
    return current
  }
  for (const row of activity.clicks) if (!row.post_id) at(row.offer_id).clicks += row.clicks
  for (const row of activity.leads) if (!row.post_id) at(row.offer_id).leads += row.leads
  // Only UTM-attributed orders affect focus. An offer sale can have multiple contributing items.
  for (const row of activity.orders) if (row.post_id) at(row.offer_id).orders += row.orders
  return offers
}

export function postsWithSalesSignals(activity: SalesActivity) {
  return new Set([...activity.clicks, ...activity.leads].flatMap(row => row.post_id ? [row.post_id] : []))
}
