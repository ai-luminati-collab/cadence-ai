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
