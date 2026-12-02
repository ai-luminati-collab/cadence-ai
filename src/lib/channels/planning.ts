import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData, CalendarPost } from '@/stores/brand'
import { getConnection } from '@/lib/server/connections'
import { reelsEnabled } from '@/lib/reels/catalog'
import { CHANNELS, CHANNEL_NAMES, channelEnabled, isChannel, type Channel, type ChannelTarget } from './catalog'

type PlanConnection = { channel: Channel; chosen: string[]; targets: ChannelTarget[] }
const visualCategories = /\b(?:fashion|apparel|clothing|home|interiors?|furniture|decor|food|restaurant|bakery|cooking|beauty|skincare|cosmetics?|crafts?|handmade|weddings?|bridal)\b/i

export function plannedNewChannels(brand: BrandData, rows: PlanConnection[], reels: boolean) {
  const category = [brand.brandInfo?.industry, brand.brandInfo?.industryCustom,
    ...(brand.brandInfo?.offers || []).filter(offer => offer.confirmedAt && !offer.removedAt).map(offer => offer.category)].join(' ')
  return rows.filter(row => row.chosen.length && (
    row.channel === 'google_business_profile' ? row.targets.some(target => target.local && row.chosen.includes(target.id)) :
      row.channel === 'pinterest' ? visualCategories.test(category) : reels
  )).map(row => ({ channel: row.channel, label: CHANNEL_NAMES[row.channel],
    format: row.channel === 'tiktok' || row.channel === 'youtube' ? 'Reel' as const : 'Static' as const }))
}

export async function planConnections(admin: SupabaseClient, brand: BrandData) {
  const enabled = CHANNELS.filter(channelEnabled)
  const [meta, linkedin, channels] = await Promise.all([
    getConnection(brand.id, 'meta'), getConnection(brand.id, 'linkedin'),
    enabled.length ? admin.from('channel_connections').select('channel,chosen,targets').eq('brand_id', brand.id)
      .in('channel', enabled).not('vault', 'is', null) : null,
  ])
  const legacy = [
    ...(meta?.igUserId ? [{ channel: 'instagram', label: 'Instagram' }] : []),
    ...(meta?.pageId ? [{ channel: 'facebook', label: 'Facebook' }] : []),
    ...(linkedin?.personUrn ? [{ channel: 'linkedin', label: 'LinkedIn' }] : []),
  ]
  return [...legacy, ...plannedNewChannels(brand, (channels?.data || []) as PlanConnection[], reelsEnabled())]
}

export function requiredPlanFormat(channel: string): CalendarPost['format'] | undefined {
  if (!isChannel(channel)) return undefined
  return channel === 'youtube' || channel === 'tiktok' ? 'Reel' : 'Static'
}

export function localPlanDays(slots: Pick<CalendarPost, 'date'|'platform'|'platforms'>[], start: Date) {
  const dateAt = (offset: number) => new Date(+start + offset * 86_400_000).toISOString().slice(0, 10)
  return [0, 7].filter(offset => !slots.some(post => post.date >= dateAt(offset) && post.date <= dateAt(offset + 6) &&
    [post.platform, ...(post.platforms || [])].some(platform => /^(?:google[ _]business[ _]profile|gbp)$/i.test(platform))))
    .map(offset => dateAt(offset + 2))
}
