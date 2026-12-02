import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHmac } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { newOffer } from '../src/lib/offers/catalog.ts'
import { offerCopyIssues } from '../src/lib/offers/checks.ts'
import { focusReview } from '../src/lib/offers/planning.ts'
import { boostAudience, boostPauseReason, boostPolicy, boostSuggestions, budgetDefaults } from '../src/lib/boosts/rules.ts'
import { metaBoostApi } from '../src/lib/boosts/meta.ts'
import { monitorBoost, noteBoostPause, offerBoostHold, provisionBoost, quoteBoost } from '../src/lib/boosts/service.ts'
import { canonicalOfferLink, tagCaption, tagLink } from '../src/lib/sales/links.ts'
import { followSalesLink, linkFingerprint, publishCaption, resolveRedirect } from '../src/lib/sales/redirects.ts'
import { receiveShopifyOrderWebhook } from '../src/lib/sales/shopify-webhook.ts'
import { fetchPostMetrics } from '../src/lib/server/metrics.ts'
import { orderPage, sanitizeOrder } from '../src/lib/sales/orders.ts'
import { emptySales, offerSalesSignals, postSalesResult, postsWithSalesSignals, weeklySalesItems } from '../src/lib/sales/results.ts'
import { boostFixture, salesFixture, setupBoosts, owner, boost1, boost2, boost3 } from './fixtures/round7-database.mjs'

const saved = JSON.parse(readFileSync(new URL('./fixtures/round7-providers.json', import.meta.url), 'utf8'))
const now = new Date('2026-12-02T08:00:00Z')
const day = 86_400_000
const stamp = now.toISOString()
const offer = { ...newOffer('saree', 'Banarasi saree'), confirmedAt: stamp, priceConfirmedAt: stamp, price: 'INR 4,999',
  stock: 'in', stockCheckedAt: stamp, focus: 'hero', sourceId: 'gid://shopify/Product/701',
  link: 'https://shop.example.test/products/saree', bookingLink: 'https://shop.example.test/booking', allowClickTracking: true }
const post = { id: 'post-7', topic: 'Banarasi saree reel', date: '2026-12-01', platform: 'Instagram', format: 'Reel',
  outerCaption: 'Banarasi saree for a festival.', offerSelection: { offerId: offer.id, price: offer.price },
  publishResults: { instagram: { status: 'published', at: '2026-12-01T09:00:00Z', externalId: '302' } } }
const brand = { id: 'brand-a', brandInfo: { offers: [offer], website: 'https://shop.example.test' }, calendar: [post] }
const startsAt = new Date(+now + 15 * 60_000).toISOString()
const endsAt = new Date(Date.parse(startsAt) + 3 * day).toISOString()
const quote = { title: post.topic, objective: 'engagement', platform: 'facebook', externalId: '101_202', accountId: 'act_301', accountName: 'Owner ad account',
  pageId: '101', instagramId: '302', currency: 'INR', market: 'IN', dailyBudget: 30000, days: 3, targetCost: 3000,
  monthlyCap: 100000, audience: { country: 'IN', ageMin: 18 }, offerId: offer.id, price: offer.price, tracking: true, firstParty: true,
  startsAt, endsAt, warnings: [], copy: post.outerCaption }
const boost = { id: boost1, brand_id: brand.id, post_id: post.id, quote, quoted_by: owner, approved_by: owner,
  approved_at: stamp, starts_at: startsAt, ends_at: endsAt, status: 'provisioning', campaign_id: null }
const connection = { accessToken: 'fixture-token', pageId: '101', igUserId: '302', expiresAt: null }

function metaFixture(requests, overrides = {}) {
  const transport = async (url, init) => {
    const path = url.pathname
    requests.push({ method: init.method, path, query: url.searchParams, fields: init.body })
    const payload = overrides[path] || {
      '/v27.0/101_202': saved.meta.source,
      '/v27.0/act_301': saved.meta.account,
      '/v27.0/act_301/reachestimate': saved.meta.reach,
      '/v27.0/act_301/campaigns': saved.meta.campaign,
      '/v27.0/act_301/adsets': saved.meta.adSet,
      '/v27.0/act_301/ads': saved.meta.ad,
      '/v27.0/401': saved.meta.status,
      '/v27.0/403/insights': saved.meta.insights,
    }[path]
    assert.ok(payload, 'No response fixture for ' + path)
    return Response.json(payload)
  }
  return { transport, api: metaBoostApi(connection.accessToken, transport) }
}

function fakeAdmin(rows, writes = [], filters = []) {
  return {
    from(table) {
      const query = {
        select(fields) { filters.push({ table, fields }); return query },
        eq(column, value) { filters.push({ table, column, value }); return query },
        is(column, value) { filters.push({ table, column, value }); return query },
        maybeSingle: async () => ({ data: rows[table] || null }),
        insert: async (row) => { writes.push({ table, row }); return { error: null } },
      }
      return query
    },
  }
}

test('Round 7 quote previews the published post, estimate and paying account with read-only calls', async () => {
  const requests = []
  const { transport, api } = metaFixture(requests)
  const admin = fakeAdmin({ publish_ledger: { external_id: quote.externalId, url: 'https://www.facebook.com/101_202' } })
  const settings = { account_id: quote.accountId, currency: quote.currency, market: quote.market, monthly_cap: quote.monthlyCap, target_cost: quote.targetCost }
  const result = await quoteBoost(admin, brand, post.id, 'facebook', settings, connection, quote, now,
    { fetch: transport, stop: async () => null, classify: async () => ({ special: [], warnings: [] }) })
  assert.deepEqual(result.reach, [1400, 2300])
  assert.equal(result.dailyBudget * result.days, 90000)
  assert.equal(result.accountId, quote.accountId)
  assert.deepEqual(JSON.parse(requests.at(-1).query.get('targeting_spec')).geo_locations.countries, ['IN'])
  assert.ok(requests.every(request => request.method === 'GET'))
  await assert.rejects(provisionBoost({ ...boost, approved_by: null, approved_at: null }, api, async () => {}, () => +now), /stored approval/)
  await assert.rejects(provisionBoost({ ...boost, status: 'quote' }, api, async () => {}, () => +now), /stored approval/)
  assert.ok(requests.every(request => request.method === 'GET'))
})

test('Round 7 the existing post is promoted only after approval and setup never uses a daily or open-ended budget', async () => {
  const requests = []
  const writes = []
  await provisionBoost(boost, metaFixture(requests).api, async fields => { writes.push(fields) }, () => +now)
  assert.deepEqual(requests.map(request => request.path.split('/').at(-1)), ['campaigns', 'adsets', 'ads', '401'])
  assert.equal(requests[0].fields.get('status'), 'PAUSED')
  assert.deepEqual(JSON.parse(requests[0].fields.get('special_ad_categories')), [])
  assert.equal(requests[1].fields.get('lifetime_budget'), '90000')
  assert.equal(requests[1].fields.has('daily_budget'), false)
  assert.equal(requests[1].fields.get('end_time'), endsAt)
  const targeting = JSON.parse(requests[1].fields.get('targeting'))
  assert.equal(targeting.age_min, 18)
  assert.equal(targeting.interests, undefined)
  assert.deepEqual(JSON.parse(requests[2].fields.get('creative')), { object_story_id: quote.externalId,
    url_tags: 'utm_source=facebook&utm_medium=paid&utm_campaign=blanc&utm_content=post-7' })
  assert.equal(requests[3].fields.get('status'), 'ACTIVE')
  assert.deepEqual(writes, [{ campaign_id: '401' }, { ad_id: '403' }, { status: 'active' }])
})

test('Round 7 Instagram traffic, visits and message creatives use existing media and the selected objective', async () => {
  const requests = []
  const { api } = metaFixture(requests)
  const ig = { ...quote, objective: 'traffic', platform: 'instagram', externalId: '302',
    destination: offer.link, paidUrl: tagLink(offer.link, 'Instagram', post.id, 'paid') }
  await api.createAd(ig, '402', post.id)
  const creative = JSON.parse(requests[0].fields.get('creative'))
  assert.equal(creative.source_instagram_media_id, '302')
  assert.equal(creative.call_to_action.value.link, ig.paidUrl)
  assert.equal(creative.object_story_spec, undefined)
  await api.createAdSet({ ...ig, objective: 'profile' }, '401')
  assert.equal(requests[1].fields.get('optimization_goal'), 'VISIT_INSTAGRAM_PROFILE')
  await api.createAd({ ...ig, objective: 'messages', tracking: false }, '402', post.id)
  assert.equal(JSON.parse(requests[2].fields.get('creative')).call_to_action.value.app_destination, 'INSTAGRAM_DIRECT')
  assert.equal(JSON.parse(requests[2].fields.get('creative')).url_tags, undefined)
})

test('Round 7 an interrupted setup leaves the created Meta campaign paused and refuses to replay', async () => {
  const requests = []
  const { api } = metaFixture(requests, { '/v27.0/act_301/adsets': { error: { message: 'fixture provider error' } } })
  await assert.rejects(provisionBoost(boost, api, async () => {}, () => +now), /did not confirm/)
  assert.deepEqual(requests.map(request => request.path.split('/').at(-1)), ['campaigns', 'adsets'])
  await assert.rejects(provisionBoost({ ...boost, campaign_id: '401' }, api, async () => {}, () => +now), /stored approval/)
  assert.equal(requests.length, 2)
})

test('Round 7 regulated categories block, restricted categories warn, and a stop-rule failure prevents a card', async () => {
  const blocked = boostPolicy(post, offer, 'We are hiring. Apply for a job.', +now)
  assert.match(blocked.blocks.join(' '), /employment/)
  const warned = boostPolicy(post, offer, 'Join us for a beer with dinner.', +now)
  assert.deepEqual(warned.warnings, ['alcohol'])
  assert.deepEqual(warned.blocks, [])
  const requests = []
  const { transport } = metaFixture(requests)
  const admin = fakeAdmin({ publish_ledger: { external_id: quote.externalId } })
  await assert.rejects(quoteBoost(admin, brand, post.id, 'facebook', {}, connection, quote, now, {
    fetch: transport, stop: async () => ({ issue: { reason: 'Stop rule blocked this post.' } }),
    classify: async () => ({ special: [], warnings: [] }),
  }), /Stop rule/)
  assert.deepEqual(requests.map(request => request.path), ['/v27.0/101_202'])
})

test('Round 7 underage audiences and all interest targeting are refused', () => {
  assert.equal(boostAudience.safeParse({ country: 'IN', ageMin: 17 }).success, false)
  assert.equal(boostAudience.safeParse({ country: 'IN', ageMin: 18, interests: ['health condition'] }).success, false)
  assert.equal(boostAudience.safeParse({ country: 'IN', ageMin: 18, custom_audiences: ['123'] }).success, false)
  assert.equal(boostAudience.safeParse({ country: 'IN', ageMin: 18 }).success, true)
  assert.deepEqual(budgetDefaults('INR', 'IN', 0), { dailyBudget: 30000, days: 3 })
  assert.deepEqual(budgetDefaults('JPY', 'JP', 0), { dailyBudget: 500, days: 3 })
})

test('Round 7 concurrent approvals respect the brand cap in every month and keep approval evidence', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(boostFixture)
  await db.exec(setupBoosts)
  const approve = (id, version = 1) => db.query('select public.approve_boost($1,$2,$3,$4) result', [brand.id, id, owner, version])
  const outcomes = await Promise.all([approve(boost1), approve(boost2)])
  assert.deepEqual(outcomes.map(result => result.rows[0].result).sort(), ['approved', 'cap'])
  assert.equal((await approve(boost3)).rows[0].result, 'approved')
  assert.deepEqual((await db.query('select sum(amount)::integer amount from public.boost_reservations group by month order by month')).rows,
    [{ amount: 99999 }, { amount: 99999 }])
  const audit = (await db.query("select approved_by, approved_at, quote from boosts where status='provisioning'")).rows
  assert.equal(audit.length, 2)
  assert.ok(audit.every(row => row.approved_by === owner && row.approved_at && row.quote.days === 3))
  assert.equal((await db.query("select public.save_boost_settings('brand-a','act_301','INR','IN',90000,3000) accepted")).rows[0].accepted, false)
})

test('Round 7 stale caps, changed course dates or a used approval need a new card', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(boostFixture)
  await db.exec(setupBoosts)
  const approve = (id, version = 1) => db.query('select public.approve_boost($1,$2,$3,$4) result', [brand.id, id, owner, version])
  assert.equal((await approve(boost1, 0)).rows[0].result, 'stale')
  await db.query("update boosts set ends_at = ends_at + interval '1 day' where id=$1", [boost1])
  assert.equal((await approve(boost1)).rows[0].result, 'stale')
  assert.equal((await approve(boost2)).rows[0].result, 'approved')
  assert.equal((await approve(boost2)).rows[0].result, 'stale')
  await db.query('update boost_settings set monthly_cap = 110000')
  assert.equal((await approve(boost3)).rows[0].result, 'stale')
})

for (const scenario of ['high cost', 'negative feedback', 'out of stock', 'changed price']) {
  test('Round 7 pauses and returns one FYI reason for ' + scenario, async () => {
    const requests = []
    const active = { ...boost, status: 'active', campaign_id: '401', ad_id: '403', insights: { spend: 0, reach: 0, results: 0, negative: 0 } }
    const responses = scenario === 'high cost'
      ? { '/v27.0/403/insights': { data: [{ spend: '270.00', actions: [{ action_type: 'post_engagement', value: '2' }] }] } } : {}
    const updated = { ...offer, ...(scenario === 'out of stock' ? { stock: 'out' } : scenario === 'changed price' ? { price: 'INR 5,200' } : {}) }
    const hold = scenario === 'out of stock' || scenario === 'changed price'
      ? await offerBoostHold({ ...brand, brandInfo: { offers: [updated] } }, post, offer.price, post.outerCaption, now, async () => updated) : null
    const writes = []
    const reason = await monitorBoost(active, metaFixture(requests, responses).api, now, hold, async change => { writes.push(change) })
    const pattern = { 'high cost': /Cost per result/, 'negative feedback': /negative actions/, 'out of stock': /out of stock/, 'changed price': /price changed/ }
    assert.match(reason, pattern[scenario])
    assert.equal(writes[0].status, 'pausing')
    assert.equal(writes[0].pause_reason, reason)
    assert.equal(writes[1].status, 'paused')
    assert.equal(requests.filter(request => request.fields?.get('status') === 'PAUSED').length, 1)
    let document = brand
    const save = async (_, apply) => { document = apply(document); return true }
    const paused = { ...active, last_check: '2026-12-02', pause_reason: reason }
    await noteBoostPause(paused, now, save)
    await noteBoostPause(paused, now, save)
    assert.deepEqual(document.agentItems.map(item => item.summary), ['Boost paused. ' + reason])
  })
}

test('Round 7 the cost guard respects the exact spend threshold and can detect a live source price change', async () => {
  assert.equal(boostPauseReason(quote, { spend: 26999, results: 0, negative: null }, null), null)
  assert.equal(boostPauseReason(quote, { spend: 27000, results: 3, negative: null }, null), null)
  assert.match(boostPauseReason(quote, { spend: 27001, results: 3, negative: null }, null), /Cost per result/)
  const hold = await offerBoostHold(brand, post, offer.price, post.outerCaption, now, async () => ({ ...offer, price: 'INR 8,000' }))
  assert.match(hold, /price changed/)
})

function firstDayPost(id, daysAgo, likes, offerId = offer.id, offset = 23) {
  const time = +now - daysAgo * day
  return { ...post, id, offerSelection: { offerId }, publishResults: { instagram: { status: 'published', externalId: '202', at: new Date(time).toISOString() } },
    performanceMetrics: { snapshots: [{ type: '24h', likes, capturedAt: new Date(time + offset * 3_600_000).toISOString() }] } }
}
test('Round 7 Learn uses the 2.5× first-day median, skips Rest and unavailable offers, and prefers tracked demand', () => {
  const rest = { ...offer, id: 'rest', focus: 'rest' }
  const out = { ...offer, id: 'out', stock: 'out' }
  const history = [firstDayPost('a', 11, 10), firstDayPost('b', 12, 10), firstDayPost('c', 13, 10)]
  const calendar = [...history, firstDayPost('borderline', 1, 25), firstDayPost('below', 1, 24), firstDayPost('preferred', 1, 28),
    firstDayPost('strong', 1, 40), firstDayPost('rest', 1, 90, rest.id), firstDayPost('out', 1, 95, out.id), firstDayPost('late', 1, 100, offer.id, 25)]
  const candidate = { ...brand, calendar, brandInfo: { offers: [offer, rest, out] } }
  assert.deepEqual(boostSuggestions(candidate, now, new Set(['borderline'])).map(item => item.postId), ['borderline', 'strong'])
  const one = { ...candidate, agentItems: [{ id: 'boost-suggest:earlier', createdAt: new Date(+now - day).toISOString() }] }
  assert.equal(boostSuggestions(one, now).length, 1)
  assert.equal(boostSuggestions({ ...one, agentItems: [...one.agentItems, { id: 'boost-suggest:other', createdAt: stamp }] }, now).length, 0)
})

test('Round 7 UTM leaves other parameters intact and only canonical offer links pass', async () => {
  const sample = offer.link + '?variant=42'
  const tagged = tagLink(sample, 'Instagram', post.id, 'social')
  const url = new URL(tagged)
  assert.equal(url.searchParams.get('utm_source'), 'instagram')
  assert.equal(url.searchParams.get('utm_content'), post.id)
  assert.equal(url.searchParams.get('variant'), '42')
  assert.equal(canonicalOfferLink(tagged), sample)
  assert.deepEqual(offerCopyIssues({ ...offer, link: sample }, post.offerSelection, 'Shop: ' + tagged, [], +now), [])
  assert.match(offerCopyIssues(offer, post.offerSelection, 'Buy at https://elsewhere.example.test/x', [], +now).join(' '), /confirmed listing/)
  assert.equal(tagCaption('Visit ' + sample, 'Instagram', post.id, true), 'Visit ' + sample)
  const caption = 'Browse ' + sample
  assert.equal((await publishCaption(null, brand.id, undefined, post.id, 'instagram', caption, [{ ...offer, link: sample, noTracking: true }])).text, caption)
})

test('Round 7 redirect resolves only the confirmed listing and only inserts a link identifier or nothing', async () => {
  const id = 'b'.repeat(32)
  const link = { id, brand_id: brand.id, offer_id: offer.id, post_id: post.id, kind: 'listing', medium: 'social',
    platform: 'instagram', destination_hash: linkFingerprint(offer.link) }
  assert.equal(resolveRedirect(link, { ...offer, link: 'https://evil.example.test/' }), null)
  assert.equal(resolveRedirect(link, { ...offer, allowClickTracking: false }), null)
  assert.equal(resolveRedirect(link, { ...offer, noTracking: true }), null)
  const writes = []
  const filters = []
  const admin = fakeAdmin({ sales_links: link, brand_documents: { data: brand } }, writes, filters)
  assert.equal(await followSalesLink(admin, id + '?next=https://evil.example.test', true), null)
  assert.equal(await followSalesLink(admin, id, true), tagLink(offer.link, 'instagram', post.id, 'social'))
  assert.deepEqual(writes, [{ table: 'sales_clicks', row: { link_id: id } }])
  assert.ok(filters.some(filter => filter.column === 'brand_id' && filter.value === brand.id))
})

test('Round 7 Shopify rejects a forged signature before invoking its handler', async () => {
  const raw = JSON.stringify(saved.shopifyOrder)
  const fixtureSecret = 'fixture signing key'
  const signature = createHmac('sha256', fixtureSecret).update(raw).digest('base64')
  const request = hmac => new Request('https://app.example.test/api/webhooks/shopify', {
    method: 'POST', body: raw, headers: { 'x-shopify-hmac-sha256': hmac, 'x-shopify-shop-domain': 'store.myshopify.com', 'x-shopify-topic': 'orders/create' },
  })
  let called = 0
  assert.equal((await receiveShopifyOrderWebhook(request('0'.repeat(signature.length)), fixtureSecret, async () => { called++ })).status, 401)
  assert.equal(called, 0)
  assert.equal((await receiveShopifyOrderWebhook(request(signature), fixtureSecret, async (shop, topic) => {
    assert.equal(shop, 'store.myshopify.com'); assert.equal(topic, 'orders/create'); called++
  })).status, 204)
  assert.equal(called, 1)
})

test('Round 7 orders map allowlisted receipt data to confirmed Offer cards and published UTM posts', () => {
  const sample = sanitizeOrder(saved.shopifyOrder, 'webhook', brand, 'store.myshopify.com', now, () => 'fixture-order-hash')
  assert.equal(sample.hash, 'fixture-order-hash')
  assert.deepEqual(Object.keys(sample.row).sort(), ['created_at', 'currency', 'items', 'landing', 'referrer', 'total', 'utm'])
  assert.deepEqual(sample.row.utm, { source: 'instagram', medium: 'social', campaign: 'blanc', content: post.id })
  assert.deepEqual(sample.row.items, [{ product_id: 'gid://shopify/Product/701', variant_id: 'gid://shopify/ProductVariant/702', offer_id: offer.id }])
  assert.equal(sample.row.landing, 'https://shop.example.test')
  assert.equal(sample.row.referrer, 'https://instagram.com')
  assert.doesNotMatch(JSON.stringify(sample), /phone|email|private|shipping|address|customer|engraving/i)
  assert.equal(sanitizeOrder(saved.shopifyOrder, 'webhook', { ...brand, brandInfo: { offers: [{ ...offer, noTracking: true }] } },
    'store.myshopify.com', now, () => 'fixture-order-hash'), null)
  const fabricated = { ...saved.shopifyOrder, landing_site: saved.shopifyOrder.landing_site.replace(post.id, 'not-this-post') }
  assert.equal(sanitizeOrder(fabricated, 'webhook', brand, 'store.myshopify.com', now, () => 'fixture-order-hash').row.utm, null)
})

test('Round 7 Shopify backfill uses a bounded created-at window, pagination and no customer fields', async () => {
  const visit = { landingPage: saved.shopifyOrder.landing_site, referrerUrl: saved.shopifyOrder.referring_site }
  const data = { orders: { pageInfo: { hasNextPage: true, endCursor: 'fixture-cursor' }, nodes: [
    { id: 'gid://shopify/Order/801', createdAt: saved.shopifyOrder.created_at, totalPriceSet: { shopMoney: { currencyCode: 'INR', amount: '4999.00' } },
      customerJourneySummary: { firstVisit: visit }, lineItems: { nodes: [], pageInfo: { hasNextPage: true, endCursor: 'line-cursor' } } },
  ] } }
  const page = await orderPage({ shop: 'store.myshopify.com', token: 'fixture-token' }, null, now, async (url, request) => {
    assert.match(url, /\/admin\/api\/2026-10\/graphql\.json$/)
    const { query, variables } = JSON.parse(request.body)
    assert.doesNotMatch(query, /\b(customer|email|phone|shippingAddress|billingAddress)\b/)
    if (query.startsWith('query OrderLines')) return Response.json({
      data: { order: { lineItems: { nodes: [{ product: { id: offer.sourceId }, variant: { id: 'gid://shopify/ProductVariant/702' } }],
        pageInfo: { hasNextPage: false } } } } })
    assert.equal(variables.search, "created_at:>='2026-10-04T08:00:00.000Z' created_at:<='2026-12-02T08:00:00.000Z'")
    return Response.json({ data })
  })
  assert.equal(page.after, 'fixture-cursor')
  assert.equal(sanitizeOrder(page.nodes[0], 'graphql', brand, 'store.myshopify.com', now, () => 'fixture-order').row.utm.content, post.id)
})

test('Round 7 rollups count clicks and leads by post, offer and day, and never repeat mixed order amounts', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(salesFixture)
  await db.exec(`
    insert into brands values ('brand-a', null), ('brand-b', null);
    insert into offer_shopify_connections values ('brand-a','store.myshopify.com',true);
    insert into inbox_threads values ('thread-a','brand-a','person-a'), ('thread-b','brand-b','person-a');
    insert into inbox_messages values ('brand-a','thread-a','saree','post-7',now() - interval '1 hour',true),
      ('brand-a','thread-a','saree','post-8',now() - interval '1 hour',true),
      ('brand-b','thread-b','saree','post-7',now() - interval '1 hour',true);
    insert into sales_links values ('a','brand-a','saree','post-7','booking'), ('b','brand-b','saree','post-7','booking');
    insert into sales_clicks values ('a',now() - interval '1 hour'), ('b',now() - interval '1 hour'), ('a',now() - interval '100 days');
  `)
  const item = { product_id: offer.sourceId, variant_id: 'gid://shopify/ProductVariant/702', offer_id: offer.id }
  const receipt = { created_at: new Date(Date.now() - 120_000).toISOString(), total: '4999.00', currency: 'INR',
    items: [item, item], utm: { content: post.id } }
  const record = (hash, data) => db.query("select record_sales_order('brand-a','store.myshopify.com',$1,$2::jsonb)", [hash, data])
  await record('order-a', receipt)
  await record('order-a', receipt)
  await record('order-b', { ...receipt, items: [item, { ...item, offer_id: 'another-offer' }] })
  const report = async () => (await db.query("select sales_activity('brand-a',now() - interval '7 days',now()) activity")).rows[0].activity
  const rolled = await report()
  assert.equal(rolled.leads.find(row => row.post_id === null).leads, 1)
  assert.equal(rolled.leads.length, 3)
  assert.equal(rolled.clicks.find(row => row.post_id === post.id).bookings, 1)
  const order = rolled.orders.find(row => row.offer_id === offer.id)
  assert.equal(order.orders, 2)
  assert.equal(order.revenue_orders, 1)
  assert.equal(order.revenue, '4999.000000')
  await db.query("select erase_sales_orders('brand-a',array['order-a'])")
  await record('order-a', receipt)
  const erased = (await report()).orders.find(row => row.offer_id === offer.id)
  assert.equal(erased.orders, 1)
  assert.equal(erased.revenue, null)
  await db.query('select expire_sales_data()')
  assert.equal((await db.query('select count(*)::integer total from sales_clicks')).rows[0].total, 2)
})

test('Round 7 weekly and monthly results label evidence, separate currencies, and omit unknown revenue', () => {
  const current = { ...post, performanceMetrics: { reach: 100, likes: 3, comments: 2, shares: 0, saves: 0, availableMetrics: ['likes', 'comments'] } }
  const dimension = { day: '2026-12-01', offer_id: offer.id, post_id: post.id }
  const activity = { ...emptySales(), clicks: [{ ...dimension, clicks: 23, bookings: 2 }, { ...dimension, post_id: null, clicks: 23, bookings: 2 }],
    leads: [{ ...dimension, leads: 1 }, { ...dimension, post_id: null, leads: 1 }],
    orders: [{ ...dimension, currency: 'INR', orders: 4, revenue_orders: 4, revenue: '19996.000000' },
      { ...dimension, currency: 'USD', orders: 1, revenue_orders: 0, revenue: null }] }
  const items = weeklySalesItems({ ...brand, calendar: [current] }, activity, now)
  assert.equal(items.length, 1)
  assert.match(items[0].summary, /100 reached \(estimated by the platform\)/)
  assert.match(items[0].summary, /5 reported interactions \(tracked\)/)
  assert.match(items[0].summary, /23 clicks \(tracked\)/)
  assert.match(items[0].summary, /5 orders \(tracked via Shopify\).+₹19,996\.00 gross order value for 4 orders \(tracked via Shopify\)/)
  assert.doesNotMatch(items[0].summary, /\$|USD/)
  assert.doesNotMatch(postSalesResult(current, emptySales()).join(' '), /revenue|gross order value|orders/)
  assert.doesNotMatch(postSalesResult(current, activity, true).join(' '), /revenue|orders|clicks/)
  assert.deepEqual([...postsWithSalesSignals(activity)], [post.id])
  assert.match(focusReview(brand, offerSalesSignals(activity))[0].text, /5 Shopify orders \(tracked in the last 30 days\)/)
})

test('Round 7 Facebook supplies its published unique-viewer measure without relabeling it as Instagram reach', async () => {
  const metrics = await fetchPostMetrics('facebook', '101_202', 'fixture-token', stamp, async (url, request) => {
    const path = new URL(url)
    assert.equal(path.pathname.split('/')[1], 'v27.0')
    assert.equal(request.headers.Authorization, 'Bearer fixture-token')
    assert.equal(path.searchParams.has('access_token'), false)
    if (path.pathname.endsWith('/insights')) {
      assert.equal(path.searchParams.get('metric'), 'post_total_media_view_unique')
      return Response.json({ data: [{ name: 'post_total_media_view_unique', values: [{ value: 751 }] }] })
    }
    return Response.json({ likes: { summary: { total_count: 5 } }, comments: { summary: { total_count: 3 } } })
  })
  assert.match(postSalesResult({ ...post, performanceMetrics: metrics }, emptySales()).join(' '), /751 unique viewers \(estimated by the platform\)/)
})
