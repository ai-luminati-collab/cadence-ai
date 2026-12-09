import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { completeBriefs, thinBriefs } from './helpers/question-briefs.mjs'
const { assessPost, selectQuestions, requiredFacts } = await import('../src/lib/required-facts.ts')
const evidence = (type, values) => Object.fromEntries(requiredFacts[type].map((key, index) => [key, values[index]]))
for (const [type, text, ...facts] of completeBriefs) {
  test('complete brief asks nothing: ' + text, () => {
    assert.deepEqual(selectQuestions({ type, evidence: evidence(type, facts), questions: {} }, [text], true),
      { needsDetails: false, questions: [] })
  })
}
for (const [type, text, facts, missing, question] of thinBriefs) {
  test('thin brief asks only for ' + missing, () => {
    const questions = Object.fromEntries(requiredFacts[type].map(key => [key, key === missing ? question : 'Extra question?']))
    assert.deepEqual(selectQuestions({ type, evidence: evidence(type, facts), questions }, [text], true),
      { needsDetails: true, questions: [question] })
  })
}
test('an explicit WhatsApp number covers booking even if the model overlooks it', () => {
  const [type, text, ...facts] = completeBriefs[0]
  facts[3] = ''
  assert.deepEqual(selectQuestions({ type, evidence: evidence(type, facts), questions: { 'how to join': 'How can I join?' } }, [text], true),
    { needsDetails: false, questions: [] })
})

test('the review can recognize fully specified service hours even when first classified as an announcement', async t => {
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const system = JSON.parse(options.body).messages[0].content
    const data = system.includes('routine change to booking')
      ? { type: 'service', evidence: { service: 'bike fitting', where: 'Bristol' }, questions: {} }
      : { type: 'announcement', evidence: { change: 'opens Sundays', when: 'Sundays' }, questions: { audience: 'Who can book?' } }
    return Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] })
  })
  const prior = process.env.SCALEWAY_API_KEY
  process.env.SCALEWAY_API_KEY = 'test'
  t.after(() => {
    if (prior === undefined) delete process.env.SCALEWAY_API_KEY
    else process.env.SCALEWAY_API_KEY = prior
  })
  const actual = await assessPost({
    ownerFacts: [{ source: 'brief', text: 'Our Bristol bike fitting service now opens Sundays. Reserve on our website.' }],
  }, [], true)
  assert.deepEqual(actual, { needsDetails: false, questions: [], missingFacts: [] })
})

test('a supplied calendar window answers when without requiring an exact date or hour', () => {
  const text = 'Starting September, co-op members can collect orders at the new counter.'
  const data = { type: 'announcement', evidence: { change: 'collect orders at the new counter', audience: 'co-op members' },
    questions: { when: 'On which day in September?' } }
  assert.deepEqual(selectQuestions(data, [text], true), { needsDetails: false, questions: [] })
  const change = 'co-op members can collect orders at the new counter.'
  data.questions.when = 'When does the change take effect?'
  assert.deepEqual(selectQuestions(data, ['From today, ' + change], true), { needsDetails: false, questions: [] })
  assert.deepEqual(selectQuestions(data, [change + ' Please publish a post today.'], true),
    { needsDetails: true, questions: ['When does the change take effect?'] })
})

test('language detection uses only the original brief and guides the final question', async t => {
  const brief = 'Hacemos bike fitting en Sevilla.'
  const prior = process.env.SCALEWAY_API_KEY
  process.env.SCALEWAY_API_KEY = 'test'
  t.after(() => {
    if (prior === undefined) delete process.env.SCALEWAY_API_KEY
    else process.env.SCALEWAY_API_KEY = prior
  })
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const { messages } = JSON.parse(options.body)
    const [system, user] = messages.map(message => message.content)
    let data = { type: 'service', evidence: { service: 'bike fitting', where: 'Sevilla' },
      questions: { 'contact or booking': 'How can customers book?' } }
    if (system.startsWith('Identify the language')) {
      assert.equal(user, brief)
      data = { language: 'Spanish mixed with English, Latin script' }
    } else if (system.startsWith('Use the owner’s language')) {
      assert.match(user, /^Owner language and script: Spanish mixed with English, Latin script/)
      data = { questions: { 'contact or booking': '¿Cómo reservamos el bike fitting?' } }
    }
    return Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] })
  })
  assert.deepEqual(await assessPost({ ownerFacts: [{ source: 'brief', text: brief }] }, ['UK parent brand'], true),
    { needsDetails: true, questions: ['¿Cómo reservamos el bike fitting?'], missingFacts: ['contact or booking'] })
})

test('a program launch asks about price, start date and joining, but skips known facts in replies', async t => {
  process.env.SCALEWAY_API_KEY = 'test'
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const [system, user] = JSON.parse(options.body).messages.map(message => message.content)
    const data = system.includes('Identify the language') ? { language: 'English, Latin script' } :
      system.startsWith('Use the owner’s language') ? { questions: {} } :
        { type: 'program', evidence: { program: 'HIIT batch', 'start date': '6am' }, questions: {} }
    assert.ok(user)
    return Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] })
  })
  const fact = (text, source = 'brief') => ({ text, source })
  const brief = fact('post for our new 6am HIIT batch')
  const result = await assessPost({ ownerFacts: [brief] }, [], true)
  assert.deepEqual(result.missingFacts, ['price','start date','how to join'])
  assert.deepEqual(result.questions, ['How much does it cost?', 'What date does it start?', 'How can someone join?'])
  const partial = await assessPost({ ownerFacts: [brief, fact('It costs Rs 800.', 'answer')] }, [], true)
  assert.deepEqual(partial.missingFacts, ['start date','how to join'])
  const complete = await assessPost({ ownerFacts: [brief, fact('It costs Rs 800.', 'answer'), fact('Starts Monday. Book on our website.', 'answer')] }, [], true)
  assert.deepEqual(complete, { needsDetails: false, questions: [], missingFacts: [] })
  const automatic = await assessPost({ ownerFacts: [brief] }, [], false)
  assert.deepEqual(automatic, { needsDetails: true, questions: [], missingFacts: ['price','start date','how to join'] })
})

test('a promotion hold uses affected orders already named in the alert', async t => {
  process.env.SCALEWAY_API_KEY = 'test'
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const [system, user] = JSON.parse(options.body).messages.map(message => message.content)
    if (system.startsWith('Use the owner’s language')) assert.ok(!user.includes('affected customers'))
    const data = system.includes('Identify the language') ? { language: 'English' } :
      { type: 'service_update', evidence: { problem: 'orders are late' }, questions: {} }
    return Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] })
  })
  const result = await assessPost({ ownerFacts: [{ text: 'Do 20% off this weekend.', source: 'brief' }],
    operationalAlerts: ['62 wholesale orders are late.'] }, [], true)
  assert.deepEqual(result.missingFacts, ['resolution timing'])
  assert.deepEqual(result.questions, ['When do you expect the issue to be resolved?'])
})

test('automatic missing facts stay held and appear by name in the FYI', async () => {
  const { getVerificationStatus, computePostTextFingerprint } = await import('../src/lib/verification-status.ts')
  const { buildMorningReport } = await import('../src/lib/agents/report.ts')
  const post = { id: 'batch', topic: 'New class', needsDetails: true, automaticMissingFacts: ['price','start date'],
    outerCaption: 'A new class.', stage2Ready: true }
  post.verificationReport = {status:'passed',passed:true,modelUsed:'test',checkedTextHash:computePostTextFingerprint(post),issues:[]}
  assert.equal(getVerificationStatus(post),'blocked')
  const report = buildMorningReport({calendar:[post]},new Date('2027-01-01T00:00Z'))
  assert.match(report.reportLines[0].text,/missing: price, start date/)
  assert.equal(getVerificationStatus({...post,automaticMissingFacts:[]}),'passed')
})

test('a post BLANC planned on an evergreen topic asks no launch, price or date questions', async t => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => { calls++; return Response.json({ choices: [{ message: { content: '{}' } }] }) })
  for (const topic of ['Your screen stays private on your Mac', 'How Gist reads a page in one second', 'Three habits of focused teams']) {
    assert.deepEqual(await assessPost({ topic, pillar: 'Trust' }, ['Gist'], true), { needsDetails: false, questions: [], missingFacts: [] }, topic)
  }
  assert.equal(calls, 0, 'no model call for evergreen planned posts')
  // Time-bound planned topics still go through the check.
  await assessPost({ topic: 'Launching Gist Pro this week', pillar: 'Launch' }, ['Gist'], false)
  assert.ok(calls > 0, 'a launch topic is still checked')
})
