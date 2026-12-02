import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
const { brandMarkets, buildMonthlyMenu, runMomentSweep, runMomentMenu, momentMenuWaitingForSweep, MOMENTS_THREAD_ID } = await import('../src/lib/moments/agent.ts')
const { marketCalendar, sweepMoments } = await import('../src/lib/moments/sources.ts')
const { chooseMoment, confirmMomentDate, finishMomentPicture, saveMomentAction } = await import('../src/lib/moments/choices.ts')
const { decision, hardSkip, hardSkipReason, scoreMomentProfiles } = await import('../src/lib/moments/scoring.ts')
const { makeMomentPause, isMomentSchedulePaused, runMomentSafety } = await import('../src/lib/moments/safety.ts')
const { agentWindow } = await import('../src/lib/agents/scheduler.ts')
const now = new Date('2027-01-01T03:17:00Z')
const brand = { id:'audio', brandInfo:{name:'Headphone shop',industry:'Audio',coreProducts:['Headphones'],primaryAudiences:['Indian music listeners'],platforms:['Instagram']} }
const score = { fit:5,timing:5,risk:4,crowding:3,cost:4,reason:'A natural reason to listen.',angle:'Use headphones to listen to the match.',production:'One person with a phone.' }
const event = { name:'Detroit Lions final',date:'2027-02-12', type:'event', tier:'high', leadTimeDays:14, source:'https://example.com' }
const seed = (key, moment = event, scores = score) => ({key,moment,score:scores})
const withList = (doc, moments) => ({...doc,moments:{...doc.moments,shortlist:{window:'2027-01',moments}}})
const withMenu = (doc, yearDate = now) => ({...doc,agentItems:[buildMonthlyMenu(doc,yearDate)]})

test('a weak moment is skipped before risk three can make it join with care', () => {
  const borderline = { ...score, fit: 3, timing: 1, risk: 3, crowding: 2, cost: 5 }
  assert.equal(decision(borderline), 'skip')
  assert.equal(decision({ ...borderline, crowding: 3 }), 'join with care')
  assert.equal(decision({ ...score, risk: 2 }), 'skip')
})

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
  const first = await runMomentSweep(brand,now)
  let saved = first.change(brand)
  assert.ok(saved.moments.shortlist.pending.length > 0)
  assert.equal((await runMomentSweep(brand,now)).change(saved), saved, 'stale runs cannot overwrite saved scores')
  const upcoming = { ...saved, moments: { ...saved.moments, shortlist: { ...saved.moments.shortlist,
    pending: [{ moment: event, attempts: 0 }] } } }
  assert.equal(momentMenuWaitingForSweep(upcoming, now), true)
  for (let attempt = 0; saved.moments.shortlist.pending.length && attempt < 20; attempt++) {
    saved = (await runMomentSweep(saved,now)).change(saved)
  }
  assert.equal(saved.moments.shortlist.pending.length, 0)
  assert.equal(saved.moments.shortlist.unavailable, 0)
  assert.equal(momentMenuWaitingForSweep(saved, now), false)
  assert.ok(saved.moments.shortlist.moments.some(item=>item.moment.name.includes('IPL') && item.score.angle.includes('headphones')))
})

test('monthly menu is capped, shows future dates only and drops hard skips and low risk scores', () => {
  const possible = Array.from({length:7},(_,i)=>seed('match '+i,{...event,name:'Detroit Lions match '+i}))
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


test('only complete cards enter a menu and a tagged message is stored once', async () => {
  const withoutProof = seed('unknown', { ...event, name:'Unknown invented event' })
  const withoutSource = seed('unlinked', { ...event, source:'Date without link' })
  const doc = withList(brand, [withoutProof, withoutSource, seed('final')])
  const result = await runMomentMenu(doc, now)
  assert.deepEqual(result.items[0].momentMenu.cards.map(card => card.key), ['final'])
  assert.match(result.items[0].momentMenu.cards[0].proof.source, /^https:/)
  const saved = result.change(doc)
  const repeated = result.change(saved)
  assert.equal(repeated, saved)
  assert.equal(saved.chatThreads[0].id, MOMENTS_THREAD_ID)
  assert.equal(saved.chatThreads[0].messages[0].deskLabel, 'Moments')
  assert.equal(saved.chatThreads[0].messages[0].momentMenuId, result.items[0].id)
})


test('the picture step verifies the final graphic and hands authentic media back to Studio', async () => {
  const { computePostTextFingerprint } = await import('../src/lib/verification-status.ts')
  const { postThreadMessages } = await import('../src/lib/agents/post-thread.ts')
  const draft = { id:'draft', platform:'Instagram', format:'Static', innerCopyHeadline:'A < B',
    innerCopySubcopy:'A checked detail.', outerCaption:'A checked caption.', deliverableMode:'type_editorial',
    verificationReport:{ passed:true, checkedAt:now.toISOString(), issues:[] } }
  let calls = 0
  const verify = async ({ content }) => {
    calls++
    assert.match(content.codeArtboardHtml, /A &lt; B/)
    return { verificationReport: { passed:true, checkedTextHash:computePostTextFingerprint(content) },
      qcReport:{ passed:true, score:9 } }
  }
  const ready = await finishMomentPicture(brand, draft, [], verify)
  assert.equal(ready.momentPicture, 'ready')
  assert.equal(ready.verificationReport.checkedTextHash, computePostTextFingerprint(ready))
  const photo = await finishMomentPicture(brand, { ...draft, deliverableMode:'photo_required' }, [], verify)
  assert.equal(photo.momentPicture, 'needs_media')
  assert.equal(photo.codeArtboardHtml, undefined)
  assert.equal(postThreadMessages(photo, false).find(message => message.visualPostId)?.visualPostId, draft.id)
  const held = { ...draft, automaticMissingFacts:['price'] }
  assert.equal(await finishMomentPicture(brand, held, [], verify), held)
  assert.equal(calls, 1)
})

test('a cause needs saved, ongoing work on the same issue before model scoring', () => {
  const cause = { name: 'Literacy Awareness Month', type: 'awareness' }
  assert.match(hardSkipReason(cause), /no year-round work/)
  assert.equal(hardSkip(cause, ['We sponsor music lessons every week.']), true)
  assert.equal(hardSkip(cause, ['We do not run a year-round literacy program.']), true)
  assert.equal(hardSkip(cause, ['We host a literacy event every year.']), true)
  assert.equal(hardSkip(cause, ['We run a literacy tutoring program every week.']), false)
})

test('the scorer retries each incomplete group twice before asking about each remaining row alone', async t => {
  process.env.SCALEWAY_API_KEY = 'test'
  const calls = []
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const payload = JSON.parse(options.body)
    assert.equal(payload.max_tokens, 8000)
    assert.match(payload.messages[0].content, /3 = a misreading costs a week of comments/)
    const { candidates } = JSON.parse(payload.messages.at(-1).content)
    calls.push(candidates.length)
    const scores = candidates.length > 1 ? [] : [{ ...score, index: 0 }]
    return Response.json({ choices: [{ message: { content: JSON.stringify({ scores }) } }] })
  })
  const scores = await scoreMomentProfiles([{ facts: ['Baker'], moment: event }, { facts: ['Gym'], moment: event }])
  assert.deepEqual(calls, [2, 2, 2, 1, 1])
  assert.ok(scores.every(Boolean))
})

test('the daily news job writes a brand-scoped hold only after the saved brand change', async t => {
  process.env.SCALEWAY_API_KEY = 'test'
  const posts = [{ id:'sale', topic:'Holiday sale', date:'2027-01-02' },
    { id:'info', topic:'Delivery update after festive delays', date:'2027-01-02', stage1Approved:true }]
  const doc = { ...brand, calendar:posts }
  const rows = posts.map(post => ({ id:'scheduled-' + post.id, post_id:post.id, run_at:'2027-01-02T12:00Z' }))
  const writes = []
  const read = { select:()=>read, eq:()=>read, gte:()=>read, order:()=>read, limit:async()=>({ data:rows }) }
  const write = { eq:(key, value)=>{ writes.push([key,value]); return write }, in:async (key,value)=>{ writes.push([key,value]); return {} } }
  const admin = { from(name) {
    assert.equal(name, 'scheduled_posts')
    return { ...read, update(values) { writes.push(values.status); return write } }
  } }
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const { posts } = JSON.parse(JSON.parse(options.body).messages.at(-1).content)
    assert.deepEqual(posts.map(post => post.id), ['sale'])
    return Response.json({ choices: [{ message: { content: '{"matches":[{"article":0,"posts":["sale","info"]}]}' } }] })
  })
  const outcome = await runMomentSafety(doc, now, admin, async (url, options) => {
    assert.equal(new URL(url).hostname, 'api.gdeltproject.org')
    assert.ok(options.signal)
    return Response.json({ articles:[{ title:'Severe flooding in Mumbai', url:'https://example.com/report' }] })
  })
  const saved = outcome.change(doc)
  assert.equal(isMomentSchedulePaused(saved,'scheduled-sale'), true)
  assert.equal(isMomentSchedulePaused(saved,'scheduled-info'), false)
  assert.equal(writes.length, 0)
  await outcome.afterSave()
  assert.deepEqual(writes, ['needs_attention', ['brand_id', brand.id], ['status', 'scheduled'], ['id', ['scheduled-sale']]])
})

test('a shortlist row that still has no verdict stays out of the menu', async t => {
  process.env.SCALEWAY_API_KEY = 'test'
  let attempts = 0
  t.mock.method(globalThis, 'fetch', async () => {
    attempts++
    return Response.json({ choices: [{ message: { content: '{"scores":[]}' } }] })
  })
  const doc = withList(brand, [])
  doc.moments.shortlist.pending = [{ moment: event, attempts: 0 }]
  const outcome = await runMomentSweep(doc, now)
  const updated = outcome.change(doc)
  assert.equal(attempts, 3)
  assert.equal(updated.moments.shortlist.pending.length, 0)
  assert.equal(updated.moments.shortlist.unavailable, 1)
  assert.equal(buildMonthlyMenu(updated, now), null)
})
