import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { isChannel, TIKTOK_PRIVATE, YOUTUBE_PRIVATE } from '../src/lib/channels/catalog.ts'
import { channelAccess, openChannelTokens, sealChannelTokens } from '../src/lib/channels/connections.ts'
import { requestTokens } from '../src/lib/channels/oauth.ts'
import { submitTikTok, checkTikTok } from '../src/lib/channels/tiktok.ts'
import { submitYouTube, checkYouTube, nextYouTubeQuotaWindow } from '../src/lib/channels/youtube.ts'
import { businessTargets, businessPostPayload, businessReviews, submitBusinessPost, sendBusinessReply } from '../src/lib/channels/google-business.ts'
import { submitPinterest, pinDetails, checkPinterest } from '../src/lib/channels/pinterest.ts'
import { safeGoogleReview, GOOGLE_REVIEW_THANKS } from '../src/lib/inbox/google-reviews.ts'
import { canAutoReply } from '../src/lib/inbox/trust.ts'
import { checkInboxReply } from '../src/lib/inbox/replies.ts'
import { executePublishRequest } from '../src/lib/publish-service.ts'
import { runScheduledPost, scheduleHash } from '../src/lib/server/scheduler.ts'
import { checkChannelSettings, channelFingerprint } from '../src/lib/channels/post.ts'
import { plannedNewChannels, requiredPlanFormat, localPlanDays } from '../src/lib/channels/planning.ts'
import { computePostTextFingerprint } from '../src/lib/verification-status.ts'
import { hasAiOfferMedia, recheckOffer } from '../src/lib/offers/checks.ts'
import { newOffer } from '../src/lib/offers/catalog.ts'
import { parsePublishResult } from '../src/lib/publish-contract.ts'

const data = JSON.parse(readFileSync(new URL('./fixtures/round8-providers.json', import.meta.url), 'utf8'))
const now = new Date('2026-12-02T10:30:00Z')
const stamp = now.toISOString()
const prefix = 'https://media.example.test/brand/'
const image = prefix + 'photo.jpg'
const reel = { id: 'reel-fixture', duration: 15, url: prefix + 'reel.mp4', coverUrl: image, onScreenText: [],
  sourceUrls: [image], aiMade: true, approvedAt: stamp }
const offer = { ...newOffer('offer-a', 'Handmade cup', 'product'), confirmedAt: stamp, priceConfirmedAt: stamp, price: '$25',
  link: 'https://shop.example.test/cup#reviews', bookingLink: 'https://shop.example.test/appointment',
  claimsAllowed: ['Pickup on weekdays', 'Cup costs $25'], window: { start: '2026-12-01', end: '2026-12-14' },
  photos: [{ id: 'photo-a', url: image, role: 'main', grade: 'use_as_is', ownPhoto: true }] }
const content = { channel: 'tiktok', postId: 'round8-post', target: 'blanc_demo', text: 'Handmade cup', title: 'Handmade cup',
  images: [image], offer, aiMade: true, settings: { privacy: 'SELF_ONLY', comments: true } }
const token = 'fixture-access-placeholder'
const brandId = 'fixture-brand'
const grantId = '11111111-1111-4111-8111-111111111111'
process.env.CONNECTION_ENC_KEY = 'local-test-only'
process.env.BLANC_YOUTUBE_ENABLED = 'true'
process.env.BLANC_TIKTOK_ENABLED = 'true'
process.env.BLANC_GOOGLE_BUSINESS_PROFILE_ENABLED = 'true'
process.env.BLANC_PINTEREST_ENABLED = 'true'
process.env.BLANC_PINTEREST_STANDARD_ACCESS = 'true'

function providerFixture(entries, captured = []) {
  let call = 0
  return async (url, init) => {
    const expected = entries[call++]
    assert.ok(expected, 'Unexpected provider request')
    const [method, path, reply] = expected
    const actual = new URL(url)
    assert.equal(actual.pathname, path)
    assert.equal(init.method, method)
    captured.push({ actual, ...init })
    return reply instanceof Response ? reply : Response.json(reply)
  }
}

test('TikTok queries creator settings and refuses unlisted privacy, disabled duet and excessive video length', async () => {
  const creator = [['POST', '/v2/post/publish/creator_info/query/', data.tiktok.creator]]
  await assert.rejects(submitTikTok({ ...content, settings: { privacy: 'FOLLOWER_OF_CREATOR' } }, token, providerFixture(creator), prefix, false), /options changed/)
  await assert.rejects(submitTikTok({ ...content, settings: { ...content.settings, duet: true }, video: reel }, token, providerFixture(creator), prefix, false), /interaction/)
  await assert.rejects(submitTikTok({ ...content, video: { ...reel, duration: 61 } }, token, providerFixture(creator), prefix, false), /length/)
  await assert.rejects(submitTikTok({ ...content, images: ['https://lookalike.example.test/brand/photo.jpg'] }, token, providerFixture(creator), prefix, false), /verified media/)
})

test('TikTok uses only allowed settings and discloses the owner’s commercial post and synthetic video', async () => {
  const seen = []
  const transport = providerFixture([
    ['POST', '/v2/post/publish/creator_info/query/', data.tiktok.creator],
    ['POST', '/v2/post/publish/video/init/', data.tiktok.video],
  ], seen)
  const result = await submitTikTok({ ...content, video: reel }, token, transport, prefix, true)
  assert.equal(result.notice, TIKTOK_PRIVATE)
  const body = JSON.parse(seen[1].body)
  assert.deepEqual(body.post_info, { title: content.text, privacy_level: 'SELF_ONLY', disable_comment: false,
    disable_duet: true, disable_stitch: true, brand_organic_toggle: true, brand_content_toggle: false, is_aigc: true })
  assert.equal(result.id, 'v_pub_fixture')
})

test('TikTok photos submit via Direct Post and an unaudited account refusal is shown plainly', async () => {
  const seen = []
  const endpoint = '/v2/post/publish/content/init/'
  const first = ['POST', '/v2/post/publish/creator_info/query/', data.tiktok.creator]
  const submission = await submitTikTok(content, token, providerFixture([first, ['POST', endpoint, data.tiktok.photo]], seen), prefix, true)
  assert.equal(submission.notice, TIKTOK_PRIVATE)
  const body = JSON.parse(seen[1].body)
  assert.equal(body.post_mode, 'DIRECT_POST')
  assert.equal(body.media_type, 'PHOTO')
  assert.equal(body.post_info.is_aigc, true)
  assert.deepEqual(body.source_info.photo_images, [image])
  await assert.rejects(submitTikTok(content, token, providerFixture([first,
    ['POST', endpoint, Response.json(data.tiktok.unaudited, { status: 403 })]]), prefix, true), /account must also be private/)
})

test('TikTok status distinguishes processing, failure, private delivery and full-length public IDs', async () => {
  const endpoint = '/v2/post/publish/status/fetch/'
  const check = (response, settings = { privacy: 'SELF_ONLY' }) => checkTikTok('p_pub_fixture', token, settings,
    providerFixture([['POST', endpoint, response]]))
  assert.equal((await check(data.tiktok.processing)).status, 'pending')
  assert.match((await check(data.tiktok.failed)).message, /photo dimensions/)
  const privately = await check(data.tiktok.private)
  assert.equal(privately.url, null)
  assert.match(privately.message, /privately/)
  const json = new Response('{"data":{"status":"PUBLISH_COMPLETE","publicaly_available_post_id":[7472510954457500001]},"error":{"code":"ok"}}')
  assert.match((await check(json, { privacy: 'PUBLIC_TO_EVERYONE', target: 'blanc_demo' })).url, /7472510954457500001$/)
})

const yt = { ...content, channel: 'youtube', target: 'UCFixture', text: data.youtube.processed.items[0].snippet.description,
  video: reel, settings: { privacy: 'public', madeForKids: false, category: '26' } }
const bytes = async () => new Uint8Array(10)
const sessionUrl = 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=fixture'
test('YouTube sets upload metadata, discloses synthetic media and resumes a partial upload privately', async () => {
  const seen = []
  const path = '/upload/youtube/v3/videos'
  let reservations = 0
  const result = await submitYouTube(yt, token, async () => ++reservations === 1, providerFixture([
    ['POST', path, new Response(null, { headers: { Location: sessionUrl } })],
    ['PUT', path, new Response(null, { status: 308, headers: { Range: 'bytes=0-3' } })],
    ['PUT', path, data.youtube.uploaded],
  ], seen), bytes, YOUTUBE_PRIVATE)
  const payload = JSON.parse(seen[0].body)
  assert.deepEqual(payload.status, { privacyStatus: 'private', selfDeclaredMadeForKids: false, containsSyntheticMedia: true })
  assert.equal(payload.snippet.categoryId, '26')
  assert.deepEqual(payload.snippet.tags, ['pottery'])
  assert.match(payload.snippet.description, /utm_source=youtube/)
  assert.equal(seen[2].headers['Content-Range'], 'bytes 4-9/10')
  assert.equal(result.notice, YOUTUBE_PRIVATE)
  const processed = await checkYouTube(result.id, token, result.expected, providerFixture([
    ['GET', '/youtube/v3/videos', data.youtube.processed],
  ]))
  assert.equal(processed.comparison, 'confirmed')
  assert.equal(processed.url, null)
  assert.match(processed.message, /privately/)
})

test('YouTube enforces the three-minute Reel limit, allows children only by owner setting and refuses exhausted quota', async () => {
  const empty = providerFixture([])
  await assert.rejects(submitYouTube({ ...yt, video: { ...reel, duration: 181 } }, token, async () => true, empty, bytes, null), /three minutes/)
  await assert.rejects(submitYouTube(yt, token, async () => false, empty, bytes, null), { code: 'quota' })
  const seen = []
  await assert.rejects(submitYouTube({ ...yt, settings: { ...yt.settings, madeForKids: true } }, token, async () => true,
    providerFixture([['POST', '/upload/youtube/v3/videos', Response.json(data.youtube.quota, { status: 403 })]], seen), bytes, null), { code: 'quota' })
  assert.equal(JSON.parse(seen[0].body).status.selfDeclaredMadeForKids, true)
})

const gbp = { ...content, channel: 'google_business_profile', target: 'accounts/101/locations/202',
  text: 'Handmade cup\nPickup on weekdays', settings: { kind: 'offer' } }
test('Business Profile discovers service-area locations and writes Offer posts using only allowed terms', async () => {
  const choices = await businessTargets(token, providerFixture([
    ['GET', '/v1/accounts', data.business.accounts],
    ['GET', '/v1/accounts/101/locations', data.business.locations],
  ]))
  assert.deepEqual(choices, [{ id: gbp.target, label: 'Fixture shop', local: true }])
  const seen = []
  await submitBusinessPost(gbp, token, providerFixture([
    ['POST', '/v4/accounts/101/locations/202/localPosts', data.business.post],
  ], seen))
  const payload = JSON.parse(seen[0].body)
  assert.equal(payload.topicType, 'OFFER')
  assert.equal(payload.offer.termsConditions, offer.claimsAllowed.join('\n'))
  assert.match(payload.offer.redeemOnlineUrl, /utm_source=google_business_profile/)
  assert.equal(payload.callToAction, undefined)
  assert.throws(() => businessPostPayload({ ...gbp, text: '20% off all cups' }), /Allowed claims/)
})

test('Business Profile standard and Event posts use the confirmed booking CTA and exact event dates', () => {
  const standard = businessPostPayload({ ...gbp, settings: { kind: 'standard' } })
  assert.match(standard.callToAction.url, /^https:\/\/shop\.example\.test\/appointment\?utm_source=google_business_profile/)
  const event = businessPostPayload({ ...gbp, offer: { ...offer, type: 'event', timing: '10:00 to 16:30' }, settings: { kind: 'event' } })
  assert.deepEqual(event.event.schedule.startDate, { year: 2026, month: 12, day: 1 })
  assert.deepEqual(event.event.schedule.endTime, { hours: 16, minutes: 30, seconds: 0 })
  assert.equal(event.callToAction.actionType, 'BOOK')
  assert.throws(() => businessPostPayload({ ...gbp, offer: undefined, settings: { kind: 'standard' } }), /confirmed Offer/)
})

test('Google reviews preserve star ratings, skip reviews already replied to, and submit the exact public reply', async () => {
  const reviews = await businessReviews(gbp.target, token, +now - 3 * 86_400_000, providerFixture([
    ['GET', '/v4/accounts/101/locations/202/reviews', data.business.reviews],
  ]))
  assert.deepEqual(reviews.map(row => row.stars), [5, 3])
  const seen = []
  const path = '/v4/' + reviews[0].id
  const transport = providerFixture([['GET', path, data.business.reviews.reviews[0]],
    ['PUT', path + '/reply', { comment: GOOGLE_REVIEW_THANKS }]], seen)
  assert.deepEqual(await sendBusinessReply(reviews[0].id, gbp.target, reviews[0].receivedAt, token, GOOGLE_REVIEW_THANKS, transport), { ok: true })
  assert.deepEqual(JSON.parse(seen[1].body), { comment: GOOGLE_REVIEW_THANKS })
  const already = await sendBusinessReply(reviews[0].id, gbp.target, reviews[0].receivedAt, token, GOOGLE_REVIEW_THANKS,
    providerFixture([['GET', path, { ...data.business.reviews.reviews[0], reviewReply: { comment: 'already replied' } }]]))
  assert.equal(already.ok, false)
  assert.match(already.note, /already has a reply/)
})

test('A Google review never auto-sends at 3 stars, with a named person or complaint, or before ten unedited approvals and opt-in', () => {
  const canSend = (stars, incoming, approvals, enabled) => safeGoogleReview(stars, incoming, GOOGLE_REVIEW_THANKS) &&
    canAutoReply({ type: 'google review', incoming, reply: GOOGLE_REVIEW_THANKS, approvals, enabled, consecutive: 0,
      elapsed: 1000, human: false, personal: false, complaint: false, checked: true })
  assert.equal(canSend(3, 'Great service!', 10, true), false)
  assert.equal(canSend(5, 'Great service!', 9, true), false)
  assert.equal(canSend(5, 'Great service!', 10, false), false)
  assert.equal(canSend(5, 'Great service!', 10, true), true)
  for (const review of ['Beautiful but never again', 'Priya was fantastic', 'Refund please', 'Great service from the manager', 'Good but I felt sick']) {
    assert.equal(canSend(5, review, 12, true), false)
  }
})

test('Google reply verification blocks discounts and other offers the owner did not write', async () => {
  const b = { id: brandId, brandInfo: { name: 'Fixture shop', offers: [offer], confirmedOwnerFacts: ['Coupons exist.'] } }
  const context = { type: 'google review', language: 'en', offerId: null, variantId: null }
  const verify = async () => ({ status: 'passed', passed: true, issues: [] })
  assert.equal(await checkInboxReply(b, context, 'google_business_profile', 'Enjoy a discount on your next visit.', +now, { verify }), false)
  assert.equal(await checkInboxReply(b, context, 'google_business_profile', 'Enjoy a discount on your next visit.', +now, { verify, ownerWroteIt: true }), true)
})

const pin = { ...content, channel: 'pinterest', target: '700', settings: { kind: 'product' } }
test('Pinterest sends a confirmed, tagged Product Pin link and holds products without a confirmed price', async () => {
  const seen = []
  const result = await submitPinterest(pin, token, providerFixture([['POST', '/v5/pins', data.pinterest.pin]], seen))
  const payload = JSON.parse(seen[0].body)
  const destination = new URL(payload.link)
  assert.equal(destination.pathname, '/cup')
  assert.equal(destination.hash, '#reviews')
  assert.equal(destination.searchParams.get('utm_source'), 'pinterest')
  assert.equal(payload.board_id, '700')
  assert.throws(() => pinDetails({ ...pin, offer: { ...offer, priceConfirmedAt: undefined } }), /Confirm the product price/)
  assert.throws(() => pinDetails({ ...pin, offer: { ...offer, link: undefined } }), /confirmed Offer page/)
  assert.equal((await checkPinterest(result.id, token, result.expected, providerFixture([
    ['GET', '/v5/pins/991', { ...data.pinterest.pin, title: payload.title, description: payload.description, link: payload.link }],
  ]))).comparison, 'confirmed')
})

test('Pinterest video prepares media, then creates the Pin with the uploaded video ID and checked cover', async () => {
  const seen = []
  await submitPinterest({ ...pin, video: reel }, token, providerFixture([
    ['POST', '/v5/media', data.pinterest.media], ['POST', '/', new Response(null, { status: 204 })],
    ['GET', '/v5/media/fixture-media', data.pinterest.complete], ['POST', '/v5/pins', data.pinterest.pin],
  ], seen), bytes, async () => {})
  assert.equal(seen[1].headers, undefined)
  assert.equal(seen[1].body.get('file').name, 'pin.mp4')
  assert.equal(JSON.parse(seen[3].body).media_source.media_id, 'fixture-media')
})

function checkedPost(channel, caption = 'Handmade cup') {
  const post = { id: content.postId, format: requiredPlanFormat(channel), topic: offer.name, platform: channel, date: '2026-12-02',
    stage2Ready: true, outerCaption: caption, offerSelection: { offerId: offer.id, photoId: 'photo-a', price: offer.price },
    uploadedPhotoUrl: image, ...(requiredPlanFormat(channel) === 'Reel' ? { reel } : {}) }
  post.verificationReport = { passed: true, status: 'passed', modelUsed: 'fixture-verifier', checkedTextHash: computePostTextFingerprint(post), issues: [] }
  return post
}

for (const channel of ['tiktok', 'youtube', 'google_business_profile', 'pinterest']) {
  test(channel + ' uses the shared publish guard and scheduled Offer recheck before any claim or provider call', async () => {
    const post = checkedPost(channel, 'Cup costs $45')
    const brand = { id: brandId, brandInfo: { offers: [offer] }, calendar: [post] }
    const never = async () => assert.fail('A wrong price must stop before any claim or provider call')
    assert.equal(isChannel(channel), true)
    const request = { brandId, postId: post.id, platform: channel, caption: post.outerCaption, imageUrls: [image] }
    const deps = { authenticate: async () => ({ userId: 'publisher' }),
      guardContent: () => recheckOffer(brand, post, post.outerCaption, [image], { now: +now }),
      claim: never, finish: never, sendChannel: never, readBrandCookie: never }
    const rejected = await executePublishRequest(request, deps)
    assert.equal(rejected.httpStatus, 409)
    assert.match(rejected.body.error, /price.*confirmed/i)
    const patches = []
    const scheduled = await runScheduledPost({ id: 'scheduled-a', brand_id: brandId, post_id: post.id, platform: channel,
      run_at: stamp, text_hash: scheduleHash(post, channel), image_urls: post.reel ? [] : [image], created_by: 'publisher', channel_approval: 'saved' },
    { readBrand: async () => brand, updateBrand: async () => true, mayPublish: async () => true, checkedReel: async () => reel,
      finishRow: async (_, patch) => patches.push(patch), now: () => +now, publish: deps, sendChannel: never })
    assert.equal(scheduled, 'needs_attention')
    assert.match(patches[0].note, /price.*confirmed/i)
  })
}

test('YouTube quota queue preserves a scheduled post and returns after midnight Pacific in summer and winter', async () => {
  const channel = 'youtube'
  const post = checkedPost(channel)
  const brand = { id: brandId, brandInfo: { offers: [offer] }, calendar: [post] }
  const patches = [], finishes = []
  const status = await runScheduledPost({ id: 'scheduled-a', brand_id: brandId, post_id: post.id, platform: channel,
    run_at: stamp, text_hash: scheduleHash(post, channel), image_urls: [], created_by: 'publisher', channel_approval: 'saved' },
  { readBrand: async () => brand, updateBrand: async () => true, mayPublish: async () => true, checkedReel: async () => reel,
    finishRow: async (_, patch) => patches.push(patch), now: () => +now, publish: { readBrandCookie: async () => null,
      claim: async () => ({ kind: 'claimed', id: 'attempt' }), finish: async (_, patch) => finishes.push(patch) },
    sendChannel: async () => ({ status: 'queued', platform: channel, message: 'Waiting for quota.' }) })
  assert.equal(status, 'queued')
  assert.deepEqual(patches, [{ status: 'scheduled', run_at: '2026-12-03T08:02:00.000Z', note: 'Waiting for quota.', url: null }])
  assert.equal(finishes[0].status, 'failed')
  assert.equal(parsePublishResult({ status: 'queued', message: 'Waiting for quota.' }, true, channel).status, 'queued')
  assert.equal(nextYouTubeQuotaWindow(new Date('2026-06-02T10:00:00Z')), '2026-06-03T07:02:00.000Z')
})

test('OAuth protects both tokens with brand and channel binding and revoked grants stop before publishing', async () => {
  const tokens = { access: token, refresh: 'fixture-renewal-placeholder', expiresAt: '2027-01-01T10:00:00Z' }
  const vault = sealChannelTokens(brandId, 'youtube', tokens)
  assert.equal(vault.includes(tokens.access) || vault.includes(tokens.refresh), false)
  assert.deepEqual(openChannelTokens(brandId, 'youtube', vault), tokens)
  assert.equal(openChannelTokens('different-brand', 'youtube', vault), null)
  assert.equal(openChannelTokens(brandId, 'pinterest', vault), null)
  const admin = { from: () => ({ select() { return this }, eq() { return this }, maybeSingle: async () => ({ data: {
    brand_id: brandId, channel: 'youtube', grant_id: grantId, vault: null, last_error: 'revoked',
  } }) }) }
  await assert.rejects(channelAccess(admin, brandId, 'youtube'), /revoked.*Reconnect/i)
})

test('Google OAuth renews a stored grant and handles invalid_grant with a plain reconnect message', async () => {
  process.env.YOUTUBE_CLIENT_ID = 'fixture-id'
  process.env.YOUTUBE_CLIENT_SECRET = 'fixture-client-placeholder'
  const previous = { access: token, refresh: 'fixture-renewal-placeholder', expiresAt: stamp }
  const requests = []
  const renewed = await requestTokens('youtube', { previous },
    providerFixture([['POST', '/token', data.youtube.refresh]], requests), +now)
  assert.equal(renewed.refresh, previous.refresh)
  assert.equal(renewed.expiresAt, '2026-12-02T11:30:00.000Z')
  assert.equal(requests[0].body.get('grant_type'), 'refresh_token')
  await assert.rejects(requestTokens('youtube', { previous },
    providerFixture([['POST', '/token', Response.json(data.youtube.revoked, { status: 400 })]]), +now), /revoked.*Reconnect/i)
})

test('Changing a connected destination or confirmed Offer invalidates the exact publishing approval', () => {
  const post = checkedPost('pinterest')
  const b = { id: brandId, brandInfo: { offers: [offer] } }
  const connection = { channel: 'pinterest', chosen: ['700'] }
  const settings = { title: 'Handmade cup', target: '700', kind: 'product' }
  assert.equal(checkChannelSettings(b, post, connection, settings).content.target, '700')
  assert.throws(() => checkChannelSettings(b, post, { ...connection, chosen: ['701'] }, settings), /Choose a destination/)
  const changed = { ...b, brandInfo: { offers: [{ ...offer, link: 'https://shop.example.test/new' }] } }
  assert.notEqual(channelFingerprint(b, post, 'pinterest'), channelFingerprint(changed, post, 'pinterest'))
  assert.equal(hasAiOfferMedia(b, post, [image]), false)
})

test('The plan uses connected native formats, weekly local slots and Pinterest only for visual categories', () => {
  const rows = [{ channel: 'youtube', chosen: ['UCFixture'], targets: [] },
    { channel: 'tiktok', chosen: [], targets: [] }, { channel: 'pinterest', chosen: ['700'], targets: [] },
    { channel: 'google_business_profile', chosen: [gbp.target], targets: [{ id: gbp.target, local: true }] }]
  const picks = plannedNewChannels({ brandInfo: { industry: 'Home decor' } }, rows, true)
  assert.deepEqual(picks.map(({ channel, format }) => [channel, format]), [
    ['youtube', 'Reel'], ['pinterest', 'Static'], ['google_business_profile', 'Static'],
  ])
  assert.equal(plannedNewChannels({ brandInfo: { industry: 'Bookkeeping' } }, rows, false).some(item => item.channel === 'pinterest'), false)
  assert.deepEqual(localPlanDays([{ platform: 'Google Business Profile', date: '2026-12-04' }], now), ['2026-12-11'])
})

test('The local quota SQL refuses a concurrent attempt over the project cap', async () => {
  const db = new PGlite()
  try {
    await db.exec('create role anon; create role authenticated; create role service_role;')
    const sql = readFileSync(new URL('../supabase/migrations/20261213_youtube_upload_quota.sql', import.meta.url), 'utf8')
    await db.exec(sql)
    const records = await Promise.all([1, 2, 3].map(() => db.query('select reserve_youtube_upload(2) as ok')))
    assert.deepEqual(records.map(result => result.rows[0].ok), [true, true, false])
    await db.exec('set role authenticated')
    await assert.rejects(db.query('select reserve_youtube_upload(10)'), /permission denied/)
  } finally { await db.close() }
})

test('Local delivery SQL settles a provider-tracked post and schedule exactly once and removes the saved comparison copy', async () => {
  const db = new PGlite()
  const id = '12345678-1234-4234-8234-123456789001'
  const schedule = '12345678-1234-4234-8234-123456789002'
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users (id uuid primary key);
      create table public.brands (id text primary key);
      create table public.publish_ledger (id uuid primary key, status text, external_id text, url text, finished_at timestamptz);
      create table public.scheduled_posts (id uuid primary key, status text, note text, url text, updated_at timestamptz);`)
    const fixture = name => readFileSync(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8')
    await db.exec(fixture('20261212_channel_connections.sql'))
    await db.exec(fixture('20261215_channel_delivery.sql'))
    await db.query('insert into brands values ($1)', [brandId])
    await db.query("insert into publish_ledger (id,status) values ($1,'unknown')", [id])
    await db.query("insert into scheduled_posts (id,status) values ($1,'unknown')", [schedule])
    await db.query(`insert into channel_deliveries (ledger_id,brand_id,post_id,channel,grant_id,schedule_id,provider_id,expected,ai_made)
      values ($1,$2,'post','tiktok',$3,$4,'provider-fixture','{"text":"checked caption"}',true)`, [id, brandId, grantId, schedule])
    const settle = () => db.query("select finish_channel_delivery($1,'published',null,null,'Posted privately.') as ok", [id])
    assert.equal((await settle()).rows[0].ok, true)
    assert.equal((await settle()).rows[0].ok, false)
    assert.deepEqual((await db.query('select status,external_id,url from publish_ledger')).rows[0],
      { status: 'published', external_id: null, url: null })
    assert.deepEqual((await db.query('select status,note from scheduled_posts')).rows[0], { status: 'published', note: 'Posted privately.' })
    assert.deepEqual((await db.query('select expected,ai_made from channel_deliveries')).rows[0], { expected: {}, ai_made: true })
    await db.exec('set role authenticated')
    await assert.rejects(db.query('select vault from channel_connections'), /permission denied/)
  } finally { await db.close() }
})

test('Google reviews build their own trust through manual unedited approvals and only then permit enabled automation', async () => {
  const db = new PGlite()
  const thread = '12345678-1234-4234-8234-123456789010'
  const actor = '12345678-1234-4234-8234-123456789011'
  const message = '12345678-1234-4234-8234-123456789012'
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users (id uuid primary key);
      create table public.brands (id text primary key, workspace_id text, archived_at timestamptz);
      create table public.workspace_members (workspace_id text,user_id uuid,role text,can_publish boolean);
      create table public.brand_documents (brand_id text,version integer);
      create table public.inbox_threads (id uuid primary key, brand_id text, platform text, surface text, last_inbound_at timestamptz,
        human_requested_at timestamptz, consecutive_auto integer, last_inbound_id uuid);
      create table public.inbox_messages (id uuid primary key, thread_id uuid,brand_id text,status text, draft_enc text, received_at timestamptz,
        personal boolean, complaint boolean, type text, processing_at timestamptz, sent_enc text, owner_note text);
      create table public.inbox_deleted_customers (deleted_at timestamptz);`)
    const fixture = name => readFileSync(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8')
    await db.exec(fixture('20261209_inbox_delivery.sql'))
    await db.exec(fixture('20261214_google_business_reviews.sql'))
    await db.query('insert into auth.users values ($1)', [actor])
    await db.query("insert into brands values ($1,'workspace-a',null)", [brandId])
    await db.query("insert into workspace_members values ('workspace-a',$1,'admin',true)", [actor])
    await db.query('insert into brand_documents values ($1,1)', [brandId])
    await db.query("insert into inbox_threads values ($1,$2,'google_business_profile','comment',now(),null,0,$3)", [thread, brandId, message])
    await db.query("insert into inbox_messages values ($1,$2,$3,'review','fixture-draft',now(),false,false,'google review',null,null,null)", [message, thread, brandId])
    const enabled = () => db.query("select inbox_set_auto($1,'google review',$2,true) as ok", [brandId, actor])
    const claim = () => db.query("select inbox_claim_send($1,$2,'comment',true,null,'fixture-draft',1) as ok", [brandId, message])
    assert.equal((await enabled()).rows[0].ok, false)
    assert.equal((await claim()).rows[0].ok, false)
    for (let count = 0; count < 10; count++) {
      await db.query("update inbox_messages set status = 'sending' where id = $1", [message])
      await db.query("select inbox_finish_send($1,$2,'sent','fixture-reply',null,false,true,false)", [brandId, message])
    }
    await db.query("update inbox_messages set status = 'review' where id = $1", [message])
    assert.equal((await claim()).rows[0].ok, false)
    assert.equal((await enabled()).rows[0].ok, true)
    assert.equal((await claim()).rows[0].ok, true)
  } finally { await db.close() }
})

test('offer artwork is bound to the selected product and exact slide order', async () => {
  const { attestArtwork, checkedArtwork, resolvePublishArtwork } = await import('../src/lib/post-artwork.ts')
  const post = { id: 'art', topic: 'Handmade cup', date: '2026-12-03', platform: 'LinkedIn', format: 'Carousel',
    offerSelection: { offerId: offer.id, photoId: 'photo-a' }, uploadedPhotoUrl: image,
    carouselSlides: [{ headline: 'Handmade cup', body: 'Made for everyday use.' }, { headline: 'Find yours', body: 'See the collection.' }] }
  const brand = { id: brandId, brandInfo: { name: 'Example', industry: 'Ceramics', offers: [offer] } }
  const urls = [1, 2].map(n => prefix + 'studio-artwork/art/' + n + '.png')
  post.finishedPictures = attestArtwork(brand, post, urls)
  assert.deepEqual(checkedArtwork(brand, post)?.urls, urls)
  const delivery = resolvePublishArtwork(brand, post, 'LinkedIn', urls, true)
  assert.deepEqual(delivery.sourceUrls, [image])
  assert.equal(await recheckOffer(brand, post, 'Handmade cup', delivery.sourceUrls, { now: +now }), null)
  assert.equal(resolvePublishArtwork(brand, post, 'LinkedIn', urls.toReversed(), true).ok, false)
  assert.equal(resolvePublishArtwork(brand, post, 'LinkedIn', [image], true).ok, false)
  assert.equal(checkedArtwork({ ...brand, id: 'another-brand' }, post), undefined)
  assert.equal(checkedArtwork(brand, { ...post, id: 'another-post' }), undefined)
  assert.equal(checkedArtwork(brand, { ...post, carouselSlides: [{ headline: 'Different copy' }] }), undefined)
  assert.equal(checkedArtwork(brand, { ...post, finishedPictures: { ...post.finishedPictures, urls: urls.toReversed() } }), undefined)
  assert.equal(checkedArtwork({ ...brand, brandInfo: { ...brand.brandInfo, offers: [{ ...offer, photos: [] }] } }, post), undefined)
  assert.throws(() => attestArtwork(brand, { ...post, uploadedPhotoUrl: prefix + 'unrelated.jpg' }, urls), /belongs to this offer/)

  const edited = { ...post, outerCaption: 'Handmade cup', innerCopyHeadline: 'This headline changed', carouselSlides: [{ headline: 'This headline changed' }] }
  edited.verificationReport = { status: 'passed', passed: true, modelUsed: 'fixture', checkedTextHash: computePostTextFingerprint(edited), issues: [] }
  let outcome
  await runScheduledPost({ id: 'art-schedule', brand_id: brand.id, post_id: post.id, platform: 'LinkedIn',
    run_at: now.toISOString(), text_hash: scheduleHash(edited, 'LinkedIn'), image_urls: urls, created_by: 'owner' }, {
    readBrand: async () => ({ ...brand, calendar: [edited] }),
    now: () => +now, mayPublish: async () => true,
    finishRow: async (_, patch) => { outcome = patch },
    publish: { claim: async () => assert.fail('stale pictures cannot claim a publish') },
  })
  assert.match(outcome.note, /picture changed/)
})

test('saved-media channel approval reviews the finished art and preserves channel media limits', async () => {
  const { attestArtwork } = await import('../src/lib/post-artwork.ts')
  const { savedChannelImages } = await import('../src/lib/channels/post.ts')
  const urls = [1, 2].map(n => prefix + 'studio-artwork/art/' + n + '.png')
  const brand = { id: brandId, brandInfo: { name: 'Example', industry: 'Ceramics', offers: [offer] } }
  const post = { id: 'pin-art', date: '2026-12-03', topic: 'Handmade cup', platform: 'Pinterest',
    platforms: ['Pinterest', 'TikTok'], format: 'Carousel', innerCopyHeadline: 'Handmade cup',
    carouselSlides: [{ headline: 'The handmade cup' }, { headline: 'Visit the collection' }],
    offerSelection: { offerId: offer.id, photoId: 'photo-a' }, uploadedPhotoUrl: image, outerCaption: 'Handmade cup' }
  const oldApproval = channelFingerprint(brand, post, 'pinterest')
  post.finishedPictures = attestArtwork(brand, post, urls)
  assert.notEqual(channelFingerprint(brand, post, 'pinterest'), oldApproval)
  assert.deepEqual(savedChannelImages(post, brand, 'tiktok'), urls)
  const connection = { channel: 'pinterest', chosen: ['700'] }
  const settings = { title: 'Handmade cup', target: '700', kind: 'standard' }
  assert.deepEqual(checkChannelSettings(brand, post, connection, settings).content.images, [urls[0]])
  assert.deepEqual(savedChannelImages({ ...post, innerCopyHeadline: 'New headline',
    carouselSlides: [{ headline: 'New headline' }] }, brand, 'pinterest'), [])
})

test('server compositor renders offer carousel PNGs with embedded photo and logo', async () => {
  const { renderSavedPostPictures } = await import('../src/lib/server/post-artwork-renderer.ts')
  const { default: sharp } = await import('sharp')
  const logo = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="30"><rect width="80" height="30" fill="#f1a22d"/></svg>')
  const photo = await sharp({ create: { width: 160, height: 160, channels: 3, background: '#355c9e' } }).jpeg().toBuffer()
  const pixels = await renderSavedPostPictures({
    aspect: '4:5', slides: [{ headline: 'A studio-made cup' }, { headline: 'Follow the clay' }, { headline: 'Find it in the shop' }],
    palette: { background: '#201609', accent: '#e0ad55', ink: '#f9efd5' }, font: 'Arial', brandName: 'Made by Example',
    photo: image, logo: 'data:image/svg+xml;base64,' + logo.toString('base64'), keepPhotoIntact: true,
  }, async url => {
    assert.equal(url, image, 'no real network requests')
    return photo
  })
  assert.equal(pixels.length, 3)
  assert.equal(new Set(pixels.map(buffer => buffer.toString('base64'))).size, 3)
  for (const bytes of pixels) {
    const { width, height, format } = await sharp(bytes).metadata()
    assert.deepEqual([width, height, format], [1080, 1350, 'png'])
    const { data } = await sharp(bytes).extract({ left: 115, top: 1280, width: 1, height: 1 }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    assert.deepEqual([...data], [241, 162, 45], 'the exact logo color is embedded')
  }
})
