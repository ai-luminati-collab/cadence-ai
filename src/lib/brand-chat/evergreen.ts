import type { BrandData, CalendarPost } from '@/stores/brand'
import { moneyMentions, postOfferText } from '@/lib/offers/checks'
import { getVerificationStatus } from '@/lib/verification-status'

export const continuityNote = 'Evergreen backup you allowed for an unapproved month.'

export function permitsEvergreenContinuity(brand: BrandData, post: CalendarPost) {
  const setup = brand.chatOnboarding
  const month = setup?.monthSession
  const entry = post.chatMonth
  return Boolean(brand.id.startsWith('brand_chat_') && setup?.postingScope?.evergreenContinuity && !setup.pause
    && month?.status === 'review' && month.renewalMonth && entry?.sessionId === month.id && !entry.held && !entry.reviewFlags.length
    && !entry.timelyUntil && !entry.replacedPostId && !post.offerSelection && !post.offerAvailableAt && !post.eventContext
    && (post.format === 'Static' || post.format === 'Carousel' || post.format === 'Text')
    && !moneyMentions(postOfferText(post)).length && getVerificationStatus(post) === 'passed')
}
