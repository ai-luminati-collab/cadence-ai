import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { completeBriefs, thinBriefs } from './helpers/question-briefs.mjs'
const { selectQuestions, requiredFacts } = await import('../src/lib/required-facts.ts')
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
