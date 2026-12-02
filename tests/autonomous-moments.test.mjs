import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
const { brandMarket, eligibleMoments, momentItems, runMoments } = await import('../src/lib/moments/agent.ts')
const { calendarMoments } = await import('../src/lib/moments/sources.ts')
const { acceptAgentItem } = await import('../src/lib/agents/accept.ts')
const now = new Date('2027-01-15T02:17:00Z')
const brand = { id:'audio', brandInfo:{name:'Headphone shop',industry:'Audio',coreProducts:['Headphones'],primaryAudiences:['Indian music listeners'],platforms:['Instagram']} }
const score = (id, angle = 'Set up headphones to listen to a match without disturbing the room.') =>
  ({id,fit:5,timing:5,risk:1,crowding:3,reason:'The product is used for listening.',angle})

test('calendar source for an Indian headphone brand produces a cricket concept with no protected names', async t => {
  assert.equal(brandMarket(brand),'india')
  const source = await calendarMoments.list('india','2027-01-15','2027-02-26')
  const forbidden = { ...source[0], id:'mourning', date:'2027-02-04', riskTags:['tragedy'] }
  const old = { ...source[0], id:'old', date:'2027-01-02' }
  const candidates = eligibleMoments([...source,forbidden,old],now)
  assert.ok(candidates.every(m => m.date > '2027-01-15' && !['old','mourning'].includes(m.id)))
  process.env.SCALEWAY_API_KEY = 'test'
  t.mock.method(globalThis,'fetch',async (_,options)=>{
    const request = JSON.parse(options.body)
    const { dates } = JSON.parse(request.messages.at(-1).content)
    assert.ok(!dates.some(m => ['old','mourning'].includes(m.id)))
    const cricket = dates.find(item=>item.name==='A big cricket match')
    const content = JSON.stringify({scores:[score(cricket.id),score('mourning')]})
    return Response.json({choices:[{message:{content}}]})
  })
  const {items} = await runMoments(brand,now,{list:async()=>[...source,forbidden,old]})
  assert.equal(items.length,1)
  assert.equal(items[0].moment.name,'A big cricket match')
  assert.match(items[0].moment.angle,/headphones/)
  assert.ok(!JSON.stringify(items[0].summary).includes('Champions Trophy'))
  const accepted = acceptAgentItem({...brand,calendar:[],agentItems:items},items[0].id,now)
  assert.equal(accepted.doc.calendar[0].momentContext.date,'2027-02-14')
  assert.equal(accepted.doc.calendar[0].ownerFacts,undefined)
  assert.equal(acceptAgentItem(accepted.doc,items[0].id,now).postId,accepted.postId)
})

test('suggestions have a weekly cap and reject event marks, logos and off-window dates', async () => {
  const source = await calendarMoments.list('india','2027-01-15','2027-02-26')
  const seed = eligibleMoments(source,now).find(m=>m.name.includes('cricket'))
  const candidates = Array.from({length:6},(_,i)=>({...seed,id:'event'+i}))
  const scores = candidates.map(m=>score(m.id))
  scores[0].angle = 'Add the official logo.'
  scores[1].angle = 'Listen to the Champions Trophy.'
  assert.equal(momentItems(candidates,scores,[],now).length,3)
  const old = momentItems(candidates,scores,[],now).slice(0,2)
  const remaining = momentItems(candidates,scores,old,now)
  assert.equal(remaining.length,1)
  assert.equal(momentItems(candidates,scores,[...old,...remaining],now).length,0)
})
