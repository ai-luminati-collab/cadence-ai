import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
const { auditColumns, parseCompetitorCsv } = await import('../src/lib/competitors/csv.ts')
const { gatherApproved, reviewCompetitor } = await import('../src/lib/competitors/agent.ts')
const { readInstagramBusiness } = await import('../src/lib/competitors/sources.ts')
const { readApifyPosts, apifyInput } = await import('../src/lib/competitors/apify.ts')
const { profileLink, postLink } = await import('../src/lib/competitors/data.ts')
const { readFileSync } = await import('node:fs')
const apifyRows = JSON.parse(readFileSync(new URL('./fixtures/apify-posts.json', import.meta.url), 'utf8'))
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

test('Apify posts from real test runs become comparable posts on all three platforms', async () => {
  const seen = []
  const reply = platform => readApifyPosts('test-token', platform, {
    linkedin: 'https://www.linkedin.com/company/hootsuite', instagram: profile('hootsuite'), facebook: 'https://www.facebook.com/hootsuite',
  }[platform], async (url, init) => {
    seen.push({ url, init })
    return Response.json([...apifyRows[platform], { url: 'https://www.facebook.com/x/', error: 'not_available' }, null])
  })
  const linkedin = await reply('linkedin')
  assert.equal(linkedin.posts.length, 4)
  assert.deepEqual(linkedin.posts.map(p => p.format), ['Video', 'Static', 'Text', 'Static'])
  assert.equal(linkedin.posts[1].likes, 41)
  assert.equal(linkedin.posts[1].comments, 1)
  assert.match(linkedin.posts[0].date, /^\d{4}-\d{2}-\d{2}$/)
  const instagram = await reply('instagram')
  assert.deepEqual(instagram.posts.map(p => p.format), ['Carousel', 'Carousel', 'Carousel'])
  const facebook = await reply('facebook')
  assert.deepEqual(facebook.posts.map(p => p.format), ['Reel', 'Static', 'Static', 'Static'])
  assert.ok(facebook.posts.every(p => postLink(p.link)?.platform === 'facebook'))
  for (const { url, init } of seen) {
    assert.equal(new URL(url).origin, 'https://api.apify.com')
    assert.equal(url.includes('test-token'), false)
    assert.equal(init.headers.Authorization, 'Bearer test-token')
    assert.match(url, /maxTotalChargeUsd=/)
  }
  assert.deepEqual(apifyInput('linkedin', 'https://www.linkedin.com/company/hootsuite').targetUrls, ['https://www.linkedin.com/company/hootsuite/'])
  assert.equal(apifyInput('linkedin', 'not a link'), null)
})

test('Apify trouble means no data: no token, bad credit, empty answers and one retry only', async () => {
  const linkedin = 'https://www.linkedin.com/company/hootsuite'
  let calls = 0
  assert.equal(await readApifyPosts(undefined, 'linkedin', linkedin, async () => { calls++; return Response.json([]) }), null)
  assert.equal(calls, 0)
  assert.equal(await readApifyPosts('t', 'linkedin', linkedin, async () => { calls++; return new Response('{}', { status: 402 }) }), null)
  assert.equal(calls, 1, 'no credit is not retried')
  calls = 0
  assert.equal(await readApifyPosts('t', 'linkedin', linkedin, async () => { calls++; return new Response('x', { status: 500 }) }), null)
  assert.equal(calls, 2, 'one retry, then move on')
  assert.deepEqual(await readApifyPosts('t', 'linkedin', linkedin, async () => Response.json([])), { posts: [] })
  assert.equal(await readApifyPosts('t', 'linkedin', linkedin, async () => Response.json({ error: 'x' })), null)
})

test('a second source fills gaps, Meta answers Instagram first, and the budget stops a long list', async () => {
  const handles = id => ({ instagram: profile(id), linkedin: 'https://www.linkedin.com/company/' + id, facebook: 'https://www.facebook.com/' + id })
  const accounts = ['alpha', 'bravo', 'candy', 'delta', 'eagle'].map(id => ({ id, name: id, approvedAt: '2026-05-01', handles: handles(id), posts: [] }))
  const asked = []
  const more = async (platform, address) => {
    asked.push(platform + ':' + address.split('/').filter(Boolean).pop())
    return { posts: [{ link: 'https://www.instagram.com/p/' + asked.length, date: '2026-05-01', format: 'Static', likes: 1, comments: 0 }] }
  }
  const results = await gatherApproved(accounts.slice(0, 1), async () => ({ posts: [{ link: 'https://www.instagram.com/p/official', date: '2026-05-02', format: 'Static', likes: 5, comments: 1 }], followers: 9, pause: false }), more)
  assert.deepEqual(asked, ['linkedin:alpha', 'facebook:alpha'], 'Instagram was answered by Meta')
  assert.equal(results[0].posts.length, 3)
  asked.length = 0
  await gatherApproved(accounts, async () => null, more)
  assert.equal(asked.length, 12, 'at most 12 outside pulls per run')
  assert.equal(profileLink('facebook', 'https://www.facebook.com/hootsuite/'), 'https://www.facebook.com/hootsuite/')
  assert.equal(profileLink('facebook', 'https://www.facebook.com/profile.php'), null)
  assert.equal(postLink('https://de.linkedin.com/posts/a_b-activity-1-AbCd')?.url, 'https://www.linkedin.com/posts/a_b-activity-1-AbCd')
})

const { pageLink, linksInText, namesBrand, findPagesMany, scanCompetitors } = await import('../src/lib/competitors/scan.ts')
const { judgeAccount, runAudit } = await import('../src/lib/competitors/audit.ts')
const { searchGoogle } = await import('../src/lib/competitors/apify.ts')

test('page links: handles and sub-pages become profile links, anything else is not found', () => {
  assert.equal(pageLink('instagram', '@Hootsuite'), 'https://www.instagram.com/hootsuite/')
  assert.equal(pageLink('instagram', 'https://www.instagram.com/hootsuite/reels/'), 'https://www.instagram.com/hootsuite/')
  assert.equal(pageLink('instagram', 'https://www.instagram.com/p/abc123/'), null)
  assert.equal(pageLink('instagram', 'https://www.instagram.com/reels/abc123/'), null)
  assert.equal(pageLink('linkedin', 'https://de.linkedin.com/company/hootsuite/posts?x=1'), 'https://www.linkedin.com/company/hootsuite/')
  assert.equal(pageLink('linkedin', 'linkedin.com/company/hootsuite'), 'https://www.linkedin.com/company/hootsuite/')
  assert.equal(pageLink('linkedin', 'hootsuite'), null, 'a bare word is not a LinkedIn page')
  assert.equal(pageLink('facebook', 'https://www.facebook.com/groups/abc'), null)
  assert.equal(pageLink('facebook', 'https://m.facebook.com/hootsuite?ref=x'), 'https://www.facebook.com/hootsuite/')
  assert.equal(pageLink('x', 'https://twitter.com/hootsuite/status/1'), null)
  assert.equal(pageLink('x', '@hootsuite'), 'https://x.com/hootsuite')
  assert.equal(pageLink('x', 'https://x.com/intent'), null)
  assert.equal(pageLink('instagram', 'http://evil.example/instagram.com/x'), null)
})

test('names and website links are read strictly', () => {
  assert.ok(namesBrand('Sprout Social', 'Sprout Social | Social media software'))
  assert.ok(namesBrand('Sprout Social', 'instagram.com/sproutsocial'))
  assert.equal(namesBrand('Sprout Social', 'Sprout Bakery'), false)
  const found = linksInText('Follow us [IG](https://instagram.com/acme.co) and https://www.linkedin.com/company/acme-co/. Share: https://www.facebook.com/sharer/x')
  assert.deepEqual(found, { instagram: 'https://www.instagram.com/acme.co/', linkedin: 'https://www.linkedin.com/company/acme-co/' })
})

test('page lookup: website first, one search run for the rest, a result must name the brand', async () => {
  const searched = []
  const found = await findPagesMany([{ name: 'Acme Co', website: 'acme.co' }, { name: 'Beta', website: undefined }], ['instagram', 'linkedin', 'facebook'], {
    readWebsite: async url => (assert.equal(url, 'https://acme.co'), 'https://instagram.com/acmeco'),
    search: async queries => {
      searched.push(...queries)
      return queries.map(query => ({ query, results: query.startsWith('"Acme Co" site:linkedin')
        ? [{ title: 'Other Corp | LinkedIn', url: 'https://www.linkedin.com/company/other', description: '' },
           { title: 'Acme Co | LinkedIn', url: 'https://www.linkedin.com/company/acme-co/about', description: '' }]
        : query.startsWith('"Beta" site:facebook') ? [{ title: 'Beta', url: 'https://www.facebook.com/betaofficial', description: '' }] : [] }))
    },
  })
  assert.equal(searched.length, 5, 'one query per missing platform, all in one run')
  assert.deepEqual(found[0].handles, { instagram: 'https://www.instagram.com/acmeco/', linkedin: 'https://www.linkedin.com/company/acme-co/' })
  assert.deepEqual(found[1].handles, { facebook: 'https://www.facebook.com/betaofficial/' })
  const failed = await findPagesMany([{ name: 'Gamma' }], ['instagram'], { readWebsite: async () => null, search: async () => null })
  assert.deepEqual(failed[0].handles, {})
})

test('scan: only brands the search results name, never the brand itself or removed ones', async () => {
  const results = [
    { title: 'Top 5 Hootsuite alternatives: Sprout Social, Buffer, Later', url: 'https://blog.example.org/x', description: 'Sprout Social and Buffer compared' },
    { title: 'Later - social media scheduler', url: 'https://later.com', description: '' },
  ]
  const deps = {
    readWebsite: async () => null,
    search: async queries => queries.map(query => ({ query, results: query.includes('site:') ? [] : results })),
    think: async () => JSON.stringify({ thinking: 'x', competitors: [
      { name: 'Sprout Social', website: 'https://sproutsocial.com', why: 'Same tool for the same teams.' },
      { name: 'Hootsuite', why: 'self' }, { name: 'Buffer', why: 'removed' }, { name: 'Invented Corp', why: 'not in results' },
      { name: 'Later', website: 'later.com', why: 'Scheduler for the same buyers.' },
    ] }),
  }
  const scan = await scanCompetitors({ name: 'Hootsuite', industry: 'social media software' }, ['Buffer'], ['instagram'], deps)
  assert.equal(scan.status, 'found')
  assert.deepEqual(scan.competitors.map(c => c.name), ['Sprout Social', 'Later'])
  assert.equal(scan.competitors[1].website, 'https://later.com')
  assert.equal((await scanCompetitors({ name: 'X1' }, [], ['instagram'], { ...deps, search: async () => null })).status, 'failed')
  assert.equal((await scanCompetitors({ name: 'X1' }, [], ['instagram'], { ...deps, think: async () => 'no json' })).status, 'failed')
  assert.equal((await scanCompetitors({ name: 'X1' }, [], ['instagram'], { ...deps, think: async () => '{"competitors":[{"name":"Nobody Here"}]}' })).status, 'none')
})

test('scan: a common-word brand still gets competitors from its category, but only real websites', async () => {
  const searched = []
  const deps = {
    readWebsite: async url => url.includes('scholarcy') ? 'Scholarcy - summarise research papers' : url.includes('madeup') ? 'Domain for sale' : null,
    search: async queries => { searched.push(...queries); return null },
    think: async system => system.includes('know the market') ? JSON.stringify({ category: 'AI summariser apps',
      searches: ['AI summarizer app with sources'], competitors: [
        { name: 'Scholarcy', website: 'https://www.scholarcy.com/', why: 'Summarises papers.' },
        { name: 'MadeUp AI', website: 'https://madeup.example', why: 'invented' },
        { name: 'No Site', why: 'no website' },
      ] }) : null,
  }
  const scan = await scanCompetitors({ name: 'Gist', website: 'https://readthegist.app', industry: 'AI summaries' }, [], ['instagram'], deps)
  assert.equal(scan.status, 'found', 'search failing alone no longer empties the scan')
  assert.deepEqual(scan.competitors.map(c => c.name), ['Scholarcy'])
  assert.ok(searched.includes('AI summarizer app with sources'), 'category searches go first')
  assert.ok(searched.includes('readthegist.app alternatives'), 'the website, not the bare common word, names the brand')
})

const auditNow = new Date('2026-12-09T10:00:00Z')
const day = n => new Date(auditNow.getTime() - n * 86_400_000).toISOString().slice(0, 10)
let postAge = 0
const p = (n, likes, extra = {}) => ({ link: 'https://www.instagram.com/p/' + n, date: day(8 + postAge++ % 40), format: 'Static', likes, comments: 0, firstLine: 'Plain line here for the test post', ...extra })

test('audit judges each account against its own usual and only names patterns the worst posts lack', () => {
  const posts = [
    ...[100, 90, 80].map((l, i) => p('b' + i, l, { format: 'Carousel', firstLine: 'Is this the question?' })),
    ...[70, 60].map((l, i) => p('c' + i, l)),
    ...[20, 19, 18, 17, 16, 15, 14].map((l, i) => p('w' + i, l)),
    p('new', 999, { date: day(2) }), p('give', 999, { firstLine: 'Giveaway! Enter to win' }), p('nolikes', undefined),
  ]
  const acc = judgeAccount({ side: 'competitor', name: 'Acme', platform: 'instagram' }, posts, auditNow)
  assert.equal(acc.enoughData, true)
  assert.equal(acc.postsRead, 15)
  assert.equal(acc.best[0].likes, 100)
  assert.equal(acc.best.some(x => x.likes === 999), false, 'fresh posts and giveaways are left out')
  assert.equal(acc.worst[0].likes, 14)
  assert.ok(acc.tryThis.includes('Try more Carousel posts'))
  assert.ok(acc.tryThis.includes('Try opening with a question'))
  const thin = judgeAccount({ side: 'brand', name: 'Me', platform: 'linkedin' }, posts.slice(0, 6), auditNow)
  assert.equal(thin.enoughData, false)
  assert.ok(thin.best.length > 0, 'a thin account still shows what it has')
  assert.equal(thin.best.length + thin.worst.length <= 6, true)
  assert.match(thin.note, /first look/)
})

test('audit run: failed pulls move on, and nothing starts past the time or pull limit', async () => {
  let time = 0
  const targets = [
    { side: 'brand', name: 'Me', handles: { instagram: 'https://www.instagram.com/me/', linkedin: 'https://www.linkedin.com/company/me/' } },
    { side: 'competitor', name: 'Acme', handles: { facebook: 'https://www.facebook.com/acme/' } },
  ]
  const audit = await runAudit(targets, async platform => platform === 'linkedin' ? null : { posts: [] }, auditNow, { concurrency: 1 })
  assert.deepEqual(audit.accounts.map(a => a.status), ['read', 'failed', 'read'])
  assert.match(audit.accounts[1].note, /Couldn't read LinkedIn for Me/)
  const late = await runAudit(targets, async () => { time += 200_000; return { posts: [] } }, auditNow, { concurrency: 1, clock: () => time })
  assert.deepEqual(late.accounts.map(a => a.status), ['read', 'skipped', 'skipped'])
  const capped = await runAudit(targets, async () => ({ posts: [] }), auditNow, { maxPulls: 2, concurrency: 1 })
  assert.deepEqual(capped.accounts.map(a => a.status), ['read', 'read', 'skipped'])
})

test('Google search goes through Apify with no AI add-ons and keeps only web links', async () => {
  let body
  const pages = await searchGoogle('t', ['a  b', 'a b', 'c'], async (url, init) => {
    assert.match(url, /apify~google-search-scraper/)
    assert.equal(url.includes('t&'), false)
    body = JSON.parse(init.body)
    return Response.json([{ searchQuery: { term: 'a b' }, organicResults: [{ title: 'A', url: 'https://a.com', description: 'd' }, { title: 'bad', url: 'javascript:x' }] }])
  })
  assert.equal(body.queries, 'a b\nc', 'duplicates collapse')
  assert.equal(body.maxPagesPerQuery, 1)
  assert.deepEqual(pages, [{ query: 'a b', results: [{ title: 'A', url: 'https://a.com', description: 'd' }] }])
  assert.equal(await searchGoogle(undefined, ['a']), null)
})
