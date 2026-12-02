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
  assert.deepEqual(actual, { needsDetails: false, questions: [] })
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
    { needsDetails: true, questions: ['¿Cómo reservamos el bike fitting?'] })
})
