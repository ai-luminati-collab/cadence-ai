import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'

const { mergeBrandThreeWay, addPlannedPosts, nextFreeDate } = await import('../src/lib/brand-merge.ts')
const clone = (v) => JSON.parse(JSON.stringify(v))

const brand = () => ({
  id: 'b', brandInfo: { name: 'Gist', tone: ['Direct'] }, claimBank: ['a', 'b'],
  calendar: [{ id: 'p1', topic: 'One', outerCaption: 'x' }, { id: 'p2', topic: 'Two' }, { id: 'p3', topic: 'Three' }],
  agencyTasks: [{ id: 't1', status: 'queued' }], schedules: [{ id: 's', active: false }],
})

test('merge: work from two devices is kept, post by post and field by field', () => {
  const base = brand(), local = clone(base), server = clone(base)
  local.calendar[0].topic = 'One, edited here'
  local.calendar.push({ id: 'p4', topic: 'Added here' })
  server.calendar[0].outerCaption = 'edited there'
  server.calendar[1].publishResults = { linkedin: { status: 'published', at: '2' } }
  server.calendar.push({ id: 'p5', topic: 'Added there' })
  server.agencyTasks[0].status = 'approved'
  const out = mergeBrandThreeWay(base, local, server)
  assert.deepEqual(out.calendar.map((p) => p.id), ['p1', 'p2', 'p3', 'p4', 'p5'])
  assert.equal(out.calendar[0].topic, 'One, edited here')
  assert.equal(out.calendar[0].outerCaption, 'edited there')
  assert.equal(out.calendar[1].publishResults.linkedin.status, 'published')
  assert.equal(out.agencyTasks[0].status, 'approved')
  assert.deepEqual(base, brand(), 'inputs must not change')
})

test('merge: an old tab can never forget that a post is published', () => {
  const base = brand(), local = clone(base), server = clone(base)
  base.calendar[0].publishResults = local.calendar[0].publishResults = { linkedin: { status: 'publishing', at: '1' } }
  server.calendar[0].publishResults = { linkedin: { status: 'published', at: '2' } }
  server.calendar[0].publishStatus = 'published'
  local.calendar[0].topic = 'edited'
  assert.equal(mergeBrandThreeWay(base, local, server).calendar[0].publishResults.linkedin.status, 'published')
  local.calendar[0].publishResults = { linkedin: { status: 'unknown', at: '9' } }
  local.calendar[0].publishStatus = 'draft'
  const out = mergeBrandThreeWay(base, local, server).calendar[0]
  assert.equal(out.publishResults.linkedin.status, 'published')
  assert.equal(out.publishStatus, 'published')
})

test('merge: removed stays removed unless the other side was working on it', () => {
  const base = brand(), local = clone(base), server = clone(base)
  local.calendar = local.calendar.filter((p) => p.id !== 'p2')
  server.calendar = server.calendar.filter((p) => p.id !== 'p3')
  assert.deepEqual(mergeBrandThreeWay(base, local, server).calendar.map((p) => p.id), ['p1'])
  local.calendar.find((p) => p.id === 'p3').topic = 'still working on it'
  assert.deepEqual(mergeBrandThreeWay(base, local, server).calendar.map((p) => p.id), ['p1', 'p3'])
})

test('merge: word lists combine, same field goes to this screen, reports stay whole', () => {
  const base = brand(), local = clone(base), server = clone(base)
  local.claimBank = ['a', 'b', 'mine']; server.claimBank = ['b', 'theirs']
  local.brandInfo.name = 'Here'; server.brandInfo.name = 'There'; server.brandInfo.usp = 'New'
  base.calendar[0].verificationReport = { status: 'passed', issues: [] }
  local.calendar[0].verificationReport = { status: 'stale' }
  server.calendar[0].verificationReport = { status: 'blocked', issues: [1] }
  const out = mergeBrandThreeWay(base, local, server)
  assert.deepEqual(out.claimBank, ['b', 'mine', 'theirs'])
  assert.equal(out.brandInfo.name, 'Here'); assert.equal(out.brandInfo.usp, 'New')
  assert.deepEqual(out.calendar[0].verificationReport, { status: 'stale' })
})

test('expanding the month adds posts and never removes or changes one', () => {
  const existing = [{ id: 'a', date: '2026-12-05', platform: 'LinkedIn', outerCaption: 'done' }, { id: 'b', date: '2026-11-01', platform: 'X' }]
  const planned = [{ id: 'n1', date: '2026-12-05', platform: 'linkedin' }, { id: 'n2', date: '2026-12-05', platform: 'Instagram' }, { id: 'n3', date: '2026-11-30', platform: 'X' }, { id: 'n4', date: '2026-12-09', platform: 'X' }, { id: 'n5', date: '2026-12-09', platform: 'X' }]
  const { calendar, added } = addPlannedPosts(existing, planned, '2026-12-01')
  assert.deepEqual(added.map((p) => p.id), ['n2', 'n4'])
  assert.deepEqual(calendar.slice(0, 2), existing)
  assert.equal(nextFreeDate([{ date: '2026-12-31' }], '2026-12-30'), '2027-01-01')
})

// ---------------------------------------------------------------- images
const { publishToPlatform } = await import('../src/lib/publish-platforms.ts')
const { executePublishRequest } = await import('../src/lib/publish-service.ts')
const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers })
const creds = { accessToken: 't', personUrn: 'urn:li:person:1', igUserId: 'ig', pageId: 'pg' }
const img = (n) => Array.from({ length: n }, (_, i) => `https://store.example/${i}.jpg`)

function fakePlatforms(over = {}) {
  const calls = []
  let n = 0
  const fetchImpl = async (url, init = {}) => {
    const u = String(url)
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null
    calls.push({ u, method: init.method || 'GET', body })
    for (const [part, answer] of Object.entries(over)) if (u.includes(part)) return answer(u)
    if (u.includes('initializeUpload')) return json(200, { value: { uploadUrl: 'https://up.linkedin/x', image: `urn:li:image:${++n}` } })
    if (u.startsWith('https://store.example')) return new Response(new Uint8Array(10), { status: 200, headers: { 'content-type': 'image/jpeg' } })
    if (u.startsWith('https://up.linkedin')) return new Response('', { status: 201 })
    if (u.includes('/rest/posts')) return json(201, {}, { 'x-restli-id': 'urn:li:share:9' })
    if (u.includes('fields=access_token')) return json(200, { access_token: 'page-token' })
    if (u.includes('fields=status_code')) return json(200, { status_code: 'FINISHED' })
    if (u.includes('fields=permalink')) return json(200, { permalink: 'https://ig/p' })
    return json(200, { id: `id_${++n}` })
  }
  return { calls, run: (platform, images) => publishToPlatform({ platform, text: 'Hi (x)', imageUrls: images, credentials: creds, fetchImpl, allowedMediaHosts: ['store.example'], wait: async () => {} }) }
}

test('LinkedIn publishes one image, several images, or text', async () => {
  for (const [n, check] of [[0, (c) => assert.equal(c, undefined)], [1, (c) => assert.deepEqual(c, { media: { id: 'urn:li:image:1' } })], [3, (c) => assert.equal(c.multiImage.images.length, 3)]]) {
    const p = fakePlatforms()
    const r = await p.run('LinkedIn', img(n))
    assert.equal(r.status, 'published')
    const posts = p.calls.filter((c) => c.u.includes('/rest/posts'))
    assert.equal(posts.length, 1)
    check(posts[0].body.content)
    assert.equal(posts[0].body.commentary, 'Hi \\(x\\)')
  }
})

test('Instagram publishes a carousel in order, after waiting until it is ready', async () => {
  let polls = 0
  const p = fakePlatforms({ 'fields=status_code': () => json(200, { status_code: ++polls < 3 ? 'IN_PROGRESS' : 'FINISHED' }) })
  assert.equal((await p.run('Instagram', img(4))).status, 'published')
  const created = p.calls.filter((c) => c.u.endsWith('/ig/media'))
  assert.deepEqual(created.slice(0, 4).map((c) => c.body.image_url), img(4))
  assert.ok(created.slice(0, 4).every((c) => c.body.is_carousel_item))
  assert.equal(created[4].body.media_type, 'CAROUSEL')
  assert.equal(created[4].body.children.split(',').length, 4)
  assert.equal(polls, 3)
  assert.equal(p.calls.filter((c) => c.u.includes('media_publish')).length, 1)
})

test('Facebook uses the Page token and attaches images', async () => {
  const one = fakePlatforms()
  await one.run('Facebook', img(1))
  assert.ok(one.calls.at(-1).u.endsWith('/pg/photos'))
  assert.equal(one.calls.at(-1).body.access_token, 'page-token')
  const two = fakePlatforms()
  await two.run('Facebook', img(2))
  assert.equal(two.calls.at(-1).body.attached_media.length, 2)
  assert.ok(two.calls.filter((c) => c.u.endsWith('/photos')).every((c) => c.body.published === false))
})

test('a problem while preparing images is a definite failure and the final call is never made', async () => {
  for (const [platform, over, final] of [
    ['LinkedIn', { initializeUpload: () => json(500, {}) }, '/rest/posts'],
    ['LinkedIn', { 'up.linkedin': () => new Response('', { status: 500 }) }, '/rest/posts'],
    ['LinkedIn', { 'store.example': () => json(404, {}) }, '/rest/posts'],
    ['Instagram', { 'fields=status_code': () => json(200, { status_code: 'ERROR' }) }, 'media_publish'],
    ['Facebook', { '/photos': () => json(400, { error: { message: 'bad' } }) }, '/feed'],
  ]) {
    const p = fakePlatforms(over)
    const r = await p.run(platform, img(2))
    assert.equal(r.status, 'failed', platform)
    assert.match(r.message, /Nothing was published\.$/)
    assert.equal(p.calls.filter((c) => c.u.includes(final)).length, 0)
  }
})

test('images from unknown addresses are never fetched by the server; limits and missing uploads stop early', async () => {
  const p = fakePlatforms()
  const r = await p.run('LinkedIn', ['https://169.254.169.254/secret'])
  assert.equal(r.status, 'failed')
  assert.ok(!p.calls.some((c) => c.u.includes('169.254')))
  for (const [platform, images] of [['Instagram', img(11)], ['Instagram', []], ['LinkedIn', ['data:image/png;base64,xx']]]) {
    const q = fakePlatforms()
    assert.equal((await q.run(platform, images)).status, 'needs_media')
    assert.equal(q.calls.length, 0)
  }
})

// ---------------------------------------------------------------- one publish, any device
const requestDeps = (claim, finish, fetchImpl) => ({ authenticate: async () => ({ userId: 'u' }), readBrandCookie: () => creds, claim: async (p) => claim(p), finish, fetchImpl })
const body = { brandId: 'b', postId: 'p', platform: 'LinkedIn', caption: 'Hello' }

test('the server sends only with a fresh claim, and records how it ended', async () => {
  const finished = []
  let sent = 0
  const run = (claim, status = 201) => executePublishRequest(body, requestDeps(claim, async (id, r) => finished.push([id, r.status]), async () => (sent++, json(status, {}, { 'x-restli-id': 'u' }))))
  assert.equal((await run(() => ({ kind: 'claimed', id: 'L1' }))).body.status, 'published')
  assert.equal((await run(() => ({ kind: 'claimed', id: 'L2' }), 500)).body.status, 'unknown')
  assert.equal((await run(() => ({ kind: 'claimed', id: 'L3' }), 403)).body.status, 'failed')
  assert.deepEqual(finished, [['L1', 'published'], ['L2', 'unknown'], ['L3', 'failed']])
  sent = 0
  assert.equal((await run(() => ({ kind: 'published', externalId: 'x', url: 'https://x' }))).body.status, 'published')
  assert.equal((await run(() => ({ kind: 'in_progress' }))).body.status, 'unknown')
  assert.equal((await run(() => ({ kind: 'unknown' }))).body.status, 'unknown')
  assert.equal((await run(() => ({ kind: 'error' }))).body.status, 'failed')
  assert.equal(sent, 0)
})

test('not connected or no image: no claim is taken', async () => {
  let claims = 0
  const deps = { ...requestDeps(() => (claims++, { kind: 'claimed', id: 'x' }), async () => {}, async () => json(200, {})), readBrandCookie: () => null }
  assert.equal((await executePublishRequest(body, deps)).body.status, 'not_connected')
  assert.equal((await executePublishRequest({ ...body, platform: 'Instagram' }, requestDeps(() => (claims++, { kind: 'claimed', id: 'x' }), async () => {}, async () => json(200, {})))).body.status, 'needs_media')
  assert.equal(claims, 0)
})

// ---------------------------------------------------------------- secrets and accounts
test('saved tokens are unreadable, bound to one brand, and tamper-proof', async () => {
  process.env.CONNECTION_ENC_KEY = 'test-key'
  const { seal, open } = await import('../src/lib/server/secret-box.ts')
  const sealed = seal('EAAB-token', 'brand_a:meta')
  assert.ok(!sealed.includes('EAAB'))
  assert.equal(open(sealed, 'brand_a:meta'), 'EAAB-token')
  assert.equal(open(sealed, 'brand_b:meta'), null)
  assert.equal(open(sealed.slice(0, -4) + 'AAAA', 'brand_a:meta'), null)
  assert.notEqual(seal('EAAB-token', 'brand_a:meta'), sealed)
  process.env.CONNECTION_ENC_KEY = 'other'
  assert.equal(open(sealed, 'brand_a:meta'), null)
  delete process.env.CONNECTION_ENC_KEY
})

test('several Meta Pages: nothing is chosen until the founder picks', async () => {
  const { toMetaAccount } = await import('../src/lib/server/connections.ts')
  const a = { pageId: '1', pageName: 'A', igUserId: 'i', igUsername: 'a' }
  assert.equal(toMetaAccount([a]).pageId, '1')
  const two = toMetaAccount([a, { ...a, pageId: '2' }])
  assert.equal(two.pageId, null); assert.equal(two.igUserId, null); assert.equal(two.options.length, 2)
})

// ---------------------------------------------------------------- words inside graphics
test('text inside graphics is checked, and changing a graphic needs a new check', async () => {
  const { extractArtboardText } = await import('../src/lib/image-text.ts')
  const { computePostTextFingerprint, getVerificationStatus } = await import('../src/lib/verification-status.ts')
  const { runPostVerificationAudit } = await import('../src/lib/post-audit.ts')
  assert.equal(extractArtboardText('<style>.a{}</style><div>Save <b>90%</b>&nbsp;&amp; more</div><script>x()</script>'), 'Save 90% & more')
  let seen = ''
  const content = { platform: 'LinkedIn', format: 'Static', outerCaption: 'Gist links each summary line to its source so you can check it quickly.', codeArtboardHtml: '<div>Trusted by 500 banks</div>', generatedImageUrl: 'https://fal.media/x.png' }
  const audit = (readImage) => runPostVerificationAudit({
    brandInfo: { name: 'Gist', industry: 'SaaS', coreProducts: ['Gist'], website: 'https://gistt.ink' }, content, readImageOverride: readImage,
    runJsonOverride: async (o) => { seen = o.user; return { ok: true, model: 'q', data: { factualPassed: true, guardrailPassed: true, formatPassed: true, issues: [] } } },
  })
  const r = await audit(async () => ({ ok: true, text: 'FREE FOREVER' }))
  assert.match(seen, /Trusted by 500 banks/); assert.match(seen, /FREE FOREVER/)
  const post = { ...content, verificationReport: r.verificationReport }
  assert.equal(getVerificationStatus(post), 'passed')
  assert.equal(getVerificationStatus({ ...post, codeArtboardHtml: '<div>Trusted by 900 banks</div>' }), 'stale')
  assert.equal(getVerificationStatus({ ...post, generatedImageUrl: 'https://fal.media/y.png' }), 'stale')
  assert.equal(getVerificationStatus({ ...post, codeArtboardHtml: '<p>Trusted  by 500 banks</p>' }), 'passed', 'styling alone needs no new check')
  const unread = await audit(async () => ({ ok: false }))
  assert.ok(unread.verificationReport.issues.some((i) => i.severity === 'warning' && /could not read/.test(i.reason)))
  assert.notEqual(computePostTextFingerprint(content), computePostTextFingerprint({ ...content, codeArtboardHtml: undefined }))
})
