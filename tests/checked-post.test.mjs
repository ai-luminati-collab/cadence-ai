import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
const { postModels, callZdrChat } = await import('../src/lib/zdr-provider.ts')

test('post jobs have independent open models', () => {
  assert.deepEqual(postModels('copy_narrative'), ['deepseek-v4.1-flash-1017','qwen3.5-397b-a17b'])
  assert.deepEqual(postModels('visual_reel_director'), postModels('copy_narrative'))
  assert.deepEqual(postModels('verification_auditor'), ['qwen3-235b-a22b-instruct-2507'])
  assert.deepEqual(postModels('required_facts'), ['gemma-4-26b-a4b-it'])
  assert.equal(postModels('growth_intelligence'), undefined)
})

test('empty and truncated writer replies try the fallback once', async t => {
  process.env.SCALEWAY_API_KEY = 'test'
  for (const finish of ['stop','length']) {
    const calls = []
    const fetch = t.mock.method(globalThis, 'fetch', async (_, opts) => {
      const request = JSON.parse(opts.body)
      calls.push(request.model)
      assert.ok(request.max_tokens >= 8000)
      const first = calls.length === 1
      const content = '<think>private</think>' + (first && finish === 'stop' ? '' : '{"outerCaption":"Hello"}')
      return Response.json({ choices: [{ finish_reason: first ? finish : 'stop', message: { content } }] })
    })
    const result = await callZdrChat({job:'copy_narrative',system:'',user:'',maxTokens:100})
    assert.deepEqual(calls, postModels('copy_narrative'))
    assert.equal(result.text,'{"outerCaption":"Hello"}')
    fetch.mock.restore()
  }
})

const { appendOwnerFact } = await import('../src/lib/owner-facts.ts')
test('legacy posts preserve exact owner input across JSON storage', () => {
  const text = '  2–3 weeks\n₹450  '
  const facts = appendOwnerFact(undefined, text, 'brief')
  assert.equal(JSON.parse(JSON.stringify(facts))[0].text, text)
  assert.equal(appendOwnerFact(facts,text,'brief').length,1)
  assert.ok(Date.parse(facts[0].createdAt))
})

const { selectQuestions } = await import('../src/lib/required-facts.ts')
test('only missing facts are asked, up to three and never automatically', () => {
  const facts = ['bread ₹450 Saturday DM']
  const data = {type:'launch', evidence:{product:'bread', price:'₹450', when:'Saturday','how to buy':'DM'}, questions:{price:'Kitne ka hai?'}}
  assert.deepEqual(selectQuestions(data,facts,true),{needsDetails:false,questions:[]})
  data.evidence.price = 'invented'
  assert.deepEqual(selectQuestions(data,facts,true).questions,['Kitne ka hai?'])
  data.evidence = {}
  assert.equal(selectQuestions(data,facts,true).questions.length,3)
  assert.deepEqual(selectQuestions(data,facts,false),{needsDetails:true,questions:[]})
})

const { findOperationalAlerts } = await import('../src/lib/owner-facts.ts')
test('shipping resolution leaves independent stock problems open', () => {
  assert.deepEqual(findOperationalAlerts(['140 orders are late','hero product out of stock','orders are all shipped now']),['hero product out of stock'])
})

const { produceStage2PostSpecialist } = await import('../src/lib/specialist-agents.ts')
test('both writer attempts and checks receive the original words', async t => {
  const words = '  Owner said ₹450\n2–3 days  '
  const requests = []
  t.mock.method(globalThis,'fetch',async (_,opts) => {
    const req = JSON.parse(opts.body)
    requests.push(req)
    const data = req.model.startsWith('deepseek') ? {outerCaption:'Sold out in 3 hours'} :
      {factualPassed:false,formatPassed:true,guardrailPassed:true,issues:[{severity:'blocker',category:'unsupported_claim',phrase:'3 hours',reason:'No evidence'}]}
    return Response.json({choices:[{message:{content:JSON.stringify(data)}}]})
  })
  const result = await produceStage2PostSpecialist({brandInfo:{name:'Bread',industry:'Bakery'},post:{
    id:'p',platform:'Instagram',format:'Static',topic:'PLAN ONLY',ownerFacts:appendOwnerFact([],words,'brief')
  }})
  assert.ok(result.ok)
  assert.equal(result.data.verificationReport.status, 'blocked')
  const { runPublishAttempt } = await import('../src/lib/publish-attempt.ts')
  let sent = false
  await runPublishAttempt({platform:'Instagram', readPost:()=>result.data, notify:()=>{}, send:()=>{sent=true}})
  assert.equal(sent,false)
  assert.equal(requests.length,5)
  for (const req of requests) {
    assert.ok(req.messages[1].content.includes(words))
    if (req.model.startsWith('qwen')) assert.ok(!req.messages[1].content.includes('PLAN ONLY'))
  }
  assert.ok(requests[3].messages[1].content.includes('No evidence'))
})

const { runAdversarialVerificationAgent: verify } = await import('../src/lib/verification-agent.ts')
const { checkShouldPost } = await import('../src/lib/qc-gate.ts')
const auditInput = {brandName:'Shop',industry:'retail',platform:'Instagram',format:'Static',claimBank:[],verifiedProducts:[],hardGuardrails:[],inhibitedClaims:[]}
const verdict = issues => ({ok:true,model:'test',data:{factualPassed:!issues.length,guardrailPassed:true,formatPassed:true,issues}})
test('a silent blocker gets exactly one more check', async () => {
  for (const recover of [true,false]) {
    let calls = 0
    const result = await verify({...auditInput,draftPayload:{outerCaption:'Text'},runJsonOverride:async () =>
      verdict(++calls === 2 && recover ? [] : [{severity:'blocker'}])})
    assert.equal(calls,2)
    assert.equal(result.passed,recover)
    if (!recover) assert.match(result.issues[0].reason,/gave no detail/)
  }
})
test('normalized owner claims clear only factual false alarms', async () => {
  for (const [phrase,category,pass] of [
    ['140 orders, 2-3 weeks late','unsupported_claim',true],['Rs 450','unsupported_claim',true],
    ['450 rs','unsupported_claim',true],['140 weeks late','unsupported_claim',false],
    ['₹450','regulated_risk',false],
  ]) {
    const result = await verify({...auditInput,ownerFacts:['140 orders are 2–3 weeks late. ₹450'],draftPayload:{outerCaption:phrase},
      runJsonOverride:async () => verdict([{severity:'blocker',category,phrase,reason:'Check this'}])})
    assert.equal(result.passed,pass,phrase)
  }
})
test('promotional perks block during stock problems', () => {
  for (const text of ['Free shipping on everything this week','gift','buy-one-get-one','cashback','coupon code','limited offer','early access']) {
    assert.ok(checkShouldPost({text,operationalAlerts:['hero product out of stock']}).some(i=>i.severity==='blocker'))
  }
})
