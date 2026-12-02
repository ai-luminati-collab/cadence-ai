import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
const { auditColumns, parseCompetitorCsv } = await import('../src/lib/competitors/csv.ts')
const { gatherApproved, reviewCompetitor } = await import('../src/lib/competitors/agent.ts')
const { readInstagramBusiness } = await import('../src/lib/competitors/sources.ts')
const profile = handle => 'https://www.instagram.com/' + handle + '/'
const account = (id, approvedAt, posts = []) => ({ id, name:id, approvedAt, handles:{instagram:profile(id)}, posts })
const now = new Date('2026-05-31T04:00:00Z')
const post = (id, day, likes, format = 'Static') => ({link:'https://www.instagram.com/p/'+id,date:day,format,likes,comments:0})

test('only explicitly approved accounts are fetched and throttling stops further requests', async () => {
  const seen = []
  const results = await gatherApproved([account('old'),account('first','2026-05-01'),account('second','2026-05-01')],async link=>{
    seen.push(link)
    return {posts:[],followers:11,pause:true}
  })
  assert.deepEqual(seen,[profile('first')])
  assert.deepEqual(results.map(account=>account.id),['first','second'])
  assert.equal(results[0].followers,11)
})

test('each competitor has its own median and a change requires three winning posts', () => {
  const baseline = [post('a','2026-04-10',10),post('b','2026-04-15',10),post('c','2026-04-18',10)]
  const winners = [post('d','2026-05-13',25),post('e','2026-05-15',26),post('f','2026-05-19',27)]
  const one = reviewCompetitor(account('first','2026-01-01',[...baseline,...winners]),now)
  assert.equal(one.medians.instagram,17.5)
  assert.equal(one.items.length,1)
  assert.equal(one.items[0].competitor.evidence.length,3)
  assert.match(one.items[0].summary,/median was 10/)
  const two = reviewCompetitor(account('second','2026-01-01',[...baseline.map(p=>({...p,likes:100})),...winners]),now)
  assert.equal(two.items.length,0)
  assert.equal(reviewCompetitor(account('first','2026-01-01',[...baseline,...winners.slice(0,2)]),now).items.length,0)
  const format = reviewCompetitor(account('format','2026-01-01',[
    post('old','2026-01-01',10),post('mid','2026-03-01',10),post('reel','2026-05-20',10,'Reel'),
  ]),now)
  assert.match(format.items[0].summary,/prior 90 days/)
})

test('audit CSV validates columns, link hosts, rows, dates, counts and quoted data', () => {
  const columns = auditColumns.join(',')
  const row = 'https://www.instagram.com/p/abc,2026-05-15,carousel,"A first line, with a comma",70,4,,10'
  const parsed = parseCompetitorCsv(columns+'\r\n'+row,'2026-05-20')
  assert.equal(parsed[0].firstLine,'A first line, with a comma')
  assert.equal(parsed[0].views,undefined)
  for (const bad of [
    row.replace('70','-2'),row.replace('2026-05-15','2026-02-30'),row.replace('instagram.com','instagram.com.suspicious.example'),
    row.replace('2026-05-15','2026-05-30'),row.replace('carousel','unknown'),row+'\n'+row,
  ]) assert.throws(()=>parseCompetitorCsv(columns+'\n'+bad,'2026-05-20'),/CSV row/)
  assert.throws(()=>parseCompetitorCsv('wrong,'+columns+'\n'+row,'2026-05-20'),/columns/)
})

test('official discovery uses the connected Instagram ID and exposes no token in the URL', async () => {
  const reply = await readInstagramBusiness({igUserId:'123',accessToken:'local-test'},profile('approved'),async (path,init)=>{
    const url=new URL(path)
    assert.equal(url.origin,'https://graph.facebook.com')
    assert.match(url.pathname,/\/123$/)
    assert.match(url.searchParams.get('fields'),/business_discovery.username\(approved\)/)
    assert.equal(url.searchParams.get('access_token'),null)
    assert.equal(init.headers.Authorization,'Bearer local-test')
    return Response.json({business_discovery:{followers_count:300,media:{data:[
      {permalink:'https://www.instagram.com/reel/key/',timestamp:'2026-05-26',media_type:'VIDEO',media_product_type:'REELS',like_count:21,comments_count:3,caption:'First line\nSecond line'},
    ]}}},{headers:{'x-app-usage':'{"call_count":75}'}})
  })
  assert.equal(reply.pause,true)
  assert.equal(reply.posts[0].format,'Reel')
  assert.equal(reply.posts[0].firstLine,'First line')
})
