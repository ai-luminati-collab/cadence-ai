import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { newOffer } from '../src/lib/offers/catalog.ts'
import { pausePromotion, needsServiceRecheck } from '../src/lib/agents/autonomy-rules.ts'
import { clearOperationalSignal } from '../src/lib/agents/safety.ts'
import { buildMorningReport } from '../src/lib/agents/report.ts'
import { runScheduledPost, scheduleHash } from '../src/lib/server/scheduler.ts'
import { receiveInboxWebhook, normalizeInboxWebhook, verifySubscription } from '../src/lib/inbox/webhook.ts'
import { decodeInboxContent, deleteInboxCustomer, resolveInboxBrand, storeInboxItem } from '../src/lib/inbox/intake.ts'
import { checkInboxReply, draftInboxReply } from '../src/lib/inbox/replies.ts'
import { inboxDeliveryMode, sendInboxDelivery } from '../src/lib/inbox/delivery.ts'
import { understandInbox, isInboxLead } from '../src/lib/inbox/understanding.ts'
import { canAutoReply } from '../src/lib/inbox/trust.ts'
import { inboxComplaintAlert, inboxHighReach, inboxLeadLines } from '../src/lib/inbox/signals.ts'
import { inboxEditPattern, recordInboxEdit } from '../src/lib/inbox/feedback.ts'
import { readInboxBrand } from '../src/lib/inbox/service.ts'
import { staticWhatsAppTemplate } from '../src/lib/inbox/whatsapp.ts'
import { resolveFeedback } from '../src/lib/learning/review.ts'
import { inboxHour as hour, inboxDay as day, requestsHuman } from '../src/lib/inbox/types.ts'

const now = Date.parse('2026-12-03T08:00:00Z')
const stamp = new Date(now).toISOString()
const samplePhone = '2025550143'
const sampleEmail = 'private@example.test'
const sampleMessage = 'Fixture-only sensitive text ' + samplePhone + ' ' + sampleEmail
const signingKey = 'fixture signing key'
const link = 'https://shop.example.test/banarasi'
const offer = { ...newOffer('saree','Banarasi saree'), confirmedAt: stamp, price: 'INR 3,999', priceConfirmedAt: stamp,
  stock: 'in', stockCheckedAt: stamp, link }
const brand = { id: 'brand-a', brandInfo: { name: 'Test Shop', offers: [offer] } }
const context = { type: 'price', language: 'en', offerId: 'saree', variantId: null }
const signed = body => 'sha256=' + createHmac('sha256', signingKey).update(body).digest('hex')
const webhookRequest = (body, signature) => new Request('https://app.example.test/webhook', {
  method: 'POST', body, headers: { 'X-Hub-Signature-256': signature },
})
const entry = {
  object: 'instagram', entry: [{ id: '101', time: now / 1000, changes: [
    { field: 'comments', value: { id: '401', from: { id: samplePhone, username: 'omit' }, media: { id: '303' }, text: sampleMessage } },
  ] }],
}
const providerReply = { ok: true, data: { type: 'price', language: 'en', urgency: 'normal', offerId: 'saree',
  variantId: null, personal: false, human: false, complaint: false } }
const pass = async () => ({ status: 'passed', passed: true, issues: [] })

test('webhook challenge and HMAC use the exact request bytes and ignore malformed or forged deliveries', async () => {
  const body = JSON.stringify(entry)
  const verify = new Request('https://app.example.test/webhook?hub.mode=subscribe&hub.verify_token=fixture&hub.challenge=1432')
  assert.equal(await verifySubscription(verify, 'fixture').text(), '1432')
  assert.equal(verifySubscription(verify, 'forged').status, 403)
  let accepted = 0
  const ingest = async () => { accepted++ }
  assert.equal((await receiveInboxWebhook(webhookRequest(body, signed(body + ' ')), 'meta', signingKey, ingest, new Date(now))).status, 403)
  assert.equal((await receiveInboxWebhook(webhookRequest(body, 'sha256=123'), 'meta', signingKey, ingest, new Date(now))).status, 403)
  assert.equal(accepted, 0)
  assert.equal((await receiveInboxWebhook(webhookRequest(body, signed(body)), 'meta', signingKey, ingest, new Date(now))).status, 200)
  assert.equal(accepted, 1)
})

test('intake handles Facebook comments and messages and WhatsApp messages, and drops echo and delivery status', () => {
  const fb = normalizeInboxWebhook('meta', { object: 'page', entry: [{ id: '10', time: now / 1000,
    changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', from: { id: '41' }, comment_id: '20_31', post_id: '10_20', message: 'Comment' } }],
    messaging: [{ sender: { id: '41' }, recipient: { id: '10' }, timestamp: now, message: { mid: 'm_a', text: 'Message' } },
      { sender: { id: '41' }, recipient: { id: '10' }, timestamp: now, message: { mid: 'echo', text: 'Duplicate', is_echo: true } }],
  }] }, new Date(now))
  assert.deepEqual(fb.map(item => [item.platform, item.surface, item.eventId]), [['facebook', 'message', 'm_a'], ['facebook', 'comment', '20_31']])
  const wa = normalizeInboxWebhook('whatsapp', { object: 'whatsapp_business_account', entry: [{ id: '43', changes: [{ field: 'messages',
    value: { metadata: { phone_number_id: '45' }, messages: [{ from: samplePhone, timestamp: String(now / 1000),
      id: 'wamid.fixture=', type: 'text', text: { body: 'Hello' } }], statuses: [{ id: 'ignore' }] },
  }] }] }, new Date(now))
  assert.deepEqual(wa.map(item => [item.platform, item.businessId, item.accountId, item.text]), [['whatsapp', '43', '45', 'Hello']])
  assert.equal(normalizeInboxWebhook('meta', entry, new Date(now + 91 * day)).length, 0)
})

test('repeated deliveries share an idempotency key, message content is encrypted, and erasure removes a customer’s account threads', async t => {
  const previous = process.env.CONNECTION_ENC_KEY
  process.env.CONNECTION_ENC_KEY = 'fixture-only key'
  t.after(() => {
    if (previous === undefined) delete process.env.CONNECTION_ENC_KEY
    else process.env.CONNECTION_ENC_KEY = previous
  })
  const records = new Map()
  const tombstones = new Set()
  const fixture = {
    async rpc(name, args) {
      const key = args.p_brand + ':' + args.p_event
      if (name === 'inbox_ingest') {
        if (records.has(key) || tombstones.has(args.p_brand + ':' + args.p_customer)) return { data: null }
        records.set(key, args)
        return { data: key }
      }
      assert.equal(name, 'inbox_delete_customer')
      const owner = records.get(args.p_thread)
      if (!owner || owner.p_brand !== args.p_brand) return { data: false }
      tombstones.add(owner.p_brand + ':' + owner.p_customer)
      for (const [key, row] of records) if (row.p_brand === owner.p_brand && row.p_customer === owner.p_customer) records.delete(key)
      return { data: true }
    },
  }
  const body = JSON.stringify(entry)
  const [item] = normalizeInboxWebhook('meta', entry, new Date(now))
  const ingest = incoming => storeInboxItem(fixture, brand.id, incoming, now)
  for (let i = 0; i < 2; i++) {
    const response = await receiveInboxWebhook(webhookRequest(body, signed(body)), 'meta', signingKey, ingest, new Date(now))
    assert.equal(response.status, 200)
  }
  assert.equal(records.size, 1)
  const [key, row] = [...records.entries()][0]
  assert.equal(decodeInboxContent({ brand_id: row.p_brand, event_key: row.p_event, content_enc: row.p_content }).text, sampleMessage)
  assert.equal(decodeInboxContent({ brand_id: 'brand-b', event_key: row.p_event, content_enc: row.p_content }), null)
  for (const privateText of [sampleMessage, samplePhone, sampleEmail, item.senderHandle]) {
    assert.equal(JSON.stringify(row).includes(privateText), false)
  }
  assert.notEqual(row.p_event, item.eventId)
  await ingest({ ...item, eventId: 'other-event', surface: 'message' })
  await ingest({ ...item, eventId: 'third-event', customerId: '999' })
  assert.equal(records.size, 3)
  assert.equal(await deleteInboxCustomer(fixture, 'brand-b', key), false)
  assert.equal(await deleteInboxCustomer(fixture, brand.id, key), true)
  assert.equal(records.size, 1)
  assert.equal(await ingest(item), null)
})

test('only a uniquely connected account receives inbound items and a business’s own Instagram comment is ignored', async () => {
  const [incoming] = normalizeInboxWebhook('meta', entry, new Date(now))
  const fixture = rows => ({ from: () => ({ select() { return this }, eq() { return this }, is() { return this }, limit() { return { data: rows } } }) })
  const connection = { brand_id: brand.id, account: { igUsername: 'Test_Shop' } }
  assert.equal(await resolveInboxBrand(fixture([connection]), incoming), brand.id)
  assert.equal(await resolveInboxBrand(fixture([connection]), { ...incoming, senderHandle: 'test_shop' }), undefined)
  assert.equal(await resolveInboxBrand(fixture([connection, { ...connection, brand_id: 'brand-b' }]), incoming), undefined)
})

test('body, email and telephone do not appear in errors or console output', async t => {
  for (const name of ['log', 'error', 'info', 'warn']) t.mock.method(console, name, () => {})
  const body = JSON.stringify(entry)
  const response = await receiveInboxWebhook(webhookRequest(body, signed(body)), 'meta', signingKey,
    async () => { throw new Error(sampleMessage) }, new Date(now))
  const content = await response.text()
  assert.equal(response.status, 503)
  assert.doesNotMatch(content, /Fixture-only|2025550143|private@example\.test/)
  for (const name of ['log', 'error', 'info', 'warn']) assert.equal(console[name].mock.callCount(), 0)
  const send = await sendInboxDelivery({ id: '101', token: signingKey }, 'whatsapp', 'message',
    { eventId: 'wamid.fixture', customerId: samplePhone }, sampleMessage, undefined,
    async () => Response.json({ error: { message: sampleMessage } }, { status: 400 }))
  assert.deepEqual(send, { ok: false, ambiguous: false })
})

const modeAt = (platform, hours, approved, action = 'reply', extras = {}) => inboxDeliveryMode({
  platform, surface: 'message', action, now, approved, inboundAt: new Date(now - hours * hour).toISOString(), receivedAt: stamp, ...extras,
})

test('Meta refuses an unapproved reply at 25 hours, tags an approved reply, and refuses after seven days', async () => {
  for (const platform of ['facebook', 'instagram']) {
    assert.deepEqual(modeAt(platform, 23, false), { mode: 'message' })
    assert.ok('error' in modeAt(platform, 25, false))
    assert.deepEqual(modeAt(platform, 25, true), { mode: 'human' })
    assert.ok('error' in modeAt(platform, 168, true))
    assert.ok('error' in modeAt(platform, 192, true))
    const transport = async (url, options) => {
      assert.equal(url.pathname, '/v27.0/101/messages')
      const body = JSON.parse(options.body)
      assert.equal(body.tag, 'HUMAN_AGENT')
      assert.equal(body.messaging_type, 'MESSAGE_TAG')
      assert.deepEqual(body.recipient, { id: '202' })
      return Response.json({ message_id: 'fixture-reply' })
    }
    assert.deepEqual(await sendInboxDelivery({ id: '101', token: signingKey }, platform, 'human',
      { eventId: 'm_fixture', customerId: '202' }, 'Thanks', undefined, transport), { ok: true })
  }
})

test('WhatsApp at 25 hours allows only a saved and explicitly approved template', async () => {
  const template = { name: 'requested_followup', language: 'en_US' }
  assert.ok('error' in modeAt('whatsapp', 25, true))
  assert.ok('error' in modeAt('whatsapp', 25, true, 'template', { template, templates: [] }))
  assert.ok('error' in modeAt('whatsapp', 25, false, 'template', { template, templates: [template] }))
  assert.deepEqual(modeAt('whatsapp', 25, true, 'template', { template, templates: [template] }), { mode: 'template' })
  const transport = async (_url, options) => {
    assert.deepEqual(JSON.parse(options.body), { messaging_product: 'whatsapp', to: samplePhone,
      type: 'template', template: { name: template.name, language: { code: template.language } } })
    return Response.json({ messages: [{ id: 'fixture-wa' }] })
  }
  assert.deepEqual(await sendInboxDelivery({ id: '101', token: signingKey }, 'whatsapp', 'template',
    { eventId: 'wamid.fixture', customerId: samplePhone }, 'Unused text', template, transport), { ok: true })
  const approved = { ...template, category: 'UTILITY', status: 'APPROVED', components: [{ type: 'BODY', text: 'Following up on your question.' }] }
  assert.equal(staticWhatsAppTemplate(approved), 'Following up on your question.')
  assert.equal(staticWhatsAppTemplate({ ...approved, status: 'PENDING' }), null)
  assert.equal(staticWhatsAppTemplate({ ...approved, components: [{ type: 'BODY', text: 'Hi {{1}}' }] }), null)
})

test('private comment replies and moderation require deliberate owner actions', async () => {
  const commentAt = hours => ({ surface: 'comment', receivedAt: new Date(now - hours * hour).toISOString() })
  assert.deepEqual(modeAt('instagram', 0, true, 'private', commentAt(167)), { mode: 'private' })
  assert.ok('error' in modeAt('instagram', 0, true, 'private', commentAt(168)))
  assert.ok('error' in modeAt('instagram', 0, false, 'private', commentAt(1)))
  assert.ok('error' in modeAt('facebook', 0, false, 'hide', commentAt(1)))
  assert.ok('error' in modeAt('instagram', 0, false, 'delete', commentAt(1)))
  let body
  const result = await sendInboxDelivery({ id: '101', token: signingKey }, 'instagram', 'private',
    { eventId: '401', customerId: '202' }, 'Thanks', undefined, async (_url, args) => {
      body = JSON.parse(args.body)
      return Response.json({ message_id: 'fixture-private' })
    })
  assert.deepEqual(result, { ok: true })
  assert.deepEqual(body.recipient, { comment_id: '401' })
})

test('price drafts use the exact confirmed card amount, link and named proof', async () => {
  const text = 'The Banarasi saree is INR 3,999. ' + link
  const output = await draftInboxReply(brand, context, 'instagram', 'What is the Banarasi saree price?', now, {
    model: async () => ({ ok: true, data: { text, sourceIds: [], missing: null, personal: false } }), verify: pass,
  })
  assert.equal(output.draft?.text, text)
  assert.deepEqual(output.draft?.sources.map(source => source.fact).sort(), [offer.price, link].sort())
  assert.equal(await checkInboxReply(brand, context, 'facebook', text.replace('3,999', '2,999'), now, { verify: pass }), false)
  assert.equal(await checkInboxReply(brand, context, 'facebook', 'We will refund your order today.', now, { verify: pass }), false)
  assert.equal(await checkInboxReply(brand, context, 'facebook', text.replace(link, 'https://unlisted.example.test/'), now, { verify: pass }), false)
  const noPrice = { ...brand, brandInfo: { ...brand.brandInfo, offers: [{ ...offer, priceConfirmedAt: undefined }] } }
  const unknown = await draftInboxReply(noPrice, context, 'facebook', 'Price?', now, { model: async () => assert.fail('Missing price is handled before generation') })
  assert.equal(unknown.draft, undefined)
  assert.match(unknown.note, /need your confirmed price/)
})

test('owner-entered Brand Brain facts and saved rules are used to draft an hours reply', async () => {
  const fact = 'The shop is open Monday to Friday from 9 am to 5 pm.'
  const guardrail = { polarity: 'do', statement: 'Use short replies.' }
  const admin = {
    from(table) {
      const filters = {}
      return {
        select() { return this }, eq(key, value) { filters[key] = value; return this },
        in(key, value) { filters[key] = value; return this }, is() { return this }, order() { return this },
        maybeSingle() { assert.equal(table, 'brand_documents'); return { data: { data: brand, version: 7 } } },
        limit() {
          assert.equal(table, 'beliefs')
          assert.equal(filters.brand_id, brand.id)
          assert.equal(filters.status, 'active')
          if (Array.isArray(filters.kind)) {
            assert.deepEqual(filters.kind, ['constitution', 'rule'])
            return { data: [guardrail] }
          }
          assert.equal(filters.kind, 'fact')
          assert.equal(filters.origin, 'user')
          assert.equal(filters.needs_review, false)
          return { data: [{ statement: fact }] }
        },
      }
    },
  }
  const evidence = await readInboxBrand(admin, brand.id)
  assert.equal(evidence.version, 7)
  const output = await draftInboxReply(evidence.brand, { ...context, type: 'hours or location', offerId: null }, 'facebook', 'Opening hours?', now, {
    ...evidence, model: async ({ user }) => {
      assert.ok(JSON.parse(user).rules.includes(guardrail.statement))
      return { ok: true, data: { text: fact, sourceIds: ['fact:0'], missing: null, personal: false } }
    },
    verify: async input => {
      assert.deepEqual(input.ownerFacts, [fact])
      assert.deepEqual(input.hardGuardrails, [guardrail])
      return pass()
    },
  })
  assert.equal(output.draft?.sources[0]?.fact, fact)
})

test('stale inventory and missing delivery facts are held before generation, and learned rules still gate replies', async () => {
  const stale = await draftInboxReply(brand, { ...context, type: 'availability' }, 'instagram', 'Still available?', now + day + 1, {
    model: async () => assert.fail('Stale stock should not reach the model'),
  })
  assert.match(stale.note, /last 24 hours/)
  const delivery = await draftInboxReply(brand, { ...context, type: 'delivery' }, 'whatsapp', 'How long to deliver?', now, {
    model: async () => assert.fail('Missing delivery time should not reach the model'),
  })
  assert.match(delivery.note, /need your delivery time/)
  const withRule = { ...brand, brandInfo: { ...brand.brandInfo, learnedEditRules: [{ pattern: { kind: 'emoji', operation: 'remove' }, statement: 'No emoji' }] } }
  assert.equal(await checkInboxReply(withRule, context, 'instagram', 'Thank you! 🎉', now, { verify: pass }), false)
  assert.equal(await checkInboxReply(brand, context, 'instagram', 'Thank you!', now, { verify: async () => ({ status: 'blocked', passed: false, issues: [] }) }), false)
})

test('triage links a specific offer and treats complaint, refund, health and private data as higher priority', async () => {
  const triage = async text => understandInbox(text, brand, async () => providerReply)
  const lead = await triage('How much is the Banarasi saree?')
  assert.equal(lead.offerId, 'saree')
  assert.equal(isInboxLead(lead), true)
  for (const [text, type] of [['This item is awful, what was the price?', 'complaint'], ['Refund please', 'refund or return'],
    ['I got an allergic reaction', 'health or safety'], ['Where is my order? It is missing', 'order problem']]) {
    const labeled = await triage(text)
    assert.equal(labeled.type, type)
    assert.equal(isInboxLead(labeled), false)
  }
  assert.equal((await triage(sampleMessage)).personal, true)
  assert.equal((await triage('I want to talk to a human')).human, true)
  assert.equal(requestsHuman('human please'), true)
})

test('auto-send requires ten unedited approvals by type and stops after two replies without new inbound, for a human request and for personal data', () => {
  const eligible = { type: 'price', approvals: 10, enabled: true, consecutive: 1, elapsed: hour, human: false,
    incoming: 'How much?', reply: 'INR 499.', personal: false, complaint: false, checked: true }
  assert.equal(canAutoReply(eligible), true)
  for (const change of [{ approvals: 9 }, { enabled: false }, { consecutive: 2 }, { elapsed: day }, { checked: false },
    { human: true }, { incoming: 'Can I talk to a human?' }, { incoming: sampleMessage }, { reply: sampleMessage },
    { personal: true }, { complaint: true }, { type: 'complaint' }, { type: 'refund or return' },
    { type: 'health or safety' }, { type: 'order problem' }, { type: 'abuse or harassment' }]) {
    assert.equal(canAutoReply({ ...eligible, ...change }), false, JSON.stringify(Object.keys(change)))
  }
})

test('three complaints or one high-reach public complaint add one FYI alert and hold a due promotion', async () => {
  const from = new Date(now - day)
  const sale = { id: 'sale', date: '2026-12-03', platform: 'Instagram', format: 'Static', topic: 'Flash offer', outerCaption: 'Sale today' }
  const info = { ...sale, id: 'info', topic: 'Workshop update', outerCaption: 'The workshop opens at 8.' }
  const doc = { ...brand, calendar: [sale, info] }
  assert.equal(inboxComplaintAlert(doc, { complaints: 2, high_reach: false, newest: stamp }, from, new Date(now)), null)
  const paused = inboxComplaintAlert(doc, { complaints: 3, high_reach: false, newest: stamp }, from, new Date(now))
  assert.equal(pausePromotion(paused, sale), true)
  assert.equal(pausePromotion(paused, info), false)
  assert.equal(needsServiceRecheck(paused, info), false)
  assert.equal(paused.agentItems.length, 1)
  assert.match(paused.agentItems[0].summary, /Scheduled promotions are paused/)
  assert.equal(inboxComplaintAlert(paused, { complaints: 4, high_reach: false, newest: stamp }, from, new Date(now)), null)
  const row = { id: 'schedule', brand_id: brand.id, post_id: sale.id, platform: 'instagram',
    run_at: stamp, text_hash: scheduleHash(sale, 'instagram'), image_urls: [], created_by: 'owner' }
  let stopped
  assert.equal(await runScheduledPost(row, { now: () => now, readBrand: async () => paused, finishRow: async (_id, result) => { stopped = result } }), 'needs_attention')
  assert.match(stopped.note, /paused/)
  const cleared = clearOperationalSignal(paused, paused.operationalSignals[0].id, stamp)
  assert.equal(pausePromotion(cleared, sale), false)
  assert.ok(inboxComplaintAlert(doc, { complaints: 1, high_reach: true, newest: stamp }, from, new Date(now)))
  assert.equal(inboxHighReach({ ...doc, calendar: [{ ...sale, publishResults: { instagram: { status: 'published', externalId: '202' } },
    performanceMetrics: { reach: 12_000 } }] }, 'instagram', '202'), true)
})

test('the morning FYI shows distinct lead counts for confirmed offers', async () => {
  const source = { async rpc(name, args) {
    assert.equal(name, 'inbox_lead_counts')
    assert.equal(args.p_brand, brand.id)
    return { data: [{ offer_id: offer.id, people: 4 }, { offer_id: 'removed', people: 10 }] }
  } }
  const lines = await inboxLeadLines(source, brand, new Date(now))
  assert.equal(lines.length, 1)
  assert.match(buildMorningReport(brand, new Date(now), lines).reportLines[0].text, /^4 people asked about Banarasi saree/)
})

test('three inbox draft edits feed the existing review loop without storing customer text', async () => {
  const pattern = await inboxEditPattern('Thanks! 🙂 ' + sampleMessage, 'Thanks.', async () => assert.fail('Simple removals use code'))
  let doc = brand
  for (let index = 0; index < 3; index++) {
    doc = recordInboxEdit(doc, String(index), new Date(now), pattern)
    if (index < 2) assert.equal(doc.agentItems?.length || 0, 0)
  }
  assert.equal(doc.ownerDraftEdits.length, 3)
  assert.doesNotMatch(JSON.stringify(doc.ownerDraftEdits), /Fixture-only|2025550143|private@example\.test/)
  assert.match(doc.agentItems[0].summary, /same edit in 3 drafts/)
  assert.equal(doc.brandInfo.learnedEditRules, undefined)
  const accepted = resolveFeedback(doc, doc.agentItems[0].id, 'yes', new Date(now))
  assert.equal(accepted.brandInfo.learnedEditRules[0].pattern.kind, 'emoji')
})

test('complaints get a checked acknowledgement draft for approval, never an offer, and never auto-send', async () => {
  const now = Date.now()
  const withContact = { brandInfo: { brandName: 'Kashi Weaves', confirmedOwnerFacts: ['We offer 10% off for repeat customers.', 'Customer support: care@kashiweaves.in'], offers: [] } }
  const noContact = { brandInfo: { brandName: 'Kashi Weaves', confirmedOwnerFacts: ['We offer 10% off for repeat customers.'], offers: [] } }
  const ctx = type => ({ type, language: 'en', offerId: null, variantId: null })
  const reply = text => async () => ({ ok: true, data: { text } })
  const good = await draftInboxReply(withContact, ctx('complaint'), 'google_business_profile', 'Staff was rude.', now,
    { model: reply('We are sorry to hear this. Please reach us at Customer support: care@kashiweaves.in'), verify: pass })
  assert.match(good.draft?.text || '', /care@kashiweaves\.in/)
  assert.equal(good.note, undefined)
  for (const offer of ['Sorry! Here is 10% off your next visit.', 'We will refund you today.', 'Please accept a free gift.', 'Use code SORRY for ₹200.']) {
    const held = await draftInboxReply(noContact, ctx('refund or return'), 'google_business_profile', 'I want my money back', now, { model: reply(offer), verify: pass })
    assert.equal(held.draft, undefined, offer)
    assert.match(held.note || '', /yourself/)
  }
  const bait = await draftInboxReply(noContact, ctx('complaint'), 'google_business_profile', 'Give me a discount next time 😉', now,
    { model: reply('Thank you for your feedback. We hope to see you again soon.'), verify: pass })
  assert.equal(bait.draft?.text, 'Thank you for your feedback. We hope to see you again soon.')
  assert.match(bait.note || '', /support email or phone/)
  const leak = await draftInboxReply(noContact, ctx('order problem'), 'instagram', 'Order 4521 late', now,
    { model: reply('Sorry, Priya will call you on 98765 43210.'), verify: pass })
  assert.equal(leak.draft, undefined)
  const promise = await draftInboxReply(noContact, ctx('order problem'), 'instagram', 'Order late', now,
    { model: reply('So sorry! We will get back to you with an update.'), verify: pass })
  assert.equal(promise.draft, undefined)
  for (const type of ['complaint', 'refund or return', 'order problem', 'health or safety']) {
    assert.equal(canAutoReply({ type, enabled: true, approvals: 50, consecutive: 0, elapsed: 1000, checked: true, personal: false,
      complaint: false, human: false, incoming: 'x', reply: 'Thank you.' }), false, type)
  }
})
