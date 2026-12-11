import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { date, localChat, stranger } from './helpers/brand-chat-local.mjs'
import { chatWeek } from '../src/lib/brand-chat/delivery.ts'
import { routeTurn } from '../src/lib/brand-chat/workflow.ts'
import { verifyBrandKit } from '../src/lib/brand-chat/kit-check.ts'
import { describeRecommendation, readGoalAndFollowers } from '../src/lib/brand-chat/recommendation.ts'

test('conductor sorts 40 owner turns, defaulting ambiguous and sensitive requests to big', () => {
  const small = [
    'Hi', 'Hello Blanc', 'Hey!', 'Thanks', 'Thank you Blanc', 'Okay.', 'Got it', 'Sounds good',
    'Yes', 'No', 'What’s going out this week?', 'When is the next post?', 'Show me our results',
    'How many Instagram followers do we have?', 'Where can I see the schedule?', 'How do I connect Instagram?',
    'Can you make the caption shorter?', 'Remove the emoji please', 'Shorten the caption', 'Move it to Friday',
  ]
  const big = [
    'We need a different audience now', 'Can you design a picture for our anniversary?',
    'The offer ends at noon', 'Why are we not getting more customers?', 'I’m upset about the last post',
    'Make a campaign for the launch', 'Write our product announcement', 'What price should we charge?',
    'I need to change our strategy', 'Can we use the employee’s face without consent?',
    'Help me with this complaint', 'I want a promotion for tomorrow', 'Draft something for Diwali',
    'Can you handle the budget?', 'What did we get wrong?', 'Do you think we should rebrand?',
    'Help us get more bookings', 'We should pause everything on LinkedIn',
    'Remove the emoji and announce the new product', 'Can you take care of it?',
  ]
  const hits = small.filter(message => routeTurn(message) === 'small').length
    + big.filter(message => routeTurn(message) === 'big').length
  assert.equal(small.length + big.length, 40)
  assert.ok(hits >= 38, `Matched ${hits} of 40 turns`)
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

    const own = { brandId, requestId: randomUUID(), body: 'Get more repair bookings' }
    assert.equal((await chat.say(own)).id, (await chat.say(own)).id)
    await chat.step(brandId)
    assert.equal((await chat.read(brandId)).setup.goal, own.body)
    await chat.say({ brandId, requestId: randomUUID(), body: 'How many followers do we have?' })
    await chat.step(brandId)
    const replied = await chat.read(brandId)
    assert.match(replied.messages.at(-1).body, /240 Instagram followers/)
    assert.equal(replied.messages.at(-1).payload.job, 'refresh-metrics')
    assert.equal(replied.pending, false)

    const results = await Promise.all([chat.tick(brandId), chat.tick(brandId)])
    assert.deepEqual(results.flat().sort(), ['already_sent', 'sent'])
    const finished = await chat.read(brandId)
    assert.equal(finished.messages.filter(message => message.kind === 'digest').length, 1)
    assert.match(finished.messages.at(-1).body, /Nothing was published.*\nThere’s nothing/)
    assert.deepEqual(finished.messages.map(message => message.seq), [1, 2, 3, 4, 5, 6, 7])
  } finally { await chat.db.close() }
})

test('owner counts stay sourced and the visit goal gives each channel a job', () => {
  const baseline = { source: 'https://www.instagram.com/greysoulcoffee/', followers: null }
  const setup = readGoalAndFollowers('Bring more people into the café. Instagram shows 8,258 followers.', baseline)
  assert.equal(setup.baseline.followers, 8258)
  assert.equal(setup.baseline.type, 'owner')
  assert.match(setup.baseline.ownerQuote, /8,258 followers/)
  assert.match(describeRecommendation(setup), /8,258 people/)
  assert.match(describeRecommendation(setup), /address, hours and directions/)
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
