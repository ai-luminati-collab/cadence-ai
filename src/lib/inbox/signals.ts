import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData } from '@/stores/brand'
import { addAgentItems, type ReportLine } from '@/lib/agents/state'
import { readOffers } from '@/lib/offers/catalog'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { graphInbox, inboxAccount } from './graph'
import { graphId } from './webhook'
import { inboxDay, type InboxPlatform } from './types'

export function inboxHighReach(brand: BrandData, platform: InboxPlatform, parent?: string) {
  if (!parent || platform === 'whatsapp') return false
  return (brand.calendar || []).some(post => {
    const published = post.publishResults?.[platform]
    const uniquePost = Object.values(post.publishResults || {}).filter(entry => entry.status === 'published').length === 1
    const metrics = post.performanceMetrics
    return uniquePost && published?.status === 'published' && published.externalId === parent &&
      Math.max(metrics?.reach || 0, metrics?.impressions || 0) >= 10_000
  })
}

export async function verifyInboxReach(admin: SupabaseClient, brand: BrandData, platform: InboxPlatform, accountId: string, parent?: string) {
  if (!parent || !graphId(parent) || platform === 'whatsapp') return false
  if (inboxHighReach(brand, platform, parent)) return true
  const account = await inboxAccount(admin, brand.id, platform)
  if (!account || account.id !== accountId) return false
  const metric = platform === 'instagram' ? 'reach' : 'post_total_media_view_unique'
  const result = await graphInbox<{ data?: Array<{ name: string; values?: Array<{ value?: number }> }> }>(
    account.token, parent + '/insights?' + new URLSearchParams({ metric, ...(platform === 'facebook' ? { period: 'lifetime' } : {}) }),
  )
  const count = result.ok && result.data.data?.find(item => item.name === metric)?.values?.[0]?.value
  return typeof count === 'number' && count >= 10_000
}

type ComplaintCount = { complaints: number; high_reach: boolean; newest: string | null }
const complaintAlerts = (brand: BrandData) => (brand.operationalSignals || []).filter(alert => alert.kind === 'inbox-complaints')

export function inboxComplaintAlert(brand: BrandData, count: ComplaintCount, from: Date, now: Date) {
  const previous = complaintAlerts(brand)
  if (!count.newest || previous.some(alert => !alert.clearedAt || Date.parse(alert.clearedAt) > +from) ||
      (count.complaints < 3 && !count.high_reach)) return null
  const id = 'inbox-complaints:' + now.toISOString()
  const title = count.high_reach ? 'A public complaint appeared on a high-reach post.' : 'Customers reported at least three complaints in 24 hours.'
  return addAgentItems({ ...brand, operationalSignals: [...(brand.operationalSignals || []),
    { id, kind: 'inbox-complaints', title, observedAt: count.newest, recordedAt: now.toISOString() }] },
  [{ id: 'alert:' + id, agent: 'safety', summary: title + ' Scheduled promotions are paused.', createdAt: now.toISOString(), alertId: id }])
}

export async function updateInboxComplaintAlert(admin: SupabaseClient, brand: BrandData, now: Date) {
  const alerts = complaintAlerts(brand)
  if (alerts.some(alert => !alert.clearedAt)) return
  const from = new Date(Math.max(+now - inboxDay, ...alerts.map(alert => Date.parse(alert.clearedAt || '') || 0)))
  const res = await admin.rpc('inbox_complaint_counts', { p_brand: brand.id, p_from: from.toISOString(), p_to: now.toISOString() }).single()
  const count = res.data as ComplaintCount | null
  if (!count || res.error || count.complaints < 3 && !count.high_reach) return
  await updateBrandDocument(brand.id, live => inboxComplaintAlert(live, count, from, now))
}

export async function inboxLeadLines(admin: SupabaseClient, brand: BrandData, now: Date): Promise<ReportLine[]> {
  const res = await admin.rpc('inbox_lead_counts', { p_brand: brand.id,
    p_from: new Date(+now - inboxDay).toISOString(), p_to: now.toISOString() })
  if (res.error || !Array.isArray(res.data)) return []
  const offers = readOffers(brand.brandInfo)
  return (res.data as Array<{ offer_id: string; people: number }>).flatMap(row => {
    const offer = offers.find(card => card.id === row.offer_id && !card.removedAt)
    return offer && row.people > 0 ? [{
      id: 'inbox-leads:' + row.offer_id + ':' + now.toISOString().slice(0, 10), group: 'What I found' as const,
      text: `${row.people} ${row.people === 1 ? 'person' : 'people'} asked about ${offer.name} in the last 24 hours.`,
    }] : []
  })
}
