import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'

const { learningReview, median } = await import('../src/lib/agents/learning.ts')
const { addAgentItems, undoAgentItem } = await import('../src/lib/agents/state.ts')
const { agentBudget, reserveAutomaticModelCall } = await import('../src/lib/agents/ai-budget.ts')
const { agentWindow, runDueAgents } = await import('../src/lib/agents/scheduler.ts')
const now = new Date('2026-04-20T05:10:00Z')

const post = (id, date, value, format = 'Static', platform = 'Instagram') => ({
  id, date, platform, format, publishStatus: 'published',
  performanceMetrics: { likes: value, availableMetrics: ['likes'] },
})
const baseline = [
  post('a','2026-04-01',9), post('b','2026-04-02',10), post('c','2026-04-03',11),
  post('d','2026-04-04',10), post('e','2026-04-05',10),
]

test('weekly learnings use each brand format and platform, with inclusive thresholds', () => {
  assert.equal(median([1,9,3,7]),5)
  const carousel = ['01','02','03','04'].map(day => post('reel'+day,'2026-04-'+day,900,'Carousel'))
  const facebook = ['01','02','03','04'].map(day => post('fb'+day,'2026-04-'+day,600,'Static','Facebook'))
  for (const [value, outcome] of [[25,'winner'], [4,'loser'], [24,null], [5,null]]) {
    const newest = post('latest','2026-04-18',value)
    const first = learningReview({ calendar: [...baseline, ...carousel, ...facebook, newest], editEvents: [] }, now)
    assert.equal(first.items[0]?.evidence.result ?? null,outcome)
    if (outcome) assert.equal(first.items[0].evidence.median,10)
    const second = learningReview({ calendar: [...baseline.map(p => ({...p, performanceMetrics:{likes:1000}})),newest], editEvents: [] }, now)
    assert.notEqual(second.items[0]?.evidence.median, first.items[0]?.evidence.median)
  }
})

test('retains a rolling median of ten format posts and skips unavailable metrics', () => {
  const calendar = Array.from({length:12}, (_,i)=>post(String(i),'2026-04-'+String(i+1).padStart(2,'0'),i+1))
  const brand = {calendar, editEvents:[]}
  const result = learningReview(brand,now)
  assert.deepEqual(result.change(brand).metricBaselines[0].metrics,{likes:{median:7.5,count:10}})
})

test('owner edits are recorded and undo removes only that learning while retaining the log', () => {
  const brand = {calendar:baseline, editEvents:[{id:'one',postId:'a',timestamp:now.toISOString(),fieldName:'caption',format:'Static',originalText:'Before',editedText:'After'}]}
  const outcome = learningReview(brand,now)
  assert.deepEqual(outcome.items[0].edit,{before:'Before',after:'After'})
  const withLearning = addAgentItems(brand,outcome.items)
  const undone = undoAgentItem(withLearning,outcome.items[0].id,now.toISOString())
  assert.equal(undone.agentItems[0].undoneAt,now.toISOString())
  assert.deepEqual(undone.calendar,brand.calendar)
  assert.equal(addAgentItems(undone,outcome.items),undone)
  assert.match(learningReview({...brand,calendar:baseline.slice(0,4)},now).summary,/Not enough posts yet/)
  assert.deepEqual(learningReview({...brand,calendar:baseline.slice(0,4)},now).items,[])
})

test('weekly jobs use one window and a missing migration disables the agent route', async () => {
  assert.equal(agentWindow({frequency:'weekly',hour:5},now),'2026-04-20')
  assert.equal(agentWindow({frequency:'weekly',hour:5},new Date('2026-04-20T04:59:00Z')),null)
  assert.deepEqual(await runDueAgents({
    from(table) {
      assert.equal(table,'agent_runs')
      return {select:()=>({limit:async()=>({error:{code:'PGRST205'}})})}
    },
  },now), {enabled:false, ran:0})
})

test('automatic paid calls stop when the shared allowance cannot be reserved', async () => {
  let reserved = 0
  const context = {exhausted:false,reserve:async value=>{reserved+=value;return false}}
  await agentBudget.run(context,async()=>{
    await assert.rejects(reserveAutomaticModelCall('scaleway','qwen3-235b-a22b-instruct-2507',100,8000),/daily AI budget/)
    assert.ok(reserved>0)
    assert.equal(context.exhausted,true)
    const previous = reserved
    await assert.rejects(reserveAutomaticModelCall('scaleway','qwen3-235b-a22b-instruct-2507',100,8000))
    assert.equal(reserved,previous)
  })
})
