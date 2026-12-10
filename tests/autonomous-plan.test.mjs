import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'

const { applyPlan } = await import('../src/lib/agents/plan.ts')
const { undoAgentItem } = await import('../src/lib/agents/state.ts')
const date = new Date('2026-05-04T06:00:00Z')
const post = (id, day, extra = {}) => ({
  id, date:'2026-05-' + day, platform:'Instagram', format:'Carousel', topic:id, pillar:'Example', ...extra,
})
const approved = post('approved','05',{stage1Approved:true})
const scheduled = post('scheduled','07')
const open = post('draft','09')
const brand = { id:'brand', calendar:[approved,scheduled,open] }
const locks = new Set(['scheduled'])
const move = (before, day, reason = 'Moved to fit the approved plan.') => ({
  before, after:{...before,date:'2026-05-'+day}, reason,
})

test('planning protects approvals, locked posts, changes from another tab and duplicate dates', () => {
  const output = applyPlan(brand,[
    move(approved,'06'), move(scheduled,'08'), move(open,'07'), move(open,'10',''), move(open,'21'),
    move({...open,topic:'A stale snapshot'},'10'), move(open,'10'),
    {before:null,after:post('new','10'),reason:'Added a post.'},
  ],locks,date)
  assert.deepEqual(output.calendar,[approved,scheduled,{...open,date:'2026-05-10'}])
  assert.equal(output.agentItems.length,1)
  assert.match(output.agentItems[0].summary,/Moved/)
  assert.deepEqual(undoAgentItem(output,output.agentItems[0].id,date.toISOString(),locks).calendar,brand.calendar)
})

test('undo preserves edits and later approvals, and removes only the added post', () => {
  const newPost = post('added','12',{needsDetails:true,pendingQuestions:[]})
  const planned = applyPlan(brand,[{before:null,after:newPost,reason:'Added a draft.'}],locks,date)
  const id = planned.agentItems[0].id
  assert.equal(planned.calendar.at(-1).needsDetails,true)
  assert.deepEqual(undoAgentItem(planned,id,date.toISOString(),locks).calendar,brand.calendar)
  const changed = {...planned,calendar:planned.calendar.map(p=>p.id==='added'?{...p,stage1Approved:true}:p)}
  assert.equal(undoAgentItem(changed,id,date.toISOString(),locks),null)
  assert.equal(undoAgentItem(planned,id,date.toISOString(),new Set(['added'])),null)
})

test('undo restores removed drafts to their original position and respects occupied slots', () => {
  const unapproved = post('first','06')
  const original = {...brand,calendar:[unapproved,...brand.calendar]}
  const planned = applyPlan(original,[{before:unapproved,after:null,reason:'Removed an unapproved idea.'}],locks,date)
  assert.deepEqual(undoAgentItem(planned,planned.agentItems[0].id,date.toISOString(),locks).calendar,original.calendar)
  const occupied = {...planned,calendar:[...planned.calendar,post('other','06')]}
  assert.equal(undoAgentItem(occupied,planned.agentItems[0].id,date.toISOString(),locks),null)
})

await import('./v1-phase3-voice.test.mjs')
await import('./v1-phase3-weekly-brain.test.mjs')
await import('./v1-phase3-ideas-panel.test.mjs')
