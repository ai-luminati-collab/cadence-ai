import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'

const { mergeBrandThreeWay, addPlannedPosts, nextFreeDate } = await import('../src/lib/brand-merge.ts')
const clone = (v) => JSON.parse(JSON.stringify(v))

const brand = () => ({
  id: 'b', brandInfo: { name: 'Gist', tone: ['Direct'] }, claimBank: ['a', 'b'],
  calendar: [{ id: 'p1', topic: 'One', outerCaption: 'x' }, { id: 'p2', topic: 'Two' }, { id: 'p3', topic: 'Three' }],
  agencyTasks: [{ id: 't1', status: 'queued' }], schedules: [{ id: 's', active: false }],
})

test('merge: work from two devices is kept, post by post and field by field', () => {
  const base = brand(), local = clone(base), server = clone(base)
  local.calendar[0].topic = 'One, edited here'
  local.calendar.push({ id: 'p4', topic: 'Added here' })
  server.calendar[0].outerCaption = 'edited there'
  server.calendar[1].publishResults = { linkedin: { status: 'published', at: '2' } }
  server.calendar.push({ id: 'p5', topic: 'Added there' })
  server.agencyTasks[0].status = 'approved'
  const out = mergeBrandThreeWay(base, local, server)
  assert.deepEqual(out.calendar.map((p) => p.id), ['p1', 'p2', 'p3', 'p4', 'p5'])
  assert.equal(out.calendar[0].topic, 'One, edited here')
  assert.equal(out.calendar[0].outerCaption, 'edited there')
  assert.equal(out.calendar[1].publishResults.linkedin.status, 'published')
  assert.equal(out.agencyTasks[0].status, 'approved')
  assert.deepEqual(base, brand(), 'inputs must not change')
})

test('merge: an old tab can never forget that a post is published', () => {
  const base = brand(), local = clone(base), server = clone(base)
  base.calendar[0].publishResults = local.calendar[0].publishResults = { linkedin: { status: 'publishing', at: '1' } }
  server.calendar[0].publishResults = { linkedin: { status: 'published', at: '2' } }
  server.calendar[0].publishStatus = 'published'
  local.calendar[0].topic = 'edited'
  assert.equal(mergeBrandThreeWay(base, local, server).calendar[0].publishResults.linkedin.status, 'published')
  local.calendar[0].publishResults = { linkedin: { status: 'unknown', at: '9' } }
  local.calendar[0].publishStatus = 'draft'
  const out = mergeBrandThreeWay(base, local, server).calendar[0]
  assert.equal(out.publishResults.linkedin.status, 'published')
  assert.equal(out.publishStatus, 'published')
})

test('merge: removed stays removed unless the other side was working on it', () => {
  const base = brand(), local = clone(base), server = clone(base)
  local.calendar = local.calendar.filter((p) => p.id !== 'p2')
  server.calendar = server.calendar.filter((p) => p.id !== 'p3')
  assert.deepEqual(mergeBrandThreeWay(base, local, server).calendar.map((p) => p.id), ['p1'])
  local.calendar.find((p) => p.id === 'p3').topic = 'still working on it'
  assert.deepEqual(mergeBrandThreeWay(base, local, server).calendar.map((p) => p.id), ['p1', 'p3'])
})

test('merge: word lists combine, same field goes to this screen, reports stay whole', () => {
  const base = brand(), local = clone(base), server = clone(base)
  local.claimBank = ['a', 'b', 'mine']; server.claimBank = ['b', 'theirs']
  local.brandInfo.name = 'Here'; server.brandInfo.name = 'There'; server.brandInfo.usp = 'New'
  base.calendar[0].verificationReport = { status: 'passed', issues: [] }
  local.calendar[0].verificationReport = { status: 'stale' }
  server.calendar[0].verificationReport = { status: 'blocked', issues: [1] }
  const out = mergeBrandThreeWay(base, local, server)
  assert.deepEqual(out.claimBank, ['b', 'mine', 'theirs'])
  assert.equal(out.brandInfo.name, 'Here'); assert.equal(out.brandInfo.usp, 'New')
  assert.deepEqual(out.calendar[0].verificationReport, { status: 'stale' })
})

test('expanding the month adds posts and never removes or changes one', () => {
  const existing = [{ id: 'a', date: '2026-12-05', platform: 'LinkedIn', outerCaption: 'done' }, { id: 'b', date: '2026-11-01', platform: 'X' }]
  const planned = [{ id: 'n1', date: '2026-12-05', platform: 'linkedin' }, { id: 'n2', date: '2026-12-05', platform: 'Instagram' }, { id: 'n3', date: '2026-11-30', platform: 'X' }, { id: 'n4', date: '2026-12-09', platform: 'X' }, { id: 'n5', date: '2026-12-09', platform: 'X' }]
  const { calendar, added } = addPlannedPosts(existing, planned, '2026-12-01')
  assert.deepEqual(added.map((p) => p.id), ['n2', 'n4'])
  assert.deepEqual(calendar.slice(0, 2), existing)
  assert.equal(nextFreeDate([{ date: '2026-12-31' }], '2026-12-30'), '2027-01-01')
})
