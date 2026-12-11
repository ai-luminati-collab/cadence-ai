import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { date, localChat, stranger } from './helpers/brand-chat-local.mjs'
import { apifyCharge } from '../src/lib/brand-chat/apify-run.ts'
import { chatWeek } from '../src/lib/brand-chat/delivery.ts'
import { isGreeting, parseOwnerTurn, turnContext } from '../src/lib/brand-chat/turn.ts'
import { verifyBrandKit } from '../src/lib/brand-chat/kit-check.ts'
import { describeRecommendation } from '../src/lib/brand-chat/recommendation.ts'

test('only plain greetings bypass contextual classification and model output is validated', () => {
  assert.equal(isGreeting('Hello Blanc!'), true)
  for (const body of ['Hi there', 'sounds good, go ahead', 'What did you find?', 'My Instagram has 12k followers actually', 'retry please']) {
    assert.equal(isGreeting(body), false)
  }
  const turn = { action: 'set_goal', goal: 'More bookings', metric: 'followers', proxyFor: 'bookings' }
  assert.deepEqual(parseOwnerTurn(JSON.stringify({ turn })), turn)
  assert.throws(() => parseOwnerTurn(JSON.stringify({ turn: { action: 'set_goal', goal: '', metric: 'sales' } })))
  assert.throws(() => parseOwnerTurn(JSON.stringify({ turn: { action: 'publish_now' } })))
  const history = [{ actor: 'blanc', body: 'Instagram may help customers find you.', kind: 'text' }]
  const facts = Array.from({ length: 12 }, (_, i) => ({ value: String(i) }))
  const context = turnContext({ name: 'Test', body: 'Why?', history, setup: { stage: 'goal', facts } }, { month: 'January' })
  assert.equal(context.conversation, history)
  assert.equal(context.setup.facts.length, 12)
  assert.deepEqual(context.brandData, { month: 'January' })
})

test('new brand: website to account baseline, persisted goal, reply, and team note', async () => {
  const chat = await localChat()
  try {
    const original = await chat.start({ website: 'https://legacy.example', instagram: 'legacy' })
    assert.deepEqual(original, { brandId: 'legacy', chat: false, created: false })
    const setup = { website: 'https://northline.example', instagram: '@northline' }
    const [{ brandId, created }, duplicate] = await Promise.all([chat.start(setup), chat.start(setup)])
    assert.equal(created, true)
    assert.deepEqual(duplicate, { brandId, chat: true, created: false })
    const opening = await chat.read(brandId)
    assert.equal(opening.setup.stage, 'reading')
    assert.equal(opening.pending, true)
    assert.equal(opening.messages[0].kind, 'job_update')
    await assert.rejects(chat.read(brandId, null, stranger), { code: '42501' })
    assert.deepEqual(await Promise.all([chat.step(brandId), chat.step(brandId)]), [true, false])
    const looked = await chat.read(brandId)
    assert.equal(looked.name, 'Northline Bike Repair')
    assert.equal(looked.setup.baseline.followers, 240)
    assert.equal(looked.setup.baseline.views, 280)
    assert.equal(looked.setup.baseline.rating, null)
    assert.equal(looked.setup.facts[1].source, 'https://northline.example/repairs')
    assert.match(looked.messages.at(-1).body, /What would make this month a win/)

    const own = { brandId, requestId: randomUUID(), body: 'Get more repair bookings. Track Instagram followers for now.' }
    assert.equal((await chat.say(own)).id, (await chat.say(own)).id)
    await chat.step(brandId)
    const goalSaved = await chat.read(brandId)
    assert.equal(goalSaved.setup.goal, 'Get more repair bookings')
    assert.equal(goalSaved.setup.goalSignal.startingValue, 240)
    assert.equal(goalSaved.setup.goalSignal.sourceType, 'public')
    assert.equal(goalSaved.pending, true)
    assert.match(goalSaved.messages.at(-1).body, /can’t see bookings directly/)
    await chat.step(brandId)
    assert.match((await chat.read(brandId)).messages.at(-1).body, /Show what a puncture repair looks like/)
    await chat.say({ brandId, requestId: randomUUID(), body: 'How many followers do we have?' })
    await chat.step(brandId)
    const replied = await chat.read(brandId)
    assert.match(replied.messages.at(-1).body, /240 Instagram followers/)
    assert.equal(replied.messages.at(-1).payload.job, 'autonomous_plan')
    assert.equal(replied.pending, false)

    const results = await Promise.all([chat.tick(brandId), chat.tick(brandId)])
    assert.deepEqual(results.flat().sort(), ['already_sent', 'sent'])
    const finished = await chat.read(brandId)
    assert.equal(finished.messages.filter(message => message.kind === 'digest').length, 1)
    assert.match(finished.messages.at(-1).body, /Nothing was published.*\nThere’s nothing/)
    assert.deepEqual(finished.messages.map(message => message.seq), [1, 2, 3, 4, 5, 6, 7, 8])
  } finally { await chat.db.close() }
})

test('goal-stage side turns preserve the checkpoint and an owner correction keeps its origin', async () => {
  const chat = await localChat()
  try {
    const { brandId } = await chat.start({ website: 'https://northline.example', instagram: '@northline' })
    await chat.step(brandId)
    for (const body of ['Hi there', 'hmm let me think', 'Wait, first tell me what you found', 'Can you explain the numbers first', 'sounds good, go ahead', 'My Instagram has 12k followers actually']) {
      await chat.say({ brandId, requestId: randomUUID(), body })
      await chat.step(brandId)
      const { setup } = await chat.read(brandId)
      assert.equal(setup.stage, 'goal')
      assert.equal(setup.goal, undefined)
    }
    const { setup } = await chat.read(brandId)
    assert.equal(setup.baseline.followers, 12_000)
    assert.match(setup.baseline.ownerQuote, /12k followers/)
    assert.ok(setup.baseline.ownerFollowersAt)
    await chat.say({ brandId, requestId: randomUUID(), body: 'Get more repair bookings. Track Instagram followers for now.' })
    await chat.step(brandId)
    const { goalSignal } = (await chat.read(brandId)).setup
    assert.equal(goalSignal.sourceType, 'owner')
    assert.equal(goalSignal.startingValue, 12_000)
    assert.match(goalSignal.source, /12k followers/)
  } finally { await chat.db.close() }
})

test('interrupted steps retry once without repeating a completed owner turn', async () => {
  let attempted = 0
  const chat = await localChat({ overrideWork: { async recommend() { attempted++; throw Error('Unavailable') } } })
  try {
    const { brandId } = await chat.start({ website: 'https://northline.example', instagram: '@northline' })
    await chat.step(brandId)
    await chat.say({ brandId, requestId: randomUUID(), body: 'Get more repair bookings. Track Instagram followers for now.' })
    await chat.step(brandId)
    const run = await chat.rpc('claim_chat_run', { p_brand_id: brandId })
    assert.equal(run.kind, 'onboarding_recommend')
    assert.equal(run.attempt, 1)
    assert.equal(await chat.step(brandId), false)
    await chat.db.query("UPDATE public.chat_runs SET lease_until = now() - interval '1 second' WHERE id = $1", [run.id])
    assert.equal(await chat.step(brandId), true)
    const failed = await chat.read(brandId)
    assert.equal(failed.pending, false)
    assert.equal(failed.setup.goal, 'Get more repair bookings')
    assert.equal(failed.setup.failedStep, 'recommendation')
    assert.equal(attempted, 1)
    assert.equal(failed.messages.filter(message => message.kind === 'job_update').length, 2)
    assert.match(failed.messages.at(-1).body, /Your goal is saved/)
  } finally { await chat.db.close() }
})

test('recommendations use the attributable baseline and keep each channel’s job distinct', () => {
  const setup = { goal: 'Bring more people into the café', baseline: { followers: 8258 } }
  const described = describeRecommendation(setup, {
    stage: 'growing', metric: 'followers', instagram: 'Show what the café is like on a weekday.',
    website: 'Put the address, hours and directions together.',
  })
  assert.match(described, /8,258 people/)
  assert.match(described, /address, hours and directions/)
})

test('kit gate runs three samples, an identical repeat, and an independent review', async () => {
  const setup = {
    facts: [{ type: 'Product', value: 'Whole bean coffee', source: 'https://example.com/beans' }],
    goal: 'Encourage café visits', goalDate: '2026-12-11T12:00:00Z',
  }
  const post = { product: 'Whole bean coffee', angle: 'After lunch', voice: 'Plain', caption: 'Try the whole bean coffee.', evidence: ['F1'] }
  const grade = { facts: true, voice: true, bannedWords: true, sources: true, customerMoment: true, reason: 'Grounded' }
  const review = { posts: [grade, grade, grade], consistency: { product: true, angle: true, voice: true, reason: 'Consistent' },
    thinSection: 'Facts', question: 'Which details are safe to use?' }
  async function check(samples, second = post, ratings = review) {
    const calls = []
    const replies = [{ posts: samples }, { post }, { post: second }, ratings]
    const result = await verifyBrandKit(setup, async (system, user, kit) => {
      calls.push({ system, user, kit })
      return JSON.stringify(replies.shift())
    })
    assert.equal(calls.length, 4)
    assert.equal(calls[1].user, calls[2].user)
    assert.equal(new Set(calls.map(call => call.kit)).size, 1)
    assert.match(calls[3].system, /independent brand editor/)
    return result
  }
  assert.equal((await check([post, post, post])).ready, true)
  assert.equal((await check([post, { ...post, evidence: ['made-up'] }, post])).ready, false)
  assert.equal((await check([post, post, post], { ...post, product: 'Something else' })).ready, false)
  assert.equal((await check([post, post, post], post, { ...review, posts: [grade, { ...grade, facts: false }, grade] })).ready, false)
  assert.equal((await verifyBrandKit(setup, async () => { throw Error('Provider is offline') })).ready, false)
})

test('monthly owner budget is shared across brands, with separate Claude and picture caps', async () => {
  const chat = await localChat()
  try {
    const first = await chat.start({ website: 'https://first.example', instagram: 'first' })
    const second = await chat.start({ website: 'https://second.example', instagram: 'second' })
    const reserve = (brand, id, provider, amount) => chat.rpc('reserve_chat_spend', {
      p_brand: brand.brandId, p_id: id, p_run: null, p_provider: provider,
      p_model: 'test', p_currency: 'USD', p_reserved: amount,
    })
    const large = randomUUID()
    assert.equal(await reserve(first, large, 'claude', 4_200_000), true)
    assert.equal(await reserve(second, randomUUID(), 'claude', 801_000), false)
    assert.equal(await reserve(first, large, 'claude', 4_200_000), false)
    assert.equal(await reserve(second, randomUUID(), 'fal', 4_000_000), true)
    assert.equal(await reserve(first, randomUUID(), 'fal', 1), false)
    assert.equal(await chat.rpc('settle_chat_spend', { p_id: large, p_actual: 100_000, p_receipt: { input: 100 } }), true)
    assert.equal(await chat.rpc('settle_chat_spend', { p_id: large, p_actual: 0, p_receipt: {} }), false)
    assert.equal(await reserve(second, randomUUID(), 'claude', 4_900_000), true)
  } finally { await chat.db.close() }
})

test('Apify stores the run reference while the actual is unknown and settles a confirmed charge once', async () => {
  assert.equal(apifyCharge({ status: 'RUNNING', usageTotalUsd: 0.075 }), null)
  assert.equal(apifyCharge({ status: 'SUCCEEDED', usageTotalUsd: 0 }), null)
  assert.equal(apifyCharge({ status: 'SUCCEEDED', usageTotalUsd: 0.075 }), 75_000)
  const chat = await localChat()
  try {
    const { brandId } = await chat.start({ website: 'https://northline.example', instagram: '@northline' })
    const id = randomUUID()
    const receipt = { p_id: id, p_provider_run: 'testRun123' }
    const reserved = await chat.rpc('reserve_chat_spend', {
      p_brand: brandId, p_id: id, p_run: null, p_provider: 'apify', p_model: 'fixture', p_currency: 'USD', p_reserved: 150_000,
    })
    assert.equal(reserved, true)
    assert.equal(await chat.rpc('note_chat_apify_run', receipt), true)
    assert.equal(await chat.rpc('note_chat_apify_run', { ...receipt, p_provider_run: 'differentRun123' }), false)
    const pending = await chat.db.query('select actual, receipt from chat_provider_usage where id = $1', [id])
    assert.deepEqual(pending.rows[0], { actual: null, receipt: { requestId: 'testRun123', status: 'pending' } })
    assert.equal(await chat.rpc('settle_chat_spend', { p_id: id, p_actual: 75_000, p_receipt: { requestId: 'testRun123' } }), true)
    assert.equal(await chat.rpc('note_chat_apify_run', receipt), false)
  } finally { await chat.db.close() }
})

test('scheduled deliveries link saved work and cap ordinary alerts by brand-local week', async () => {
  const chat = await localChat()
  try {
    const { brandId } = await chat.start({ website: 'https://northline.example', instagram: '@northline' })
    const createdAt = '2026-12-10T08:00:00Z'
    const items = ['one','two','three'].map(id => ({
      id, agent: 'competitors', createdAt, summary: 'A repair shop’s safety checklist drew more interest.',
      competitor: { ratio: 2.5, angle: 'Share your pre-ride brake check.', accountId: id, idea: 'Brake test', evidence: [] },
    }))
    const posts = [{ id: 'local-post', platform: 'instagram', publishedAt: createdAt, revision: 3, views: 82 }]
    for (let offset = 5; offset >= 0; offset--) {
      await chat.tick(brandId, { now: new Date(Date.parse(date) - offset * 86400000), items, posts })
    }
    await chat.tick(brandId, { items, posts })
    const notes = (await chat.read(brandId)).messages.filter(message => message.kind === 'digest')
    const weekly = notes.find(message => message.payload.slot === 'weekly')
    assert.equal(notes.length, 3)
    assert.equal(weekly.payload.references[0].revision, 3)
    assert.match(weekly.payload.references[0].href, /postId=local-post/)
    assert.match(weekly.body, /82 views/)
    assert.deepEqual(notes.filter(message => message !== weekly).map(message => message.payload.slot), ['extra-1','extra-2'])
    const urgent = {
      p_brand_id: brandId, p_week: '2026-12-07', p_key: 'external-deadline', p_category: 'urgent',
      p_body: 'A deadline needs your attention.', p_payload: {},
    }
    assert.equal(await chat.rpc('deliver_chat_note', urgent), 'sent')
    assert.equal(await chat.rpc('deliver_chat_note', urgent), 'already_sent')
    assert.equal(chatWeek(new Date('2026-10-30T15:59:00Z'), 'America/Los_Angeles').weeklyDue, false)
    assert.equal(chatWeek(new Date('2026-11-06T17:00:00Z'), 'America/Los_Angeles').weeklyDue, true)
    assert.equal(chatWeek(new Date('2026-12-06T19:00:00Z'), 'Asia/Kolkata').monday, '2026-12-07')
  } finally { await chat.db.close() }
})
