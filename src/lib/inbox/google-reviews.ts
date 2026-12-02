import type { SupabaseClient } from '@supabase/supabase-js'
import { channelEnabled } from '@/lib/channels/catalog'
import { businessReviews, sendBusinessReply } from '@/lib/channels/google-business'
import { channelAccess, channelProblem, reconnectMessage } from '@/lib/channels/connections'
import { ChannelError } from '@/lib/channels/http'
import { storeInboxItem } from './intake'

export const GOOGLE_REVIEW_TYPE = 'google review'
export const GOOGLE_REVIEW_THANKS = 'Thank you for taking the time to leave a review!'
export const googleReviewRetention = 30 * 86_400_000
const sensitive = /\b(?:complain\w*|disappoint\w*|terrible|awful|poor|bad|wrong|broken|late|wait\w*|dirty|rude|slow|expensive|but|however|sick|ill\w*|pain|health|allerg\w*|inju\w*|doctor|medical|refund\w*|return\w*|reimburs\w*|charg\w*|order\w*|owner|employee|staff|manager|server|person|people|team|woman|man|guy|lady|girl|boy|gentleman|barber|stylist|cashier|waiter|waitress|he|him|his|she|her|hers|they|them|their|name\w*)\b|@/iu
const praiseWords = new Set('a absolutely amazing and awesome beautiful brilliant could delightful delicious easily excellent experience fantastic favorite five for fresh good great happy highly incredible it just loved lovely love me more my nice perfect place really recommend recommended service simply so stars super tasty thank thanks the this to top very was were what with wonderful wow you your'.split(' '))

export function safeGoogleReview(stars: number | undefined, text: string, reply: string) {
  if ((stars !== 4 && stars !== 5) || reply !== GOOGLE_REVIEW_THANKS || sensitive.test(text)) return false
  // Ambiguous words, names and languages stay in the approval queue.
  const words = text.match(/[\p{L}\p{N}]+/gu) || []
  return words.every(word => praiseWords.has(word.toLowerCase()))
}

export function unauthorizedReviewOffer(text: string, ownerWroteIt: boolean) {
  return !ownerWroteIt && /\b(?:discount\w*|refund\w*|reimburse\w*|coupon\w*|promo\w*|voucher\w*|compensation|complimentary|waive\w*|free|credit\w*|rebate\w*|gift\w*|offer\w*|special price|on (?:the house|us)|off your|percent|\d+\s*off)\b|[%₹$€£]|(?:छूट|मुफ्त|वापसी|descuento|reembolso|remboursement|rabais|remise|gratuit|rabatt|kostenlos|خصم|استرداد)/iu.test(text)
}

export async function pollGoogleReviews(admin: SupabaseClient, now: Date, deadline: number) {
  if (!channelEnabled('google_business_profile')) return
  const channel = 'google_business_profile'
  const cutoff = +now - googleReviewRetention
  for (let offset = 0; Date.now() < deadline - 12_000; offset += 20) {
    const rows = await admin.from('channel_connections').select('brand_id,chosen,brands!inner(archived_at)')
      .eq('channel', channel).not('vault', 'is', null).is('brands.archived_at', null).order('brand_id').range(offset, offset + 19)
    for (const item of rows.data || []) {
      if (Date.now() >= deadline - 12_000) break
      if (!item.chosen?.length) continue
      const access = await channelAccess(admin, item.brand_id, channel).catch(() => null)
      if (!access) continue
      for (const location of access.row.chosen) {
        if (Date.now() >= deadline - 12_000) break
        // One active BLANC brand per location prevents duplicate Inbox entries and replies.
        const duplicate = await admin.from('channel_connections').select('brand_id,brands!inner(archived_at)')
          .eq('channel', channel).not('vault', 'is', null).is('brands.archived_at', null).contains('chosen', [location]).limit(2)
        if (duplicate.data?.length !== 1) continue
        try {
          const reviews = await businessReviews(location, access.tokens.access, cutoff)
          for (const review of reviews) {
            await storeInboxItem(admin, item.brand_id, { platform: channel, surface: 'comment', accountId: location,
              eventId: review.id + ':' + new Date(review.receivedAt).toISOString(), customerId: review.id,
              parentId: review.id, text: review.text, receivedAt: review.receivedAt, stars: review.stars, attribution: review.attribution })
          }
        } catch (error) {
          const revoked = error instanceof ChannelError && error.code === 'revoked'
          await channelProblem(admin, access.row, revoked ? reconnectMessage(channel) : 'Google reviews could not be read. Check location access.', revoked)
        }
      }
    }
    if (!rows.data || rows.data.length < 20) break
  }
}

export async function deliverGoogleReview(admin: SupabaseClient, brandId: string, location: string, target: string, time: string, text: string) {
  const channel = 'google_business_profile'
  let access: Awaited<ReturnType<typeof channelAccess>> | undefined
  try {
    access = await channelAccess(admin, brandId, channel)
    if (!access.row.chosen.includes(location)) return { ok: false as const, ambiguous: false, note: 'Reconnect the Google location that received this review.' }
    return await sendBusinessReply(target, location, time, access.tokens.access, text)
  } catch (error) {
    if (error instanceof ChannelError && error.code === 'revoked') {
      if (access) await channelProblem(admin, access.row, reconnectMessage(channel), true)
      return { ok: false as const, ambiguous: false, note: reconnectMessage(channel) }
    }
    return { ok: false as const, ambiguous: error instanceof ChannelError && error.uncertain }
  }
}
