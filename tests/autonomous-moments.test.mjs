import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
const { brandMarkets, buildMonthlyMenu, runMomentSweep } = await import('../src/lib/moments/agent.ts')
const { marketCalendar, sweepMoments } = await import('../src/lib/moments/sources.ts')
const { chooseMoment, confirmMomentDate, saveMomentAction } = await import('../src/lib/moments/choices.ts')
const { decision, hardSkip, scoreMomentProfiles } = await import('../src/lib/moments/scoring.ts')
const { makeMomentPause, isMomentSchedulePaused, runMomentSafety } = await import('../src/lib/moments/safety.ts')
const { agentWindow } = await import('../src/lib/agents/scheduler.ts')
const now = new Date('2027-01-01T03:17:00Z')
const brand = { id:'audio', brandInfo:{name:'Headphone shop',industry:'Audio',coreProducts:['Headphones'],primaryAudiences:['Indian music listeners'],platforms:['Instagram']} }
const score = { fit:5,timing:5,risk:4,crowding:3,cost:4,reason:'A natural reason to listen.',angle:'Use headphones to listen to the match.',production:'One person with a phone.' }
const event = { name:'Sports final',date:'2027-02-12', type:'event', tier:'high', leadTimeDays:14, source:'https://example.com' }
const seed = (key, moment = event, scores = score) => ({key,moment,score:scores})
const withList = (doc, moments) => ({...doc,moments:{...doc.moments,shortlist:{window:'2027-01',moments}}})
const withMenu = (doc, yearDate = now) => ({...doc,agentItems:[buildMonthlyMenu(doc,yearDate)]})

test('the checked India calendar covers six upcoming menu months and the sweep drops solemn dates', async t => {
  assert.deepEqual(brandMarkets(brand),['india'])
  const candidates = sweepMoments(brandMarkets(brand),now)
  assert.ok(candidates.some(item=>item.name.includes('IPL')))
  assert.ok(marketCalendar(['australia']).some(item=>item.name.includes('Australia Day')))
  process.env.SCALEWAY_API_KEY = 'test'
  t.mock.method(globalThis,'fetch',async (_,options)=>{
    const req=JSON.parse(options.body)
    const {candidates}=JSON.parse(req.messages.at(-1).content)
    assert.ok(candidates.every(candidate=>candidate.facts.includes('Headphones')))
    assert.ok(candidates.every(candidate=>!hardSkip(candidate.moment)))
    return Response.json({choices:[{message:{content:JSON.stringify({scores:candidates.map(({index})=>({index,...score}))})}}]})
  })
  const result = await runMomentSweep(brand,now)
  assert.ok(result.change(brand).moments.shortlist.moments.some(item=>item.moment.name.includes('IPL') && item.score.angle.includes('headphones')))
})

test('monthly menu is capped, shows future dates only and drops hard skips and low risk scores', () => {
  const possible = Array.from({length:7},(_,i)=>seed('match '+i,{...event,name:'Match '+i}))
  const excluded = [seed('old',{...event,date:'2026-02-12'}),seed('solemn',{...event,tier:'solemn'}),
    seed('tragedy',{...event,name:'National tragedy'}),seed('risk',{...event,name:'Risky idea'},{...score,risk:2})]
  const item=buildMonthlyMenu(withList(brand,[...excluded,...possible]),now)
  assert.equal(item.momentMenu.cards.length,5)
  assert.ok(item.momentMenu.cards.every(card=>card.key.startsWith('match') && card.date>now.toISOString().slice(0,10)))
  assert.equal(decision({...score,risk:2}),'skip')
  assert.equal(decision({...score,risk:3}),'join with care')
  assert.equal(agentWindow({hour:1,frequency:'half-year'},new Date('2027-02-01T04:00Z')),null)
  assert.equal(agentWindow({hour:1,frequency:'half-year'},now),'sweep:2027-01')
  assert.equal(agentWindow({hour:2,frequency:'monthly'},now),'menu:2027-01')
})

test('skip and next are remembered for the year and a later-year menu can offer the moment again', () => {
  for(const choice of ['skip','next']) {
    const doc=withMenu(withList(brand,[seed('final')]))
    const item=doc.agentItems[0]
    const result=chooseMoment(doc,item.id,'final',choice,now)
    assert.equal(result.doc.moments.choices.final.choice,choice)
    assert.equal(result.posts.length,0)
    assert.equal(buildMonthlyMenu(result.doc,now),null)
    const next=withList(result.doc,[seed('final',{...event,date:'2028-02-12'})])
    assert.equal(buildMonthlyMenu(next,new Date('2028-01-01T03:00Z')).momentMenu.cards.length,1)
  }
})

test('moving dates stay unconfirmed and a campaign creates two unique slots only after the owner chooses', () => {
  let doc=withMenu(withList(brand,[seed('pending',{...event,date:undefined,dateRule:'Expected in April',confirmBy:'February 2027'})]))
  const item=doc.agentItems[0]
  assert.equal(item.momentMenu.cards[0].date,undefined)
  assert.equal(chooseMoment(doc,item.id,'pending','add',now),null)
  doc=confirmMomentDate(doc,item.id,'pending','2027-04-10',now)
  const result=chooseMoment(doc,item.id,'pending','campaign',now)
  assert.equal(result.posts.length,2)
  assert.equal(new Set(result.posts.map(p=>p.date)).size,2)
  assert.ok(result.posts.every(p=>p.momentContext.date==='2027-04-10' && p.ownerFacts===undefined))
  assert.equal(chooseMoment(result.doc,item.id,'pending','add',now),null)
})

test('a rejected or superseded Moments action cannot report a successful save', async () => {
  const doc = withMenu(withList(brand, [seed('final')]))
  const menu = doc.agentItems[0]
  const rejected = await saveMomentAction(brand.id, menu.id, 'final', { date: '2027-02-22' }, now,
    async (_, update) => {
      assert.equal(update(doc), null)
      return true
    })
  assert.equal(rejected.saved, false)
  const superseded = await saveMomentAction(brand.id, menu.id, 'final', { choice: 'add' }, now,
    async (_, update) => {
      assert.equal(update(doc).calendar.length, 1)
      const newer = chooseMoment(doc, menu.id, 'final', 'skip', now).doc
      assert.equal(update(newer), null)
      return true
    })
  assert.deepEqual(superseded, { saved: false, chosen: undefined })
  const accepted = await saveMomentAction(brand.id, menu.id, 'final', { choice: 'add' }, now, async (_, update) => !!update(doc))
  assert.equal(accepted.saved, true)
  assert.equal(accepted.chosen.posts.length, 1)
})

test('daily news pause respects matched scheduled content and keeps approved informational posts', () => {
  const posts=[{id:'sale',topic:'20% off today'},{id:'honest',topic:'Delivery update after festive delays',stage1Approved:true,outerCaption:'Orders placed during the holiday sale are delayed.'},
    {id:'other',topic:'Holiday sale'}]
  const rows=posts.map(post=>({id:'schedule-'+post.id,post_id:post.id,run_at:'2027-01-02T12:00Z'}))
  const headlines=[{title:'Serious flooding in Mumbai',url:'https://example.com/flooding'}]
  const doc={...brand,calendar:posts}
  const item=makeMomentPause(doc,rows,headlines,[{article:0,posts:['sale','honest']}],now)
  assert.deepEqual(item.momentPause.scheduleIds,['schedule-sale'])
  assert.equal(isMomentSchedulePaused({...doc,agentItems:[item]},'schedule-sale'),true)
  assert.equal(isMomentSchedulePaused({...doc,agentItems:[{...item,momentPause:{...item.momentPause,clearedAt:now.toISOString()}}]},'schedule-sale'),false)
})

test('daily news provider outage leaves schedules untouched', async () => {
  const noDatabase={from(){assert.fail('An outage must not touch schedules')}}
  const result=await runMomentSafety(brand,now,noDatabase,async()=>new Response(null,{status:503}))
  assert.match(result.summary,/No schedules were changed/)
  assert.equal(result.items,undefined)
})

test('a scoring retry keeps completed profiles and retries only a missing profile', async t => {
  process.env.SCALEWAY_API_KEY = 'test'
  const calls = []
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const { candidates } = JSON.parse(JSON.parse(options.body).messages.at(-1).content)
    calls.push(candidates.map(candidate => candidate.facts[0]))
    return Response.json({ choices: [{ message: { content: JSON.stringify({ scores: [{ ...score, index: 0,
      reason: candidates[0].facts[0] }] }) } }] })
  })
  const scores = await scoreMomentProfiles([{ facts: ['Baker'], moment: event }, { facts: ['Gym'], moment: event }])
  assert.deepEqual(calls, [['Baker', 'Gym'], ['Gym']])
  assert.deepEqual(scores.map(result => result.reason), ['Baker', 'Gym'])
})
