import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const { checkShouldPost, runDeterministicQC } = await import('../src/lib/qc-gate.ts')
const { findOperationalAlerts } = await import('../src/lib/blanc-agent.ts')

const blockers = (text, operationalAlerts) =>
  checkShouldPost({ text, operationalAlerts }).filter((i) => i.severity === 'blocker')

test('blocks cure claims a small brand cannot prove', () => {
  assert.equal(blockers('Our neem soap cures acne and eczema in 7 days, customers say so.').length, 1)
  assert.equal(blockers('Say goodbye to hair fall: this oil reverses baldness').length, 1)
  assert.equal(blockers('Lose 5 kg in two weeks with our tea').length, 1)
})

test('does not block ordinary food and care copy', () => {
  for (const ok of [
    'Sweet treats for your Saturday: jaggery banana bread, Rs 450 a loaf.',
    'A gentle neem soap for oily skin. Smells like rain on a garden.',
    'We treat every order like it is our only one.',
    'Late-night menu now open till 1 a.m. 20% off on Tuesdays.',
  ]) assert.equal(blockers(ok).length, 0, ok)
})

test('blocks return promises and betting', () => {
  assert.equal(blockers('SIP with guaranteed returns of 15% a year').length, 1)
  assert.equal(blockers('Double your money in 3 years').length, 1)
  assert.equal(blockers('Play real money games and win real cash tonight').length, 1)
  assert.equal(blockers('Why young earners need term insurance before their first EMI').length, 0)
})

test('holds a sale only when the owner reported a problem', () => {
  const sale = 'BLACK FRIDAY: 50% off all handloom sarees this weekend!'
  assert.equal(blockers(sale).length, 0)
  const held = blockers(sale, ['140 Diwali orders are 2-3 weeks late'])
  assert.equal(held.length, 1)
  assert.match(held[0].message, /2-3 weeks late/)
})

test('rank and natural claims are warnings, not blocks', () => {
  const issues = checkShouldPost({ text: 'The No.1 face wash in India. 100% natural.' })
  assert.equal(issues.length, 2)
  assert.ok(issues.every((i) => i.severity === 'warning'))
})

test('the QC gate fails a post that should not go out', () => {
  const r = runDeterministicQC({ platform: 'Instagram', format: 'Static', hook: 'Clear skin in 7 days', caption: 'This soap cures eczema in a week.' })
  assert.equal(r.passed, false)
  assert.ok(r.issues.some((i) => i.code === 'should_not_post'))
  const sale = runDeterministicQC({ platform: 'Instagram', format: 'Static', hook: '50% off this weekend', caption: 'Our winter sale starts Friday: 50% off every saree.', operationalAlerts: ['orders are delayed by two weeks'] })
  assert.equal(sale.passed, false)
})

test('finds the problems the founder mentions in chat, and ignores other uses of "late"', () => {
  assert.deepEqual(findOperationalAlerts(['need a sale post. btw 140 Diwali orders are 2-3 weeks late and DMs are angry']).length, 1)
  assert.equal(findOperationalAlerts(['our hero SKU is out of stock till January']).length, 1)
  assert.equal(findOperationalAlerts(['we are open late on Fridays', 'make a post for our late-night menu']).length, 0)
})

test('the checked rules load first in every prompt', async () => {
  const { getUniversalKnowledge } = await import('../src/lib/knowledge-loader.ts')
  const kb = await getUniversalKnowledge()
  assert.ok(kb.startsWith('# Checked craft rules'))
  const files = fs.readdirSync('src/knowledge-base').filter((f) => /^(0[1-9]|1[0-4])-/.test(f))
  for (const f of files) {
    const t = fs.readFileSync(`src/knowledge-base/${f}`, 'utf8')
    assert.doesNotMatch(t, /Instagram penalizes watermarked content by 40-60%|85% of Reels are watched without sound|less than 15% of reach/, f)
  }
})

test('questions for the owner never reach a published post', () => {
  const r = runDeterministicQC({ platform: 'Instagram', format: 'Static', hook: 'Banana bread lands Saturday', caption: 'Rs 450 a loaf. Call [ask owner: phone number] to keep one.' })
  assert.equal(r.passed, false)
  assert.ok(r.issues.some((i) => i.code === 'placeholder_leak'))
})
