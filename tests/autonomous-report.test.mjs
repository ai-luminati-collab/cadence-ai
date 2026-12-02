import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
const { buildMorningReport, studioPostLink } = await import('../src/lib/agents/report.ts')
const { sendBrandSlackFyi } = await import('../src/lib/server/morning-ping.ts')
const { postThreadId, postThreadMessages } = await import('../src/lib/agents/post-thread.ts')
const date = new Date('2026-05-05T04:17:00Z')
const yesterday = '2026-05-04T06:00:00Z'
const brand = { id:'mine', calendar:[] }

test('FYI is silent on empty days and ties each item to this brand and its evidence', () => {
  assert.equal(buildMorningReport(brand,date),null)
  const report = buildMorningReport({...brand,agentItems:[
    {id:'learning:post',agent:'learning',createdAt:yesterday,summary:'Carousels earned more views.',postId:'post'},
    {id:'discarded',agent:'plan',createdAt:yesterday,summary:'Already undone',undoneAt:yesterday},
  ]},date)
  assert.equal(report.reportLines.length,1)
  const line = report.reportLines[0]
  assert.equal(line.undoId,'learning:post')
  const link = new URL(studioPostLink(brand.id,line.postId,line.undoId),'http://localhost')
  assert.equal(link.pathname,'/studio')
  assert.equal(link.searchParams.get('brandId'),'mine')
  assert.equal(link.searchParams.get('tab'),'chat')
  assert.equal(postThreadId(link.searchParams.get('postId')),'post:post')
  assert.equal(buildMorningReport({...brand,agentItems:[report]},date),null)
})

test('post thread keeps exact owner words, with questions, checker and approval labels', () => {
  const text = '  Bonsoir\nDès lundi  '
  const messages = postThreadMessages({ownerFacts:[{text,createdAt:yesterday}],pendingQuestions:['Où ?'],
    outerCaption:'Bonsoir',verificationReport:{checkedAt:yesterday,passed:true,issues:[]}},true)
  assert.equal(messages[0].content,text)
  assert.deepEqual(messages.map(m=>m.deskLabel),[undefined,'Questions','BLANC','Checker','BLANC'])
})

test('Slack posts only to the exact brand link and matching workspace token', async t => {
  const previous = process.env.SLACK_BOT_TOKEN
  process.env.SLACK_BOT_TOKEN = 'local-test'
  t.after(() => { if (previous === undefined) delete process.env.SLACK_BOT_TOKEN; else process.env.SLACK_BOT_TOKEN = previous })
  const admin = {from:()=>({select:()=>({eq:async (field,id)=>{
    assert.equal(field,'brand_id')
    assert.equal(id,'mine')
    return {data:[{team_id:'TME',channel_id:'CMINE'}]}
  }})})}
  let sent = 0
  const transport = team => async (url,init) => {
    if (url.endsWith('/auth.test')) return Response.json({ok:true,team_id:team})
    assert.equal(JSON.parse(init.body).channel,'CMINE')
    sent++
    return Response.json({ok:true})
  }
  assert.equal(await sendBrandSlackFyi(admin,'mine','Only my brand',transport('TOTHER')),false)
  assert.equal(sent,0)
  assert.equal(await sendBrandSlackFyi(admin,'mine','Only my brand',transport('TME')),true)
  assert.equal(sent,1)
})
