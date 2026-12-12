import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { date, localChat, stranger } from './helpers/brand-chat-local.mjs'
import { chatProviders } from '../src/lib/brand-chat/providers.ts'
import { chatFailureDetails } from '../src/lib/brand-chat/chat-failure.ts'
import { apifyCharge } from '../src/lib/brand-chat/apify-run.ts'
import { chatWeek } from '../src/lib/brand-chat/delivery.ts'
import { isGreeting, parseOwnerTurn, turnContext, turnOutput, turnProblem } from '../src/lib/brand-chat/turn.ts'
import { pageFacts } from '../src/lib/plan/reader.ts'
import { BRAND_KIT_NAME, monthWaitCopy, onboardingSteps, setupProgressFor } from '../src/lib/brand-chat/setup-progress.ts'
import { verifyBrandKit } from '../src/lib/brand-chat/kit-check.ts'
import { recommendationMessage, fallbackRecommendation, makeRecommendation, validateRecommendation } from '../src/lib/brand-chat/recommendation.ts'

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

test('Claude compiles only the chat envelope and cadence edits still pass strict validation', () => {
  assert.deepEqual(Object.keys(turnOutput.schema.properties), ['turnJson'])
  assert.equal(turnOutput.schema.properties.turnJson.type, 'string')
  const changes = {
    channels: [{ action: 'set', channel: 'instagram', postsPerWeek: 2, split: null }],
    competitors: null, promote: null, avoid: null, autopilot: null, evergreenContinuity: null,
  }
  const reply = (value) => JSON.stringify({ turnJson: JSON.stringify({ action: 'change_scope', changes: value }) })
  assert.deepEqual(parseOwnerTurn(reply(changes)), { action: 'change_scope', changes })
  assert.throws(() => parseOwnerTurn(reply({ ...changes, channels: [{ action: 'set', channel: 'instagram', postsPerWeek: -1, split: null }] })))
  assert.throws(() => parseOwnerTurn(JSON.stringify({ turnJson: JSON.stringify({ action: 'publish_now' }) })))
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
    const proposal = await chat.read(brandId)
    assert.equal(proposal.setup.pendingGoalSignal.suggested, 'comments')
    assert.equal(proposal.setup.pendingGoalSignal.requested, 'followers')
    assert.equal(proposal.setup.goal, undefined)
    assert.match(proposal.messages.at(-1).body, /tell us little about bookings/)
    assert.match(proposal.messages.at(-1).body, /about 3 comments per Instagram post/)
    await chat.say({ brandId, requestId: randomUUID(), body: 'Keep followers.' })
    await chat.step(brandId)
    const goalSaved = await chat.read(brandId)
    assert.equal(goalSaved.setup.goal, 'Get more repair bookings')
    assert.equal(goalSaved.setup.goalSignal.startingValue, 240)
    assert.equal(goalSaved.setup.goalSignal.sourceType, 'public')
    assert.equal(goalSaved.pending, true)
    assert.equal(goalSaved.setup.pendingGoalSignal, undefined)
    assert.equal(goalSaved.messages.filter(message => /tell us little about bookings/.test(message.body)).length, 1)
    await chat.step(brandId)
    const planned = await chat.read(brandId)
    const recommendation = planned.messages.at(-1).body
    assert.match(recommendation, /^On Instagram, I’ll show what happens during a puncture repair/)
    assert.match(recommendation, /280 views per reel.*workshop clips/)
    assert.match(recommendation, /On Facebook, I’ll answer/)
    assert.match(recommendation, /12 comments per post.*ask about/)
    assert.equal(planned.setup.onboardingStep, 'scope')
    assert.doesNotMatch(planned.messages.at(-1).body, /website/i)
    assert.match(recommendation, /Instagram · 3 posts a week \(1 carousel and 2 reels\)/)
    assert.match(recommendation, /Does that work, or would you change anything\?/)
    assert.deepEqual(planned.recommendationTasks, [])
    const readBrandInfo = async () => {
      const { rows } = await chat.db.query("SELECT data->'brandInfo' AS info FROM brand_documents WHERE brand_id = $1", [brandId])
      return rows[0].info
    }
    assert.equal((await readBrandInfo()).onboardingPlanBrief, undefined)
    await chat.say({ brandId, requestId: randomUUID(), body: 'Yes.' })
    await chat.step(brandId)
    const accepted = await chat.read(brandId)
    assert.equal(accepted.setup.onboardingStep, 'photos')
    assert.equal(accepted.setup.scopeProposal, undefined)
    assert.equal(accepted.setup.postingScope.channels[0].postsPerWeek, 3)
    assert.match(accepted.messages.at(-1).body, /posting plan I’ve saved/)
    const [task] = accepted.recommendationTasks
    assert.equal(task.href, 'https://northline.example/book')
    assert.equal(task.status, 'open')
    const mark = { p_brand_id: brandId, p_task_id: task.id, p_choice: 'done' }
    await assert.rejects(chat.rpc('resolve_chat_recommendation_task', mark, stranger), { code: '42501' })
    assert.equal((await chat.rpc('resolve_chat_recommendation_task', mark)).status, 'answered')
    assert.equal((await chat.rpc('resolve_chat_recommendation_task', { ...mark, p_choice: 'skip' })).status, 'answered')
    const brandInfo = await readBrandInfo()
    assert.match(brandInfo.onboardingPlanBrief, /^On Instagram, I’ll show what happens during a puncture repair/)
    assert.match(brandInfo.onboardingPlanBrief, /On Facebook, I’ll answer/)
    assert.deepEqual(brandInfo.primaryGoals, ['Get more repair bookings'])
    assert.deepEqual(brandInfo.platforms, ['Instagram', 'Facebook'])
    assert.deepEqual(brandInfo.onboardingPostingScope, accepted.setup.postingScope)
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
    assert.deepEqual(finished.messages.map(message => message.seq), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    await chat.say({ brandId, requestId: randomUUID(), body: 'Try the recommendation again.' })
    await chat.step(brandId)
    await chat.step(brandId)
    assert.deepEqual((await chat.read(brandId)).recommendationTasks, [{ ...task, status: 'answered' }])
  } finally { await chat.db.close() }
})

test('a scope edit refreshes the proposal before saving and drops the removed channel', async () => {
  const chat = await localChat()
  try {
    const { brandId } = await chat.start({ website: 'https://northline.example', instagram: '@northline' })
    const say = body => chat.say({ brandId, requestId: randomUUID(), body })
    const brandInfo = async () => (await chat.db.query(
      "SELECT data->'brandInfo' AS info FROM brand_documents WHERE brand_id = $1", [brandId])).rows[0].info
    await chat.step(brandId)
    await say('Get more repair bookings. Track comments.')
    await chat.step(brandId)
    await chat.step(brandId)
    assert.deepEqual((await chat.read(brandId)).setup.scopeProposal.channels.map(row => row.channel), ['instagram', 'facebook'])
    assert.equal((await brandInfo()).onboardingPlanBrief, undefined)

    await say('Drop Facebook, and do two posts a week on Instagram.')
    await chat.step(brandId)
    const editing = await chat.read(brandId)
    assert.deepEqual(editing.setup.pendingPostingScope.channels, [
      { channel: 'instagram', postsPerWeek: 2, split: { static: 0, carousel: 1, reel: 1, text: 0 } },
    ])
    assert.equal((await brandInfo()).onboardingPlanBrief, undefined)

    await chat.step(brandId)
    const revised = await chat.read(brandId)
    assert.equal(revised.setup.pendingPostingScope, undefined)
    assert.deepEqual(revised.setup.recommendation.plans.map(plan => plan.channel), ['instagram'])
    assert.match(revised.messages.at(-1).body, /Instagram · 2 posts a week \(1 carousel and 1 reel\)/)
    assert.match(revised.messages.at(-1).body, /a workshop reel.*a carousel/)
    assert.doesNotMatch(revised.messages.at(-1).body, /Facebook/)
    const saved = await brandInfo()
    assert.deepEqual(saved.platforms, ['Instagram'])
    assert.deepEqual(saved.contentFrequency, { Instagram: '2 per week' })
    assert.deepEqual(saved.onboardingPostingScope, revised.setup.postingScope)
    assert.doesNotMatch(saved.onboardingPlanBrief, /Facebook/)
  } finally { await chat.db.close() }
})

test('a stale recommendation can’t finalize a changed scope and the edit survives a retry', async () => {
  let stale = true
  const chat = await localChat({ overrideWork: {
    async recommend(_run, setup) {
      return fallbackRecommendation(stale ? { ...setup, pendingPostingScope: undefined } : setup)
    },
  } })
  try {
    const { brandId } = await chat.start({ website: 'https://northline.example', instagram: '@northline' })
    const say = body => chat.say({ brandId, requestId: randomUUID(), body })
    await chat.step(brandId)
    await say('Get more repair bookings. Track comments.')
    await chat.step(brandId)
    await chat.step(brandId)
    await say('Drop Facebook, and do two posts a week on Instagram.')
    await chat.step(brandId)
    await chat.step(brandId)
    await chat.step(brandId)
    const failed = await chat.read(brandId)
    assert.equal(failed.setup.failedStep, 'recommendation')
    assert.equal(failed.setup.postingScope, undefined)
    assert.equal(failed.setup.pendingPostingScope.channels[0].postsPerWeek, 2)
    assert.equal(failed.recommendationTasks.length, 0)

    stale = false
    await say('Try the recommendation again.')
    await chat.step(brandId)
    await chat.step(brandId)
    const recovered = await chat.read(brandId)
    assert.equal(recovered.setup.postingScope.channels.length, 1)
    assert.equal(recovered.setup.postingScope.channels[0].postsPerWeek, 2)
    assert.equal(recovered.setup.pendingPostingScope, undefined)
    assert.equal(recovered.setup.failedStep, undefined)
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
    await chat.say({ brandId, requestId: randomUUID(), body: 'Keep followers.' })
    await chat.step(brandId)
    const { goalSignal } = (await chat.read(brandId)).setup
    assert.equal(goalSignal.sourceType, 'owner')
    assert.equal(goalSignal.startingValue, 12_000)
    assert.match(goalSignal.source, /12k followers/)
  } finally { await chat.db.close() }
})

test('Bombay Island’s exact goal saves at the real onboarding checkpoint without model interpretation', async () => {
  let interpreted = 0
  const chat = await localChat({ overrideWork: { async understand() { interpreted++; throw Error('Provider unavailable') } } })
  try {
    const { brandId } = await chat.start({ website: 'https://www.bombayisland.com/', instagram: '@bombayisland' })
    await chat.step(brandId)
    await chat.say({ brandId, requestId: randomUUID(), body: 'more visits to the Vikhroli café, track Instagram comments' })
    await chat.step(brandId)
    const result = await chat.read(brandId)
    assert.equal(interpreted, 0)
    assert.equal(result.setup.goal, 'More visits to the Vikhroli café')
    assert.equal(result.setup.goalSignal.metric, 'comments')
    assert.equal(result.setup.goalSignal.proxyFor, 'walk-ins')
    assert.equal(result.setup.onboardingStep, 'scope')
    assert.match(result.messages.at(-1).body, /I can’t see walk-ins directly/)
  } finally { await chat.db.close() }
})

test('a failed owner turn reports the named retry, retains the message and omits provider input from logs', async () => {
  const sensitiveInput = 'test-prompt-that-must-never-appear-in-a-log'
  const failure = Object.assign(new Error('Credit balance is too low: ' + sensitiveInput), { status: 400 })
  const chat = await localChat({ overrideWork: { async understand() { throw failure } } })
  try {
    const { brandId } = await chat.start({ website: 'https://northline.example', instagram: '@northline' })
    await chat.step(brandId)
    await chat.say({ brandId, requestId: randomUUID(), body: 'Can you compare those choices first?' })
    await chat.step(brandId)
    assert.match((await chat.read(brandId)).messages.at(-1).body, /trying again to save your goal/)
    await chat.step(brandId)
    const result = await chat.read(brandId)
    assert.equal(result.pending, false)
    assert.match(result.messages.at(-1).body, /Your message is saved/)
    assert.doesNotMatch(result.messages.at(-1).body, /send it again|resend/)
    assert.deepEqual(chatFailureDetails(failure), { reason: 'provider_billing', httpStatus: 400 })
    assert.doesNotMatch(JSON.stringify(chatFailureDetails(failure)), new RegExp(sensitiveInput))
  } finally { await chat.db.close() }
})

test('interrupted steps retry once without repeating a completed owner turn', async () => {
  let attempted = 0
  const chat = await localChat({ overrideWork: { async recommend() { attempted++; throw Error('Unavailable') } } })
  try {
    const { brandId } = await chat.start({ website: 'https://northline.example', instagram: '@northline' })
    await chat.step(brandId)
    await chat.say({ brandId, requestId: randomUUID(), body: 'Get more repair bookings. Track comments.' })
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

test('Claude writes each channel’s advice and the schema checks its actionable work and evidence', async () => {
  const setup = {
    goal: 'Bring more people into the café',
    instagram: 'testcafe',
    baseline: { type: 'public', followers: 8258, comments: 9, bioLink: null },
    channelBaselines: { facebook: { type: 'public', comments: 16 } },
  }
  const action = {
    stage: 'growing',
    plans: [
      {
        channel: 'instagram', action: 'prepare_posts', cadence: { postsPerWeek: 2, split: { static: 2, carousel: 0, reel: 0, text: 0 } }, focus: 'show_the_work', evidence: 'comments',
        job: 'On Instagram, I’ll show what a weekday visit looks like.',
        reason: 'Recent posts average {number}, so I’d give people something specific to ask about before they visit.',
      },
      {
        channel: 'facebook', action: 'prepare_posts', cadence: { postsPerWeek: 2, split: { static: 2, carousel: 0, reel: 0, text: 0 } }, focus: 'answer_questions', evidence: 'comments',
        job: 'On Facebook, I’ll answer the questions people have about visiting.',
        reason: 'At {number}, the comments are a good place to learn what people need before making a trip.',
      },
    ],
    ownerTask: null,
  }
  const fromClaude = await makeRecommendation(setup, async (_system, user, _kit, _max, format) => {
    assert.ok(format)
    assert.deepEqual(JSON.parse(user).channels.map(item => item.channel), ['instagram', 'facebook'])
    return JSON.stringify(action)
  })
  const described = recommendationMessage(setup, fromClaude)
  assert.equal(described, action.plans.map((plan, index) => plan.job + ' ' + plan.reason.replace('{number}',
    index === 0 ? '9 comments per post' : '16 comments per post')).join('\n\n'))
  const fromFallback = recommendationMessage(setup, fallbackRecommendation(setup))
  assert.match(fromFallback, /Instagram/)
  assert.match(fromFallback, /Facebook/)
  assert.notEqual(fromFallback, described)
  assert.throws(() => validateRecommendation(setup, { ...action, website: 'Rewrite the homepage.' }))
  assert.throws(() => validateRecommendation(setup, { ...action, plans: [action.plans[0]] }))
  assert.throws(() => validateRecommendation(setup, { ...action, plans: [
    action.plans[0], { ...action.plans[1], evidence: 'views' },
  ] }))
  assert.throws(() => validateRecommendation(setup, { ...action, plans: [
    action.plans[0], { ...action.plans[1], reason: 'With 99 sales, we can fill the remaining seats using social.' },
  ] }))
  assert.throws(() => validateRecommendation(setup, { ...action, plans: [
    action.plans[0], { ...action.plans[1], job: 'We’ll leverage Facebook to unlock more bookings.' },
  ] }))
  assert.throws(() => validateRecommendation(setup, { ...action, ownerTask: 'add_instagram_booking_link' }))
  const tasksAllowed = {
    ...setup, facts: pageFacts('<a href="/reservations">Book now</a>', new URL('https://cafe.example')),
  }
  assert.equal(validateRecommendation(tasksAllowed, { ...action, ownerTask: 'add_instagram_booking_link' }).ownerTask,
    'add_instagram_booking_link')
  assert.throws(() => validateRecommendation({
    ...tasksAllowed, baseline: { ...tasksAllowed.baseline, bioLink: 'https://cafe.example/reservations' },
  }, { ...action, ownerTask: 'add_instagram_booking_link' }))
})

test('an unmeasured channel gets a scoped recommendation with an explicit gap', () => {
  const setup = {
    instagram: 'testcafe', baseline: { type: 'public', comments: 9 },
    facts: [{ type: 'Account', platform: 'linkedin', value: 'https://www.linkedin.com/company/testcafe' }],
  }
  const fallback = fallbackRecommendation(setup)
  assert.equal(fallback.plans[1].channel, 'linkedin')
  assert.equal(fallback.plans[1].evidence, 'unmeasured')
  assert.match(recommendationMessage(setup, fallback), /LinkedIn.*don’t have reliable numbers/)
  assert.deepEqual(fallbackRecommendation({ ...setup, approvedChannels: ['linkedin'] }).plans.map(plan => plan.channel), ['linkedin'])
})

test('setup progress includes every checkpoint and month estimates come from elapsed live runtime', () => {
  assert.deepEqual(onboardingSteps.map(([id]) => id),
    ['research', 'findings', 'goal', 'scope', 'photos', 'look', 'brand_kit', 'connect', 'prepare_month', 'approve_month'])
  assert.equal(setupProgressFor({ stage: 'kit_review' }).id, 'scope')
  assert.match(setupProgressFor({ stage: 'kit_review' }).next, /channels, posts per week, formats, competitors, autopilot/)
  const kit = setupProgressFor({ stage: 'kit_review', onboardingStep: 'brand_kit' })
  assert.equal(kit.label, BRAND_KIT_NAME)
  assert.equal(kit.number, 7)
  assert.equal(kit.total, 10)
  assert.equal(setupProgressFor({ stage: 'ready', onboardingStep: 'connect', firstMonthReadyAt: 'ready' }).number, 10)
  assert.equal(monthWaitCopy(), null)
  assert.equal(monthWaitCopy({ source: 'fixture', startedAt: '2026-12-01T11:00:00Z', readyAt: '2026-12-01T11:15:00Z' }), null)
  assert.equal(monthWaitCopy({ source: 'live_preview', startedAt: '2026-12-01T11:00:00Z', readyAt: '2026-12-01T11:15:00Z' }),
    'The last full month took about 15 minutes to prepare.')
})

test('an owner may take the closer signal without changing their goal', async () => {
  const chat = await localChat()
  try {
    const { brandId } = await chat.start({ website: 'https://northline.example', instagram: '@northline' })
    await chat.step(brandId)
    await chat.say({ brandId, requestId: randomUUID(), body: 'Get more repair bookings. Track Instagram followers for now.' })
    await chat.step(brandId)
    await chat.say({ brandId, requestId: randomUUID(), body: 'Let’s use comments.' })
    await chat.step(brandId)
    const { setup } = await chat.read(brandId)
    assert.equal(setup.goal, 'Get more repair bookings')
    assert.equal(setup.goalSignal.metric, 'comments')
    assert.equal(setup.goalSignal.startingValue, 3)
    assert.equal(setup.goalSignal.proxyFor, 'bookings')
    assert.equal(setup.goalSignal.sourceType, 'public')
  } finally { await chat.db.close() }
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

test('monthly owner budget permits multiple brands and rejects duplicate reservations', async () => {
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
    assert.equal(await reserve(second, randomUUID(), 'claude', 801_000), true)
    assert.equal(await reserve(first, large, 'claude', 4_200_000), false)
    assert.equal(await reserve(second, randomUUID(), 'fal', 4_000_000), true)
    assert.equal(await reserve(first, randomUUID(), 'fal', 1), true)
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

test('public channel research reuses the account parser and records a capped run and confirmed cost', async t => {
  const previous = process.env.APIFY_TOKEN
  process.env.APIFY_TOKEN = 'local-test-placeholder'
  t.after(() => {
    if (previous === undefined) delete process.env.APIFY_TOKEN
    else process.env.APIFY_TOKEN = previous
  })
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url: String(url), init })
    return requests.length === 1
      ? Response.json({ data: {
        id: 'fixtureRun1', status: 'SUCCEEDED', defaultDatasetId: 'fixtureData1', usageTotalUsd: 0.045,
      } })
      : Response.json([{ url: 'https://www.facebook.com/northline/posts/123', time: date, comments: 7 }])
  })
  const charges = []
  const providers = chatProviders(async (name, args) => {
    charges.push({ name, args })
    return true
  }, { brandId: 'fixture-brand', id: null }, async () => {})
  const posts = await providers.publicPosts('facebook', 'https://www.facebook.com/northline')
  assert.equal(posts[0].comments, 7)
  assert.match(requests[0].url, /facebook-posts-scraper\/runs\?.*maxTotalChargeUsd=0.15/)
  assert.deepEqual(charges.map(charge => charge.name), ['reserve_chat_spend', 'note_chat_apify_run', 'settle_chat_spend'])
  assert.equal(charges[1].args.p_provider_run, 'fixtureRun1')
  assert.equal(charges[2].args.p_actual, 45_000)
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

test('a reply that fails the check names the field and the allowed values, so one retry can fix it', () => {
  const wrong = JSON.stringify({ turnJson: JSON.stringify({ action: 'change_scope', changes: {
    channels: [{ action: 'set', channel: 'whatsapp', postsPerWeek: 2, split: null }],
    competitors: null, promote: null, avoid: null, autopilot: null, evergreenContinuity: null,
  } }) })
  let problem = null
  try { parseOwnerTurn(wrong) } catch (error) { problem = turnProblem(error) }
  assert.match(problem, /changes\.channels\.0\.channel/)
  assert.match(problem, /whatsapp_status/)
  assert.equal(turnProblem(new Error('Credit balance is too low')), null)
  const goal = parseOwnerTurn(JSON.stringify({ turnJson: JSON.stringify({ action: 'set_goal', goal: 'More app installs', metric: 'installs', proxyFor: 'traffic' }) }))
  assert.deepEqual(goal, { action: 'set_goal', goal: 'More app installs', metric: null, proxyFor: null })
})
