import { stopPass } from './helpers/stop-pass.mjs'
import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'

const { mergeAgentCalendar, pickAgentPostUpdates, describeKeptPosts } = await import('../src/lib/agent-calendar-merge.ts')
const { reconcilePostTasks, spawnPostTasksFromCalendar, approveTask } = await import('../src/lib/task-lifecycle.ts')
const { getPublishText, getVisibleCaption, composeCaption, buildPostCopyPatch, backfillCaptionsFromTasks } = await import('../src/lib/post-copy.ts')
const { runPublishAttempt } = await import('../src/lib/publish-attempt.ts')
const C = await import('../src/lib/publish-contract.ts')
const { executePublishRequest } = await import('../src/lib/publish-service.ts')
const { getVerificationStatus, computePostTextFingerprint, markVerificationStale } = await import('../src/lib/verification-status.ts')
const { runPostVerificationAudit } = await import('../src/lib/post-audit.ts')
const { escapeLinkedInCommentary } = await import('../src/lib/linkedin-text.ts')

const clone = (v) => JSON.parse(JSON.stringify(v))

function verifiedPost(id, extra = {}) {
  const post = {
    id,
    date: '2026-12-10',
    platform: 'LinkedIn',
    platforms: ['LinkedIn'],
    format: 'Carousel',
    pillar: 'Proof',
    topic: `Topic ${id}`,
    stage1Approved: true,
    stage2Ready: true,
    innerCopyHeadline: 'Headline',
    innerCopySubcopy: 'Subcopy',
    carouselSlides: [{ slideNum: 1, headline: 'Headline', body: 'Body' }],
    outerCaption: `Caption for ${id}`,
    platformCaptions: { LinkedIn: `Caption for ${id}` },
    ...extra,
  }
  post.verificationReport = {
    status: 'passed', passed: true, factualPassed: true, guardrailPassed: true, formatPassed: true,
    checkedAt: '2026-12-01T10:00:00Z', modelUsed: 'qwen3', checkedTextHash: computePostTextFingerprint(post), issues: [],
  }
  return post
}

// 12 posts with real work on their tasks: approvals, drafts, visuals, version history
function seedWorkspace() {
  const calendar = Array.from({ length: 12 }, (_, i) => verifiedPost(`p${i + 1}`))
  const tasks = spawnPostTasksFromCalendar('b', calendar, 12).map((t, i) => {
    const worked = {
      ...t,
      payload: { ...t.payload, hook: `H${i}`, caption: `Caption for p${i + 1}`, generatedVisuals: [`v${i}`] },
      versions: [...t.versions, { version: 2, payload: {}, changeSummary: 'edit', authorRole: 'user', createdAt: 'x' }],
    }
    return i % 2 === 0 ? approveTask(worked) : worked
  })
  const strategyTask = { ...tasks[0], id: 'strategy', stage: 'strategy', linkedPostId: null, payload: {} }
  return { calendar, tasks: [strategyTask, ...tasks] }
}

function applyLikeStudio(base, agent, live, tasks) {
  const merged = mergeAgentCalendar({ base, agent, live })
  return { ...merged, tasks: reconcilePostTasks('b', tasks, merged.calendar, merged.removedIds) }
}

// ---------------------------------------------------------------- chat + calendar

test('A. post published while chat is running stays published, and cannot be published again', () => {
  const { calendar: base, tasks } = seedWorkspace()
  const live = clone(base)
  live[0] = { ...live[0], ...C.mergeCalendarPublishResult(live[0], 'LinkedIn', { status: 'published', at: 'now', url: 'https://x' }) }
  const agent = clone(base)
  agent[0].topic = 'Changed by chat'
  const out = applyLikeStudio(base, agent, live, tasks)
  assert.equal(out.calendar[0].topic, 'Changed by chat')
  const entry = C.getEffectivePublishEntry(out.calendar[0], 'LinkedIn')
  assert.equal(entry.status, 'published')
  assert.equal(C.canStartPublish(entry), false)
})

test('B. global correction keeps every task, approval, draft, visual and version; posts go stale', () => {
  const { calendar: base, tasks } = seedWorkspace()
  const agent = clone(base).map((p) => ({ ...p, qcPassed: false, verificationReport: markVerificationStale(p.verificationReport) }))
  const out = applyLikeStudio(base, agent, clone(base), tasks)
  assert.equal(out.tasks.length, tasks.length)
  for (const before of tasks) {
    const after = out.tasks.find((t) => t.id === before.id)
    assert.equal(after.status, before.status)
    assert.deepEqual(after.versions, before.versions)
    for (const k of ['hook', 'caption', 'generatedVisuals']) assert.deepEqual(after.payload[k], before.payload[k])
  }
  assert.ok(out.calendar.every((p) => getVerificationStatus(p) === 'stale'))
  assert.ok(out.calendar.every((p) => p.stage1Approved === true), 'stage 1 approval must survive')
})

test('C. founder edits made while chat runs survive; untouched fields still take the chat change', () => {
  const { calendar: base } = seedWorkspace()
  const live = clone(base)
  live[2].outerCaption = 'Founder edit'
  live[2].platformCaptions = { LinkedIn: 'Founder edit' }
  const agent = clone(base)
  agent[2].outerCaption = 'Chat edit'
  agent[2].platformCaptions = { LinkedIn: 'Chat edit' }
  agent[2].date = '2026-12-20'
  const out = mergeAgentCalendar({ base, agent, live })
  assert.equal(getPublishText(out.calendar[2], 'LinkedIn'), 'Founder edit')
  assert.equal(out.calendar[2].date, '2026-12-20')
  assert.notEqual(getVerificationStatus(out.calendar[2]), 'passed')
})

test('C2. posts the founder added or deleted meanwhile stay added or deleted', () => {
  const { calendar: base } = seedWorkspace()
  const live = [...clone(base).filter((p) => p.id !== 'p4'), verifiedPost('mine')]
  const out = mergeAgentCalendar({ base, agent: clone(base), live })
  assert.ok(out.calendar.some((p) => p.id === 'mine'))
  assert.ok(!out.calendar.some((p) => p.id === 'p4'))
})

test('D. a forged verification or publish result from the agent is ignored', () => {
  const picked = pickAgentPostUpdates({
    topic: 'ok', id: 'hijack', verificationReport: { status: 'passed', passed: true, modelUsed: 'x' }, qcPassed: true, qcScore: 10,
    publishResults: { linkedin: { status: 'published', at: 'x' } }, publishStatus: 'published', publishedUrl: 'https://evil',
    stage1Approved: true, date: 'tomorrow', format: 'Podcast', outerCaption: { not: 'text' }, carouselSlides: 'x',
  })
  assert.deepEqual(picked, { topic: 'ok' })

  const base = [{ ...verifiedPost('p1'), verificationReport: undefined }]
  const agent = clone(base)
  agent[0].verificationReport = { ...verifiedPost('p1').verificationReport }
  agent[0].publishResults = { linkedin: { status: 'published', at: 'x' } }
  agent[0].publishStatus = 'published'
  agent.push({ ...verifiedPost('new'), publishStatus: 'published', publishResults: { linkedin: { status: 'published', at: 'x' } } })
  const out = mergeAgentCalendar({ base, agent, live: clone(base) })
  assert.equal(getVerificationStatus(out.calendar[0]), 'unavailable')
  assert.equal(C.getEffectivePublishEntry(out.calendar[0], 'LinkedIn'), null)
  const added = out.calendar.find((p) => p.id === 'new')
  assert.equal(getVerificationStatus(added), 'unavailable')
  assert.equal(added.publishStatus, undefined)
  assert.equal(added.publishResults, undefined)
  assert.equal(added.stage1Approved, false)
})

test('E. replacing the calendar keeps live and possibly live posts, drops the rest, and says so', () => {
  const { calendar: base, tasks } = seedWorkspace()
  const live = clone(base)
  live[0].publishResults = { linkedin: { status: 'published', at: 'x' } }
  live[1].publishResults = { linkedin: { status: 'publishing', at: 'x' } }
  live[2].publishResults = { linkedin: { status: 'unknown', at: 'x' } }
  live[3].publishStatus = 'tracking'
  live[4].publishResults = { linkedin: { status: 'failed', at: 'x' } }
  const agent = [{ ...verifiedPost('fresh'), verificationReport: undefined }]
  const out = applyLikeStudio(base, agent, live, tasks)
  assert.deepEqual(out.calendar.map((p) => p.id), ['p1', 'p2', 'p3', 'p4', 'fresh'])
  assert.deepEqual(out.keptLiveIds, ['p1', 'p2', 'p3', 'p4'])
  assert.match(describeKeptPosts(out), /kept 4 posts/)
  const postTasks = out.tasks.filter((t) => t.stage === 'copy')
  assert.deepEqual(postTasks.map((t) => t.linkedPostId).sort(), ['fresh', 'p1', 'p2', 'p3', 'p4'])
})

test('E2. every post gets a task, including those after the 10th', () => {
  const { calendar, tasks } = seedWorkspace()
  const out = reconcilePostTasks('b', tasks.slice(0, 11), calendar, [])
  assert.equal(out.filter((t) => t.stage === 'copy').length, 12)
})

// ---------------------------------------------------------------- the real agent, with a scripted model

async function withScriptedModel(replies, run) {
  let n = 0
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', () => {
      res.setHeader('content-type', 'application/json')
      if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'qwen3-235b' }] }))
      const request = JSON.parse(body)
      if (request.messages?.[0]?.content.startsWith('Review only whether')) {
        return res.end(JSON.stringify({ choices: [{ message: { content: '{"passed":true}' } }] }))
      }
      if (!request.tools && request.messages?.[0]?.content.startsWith('Choose one post type')) {
        return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          type: 'education', evidence: { topic: 'Gist', 'brand angle': 'SaaS' }, questions: {},
        }) } }] }))
      }
      if (!request.tools && request.model.startsWith('deepseek')) {
        return res.end(JSON.stringify({ choices: [{ message: { content: '{"innerCopyHeadline":"Hook","outerCaption":"Text"}' } }] }))
      }
      const isSweep = /GLOBAL|correction/i.test(JSON.parse(body).messages?.[0]?.content || '') && !JSON.parse(body).tools
      const message = isSweep
        ? { role: 'assistant', content: '{"updatedDeck":{},"changeList":["x"]}' }
        : replies[Math.min(n++, replies.length - 1)]
      res.end(JSON.stringify({ choices: [{ message }] }))
    })
  })
  await new Promise((r) => server.listen(0, r))
  process.env.SCALEWAY_API_KEY = 'test'
  process.env.SCALEWAY_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`
  process.env.SCALEWAY_MODEL = 'qwen3-235b'
  try {
    return await run()
  } finally {
    server.close()
    server.closeAllConnections?.()
  }
}
const call = (name, args) => ({ role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name, arguments: JSON.stringify(args) } }] })
const agentInput = (calendarPosts) => ({
  brandId: 'b', userMessage: 'hi', brandInfo: { name: 'Gist', industry: 'SaaS', platforms: ['LinkedIn'], coreProducts: ['Gist'] },
  calendarPosts, activeBrainRules: [], recentHistory: [],
})
const { runBlancAgent } = await import('../src/lib/blanc-agent.ts')

test('D2. real agent: forged fields in a tool call never reach the calendar, and a caption change is stale', async () => {
  const base = [verifiedPost('p1')]
  const result = await withScriptedModel(
    [call('manage_calendar_posts', { action: 'update', postId: 'p1', updates: { outerCaption: 'New words', verificationReport: base[0].verificationReport, publishStatus: 'published', id: 'zzz' } }), { role: 'assistant', content: 'Done.' }],
    () => runBlancAgent(agentInput(clone(base)))
  )
  const p = result.updatedCalendar[0]
  assert.equal(p.id, 'p1')
  assert.equal(p.publishStatus, undefined)
  assert.equal(getPublishText(p, 'LinkedIn'), 'New words')
  assert.equal(getVerificationStatus(p), 'stale')
})

test('F2. real agent: a draft must name a real post, never the first one', async () => {
  const base = [verifiedPost('p1'), verifiedPost('p2')]
  const bad = await withScriptedModel(
    [call('draft_and_qc_post', { postId: '', hook: 'Hook', caption: 'Text' }), { role: 'assistant', content: 'Done.' }],
    () => runBlancAgent(agentInput(clone(base)))
  )
  assert.equal(bad.draftedPost, null)
  assert.ok(bad.toolTrace.some((t) => t.status === 'warning'))
  const good = await withScriptedModel(
    [call('draft_and_qc_post', { postId: 'p2', hook: 'Hook', caption: 'Text' }), { role: 'assistant', content: 'Done.' }],
    () => runBlancAgent(agentInput(clone(base)))
  )
  assert.equal(good.draftedPost.postId, 'p2')
})

// ---------------------------------------------------------------- checked text = published text

test('F. a new draft makes the post stale, and covers caption, hashtags and slide 1', () => {
  const post = verifiedPost('p1')
  assert.equal(getVerificationStatus(post), 'passed')
  const caption = composeCaption({ hook: 'A hook.', caption: 'The body.', hashtags: '#One #Two' })
  assert.equal(caption, 'A hook.\n\nThe body.\n\n#One #Two')
  const next = { ...post, ...buildPostCopyPatch(post, { caption, headline: 'A hook.' }) }
  assert.equal(getVerificationStatus(next), 'stale')
  assert.equal(getPublishText(next, 'LinkedIn'), caption)
  assert.equal(next.carouselSlides[0].headline, 'A hook.')
  assert.equal(post.carouselSlides[0].headline, 'Headline', 'input must not be mutated')
})

test('F3. composing never repeats a hook or hashtag that is already in the caption', () => {
  assert.equal(composeCaption({ hook: 'A hook.', caption: 'A hook.\n\nBody #one', hashtags: '#One #Two' }), 'A hook.\n\nBody #one\n\n#Two')
  assert.equal(composeCaption({ hook: '', caption: 'Body', hashtags: '' }), 'Body')
})

test('F4. old drafts saved only on a task are recovered; cleared or existing captions are never touched', () => {
  const task = (id) => ({ linkedPostId: id, payload: { postId: id, hook: 'H', caption: 'Old draft', hashtags: '#A' } })
  const never = { id: 'a', platform: 'LinkedIn' }
  const cleared = { id: 'b', platform: 'LinkedIn', outerCaption: '' }
  const has = { id: 'c', platform: 'LinkedIn', outerCaption: 'Keep' }
  const out = backfillCaptionsFromTasks([never, cleared, has], [task('a'), task('b'), task('c')])
  assert.equal(getPublishText(out[0], 'LinkedIn'), 'H\n\nOld draft\n\n#A')
  assert.notEqual(getVerificationStatus(out[0]), 'passed')
  assert.equal(out[1], cleared)
  assert.equal(out[2], has)
  assert.equal(backfillCaptionsFromTasks(out, [task('a'), task('b'), task('c')]), null, 'must settle')
})

test('G. visible caption, checked text and sent text are one string, per platform', async () => {
  const post = verifiedPost('p1', { platforms: ['LinkedIn', 'Instagram'], outerCaption: 'Shared', platformCaptions: { LinkedIn: 'For LinkedIn', Instagram: 'For Instagram' } })
  for (const platform of ['LinkedIn', 'Instagram']) {
    const { sent } = await attempt(post, { platform })
    assert.deepEqual(sent, [getVisibleCaption(post, platform)])
    const edited = { ...post, platformCaptions: { ...post.platformCaptions, [platform]: 'Edited' } }
    assert.equal(getVerificationStatus(edited), 'stale', `${platform} text must be covered by the check`)
  }
  assert.equal(getPublishText(post, 'Facebook'), 'Shared')
  assert.equal(getPublishText({ platform: 'X (Twitter)', outerCaption: 'S', platformCaptions: { X: 'Short' } }, 'X (Twitter)'), 'Short')
  let body
  await executePublishRequest({ brandId: 'b', platform: 'Facebook', caption: 'Line one\n\nLine two', hook: 'ignored', hashtags: '#ignored' },
    deps(async (_u, o) => ((body = JSON.parse(o.body)), json(200, { id: '1' }))))
  assert.equal(body.message, 'Line one\n\nLine two')
})

// ---------------------------------------------------------------- publish attempt

const json = (status, body, headers = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers })
const deps = (fetchImpl) => ({ authenticate: async () => ({ userId: 'u' }), readBrandCookie: () => ({ accessToken: 't', personUrn: 'urn:li:person:1', igUserId: '1', pageId: '2' }), fetchImpl })
const PUBLISHED = { status: 200, ok: true, body: JSON.stringify({ status: 'published', platform: 'LinkedIn', externalId: '1', url: 'https://x', message: 'Published to LinkedIn.' }) }

async function attempt(post, opts = {}) {
  let live = clone(post)
  const sent = []
  const notices = []
  let approved = 0
  const outcome = await runPublishAttempt({
    platform: opts.platform || 'LinkedIn',
    readPost: () => live,
    updatePost: (patch) => { live = { ...live, ...patch } },
    save: async () => { if (opts.duringSave) live = opts.duringSave(live) || live },
    isAttemptSaved: () => opts.saved !== false,
    send: async (text) => { sent.push(text); opts.onSend?.(live); if (opts.throws) throw new Error('timeout'); return opts.response || PUBLISHED },
    onPublished: () => approved++,
    notify: (tone, message) => notices.push({ tone, message }),
  })
  return { outcome, live, sent, notices, approved }
}

test('H. already published, possibly published, or in progress: zero requests', async () => {
  for (const status of ['published', 'unknown', 'publishing']) {
    const r = await attempt({ ...verifiedPost('p1'), publishResults: { linkedin: { status, at: new Date().toISOString() } } })
    assert.equal(r.outcome, 'already_live', status)
    assert.equal(r.sent.length, 0)
    assert.equal(r.live.publishResults.linkedin.status, status, 'existing state must not change')
  }
  for (const publishStatus of ['published', 'tracking']) {
    assert.equal((await attempt({ ...verifiedPost('p1'), publishStatus })).sent.length, 0, publishStatus)
  }
  const other = await attempt({ ...verifiedPost('p1'), publishResults: { instagram: { status: 'published', at: 'x' } } })
  assert.equal(other.sent.length, 1, 'another platform does not block')
  const failed = await attempt({ ...verifiedPost('p1'), publishResults: { linkedin: { status: 'failed', at: 'x' } } })
  assert.equal(failed.sent.length, 1, 'a definite failure can be retried')
})

test('H2. unverified post: zero requests', async () => {
  const r = await attempt({ ...verifiedPost('p1'), outerCaption: 'changed', platformCaptions: { LinkedIn: 'changed' } })
  assert.equal(r.outcome, 'not_verified')
  assert.equal(r.sent.length, 0)
})

test('I. save fails: zero requests, clear message, previous state restored', async () => {
  const clean = await attempt(verifiedPost('p1'), { saved: false })
  assert.equal(clean.sent.length, 0)
  assert.match(clean.notices[0].message, /^Could not save before publishing\. Nothing was sent\./)
  assert.equal(C.getEffectivePublishEntry(clean.live, 'LinkedIn'), null)
  const prior = { status: 'failed', at: 'earlier' }
  const again = await attempt({ ...verifiedPost('p1'), publishResults: { linkedin: prior } }, { saved: false })
  assert.deepEqual(again.live.publishResults.linkedin, prior)
})

test('I2. what counts as saved', () => {
  const at = '2026-12-01T00:00:00Z'
  const savedPost = { publishResults: { linkedin: { status: 'publishing', at } } }
  const ask = (o) => C.isPublishAttemptSaved({ syncEnabled: true, syncState: 'saved', savedPost, platform: 'LinkedIn', startedAt: at, ...o })
  assert.equal(ask({}), true)
  assert.equal(ask({ syncState: 'error' }), true, 'another brand failing to save must not block this one')
  assert.equal(ask({ savedPost: null }), false)
  assert.equal(ask({ startedAt: 'other attempt' }), false)
  assert.equal(ask({ syncEnabled: false, syncState: 'error' }), false)
  assert.equal(ask({ syncEnabled: false, syncState: 'offline' }), true, 'signed out: server answers 401 before any platform')
})

test('I3. data arriving during the save: newer publish or changed text stops the send', async () => {
  const elsewhere = await attempt(verifiedPost('p1'), { duringSave: (p) => ({ ...p, publishResults: { linkedin: { status: 'published', at: 'other tab' } } }) })
  assert.equal(elsewhere.sent.length, 0)
  assert.equal(elsewhere.live.publishResults.linkedin.status, 'published')
  const edited = await attempt(verifiedPost('p1'), { duringSave: (p) => ({ ...p, outerCaption: 'new', platformCaptions: { LinkedIn: 'new' } }) })
  assert.equal(edited.sent.length, 0)
  assert.equal(C.getEffectivePublishEntry(edited.live, 'LinkedIn'), null)
})

test('J. client timeout: unknown, one request, saved as publishing before sending', async () => {
  let atSend
  const r = await attempt(verifiedPost('p1'), { throws: true, onSend: (p) => { atSend = p.publishResults.linkedin.status } })
  assert.equal(atSend, 'publishing')
  assert.equal(r.outcome, 'unknown')
  assert.equal(r.sent.length, 1)
  assert.equal(r.live.publishResults.linkedin.status, 'unknown')
})

test('J2. each server answer ends in the right saved state', async () => {
  const reply = (status, http) => ({ status: http, ok: http === 200, body: JSON.stringify({ status, platform: 'LinkedIn', message: 'm' }) })
  assert.equal((await attempt(verifiedPost('p1'))).approved, 1)
  for (const [status, http, saved] of [['failed', 502, 'failed'], ['unknown', 504, 'unknown'], ['not_connected', 409, undefined], ['needs_media', 422, undefined]]) {
    const r = await attempt(verifiedPost('p1'), { response: reply(status, http) })
    assert.equal(r.live.publishResults?.linkedin?.status, saved, status)
    assert.equal(r.approved, 0)
  }
  for (const http of [401, 400]) {
    const r = await attempt(verifiedPost('p1'), { response: { status: http, ok: false, body: '{"error":"Missing platform or post copy."}' } })
    assert.equal(r.outcome, 'rejected')
    assert.equal(r.live.publishResults?.linkedin, undefined)
  }
  const html = await attempt(verifiedPost('p1'), { response: { status: 504, ok: false, body: '<html>' } })
  assert.equal(html.outcome, 'unknown')
})

test('J3. server: final-call timeout and 408 are unknown; every call is time limited inside the client limit', async () => {
  const signals = []
  const hang = (u, o) => new Promise((_, reject) => { signals.push(o.signal); reject(new DOMException('t', 'TimeoutError')) })
  for (const platform of ['LinkedIn', 'Facebook']) {
    const r = await executePublishRequest({ brandId: 'b', platform, caption: 'x' }, deps(hang))
    assert.equal(r.body.status, 'unknown')
    assert.equal((await executePublishRequest({ brandId: 'b', platform, caption: 'x' }, deps(async () => json(408, {})))).body.status, 'unknown')
    assert.equal((await executePublishRequest({ brandId: 'b', platform, caption: 'x' }, deps(async () => json(403, {})))).body.status, 'failed')
  }
  const ig = { brandId: 'b', platform: 'Instagram', caption: 'x', imageUrl: 'https://a/b.png' }
  const igSignals = []
  const r = await executePublishRequest(ig, deps(async (u, o) => {
    igSignals.push(o?.signal)
    if (u.includes('media_publish')) return json(200, { id: 'm' })
    if (u.includes('fields=permalink')) return json(200, { permalink: 'https://p' })
    if (u.includes('fields=status_code')) return json(200, { status_code: 'FINISHED' })
    return json(200, { id: 'c' })
  }))
  assert.equal(r.body.status, 'published')
  assert.ok([...signals, ...igSignals].every((s) => s instanceof AbortSignal))
  assert.equal(igSignals.length, 4)
  const t = C.PUBLISH_SERVER_TIMEOUTS_MS
  assert.ok(t.prepare + t.publish + t.permalink < 100_000, 'must end before the route is cut off')
  assert.ok(100_000 < C.PUBLISH_CLIENT_TIMEOUT_MS && C.PUBLISH_CLIENT_TIMEOUT_MS < C.STALE_PUBLISHING_MS)
  const transient = await executePublishRequest({ brandId: 'b', platform: 'Facebook', caption: 'x' }, deps(async () => json(400, { error: { code: 2, is_transient: true, message: 'm' } })))
  assert.equal(transient.body.status, 'unknown')
})

test('J4. server: a real hanging connection is cut off by the time limit', async () => {
  const server = http.createServer(() => {})
  await new Promise((r) => server.listen(0, r))
  const url = `http://127.0.0.1:${server.address().port}`
  const started = Date.now()
  const r = await executePublishRequest({ brandId: 'b', platform: 'LinkedIn', caption: 'x' }, deps((_u, o) => fetch(url, o)))
  server.closeAllConnections()
  server.close()
  assert.equal(r.body.status, 'unknown')
  assert.ok(Date.now() - started < 20000, 'must end well inside 30s')
})

// ---------------------------------------------------------------- smaller fixes

const audit = (runJsonOverride) => runPostVerificationAudit({
  brandInfo: { name: 'Gist', industry: 'SaaS', coreProducts: ['Gist'], website: 'https://gistt.ink' },
  content: { platform: 'LinkedIn', format: 'Text', outerCaption: 'Gist links each summary line to its source so you can check it quickly.' },
  runStopOverride:stopPass, runJsonOverride,
})

test('K. malformed issues: retried once, then unavailable, never a crash and never passed', async () => {
  for (const issues of [[null], [1], ['x'], [[]]]) {
    let calls = 0
    const r = await audit(async () => (calls++, { ok: true, model: 'q', data: { factualPassed: true, guardrailPassed: true, formatPassed: true, issues } }))
    assert.equal(r.verificationReport.status, 'unavailable')
    assert.equal(r.verificationReport.passed, false)
    assert.equal(calls, 2)
  }
})

test('K2. a saved pass without a fingerprint needs a fresh check', () => {
  const post = verifiedPost('p1')
  delete post.verificationReport.checkedTextHash
  assert.equal(getVerificationStatus(post), 'stale')
  delete post.verificationReport.status
  assert.equal(getVerificationStatus(post), 'stale')
})

test('L. LinkedIn text is escaped per LinkedIn docs and hashtags still work', async () => {
  const cases = [
    ['Save (really) [now] {x} <b> a_b *c* ~d | e \\ f', 'Save \\(really\\) \\[now\\] \\{x\\} \\<b\\> a\\_b \\*c\\* \\~d \\| e \\\\ f'],
    ['Mail me@x.com @you', 'Mail me\\@x.com \\@you'],
    ['Try #Gist and #AI2026.', 'Try #Gist and #AI2026.'],
    ['#Gist', '#Gist'],
    ['(#Gist)', '\\(#Gist\\)'],
    ['#my_tag', '{hashtag|\\#|my\\_tag}'],
    ['We are #1 and C# fans', 'We are \\#1 and C\\# fans'],
    ['Link https://a.co/b_c#part', 'Link https://a.co/b\\_c\\#part'],
    ['#Été #日本', '#Été #日本'],
    ['Plain text, no changes. 100%', 'Plain text, no changes. 100%'],
  ]
  for (const [input, expected] of cases) assert.equal(escapeLinkedInCommentary(input), expected)
  let body
  await executePublishRequest({ brandId: 'b', platform: 'LinkedIn', caption: 'Hi (you) #Gist' }, deps(async (_u, o) => ((body = JSON.parse(o.body)), json(201, {}, { 'x-restli-id': 'urn:1' }))))
  assert.equal(body.commentary, 'Hi \\(you\\) #Gist')
})

test('M. "future" uses the viewer\'s own date', () => {
  const previous = process.env.TZ
  process.env.TZ = 'Asia/Kolkata'
  try {
    const justAfterMidnight = new Date('2026-12-01T19:00:00Z') // 00:30 on 2 Dec in India
    assert.equal(C.localIsoDate(justAfterMidnight), '2026-12-02')
    assert.equal(C.isFuturePostDate('2026-12-02', C.localIsoDate(justAfterMidnight)), false)
    assert.equal(C.isFuturePostDate('2026-12-03', C.localIsoDate(justAfterMidnight)), true)
  } finally {
    if (previous === undefined) delete process.env.TZ
    else process.env.TZ = previous
  }
})
