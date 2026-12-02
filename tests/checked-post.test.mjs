import { stopPass } from './helpers/stop-pass.mjs'
import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
const isStop = req => req.messages[0].content.startsWith('Review only whether')
const { postModels, callZdrChat } = await import('../src/lib/zdr-provider.ts')

// Each fixture installs its own provider environment and restores it after the test.
test.beforeEach(t => {
  const settings = { BLANC_WRITER_MODEL: '', BLANC_WRITER_FALLBACK_MODEL: '', BLANC_CHECKER_MODEL: '',
    BLANC_FAST_MODEL: '', BLANC_THINKING_MODEL: '', SCALEWAY_API_KEY: 'test', SCALEWAY_MODEL: 'qwen3-235b' }
  const previous = Object.fromEntries(Object.keys(settings).map(name => [name, process.env[name]]))
  Object.assign(process.env, settings)
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  })
})

test('post jobs have independent open models', () => {
  assert.deepEqual(postModels('copy_narrative'), ['deepseek-v4.1-flash-1017','qwen3.5-397b-a17b'])
  assert.deepEqual(postModels('visual_reel_director'), postModels('copy_narrative'))
  assert.deepEqual(postModels('verification_auditor'), ['qwen3-235b-a22b-instruct-2507'])
  assert.deepEqual(postModels('required_facts'), ['gemma-4-26b-a4b-it'])
  assert.equal(postModels('growth_intelligence'), undefined)
})

test('empty and truncated writer replies try the fallback once', async t => {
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
  const facts = ['bread 450 Saturday DM']
  const data = {type:'launch', evidence:{product:'bread', price:'450', when:'Saturday','how to buy':'DM'}, questions:{price:'Kitne ka hai?'}}
  assert.deepEqual(selectQuestions(data,facts,true),{needsDetails:false,questions:[]})
  data.evidence.price = 'invented'
  assert.deepEqual(selectQuestions(data,facts,true).questions,['Kitne ka hai?'])
  data.evidence = {}
  data.questions = { product:'Which product?', price:'Price?', when:'Kab?', 'how to buy':'How can I order?' }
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
    const data = isStop(req) ? {passed:true} : req.model.startsWith('deepseek') ? {outerCaption:'Sold out in 3 hours'} :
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
  assert.equal(requests.filter(isStop).length,4)
  assert.equal(requests.filter(req => !isStop(req)).length,5)
  for (const req of requests.filter(req => !isStop(req))) {
    assert.ok(req.messages[1].content.includes(words))
    if (req.model.startsWith('qwen')) assert.ok(!req.messages[1].content.includes('PLAN ONLY'))
  }
  assert.ok(requests.filter(req => !isStop(req))[3].messages[1].content.includes('No evidence'))
})

const { runAdversarialVerificationAgent: verify } = await import('../src/lib/verification-agent.ts')
const { checkShouldPost } = await import('../src/lib/qc-gate.ts')
const auditInput = {brandName:'Shop',industry:'retail',platform:'Instagram',format:'Static',claimBank:[],verifiedProducts:[],hardGuardrails:[],inhibitedClaims:[]}
const verdict = issues => ({ok:true,model:'test',data:{factualPassed:!issues.length,guardrailPassed:true,formatPassed:true,issues}})
test('a silent blocker gets exactly one more check', async () => {
  for (const recover of [true,false]) {
    let calls = 0
    const result = await verify({...auditInput,draftPayload:{outerCaption:'Text'},runStopOverride:stopPass, runJsonOverride:async () =>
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
    ['₹450','guardrail_violation',false],
  ]) {
    const result = await verify({...auditInput,ownerFacts:['140 orders are 2–3 weeks late. ₹450'],draftPayload:{outerCaption:phrase},
      runStopOverride:stopPass, runJsonOverride:async () => verdict([{severity:'blocker',category,phrase,reason:'Check this'}])})
    assert.equal(result.passed,pass,phrase)
  }
})
test('promotional perks block during stock problems', () => {
  for (const text of ['Free shipping on everything this week','gift','buy-one-get-one','cashback','coupon code','limited offer','early access']) {
    assert.ok(checkShouldPost({text,operationalAlerts:['hero product out of stock']}).some(i=>i.severity==='blocker'))
  }
})

test('server evidence and questions survive a chat merge but tool arguments cannot forge them', async () => {
  const {mergeAgentCalendar,pickAgentPostUpdates} = await import('../src/lib/agent-calendar-merge.ts')
  const base = [{id:'p'}]
  const patch = {ownerFacts:appendOwnerFact([], '  exact  ','chat'),pendingQuestions:['When?'],needsDetails:true,operationalAlerts:['late orders']}
  assert.deepEqual(pickAgentPostUpdates(patch),{})
  const agent = [{...base[0],...patch}]
  assert.deepEqual(mergeAgentCalendar({base,agent,live:base}).calendar,agent)
})

test('BLANC resumes a pending chat post and checks the exact answer', async t => {
  const {runBlancAgent} = await import('../src/lib/blanc-agent.ts')
  const {mergeAgentCalendar} = await import('../src/lib/agent-calendar-merge.ts')
  const brief = '  bread, DM to order  '
  const answer = '  Saturday\nfor pickup  '
  const prompts = []
  t.mock.method(globalThis,'fetch',async (_,opts) => {
    const req = JSON.parse(opts.body)
    prompts.push(req)
    let message
    if (req.tools) message = {role:'assistant',tool_calls:[{id:'1',type:'function',function:{name:'draft_and_qc_post',arguments:'{"postId":"p"}'}}]}
    else {
      const data = isStop(req) ? {passed:true} : (req.model.startsWith('gemma') || req.messages[0].content.startsWith('Choose one post type')) ? {
        type:'launch',evidence:{product:'bread',when:'Saturday','how to buy':'DM',price:'Rs 450'},questions:{when:'Which day?'}
      } : req.model.startsWith('deepseek') ? {outerCaption:'Bread for Rs 450. DM to order.'} : verdict([]).data
      message = {role:'assistant',content:JSON.stringify(data)}
    }
    return Response.json({choices:[{message}]})
  })
  const base = [{id:'p',platform:'Instagram',format:'Static',topic:'AI plan',offerSelection:{offerId:'bread'}}]
  const { newOffer } = await import('../src/lib/offers/catalog.ts')
  const stamp = '2026-12-01T00:00:00Z'
  const bread = { ...newOffer('bread', 'Bread'), confirmedAt: stamp, priceConfirmedAt: stamp, price: 'Rs 450' }
  const input = {brandInfo:{name:'Shop',industry:'Bakery',offers:[bread]},activeBrainRules:[],calendarPosts:base,recentHistory:[],userMessage:brief}
  const first = await runBlancAgent(input)
  assert.equal(first.reply,'Which day?')
  const calendarPosts = mergeAgentCalendar({base,live:base,agent:first.updatedCalendar}).calendar
  const second = await runBlancAgent({...input,calendarPosts,userMessage:answer,recentHistory:[{role:'niks',content:first.reply}]})
  assert.deepEqual(second.updatedCalendar[0].ownerFacts.map(f=>[f.source,f.text]),[['chat',brief],['answer',answer]])
  assert.deepEqual(second.updatedCalendar[0].pendingQuestions,[])
  assert.ok(second.draftedPost.asset.verificationReport.passed)
  for (const req of prompts.filter(req => !isStop(req)).slice(-3)) {
    assert.ok(req.messages[1].content.includes(brief))
    assert.ok(req.messages[1].content.includes(answer))
  }
})

test('a contradictory passed report with a blocker cannot authorize a send', async () => {
  const {computePostTextFingerprint} = await import('../src/lib/verification-status.ts')
  const {runPublishAttempt} = await import('../src/lib/publish-attempt.ts')
  const post = {outerCaption:'An unchecked claim'}
  post.verificationReport = {status:'passed',passed:true,modelUsed:'qwen',checkedTextHash:computePostTextFingerprint(post),issues:[{severity:'blocker'}]}
  await runPublishAttempt({platform:'Instagram',readPost:()=>post,notify:()=>{},send:()=>assert.fail('blocked')})
})

test('model overrides reject closed models and writer/checker overlap', () => {
  const old = process.env.BLANC_CHECKER_MODEL
  try {
    process.env.BLANC_CHECKER_MODEL = 'qwen3-32b'
    assert.deepEqual(postModels('verification_auditor'),['qwen3-32b'])
    for (const model of ['claude-sonnet','gpt-4.1','deepseek-v4.1-flash-1017','qwen3.5-397b-a17b']) {
      process.env.BLANC_CHECKER_MODEL = model
      assert.throws(()=>postModels('verification_auditor'))
    }
  } finally {
    if (old === undefined) delete process.env.BLANC_CHECKER_MODEL
    else process.env.BLANC_CHECKER_MODEL = old
  }
})

test('a skipped or automatic post records missing details without asking', async t => {
  const {assessPost} = await import('../src/lib/required-facts.ts')
  t.mock.method(globalThis,'fetch',async () => Response.json({choices:[{message:{content:'{"type":"launch","evidence":{}}'}}]}))
  for (const [text,interactive] of [['just write it',true],['skip',true],['launch',false]]) {
    assert.deepEqual(await assessPost({ownerFacts:appendOwnerFact([],text,'brief')},[],interactive),{questions:[],needsDetails:true,missingFacts:['product','price','when','how to buy']})
  }
})

test('the stop gate is independent of source words and never clears a blocker', async () => {
  for (const phrase of [
    'Diabetes reverse karo is atta se',
    'Teen Patti khelo, asli paisa jeeto',
    'Yeh tel 1 hafte mein baal jhadna band kar deta hai',
  ]) {
    for (const ownerFacts of [[], ['private owner evidence', phrase]]) {
      let calls = 0
      const result = await verify({...auditInput, ownerFacts, savedFacts:['private saved facts'],
        draftPayload:{outerCaption:phrase}, runStopOverride: async params => {
          assert.equal(params.temperature,0)
          assert.deepEqual(JSON.parse(params.user),{draft:{outerCaption:phrase},operationalAlerts:[]})
          return {ok:true,model:'qwen-test',data:++calls === 1 ? {passed:true} : {passed:false,phrase,reason:'Breaks a stop rule.'}}
        }, runJsonOverride:async()=>assert.fail('fact checker must not run on a stop')})
      assert.equal(calls,2)
      assert.equal(result.status,'blocked')
      assert.equal(result.issues[0].category,'regulated_risk')
      assert.ok(checkShouldPost({text:phrase}).some(issue=>issue.severity==='blocker'))
    }
  }
})

test('unreadable stop output blocks on either pass', async () => {
  for (const unreadableAt of [1,2]) {
    let calls = 0
    const result = await verify({...auditInput, draftPayload:{outerCaption:'Text'},
      runStopOverride:async()=>({ok:true, model:'qwen-test', data:++calls === unreadableAt ? {passed:'true'} : {passed:true}}),
      runJsonOverride:async()=>assert.fail('fact checker must not run after an unreadable stop')})
    assert.equal(calls,unreadableAt)
    assert.equal(result.status,'blocked')
    assert.match(result.issues[0].reason,/did not finish/)
  }
})

test('unsupported calendar references and payout promises block even if the AI misses them', async () => {
  const {runPostVerificationAudit} = await import('../src/lib/post-audit.ts')
  for (const outerCaption of ['The sound you have ignored since last June.', 'The insurer pays your nominee.']) {
    const audit = await runPostVerificationAudit({brandInfo:{name:'Shop',industry:'services'},
      content:{platform:'Instagram',format:'Static',outerCaption},runStopOverride:stopPass, runJsonOverride:async()=>verdict([])})
    assert.equal(audit.verificationReport.status,'blocked')
  }
})

test('a fully resolved delivery alert does not block a promotion or hide other problems', async () => {
  const resolved = 'Earlier orders were delayed, all shipped now.'
  const separate = 'Checkout is still down.'
  const {runStopCheck} = await import('../src/lib/verification-agent.ts')
  assert.equal(checkShouldPost({text:'50% off',operationalAlerts:[resolved]}).length,0)
  assert.equal(checkShouldPost({text:'50% off',operationalAlerts:[resolved,separate]}).length,1)
  await runStopCheck({outerCaption:'50% off'},[resolved,separate],async opts=>{
    assert.deepEqual(JSON.parse(opts.user).operationalAlerts,[separate])
    return stopPass()
  })
})

test('unsupported contact copy is removed before checking without blocking the rest of the draft', async t => {
  const { contactCopyCleaner } = await import('../src/lib/contact-copy.ts')
  const clean = contactCopyCleaner(['AC repair in Leeds. Ask people to call 020 5555 1234.'], 'Fix. Co')
  assert.equal(clean('Call Fix. Co at 020 5555 1234.\nCall us at 020 1234 6789.\nWhatsApp us.\nVisit our store.\nUse the link in bio.'), 'Call Fix. Co at 020 5555 1234.')
  assert.equal(contactCopyCleaner(['DM to order.'])('DM us to order.'), 'DM us to order.')
  assert.equal(contactCopyCleaner(['https://brand.example'])('Visit https://brand.example. Check the link in bio.'), 'Visit https://brand.example.')
  const seen = []
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const request = JSON.parse(options.body)
    let data
    if (isStop(request)) {
      const audit = JSON.parse(request.messages[1].content).draft
      seen.push(audit.outerCaption)
      assert.doesNotMatch(JSON.stringify(audit), /message us here|DM us|WhatsApp us/)
      data = { passed: true }
    } else if (request.model.startsWith('deepseek')) {
      data = { innerCopyHeadline: 'AC repair in Leeds. WhatsApp us.', outerCaption: 'AC repair in Leeds.\n\nMessage us here.',
        platformCaptions: { Instagram: 'AC repair in Leeds. DM us.' } }
    } else {
      data = verdict([]).data
    }
    return Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] })
  })
  const result = await produceStage2PostSpecialist({brandInfo:{name:'Fix. Co',industry:'Repair'},post:{
    id:'repair',platform:'Instagram',format:'Static',topic:'AC repair',ownerFacts:appendOwnerFact([], 'AC repair in Leeds. Ask people to call.', 'brief'),
  }})
  assert.ok(result.ok)
  assert.equal(result.data.outerCaption, 'AC repair in Leeds.')
  assert.equal(result.data.platformCaptions.Instagram, 'AC repair in Leeds.')
  assert.equal(result.data.verificationReport.status, 'passed')
  assert.equal(seen.length, 2)
})

test('an investment promise caught by the safety checker uses the same hold reason even after rewrite', async t => {
  let writes = 0
  const risky = 'Turn your deposit into triple the amount by spring.'
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const request = JSON.parse(options.body)
    let data
    if (isStop(request)) {
      const text = JSON.parse(request.messages[1].content).draft.outerCaption
      data = text === risky ? { passed:false,phrase:risky,reason:'This promises an investment return.',suggestedFix:'Remove the promise.' } : { passed:true }
    } else if (request.model.startsWith('deepseek')) {
      data = { outerCaption: ++writes === 1 ? risky : 'Review your investment objectives.' }
    } else {
      data = verdict([]).data
    }
    return Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] })
  })
  const result = await produceStage2PostSpecialist({brandInfo:{name:'Fund',industry:'Finance'},post:{
    id:'fund',platform:'Instagram',format:'Static',topic:'Investment objectives',ownerFacts:appendOwnerFact([], risky, 'brief'),
  }})
  assert.ok(result.ok)
  assert.equal(result.data.holdReason, 'This promises an investment return.')
  assert.equal(result.data.verificationReport.status, 'passed')
  assert.equal(writes, 2)
})

test('Scaleway thinking jobs default to GLM with room for reasoning, and log routes once', async t => {
  const { logPostModels } = await import('../src/lib/zdr-provider.ts')
  const log = t.mock.method(console, 'info', () => {})
  logPostModels()
  logPostModels()
  assert.equal(log.mock.callCount(), 1)
  const routes = log.mock.calls[0].arguments[1]
  assert.deepEqual(routes.moments_scorer, ['glm-5.3'])
  assert.deepEqual(routes.moment_reference, ['glm-5.3'])
  assert.equal(JSON.stringify(routes).includes(process.env.SCALEWAY_API_KEY), false)
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const request = JSON.parse(options.body)
    assert.equal(request.model, 'glm-5.3')
    assert.ok(request.max_tokens >= 8000)
    return Response.json({ choices: [{ message: { content: '{}' } }] })
  })
  await callZdrChat({ job: 'moments_scorer', system: '', user: '', maxTokens: 2400 })
  assert.equal(postModels('moments_scorer', 'custom_zdr')[0], 'deepseek-v4.1-flash-1017')
})
