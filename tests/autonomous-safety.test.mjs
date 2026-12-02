import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'

const { canUseAutopilot, captureUneditedApproval, uninterruptedApprovals, postType, pausePromotion } = await import('../src/lib/agents/autonomy-rules.ts')
const { autopilotEligible } = await import('../src/lib/agents/autopilot.ts')
const { detectComplaint, newOperationalSignals, clearOperationalSignal } = await import('../src/lib/agents/safety.ts')
const { checkLivePost } = await import('../src/lib/agents/published-check.ts')
const { runScheduledPost, scheduleHash } = await import('../src/lib/server/scheduler.ts')
const { executePublishRequest } = await import('../src/lib/publish-service.ts')
const { computePostTextFingerprint } = await import('../src/lib/verification-status.ts')
const now = new Date('2026-06-01T09:00:00Z')

const post = (id, caption = 'A guide to folding paper.') => {
  const data = {id,platform:'LinkedIn',format:'Text',topic:'A guide to folding paper',outerCaption:caption,stage2Ready:true,agentDraft:true}
  return {...data,verificationReport:{status:'passed',passed:true,modelUsed:'open',checkedTextHash:computePostTextFingerprint(data),issues:[]}}
}

test('autopilot requires ten distinct unedited approvals, opted-in safe type and a valid check', () => {
  const drafts = Array.from({length:11},(_,i)=>post('p'+i))
  let doc = {id:'brand',calendar:drafts,editEvents:[],autonomy:{modes:{education:'autopilot'},autopilotBy:{education:'user'}}}
  for (const draft of drafts.slice(0,9)) doc = captureUneditedApproval(doc,draft.id)
  assert.equal(autopilotEligible(doc,drafts[10]),false)
  doc = captureUneditedApproval(doc,drafts[9].id)
  assert.equal(uninterruptedApprovals(doc,'education'),10)
  assert.equal(autopilotEligible(doc,drafts[10]),true)
  assert.equal(autopilotEligible({...doc,editEvents:[{postId:drafts[9].id}]},drafts[10]),false)
  assert.equal(autopilotEligible(doc,{...drafts[10],outerCaption:'A new caption.'}),false)
  assert.equal(autopilotEligible(doc,post('promo','Early access and free shipping.')),false)
  for (const type of ['product','claims','health','finance','sales and offers']) assert.equal(canUseAutopilot(type),false)
  assert.equal(postType(post('cure','A guide to guaranteed eczema treatment')),'health')
})

test('complaints are scoped, deduplicated, and hold promotions until cleared', () => {
  for (const [kind, text] of [['shipping','Still waiting for my order'],['refunds','Where is my refund?'],
    ['inventory','My size is out of stock'],['checkout','I cannot pay']]) assert.equal(detectComplaint(text)?.kind,kind)
  assert.equal(detectComplaint('Thanks for delivering today.'),null)
  const replies = [{comment:{id:'1',text:'My order is late',timestamp:'2026-05-31T12:00:00Z'}}]
  const alerts = newOperationalSignals([],replies,now)
  const brand = {operationalSignals:alerts}
  assert.equal(pausePromotion(brand,post('sale','Free shipping today.')),true)
  assert.equal(pausePromotion(brand,post('guide')),false)
  const cleared = clearOperationalSignal(brand,'1',now.toISOString())
  assert.equal(pausePromotion(cleared,post('sale','Free shipping today.')),false)
  assert.equal(newOperationalSignals(cleared.operationalSignals,replies,now).length,0)
  assert.equal(newOperationalSignals(cleared.operationalSignals,[{comment:{id:'2',text:'Order delayed',timestamp:'2026-05-31T13:00:00Z'}}],now).length,0)
})

test('scheduled and direct publishing stop before contacting a platform when authorization is stale', async () => {
  const sale = post('sale','Free shipping this weekend.')
  const brand = {calendar:[sale],operationalSignals:[{title:'Customers reported shipment delays.'}]}
  const row = {id:'schedule',brand_id:'brand',post_id:sale.id,platform:'LinkedIn',run_at:now.toISOString(),text_hash:scheduleHash(sale,'LinkedIn'),image_urls:[],created_by:'user'}
  let stop
  const deps = {
    now:()=>Number(now), readBrand:async()=>brand, mayPublish:async()=>assert.fail('promotion stopped before publishing'),
    finishRow:async (_,patch)=>{stop=patch},
  }
  assert.equal(await runScheduledPost(row,deps),'needs_attention')
  assert.match(stop.note,/paused/)
  const safer = post('safe')
  assert.equal(await runScheduledPost({...row,post_id:'safe',autopilot_type:'education',autopilot_verified_hash:'old'},{
    ...deps,readBrand:async()=>({calendar:[safer]})
  }),'needs_attention')
  const response = await executePublishRequest({brandId:'brand',postId:'sale',platform:'LinkedIn',caption:'Changed'},{
    authenticate:async()=>({userId:'user'}),
    guardContent:async()=> 'Save the checked draft.',
    readBrandCookie:async()=>assert.fail('guard must come before credentials'),
  })
  assert.equal(response.httpStatus,409)
})

test('post-send checks differentiate wrong captions, media and missing read access', async () => {
  const connection = {accessToken:'test'}
  const read = data => async () => Response.json(data)
  assert.equal(await checkLivePost('instagram','123','Hello',1,connection,read({caption:'Hello',media_type:'IMAGE'})),'confirmed')
  assert.equal(await checkLivePost('instagram','123','Hello',1,connection,read({caption:'Other',media_type:'IMAGE'})),'different')
  assert.equal(await checkLivePost('instagram','123','Hello',2,connection,read({caption:'Hello',media_type:'IMAGE'})),'different')
  assert.equal(await checkLivePost('linkedin','urn:li:share:2','Hello #blanc',0,connection,
    read({commentary:'Hello {hashtag|#|blanc}',lifecycleState:'PUBLISHED'})),'confirmed')
  assert.equal(await checkLivePost('linkedin','urn:li:share:2','Hello',0,connection,
    async()=>new Response(null,{status:403})),'unavailable')
})
