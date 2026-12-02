import { tagLink, targetFor } from '@/lib/sales/links'
import { channelFetch, ChannelError, jsonRequest } from './http'
import type { ChannelContent, ChannelSubmission, DeliveryCheck, ExpectedDelivery } from './types'

const api = 'https://mybusiness.googleapis.com/v4/'
const accountApi = 'https://mybusinessaccountmanagement.googleapis.com/v1/'
const infoApi = 'https://mybusinessbusinessinformation.googleapis.com/v1/'
export const googleLocation = /^accounts\/\d+\/locations\/\d+$/
const localPostName = /^accounts\/\d+\/locations\/\d+\/localPosts\/[\w-]+$/
const reviewName = /^accounts\/\d+\/locations\/\d+\/reviews\/[\w-]+$/

async function googleBusiness(url: string, token: string, transport: typeof fetch, body?: unknown, method = 'GET') {
  const response = await channelFetch(url, jsonRequest(token, body, method), transport).catch(() => null)
  if (!response) throw new ChannelError('Google Business Profile did not confirm its response.', '', method !== 'GET')
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) {
    if (response.status === 401) throw new ChannelError('Google Business Profile access was revoked or expired. Reconnect in Studio.', 'revoked')
    throw new ChannelError(response.status === 403 ? 'Google Business Profile refused access. Check the location, verification and permissions.' :
      'Google Business Profile could not complete the request.', '', method !== 'GET' && (response.status >= 500 || response.ok))
  }
  return result
}

export async function businessTargets(token: string, transport: typeof fetch = fetch) {
  const accounts: { name: string }[] = []
  let accountPage = ''
  for (let page = 0; page < 5; page++) {
    const query = new URLSearchParams({ pageSize: '20' })
    if (accountPage) query.set('pageToken', accountPage)
    const data = await googleBusiness(accountApi + 'accounts?' + query, token, transport)
    if (Array.isArray(data.accounts)) accounts.push(...data.accounts)
    accountPage = typeof data.nextPageToken === 'string' ? data.nextPageToken : ''
    if (!accountPage) break
  }
  const results = []
  for (const account of accounts) {
    if (!/^accounts\/\d+$/.test(account.name)) continue
    let pageToken = ''
    for (let page = 0; page < 5; page++) {
      const query = new URLSearchParams({ readMask: 'name,title,storefrontAddress,serviceArea', pageSize: '100' })
      if (pageToken) query.set('pageToken', pageToken)
      const data = await googleBusiness(infoApi + account.name + '/locations?' + query, token, transport)
      for (const location of data.locations || []) {
        const id = account.name + '/' + location.name
        if (googleLocation.test(id) && typeof location.title === 'string') {
          results.push({ id, label: location.title, local: !!(location.storefrontAddress || location.serviceArea) })
        }
      }
      pageToken = typeof data.nextPageToken === 'string' ? data.nextPageToken : ''
      if (!pageToken || results.length >= 200) break
    }
    if (results.length >= 200) break
  }
  return [...new Map(results.map(location => [location.id.split('/').at(-1), location])).values()].slice(0, 200)
}

function dateParts(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(value + 'T00:00:00Z')
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value) return null
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }
}

export function businessPostPayload(content: ChannelContent) {
  const { settings, offer, text, images, postId } = content
  const booking = targetFor(offer, 'booking')
  const listing = targetFor(offer, 'listing')
  const destination = booking || listing
  if (!destination || images.length !== 1) throw new ChannelError('Google Business Profile needs one checked photo and a confirmed Offer or booking link.')
  if (text.length > 1500) throw new ChannelError('Shorten this checked Google Business Profile post to 1,500 characters or less.')
  const link = tagLink(destination, content.channel, postId, 'social', offer?.noTracking)
  const base = { summary: text, media: [{ mediaFormat: 'PHOTO', sourceUrl: images[0] }] }
  const callToAction = { actionType: booking ? 'BOOK' : 'LEARN_MORE', url: link }
  if (!settings.kind || settings.kind === 'standard') return { ...base, topicType: 'STANDARD', callToAction }

  const start = offer?.window?.start
  const end = offer?.window?.end
  const startDate = dateParts(start)
  const endDate = dateParts(end)
  if (!offer?.confirmedAt || !startDate || !endDate || start! > end! || offer.name.length > 58) {
    throw new ChannelError('Confirm the Offer card’s title and start and end dates before creating this Google post.')
  }
  const timing = offer.timing?.trim()
  const hours = /^(\d{2}):(\d{2})\s*(?:to|-)\s*(\d{2}):(\d{2})$/i.exec(timing || '')
  const allDay = /^all[ -]day$/i.test(timing || '') || settings.kind === 'offer' && !timing
  if (!allDay && (!hours || +hours[1] > 23 || +hours[3] > 23 || +hours[2] > 59 || +hours[4] > 59 ||
      start === end && +hours[1] * 60 + +hours[2] >= +hours[3] * 60 + +hours[4])) {
    throw new ChannelError('Confirm the Offer card’s timing as All day or HH:MM to HH:MM in the location’s local time.')
  }
  const startTime = allDay ? { hours: 0, minutes: 0, seconds: 0 } : { hours: +hours![1], minutes: +hours![2], seconds: 0 }
  const endTime = allDay ? { hours: 23, minutes: 59, seconds: 59 } : { hours: +hours![3], minutes: +hours![4], seconds: 0 }
  const event = { title: offer.name, schedule: { startDate, startTime, endDate, endTime } }
  if (settings.kind === 'event') {
    if (offer.type !== 'event') throw new ChannelError('Choose a confirmed Event card for this Google post.')
    return { ...base, topicType: 'EVENT', event, callToAction }
  }
  if (settings.kind !== 'offer') throw new ChannelError('Choose a Google Business Profile post type.')
  const terms = offer.claimsAllowed.map(term => term.trim()).filter(Boolean)
  const allowed = new Set([offer.name, ...terms])
  if (!terms.length || text.split(/\r?\n/).filter(line => line.trim()).some(line => !allowed.has(line.trim()))) {
    throw new ChannelError('For a Google Offer post, use only the Offer name and exact Allowed claims, one per line.')
  }
  return { ...base, topicType: 'OFFER', event, offer: { termsConditions: terms.join('\n'), redeemOnlineUrl: link } }
}

export async function submitBusinessPost(content: ChannelContent, token: string, transport: typeof fetch = fetch): Promise<ChannelSubmission> {
  if (!googleLocation.test(content.target)) throw new ChannelError('Choose a connected Google Business Profile location.')
  const payload = businessPostPayload(content)
  const data = await googleBusiness(api + content.target + '/localPosts', token, transport, payload, 'POST')
  if (typeof data.name !== 'string' || !localPostName.test(data.name) || !data.name.startsWith(content.target + '/')) {
    throw new ChannelError('Google did not provide a reference for the post.', '', true)
  }
  return { id: data.name, expected: { text: payload.summary, title: 'event' in payload ? payload.event?.title : undefined, target: content.target,
    link: 'callToAction' in payload ? payload.callToAction?.url : payload.offer?.redeemOnlineUrl } }
}

export async function checkBusinessPost(id: string, token: string, expected: ExpectedDelivery, transport: typeof fetch = fetch): Promise<DeliveryCheck> {
  if (!localPostName.test(id)) throw new ChannelError('The Google post reference is invalid.')
  const data = await googleBusiness(api + id, token, transport)
  if (data.state === 'REJECTED') return { status: 'failed', message: 'Google rejected the local post. Check the location’s posts in Business Profile.' }
  if (data.state !== 'LIVE') return { status: 'pending', message: 'Google is reviewing the local post.' }
  const comparison = data.summary === expected.text && (!expected.title || data.event?.title === expected.title) &&
    (data.callToAction?.url || data.offer?.redeemOnlineUrl) === expected.link && data.media?.length === 1 ? 'confirmed' : 'different'
  return { status: 'published', externalId: id, url: typeof data.searchUrl === 'string' && data.searchUrl.startsWith('https://search.google.com/') ? data.searchUrl : null,
    message: 'Published to Google Business Profile.', comparison }
}

const stars: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 }
export async function businessReviews(location: string, token: string, cutoff: number, transport: typeof fetch = fetch) {
  if (!googleLocation.test(location)) return []
  const reviews: { id: string; receivedAt: string; text: string; stars: number; attribution?: string }[] = []
  let pageToken = ''
  for (let page = 0; page < 5; page++) {
    const query = new URLSearchParams({ pageSize: '50', orderBy: 'updateTime desc' })
    if (pageToken) query.set('pageToken', pageToken)
    const data = await googleBusiness(api + location + '/reviews?' + query, token, transport)
    const items = (Array.isArray(data.reviews) ? data.reviews : []) as Array<{
      name: string; updateTime: string; starRating: string; comment?: string; reviewReply?: unknown; reviewer?: { displayName?: string }
    }>
    for (const review of items) {
      if (!reviewName.test(review.name) || !review.name.startsWith(location + '/reviews/') || review.reviewReply ||
          !stars[review.starRating] || !(Date.parse(review.updateTime) >= cutoff)) continue
      reviews.push({ id: review.name, receivedAt: review.updateTime, text: typeof review.comment === 'string' ? review.comment.slice(0, 4000) : '',
        stars: stars[review.starRating], attribution: typeof review.reviewer?.displayName === 'string' ? review.reviewer.displayName : undefined })
    }
    pageToken = typeof data.nextPageToken === 'string' ? data.nextPageToken : ''
    if (!pageToken || items.some(review => Date.parse(review.updateTime) < cutoff)) break
  }
  return reviews
}

export async function sendBusinessReply(target: string, location: string, updateTime: string, token: string, text: string, transport: typeof fetch = fetch) {
  if (!reviewName.test(target) || !target.startsWith(location + '/reviews/')) return { ok: false as const, ambiguous: false }
  const existing = await googleBusiness(api + target, token, transport)
  if (existing.reviewReply || Date.parse(existing.updateTime) !== Date.parse(updateTime)) {
    return { ok: false as const, ambiguous: false, note: 'This review changed or already has a reply. Check it in Business Profile.' }
  }
  const result = await googleBusiness(api + target + '/reply', token, transport, { comment: text }, 'PUT')
  return result.comment === text ? { ok: true as const } : { ok: false as const, ambiguous: true }
}
