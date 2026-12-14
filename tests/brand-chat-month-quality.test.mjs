import test from 'node:test'
import assert from 'node:assert/strict'

const kit = { version: 'kit', sections: [{ name: 'Facts', items: [{ id: 'item', title: 'Coffee', detail: 'YB-04', evidence: ['kit-proof'] }] }],
  evidence: [{ id: 'kit-proof', quote: 'YB-04, Ratnagiri Estate', source: 'website' }] }
const brief = { pillar: 'Single estate', audience: 'Home brewers', hook: 'The estate on the bag', proof: ['kit-proof'], cta: 'Order a bag', visual: 'Designed graphic' }
const post = { id: 'draft', date: '2026-12-17', platform: 'Instagram', format: 'Static', topic: 'Estate coffee', conceptSummary: 'Weekend brew',
  chatMonth: { sessionId: 'month', evidence: [], reviewFlags: [], brief } }
const draft = (caption) => JSON.stringify({ topic: 'Estate', concept: 'Estate spotlight', headline: 'YB-04', body: 'Ratnagiri Estate',
  caption, carousel: [], evidence: ['E1'], flags: [], missingQuestion: null })
const pass = JSON.stringify({ compliance: { passed: true, reason: 'Sourced', missingQuestion: null, flags: [] }, craft: { passed: true, note: '' } })

test('markets come from the brand domain first, then the owner time zone', async () => {
  const { chatMarkets } = await import('../src/lib/brand-chat/month-moments.ts')
  assert.deepEqual(chatMarkets({ website: 'https://bombayisland.in', timeZone: 'Asia/Kolkata' }), ['india'])
  assert.deepEqual(chatMarkets({ website: 'https://shop.example.co.uk', timeZone: 'Europe/London' }), ['uk'])
  assert.deepEqual(chatMarkets({ website: 'https://readthegist.app', timeZone: 'Europe/Berlin' }), ['eu'])
  assert.deepEqual(chatMarkets({ website: 'not a url', timeZone: '' }), [])
})

test('month moments fall in the window or its lead time, skip solemn days and stay dated', async () => {
  const { monthMoments } = await import('../src/lib/brand-chat/month-moments.ts')
  const moments = monthMoments(['india'], '2026-12-20', '2027-01-20')
  assert.ok(moments.length > 0)
  assert.ok(moments.every(moment => moment.date >= '2026-12-20' && moment.date <= '2027-02-10' && moment.tier !== 'solemn'))
  assert.ok(moments.some(moment => /New Year/.test(moment.name)))
  assert.deepEqual(moments.map(moment => moment.date), [...moments.map(moment => moment.date)].sort())
  assert.ok(monthMoments(['global'], '2026-12-20', '2027-01-20').every(moment => moment.type !== 'calendar'))
})

test('the copy gate catches filler patterns before any paid review', async () => {
  const { copyGateNotes } = await import('../src/lib/brand-chat/month.ts')
  assert.deepEqual(copyGateNotes(['Fresh beans from one estate.', 'YB-04']), [])
  assert.ok(copyGateNotes(['Our beans — roasted weekly.']).some(note => /dash/i.test(note)))
  assert.ok(copyGateNotes(['A game-changer for your mornings.']).length > 0)
})

test('the writer shares the plan brief, rewrites filler for free and lets the craft critic block', async () => {
  const { writeMonthPost } = await import('../src/lib/brand-chat/month.ts')
  const calls = []
  const saved = await writeMonthPost(post, kit, async (system, input, _kit, max, _format, call) => {
    calls.push({ step: call?.step, effort: call?.effort, request: JSON.parse(input), max })
    if (calls.length === 1) return draft('Our beans — roasted weekly.')
    if (calls.length === 2) return draft('Ratnagiri Estate grows YB-04 on red soil. Order a bag for your weekend brew.')
    if (calls.length === 3) return JSON.stringify({ compliance: { passed: true, reason: 'Sourced', missingQuestion: null, flags: [] },
      craft: { passed: false, note: 'Open on the red soil, not the order.' } })
    if (calls.length === 4) return draft('Red soil, slow cherries: YB-04 from Ratnagiri Estate. Order a bag for Sunday.')
    return pass
  })
  assert.deepEqual(calls.map(call => call.step), ['post_write', 'post_write', 'post_review', 'post_write', 'post_review'])
  assert.ok(calls.every(call => call.effort === 'medium'))
  assert.deepEqual(calls[0].request.brief.proof, ['E1'])
  assert.equal(calls[0].request.brief.hook, 'The estate on the bag')
  assert.match(calls[1].request.correction, /dash/i)
  assert.match(calls[3].request.correction, /Creative director: Open on the red soil/)
  assert.equal(saved.productionStatus, 'ready')
  assert.match(saved.outerCaption, /Red soil/)
})

test('a post the critic keeps rejecting fails with a named craft reason, never filler', async () => {
  const { writeMonthPost } = await import('../src/lib/brand-chat/month.ts')
  const { chatFailureDetails } = await import('../src/lib/brand-chat/chat-failure.ts')
  let calls = 0
  const error = await writeMonthPost(post, kit, async () => ++calls % 2 === 1
    ? draft('Ratnagiri Estate grows YB-04. Order a bag.')
    : JSON.stringify({ compliance: { passed: true, reason: 'Sourced', missingQuestion: null, flags: [] }, craft: { passed: false, note: 'Generic.' } }))
    .then(() => null, issue => issue)
  assert.equal(calls, 4)
  assert.equal(chatFailureDetails(error).reason, 'brand_kit_craft')
})

test('the month plan carries a strategy and one brief per slot, with proof mapped to kit ids', async () => {
  const { planMonth } = await import('../src/lib/brand-chat/month.ts')
  const slots = [{ id: 's1', date: '2026-12-20', scheduledFor: '2026-12-20T03:30:00Z', channel: 'instagram', format: 'static' }]
  let seen
  const plan = await planMonth(slots, kit, { goal: 'More sales', timeZone: 'Asia/Kolkata' }, async (system, input, _kit, max, _format, call) => {
    seen = { request: JSON.parse(input), call, max }
    return JSON.stringify({
      strategy: { theme: 'Know your estate', pillars: [{ name: 'Single estate', why: 'Only they roast YB-04', audience: 'Home brewers', proof: ['E1', 'E9'] }],
        moments: [], channelJobs: 'Instagram shows the coffee.' },
      slots: [{ slot: 's1', purpose: 'Discovery', rationale: 'Introduce the estate', idea: 'Estate story', moment: 'Weekend brew',
        pillar: 'Single estate', audience: 'Home brewers', hook: 'Red soil', proof: ['E1'], cta: 'Order a bag', visual: 'Photo of the bag' }],
    })
  }, [], [{ name: 'New Year', date: '2027-01-01', type: 'calendar', tier: 'conditional', categories: [], leadTimeDays: 21 }])
  assert.equal(seen.call.step, 'month_plan')
  assert.equal(seen.request.citations[0].ref, 'E1')
  assert.equal(seen.request.moments[0].name, 'New Year')
  assert.deepEqual(plan.strategy.pillars[0].proof, ['kit-proof'])
  assert.deepEqual(plan.slots.get('s1').brief.proof, ['kit-proof'])
  assert.equal(plan.slots.get('s1').brief.visual, 'Photo of the bag')
})

test('a long month is outlined first, then briefed in parallel parts that each see the whole outline', async () => {
  const { planMonth } = await import('../src/lib/brand-chat/month.ts')
  const slots = Array.from({ length: 20 }, (_, i) => ({ id: 's' + i, date: '2026-12-' + String(10 + i).padStart(2, '0'),
    scheduledFor: '2026-12-10T03:30:00Z', channel: 'instagram', format: 'static' }))
  const row = id => ({ slot: id, purpose: 'Discovery', rationale: 'Why', idea: 'Idea ' + id, moment: 'Moment', pillar: 'Single estate',
    audience: 'Home brewers', hook: 'Hook', proof: ['E1'], cta: 'Order', visual: 'Graphic' })
  const strategy = { theme: 'Know your estate', pillars: [{ name: 'Single estate', why: 'Only they roast it', audience: 'Home brewers', proof: ['E1'] }],
    moments: [], channelJobs: 'Instagram shows the coffee.' }
  const calls = []
  const plan = await planMonth(slots, kit, { goal: 'More sales' }, async (system, input, _kit, max, _format, call) => {
    const request = JSON.parse(input)
    calls.push({ request, call, max })
    return JSON.stringify(call.step === 'month_outline'
      ? { strategy, outline: request.slots.map(item => ({ slot: item.slot, idea: 'Idea ' + item.slot, pillar: 'Single estate' })) }
      : { slots: request.slots.map(item => row(item.slot)) })
  })
  assert.deepEqual(calls.map(call => [call.call.step, call.request.slots.length]), [['month_outline', 20], ['month_plan_part', 12], ['month_plan_part', 8]])
  assert.ok(calls.slice(1).every(call => call.request.outline.length === 20 && call.request.strategy.theme === 'Know your estate'))
  assert.ok(calls.every(call => call.max <= 3000 + 16 * 420))
  assert.equal(plan.slots.size, 20)
  assert.deepEqual(plan.strategy.pillars[0].proof, ['kit-proof'])
  await assert.rejects(planMonth(slots.slice(0, 3), kit, { goal: 'More sales' }, async () => JSON.stringify({
    strategy: { theme: 'Theme', pillars: [{ name: 'Pillar', why: 'Why', audience: 'Owners', proof: [] }], moments: [], channelJobs: '' },
    slots: [row('s0'), row('s1')] })), /did not plan every slot/)
})

test('an overlong model field is clipped instead of failing the month, and the model still sees the limit', async () => {
  const { planMonth, writeMonthPost } = await import('../src/lib/brand-chat/month.ts')
  const slots = [{ id: 's1', date: '2026-12-20', scheduledFor: '2026-12-20T03:30:00Z', channel: 'instagram', format: 'static' }]
  let format
  const plan = await planMonth(slots, kit, { goal: 'More sales' }, async (_system, _input, _kit, _max, given) => {
    format = given
    return JSON.stringify({
      strategy: { theme: 'Know your estate', pillars: Array.from({ length: 7 }, (_, i) => ({ name: 'Pillar ' + i, why: 'Why', audience: 'Owners', proof: [] })),
        moments: [], channelJobs: '' },
      slots: [{ slot: 's1', purpose: 'Discovery', rationale: 'Introduce the estate', idea: 'Estate story', moment: 'Weekend brew',
        pillar: 'Single estate', audience: '', hook: 'word '.repeat(80), proof: ['E1'], cta: '', visual: 'Photo of the bag' }],
    })
  })
  assert.equal(format.type, 'json_schema')
  assert.match(JSON.stringify(format.schema), /maxLength/)
  const brief = plan.slots.get('s1').brief
  assert.ok(brief.hook.length <= 200 && brief.hook.endsWith('…'))
  assert.equal(brief.cta, '')
  assert.equal(plan.strategy.pillars.length, 5)
  let calls = 0
  const saved = await writeMonthPost(post, kit, async () => ++calls % 2 === 1
    ? draft('Ratnagiri Estate grows YB-04 on red soil. Order a bag for Sunday.')
    : JSON.stringify({ compliance: { passed: true, reason: 'x'.repeat(400), missingQuestion: null, flags: [] },
      craft: { passed: calls > 2, note: calls > 2 ? '' : 'Say more about the soil. '.repeat(30) } }))
  assert.equal(saved.productionStatus, 'ready')
  assert.equal(calls, 4)
})
