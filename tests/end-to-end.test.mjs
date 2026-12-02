import { stopPass } from './helpers/stop-pass.mjs'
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
    runStopOverride:stopPass, runJsonOverride: async (o) => { seen = o.user; return { ok: true, model: 'q', data: { factualPassed: true, guardrailPassed: true, formatPassed: true, issues: [] } } },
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

// ---------------------------------------------------------------- scheduling
const { runScheduledPost, scheduleHash } = await import('../src/lib/server/scheduler.ts')
const { checkRunAt, isRoutineDue } = await import('../src/lib/schedule-contract.ts')
const { computePostTextFingerprint } = await import('../src/lib/verification-status.ts')

function verifiedPost() {
  const p = { id: 'p', date: '2026-12-10', platform: 'LinkedIn', format: 'Text', outerCaption: 'Hello', platformCaptions: { LinkedIn: 'Hello' } }
  p.verificationReport = { status: 'passed', passed: true, factualPassed: true, guardrailPassed: true, formatPassed: true, checkedAt: 'x', modelUsed: 'q', checkedTextHash: computePostTextFingerprint(p), issues: [] }
  return p
}
async function runDue(change = {}, post = verifiedPost()) {
  const now = Date.parse('2026-12-10T09:02:00Z')
  let doc = { calendar: [post], agencyTasks: [{ id: 't', status: 'queued', payload: { postId: 'p' } }] }
  const row = { id: 'r', brand_id: 'b', post_id: 'p', platform: 'linkedin', run_at: '2026-12-10T09:00:00Z', text_hash: scheduleHash(verifiedPost(), 'linkedin'), image_urls: [], created_by: 'u', ...change.row }
  const calls = []
  let finished
  const outcome = await runScheduledPost(row, {
    now: () => now, readBrand: async () => doc, updateBrand: async (_id, fn) => ((doc = fn(doc)), true), mayPublish: async () => change.may !== false,
    publish: { readBrandCookie: () => (change.disconnected ? null : creds), claim: async () => change.claim || { kind: 'claimed', id: 'L' }, finish: async () => {}, fetchImpl: async (u, o) => (calls.push(o), json(change.http || 201, {}, { 'x-restli-id': 'urn:9' })) },
    finishRow: async (_id, patch) => { finished = patch },
  })
  return { outcome, doc, calls, finished }
}

test('a scheduled post goes out once, exactly as checked, and is recorded', async () => {
  const r = await runDue()
  assert.equal(r.outcome, 'published'); assert.equal(r.calls.length, 1)
  assert.equal(JSON.parse(r.calls[0].body).commentary, 'Hello')
  assert.equal(r.doc.calendar[0].publishResults.linkedin.status, 'published')
  assert.equal(r.doc.agencyTasks[0].status, 'approved')
})

test('a scheduled post is held back, and says why, whenever something changed', async () => {
  const edited = { ...verifiedPost(), outerCaption: 'New', platformCaptions: { LinkedIn: 'New' } }
  const unverified = { ...verifiedPost(), verificationReport: undefined }
  const cases = [
    [{ row: { run_at: '2026-12-10T01:00:00Z' } }, undefined, /missed/], [{}, edited, /text changed/], [{}, unverified, /fresh check/],
    [{ may: false }, undefined, /may no longer publish/], [{ disconnected: true }, undefined, /not connected/], [{ row: { post_id: 'gone' } }, undefined, /no longer in the calendar/],
  ]
  for (const [change, post, why] of cases) {
    const r = await runDue(change, post)
    assert.equal(r.outcome, 'needs_attention'); assert.match(r.finished.note, why); assert.equal(r.calls.length, 0)
    assert.equal(r.doc.calendar[0].publishResults, undefined)
  }
  const already = await runDue({ claim: { kind: 'published', externalId: 'x', url: 'https://x' } })
  assert.equal(already.calls.length, 0); assert.equal(already.doc.calendar[0].publishResults.linkedin.status, 'published')
  assert.equal((await runDue({ http: 500 })).outcome, 'unknown')
})

test('schedule times and routines', () => {
  const now = Date.parse('2026-12-01T09:00:00Z')
  assert.equal(checkRunAt('2026-12-01T09:30:00Z', now), null)
  for (const bad of ['', '2026-12-01T09:05:00Z', '2026-11-01T09:00:00Z', '2027-12-01T09:00:00Z']) assert.ok(checkRunAt(bad, now))
  const at = (s) => new Date(s)
  const due = (id, lastRunAt, s, active = true) => isRoutineDue({ id, active, lastRunAt }, at(s))
  assert.equal(due('sch_trend_3d', undefined, '2026-12-01T03:00:00Z'), true)
  assert.equal(due('sch_trend_3d', undefined, '2026-12-01T03:00:00Z', false), false, 'off means off')
  assert.equal(due('sch_trend_3d', '2026-11-29T03:00:00Z', '2026-12-01T03:00:00Z'), false)
  assert.equal(due('sch_trend_3d', '2026-11-28T03:01:00Z', '2026-12-01T03:00:00Z'), true)
  assert.equal(due('sch_monthly_cal', undefined, '2026-12-19T03:00:00Z'), false)
  assert.equal(due('sch_monthly_cal', '2026-11-20T03:00:00Z', '2026-12-20T03:00:00Z'), true)
  assert.equal(due('sch_monthly_cal', '2026-12-20T03:00:00Z', '2026-12-25T03:00:00Z'), false)
  assert.equal(due('sch_brain_weekly', undefined, '2026-12-06T03:00:00Z'), true)
  assert.equal(due('custom_note', undefined, '2026-12-06T03:00:00Z'), false)
})

// ---------------------------------------------------------------- webhooks, cron, metrics, ping
test('webhooks and jobs refuse anything unsigned', async () => {
  const crypto = await import('node:crypto')
  const { verifySlackSignature } = await import('../src/lib/server/slack-signature.ts')
  const { verifySignedRequest } = await import('../src/lib/server/meta-signed-request.ts')
  const ts = String(Math.floor(Date.now() / 1000))
  const sig = `v0=${crypto.createHmac('sha256', 's').update(`v0:${ts}:body`).digest('hex')}`
  assert.equal(verifySlackSignature('body', ts, sig, 's'), true)
  for (const args of [['body2', ts, sig, 's'], ['body', ts, sig, undefined], ['body', String(Number(ts) - 999), sig, 's'], ['body', ts, null, 's']]) assert.equal(verifySlackSignature(...args), false)
  const payload = Buffer.from('{"user_id":"77"}').toString('base64url')
  const signed = `${crypto.createHmac('sha256', 'app').update(payload).digest('base64url')}.${payload}`
  assert.equal(verifySignedRequest(signed, 'app'), '77')
  assert.equal(verifySignedRequest(signed, 'other'), null)
  assert.equal(verifySignedRequest(signed, undefined), null)
  assert.equal(verifySignedRequest(`AAAA.${payload}`, 'app'), null)
})

test('results are real numbers or nothing', async () => {
  const { fetchPostMetrics } = await import('../src/lib/server/metrics.ts')
  const ig = async (u) => String(u).includes('/insights') ? json(200, { data: [{ name: 'reach', values: [{ value: 200 }] }, { name: 'saved', values: [{ value: 4 }] }] }) : json(200, { like_count: 10, comments_count: 2 })
  const m = await fetchPostMetrics('instagram', 'm', 't', 'now', ig)
  assert.deepEqual([m.likes, m.comments, m.saves, m.reach, m.engagementRate], [10, 2, 4, 200, 8])
  assert.equal(await fetchPostMetrics('instagram', 'm', 't', 'now', async () => json(400, {})), null)
  assert.equal(await fetchPostMetrics('linkedin', 'm', 't', 'now', ig), null)
})

test('the morning message counts real work and stays silent otherwise', async () => {
  const { countWaiting, sendPing } = await import('../src/lib/server/morning-ping.ts')
  const doc = { calendar: [{ id: 'a', stage2Ready: true }, { id: 'b', stage2Ready: true }, { id: 'c' }, { id: 'd', outerCaption: 'x', publishStatus: 'published' }], agencyTasks: [{ status: 'approved', payload: { postId: 'b' } }] }
  assert.equal(countWaiting(doc), 1)
  assert.match((await sendPing([], false)).previewMessage, /stays silent/)
  assert.match((await sendPing([{ name: 'Gist', count: 1 }], false)).previewMessage, /Gist: 1/)
})
