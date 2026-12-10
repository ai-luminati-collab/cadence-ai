/**
 * Browser checks for publish + verification truth. Real app, headless Chrome, no new packages.
 * Publishing is intercepted in the browser and AI is a local fake, so no real account is touched.
 *
 *   1. NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3198 NEXT_PUBLIC_SUPABASE_ANON_KEY=local-test SCALEWAY_API_KEY=local-test SCALEWAY_BASE_URL=http://127.0.0.1:3199/v1 SCALEWAY_MODEL=qwen3-235b npx next dev --port 3106
 *   2. node tests/browser/truth-pass.browser.mjs [outputDir]
 */
import '../helpers/ts-hooks.mjs'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import JSZip from 'jszip'

const { computePostTextFingerprint } = await import('../../src/lib/verification-status.ts')
const { currentArtworkKey } = await import('../../src/lib/post-artwork.ts')
const { postDesign } = await import('../../src/lib/post-design.ts')
const { renderSavedPostPictures } = await import('../../src/lib/server/post-artwork-renderer.ts')
const { newOffer } = await import('../../src/lib/offers/catalog.ts')
const { spawnPostTasksFromCalendar, approveTask } = await import('../../src/lib/task-lifecycle.ts')

const BASE = process.env.BASE_URL || 'http://localhost:3106'
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'blanc-browser-'))
const CHROME = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const DEBUG_PORT = 9341
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
fs.mkdirSync(OUT, { recursive: true })

// ------------------------------------------------------------------ fake AI
const llmDelay = { ms: 0, draft: 0 }
const fixtures = name => 'data:image/jpeg;base64,' + fs.readFileSync(path.join(process.cwd(), 'public/sample/marlow', name + '.jpg')).toString('base64')
const logo = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="285" height="64" viewBox="0 0 285 64"><path fill="#efc387" d="M0 8h48v12H0zm8 19h40v12H8zm12 19h28v12H20z"/><text x="65" y="47" font-family="Georgia" font-weight="bold" font-size="43" fill="#fff4e3">MARLOW</text></svg>').toString('base64')
const marlowSlides = [
  { slideNum: 1, headline: 'How to brew a sweeter cup', body: 'Four small steps for a better morning.' },
  { slideNum: 2, headline: 'Start with fresh beans', body: 'Open the bag and check the roast date before you grind.' },
  { slideNum: 3, headline: 'Grind just before brewing', body: 'Aim for the texture of coarse sand.' },
  { slideNum: 4, headline: 'Give the grounds a moment', body: 'Wet them first. Wait for the bubbles to settle.' },
  { slideNum: 5, headline: 'Make tomorrow’s cup sweeter.', body: 'Save this for your next brew.' },
]
const imageCalls = []

const toolCall = (name, args) => ({ role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name, arguments: JSON.stringify(args) } }] })
function fakeReply(body) {
  const system = String(body.messages?.[0]?.content || '')
  const users = body.messages.filter((m) => m.role === 'user').map((m) => String(m.content))
  const lastUser = users[users.length - 1] || ''
  if (body.tools) {
    if (body.messages.some((m) => m.role === 'tool')) return { role: 'assistant', content: 'Done.' }
    if (lastUser.includes('MOVE')) return toolCall('manage_calendar_posts', { action: 'update', postId: 'post_2', updates: { topic: 'Moved by chat' } })
    if (lastUser.includes('CORRECT')) return toolCall('propagate_global_strategy_correction', { correction: 'We have no mobile app' })
    if (lastUser.includes('DRAFT')) return toolCall('draft_and_qc_post', { postId: 'post_3', hook: 'Read the source, not the summary.', caption: 'Gist shows where every line came from.', hashtags: '#Gist' })
    return { role: 'assistant', content: 'Hello.' }
  }
  if (system.startsWith("You are BLANC's senior designer")) {
    // Odd topics need a photo, even topics are set in type: both production paths get exercised.
    const n = Number(lastUser.match(/Seed Topic (\d+)/)?.[1] || 1)
    return { role: 'assistant', content: JSON.stringify({ thinking: 'Fit the layout to the words.', slides: [{ layout: n % 2 ? 'photo-hero' : 'statement' }] }) }
  }
  if (system.startsWith("You are BLANC's art director")) {
    return { role: 'assistant', content: JSON.stringify({ thinking: 'Give the headline a clear visual anchor.',
      copyIdea: 'Small preparation steps make for a better cup.', connection: 'A close-up holds attention on the preparation.',
      layout: lastUser.includes('sweeter cup') ? 'split' : 'top-left', textSpace: lastUser.includes('sweeter cup') ? 'left half' : 'top third',
      subject: lastUser.includes('sweeter cup') ? 'fresh coffee grounds' : 'fresh coffee beans', action: 'falling into a glass brewer',
      place: 'on a wood counter', proofDetail: 'bubbles forming', composition: 'brewer low in the frame', camera: 'close up',
      light: 'warm daylight', colour: 'coffee and honey', mood: 'quiet', avoid: ['lettering'] }) }
  }
  if (system.startsWith('Think first. Score')) return { role: 'assistant', content: '{"thinking":"Clear single idea.","copy":5,"brand":5,"note":""}' }
  if (system.startsWith('Review only whether')) return { role: 'assistant', content: '{"passed":true}' }
  if (system.startsWith('Check factual support')) return { role: 'assistant', content: '{"factualPassed":true,"guardrailPassed":true,"formatPassed":true,"issues":[]}' }
  if (system.startsWith('Choose one post type')) return { role: 'assistant',
    content: JSON.stringify({ type: 'education', evidence: { topic: 'Gist', 'brand angle': 'Source-linked summaries' }, questions: {} }) }
  if (String(body.model).startsWith('deepseek')) {
    const workbench = lastUser.includes('Seed Topic 5 end')
    return { role: 'assistant', content: JSON.stringify({
      innerCopyHeadline: workbench ? 'Check the summary in one click.' : 'Check the source sentence',
      innerCopySubcopy: 'Gist links each line to its source.',
      carouselSlides: [{ slideNum: 1, headline: 'Check the source', body: 'Gist links each line to its source.' }],
      outerCaption: workbench
        ? 'Check the summary in one click.\n\nGist links each line to the sentence it came from.\n\n#Gist #Reading'
        : 'Read the source, not the summary.\n\nGist shows where every line came from.\n\n#Gist',
    }) }
  }
  if (/Global Strategy Propagation/i.test(system)) return { role: 'assistant', content: '{"changeList":["Slide 01"],"deckPatch":{"northStar":"Desktop only"}}' }
  if (/Copywriter and Art Director/i.test(lastUser)) return { role: 'assistant', content: JSON.stringify({ hook: 'Check the summary in one click.', caption: 'Gist links each line to the sentence it came from.', hashtags: '#Gist #Reading', visualDirective: 'Clean card' }) }
  return { role: 'assistant', content: '{}' }
}
const llm = http.createServer((req, res) => {
  let raw = ''
  req.on('data', (d) => (raw += d))
  req.on('end', async () => {
    res.setHeader('content-type', 'application/json')
    if (req.method === 'GET') return res.end(JSON.stringify({ object: 'list', data: [{ id: 'qwen3-235b', object: 'model' }] }))
    if (req.url.startsWith('/images/')) {
      imageCalls.push(req.url)
      await sleep(llmDelay.ms)
      res.end(JSON.stringify({ images: [{ url: fixtures(raw.includes('coffee grounds') ? 'grind' : 'cover') }] }))
      return
    }
    const body = JSON.parse(raw)
    if (llmDelay.draft && String(body.model).startsWith('deepseek')) await sleep(llmDelay.draft)
    if (body.tools && !body.messages.some((m) => m.role === 'tool') && llmDelay.ms) await sleep(llmDelay.ms)
    res.end(JSON.stringify({ id: 'x', object: 'chat.completion', choices: [{ index: 0, finish_reason: 'stop', message: fakeReply(body) }] }))
  })
})
await new Promise((r) => llm.listen(3199, '127.0.0.1', r))

// ------------------------------------------------------------------ seed
function post(i, extra = {}) {
  const caption = `Every line in Gist links straight back to its source sentence. Number ${['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][i]}.`
  const p = {
    id: `post_${i}`, date: new Date().toLocaleDateString('sv'), platform: 'LinkedIn', platforms: ['LinkedIn'], format: 'Carousel', pillar: 'Proof', uploadedPhotoUrl: '/sample/marlow/cover.jpg',
    topic: `Seed Topic ${i} end`, stage1Approved: true, stage2Ready: true, productionStatus: 'ready',
    innerCopyHeadline: 'Every line links back', innerCopySubcopy: 'No guessing.',
    carouselSlides: [{ slideNum: 1, headline: 'Every line links back', body: 'No guessing.' }, { slideNum: 2, headline: 'Numbers checked', body: 'Source links.' }],
    outerCaption: caption, platformCaptions: { LinkedIn: caption }, qcPassed: true, qcScore: 9, ...extra,
  }
  p.verificationReport = { status: 'passed', passed: true, factualPassed: true, guardrailPassed: true, formatPassed: true, checkedAt: '2026-12-01T10:00:00Z', modelUsed: 'qwen3-235b', checkedTextHash: computePostTextFingerprint(p), issues: [] }
  return p
}
function seed(withMomentMenu = false, scenario = '') {
  const day = (i) => new Date(Date.now() + i * 86400000).toLocaleDateString('sv')
  const calendar = Array.from({ length: 12 }, (_, k) => post(k + 1, k + 1 > 4 ? { date: day(Math.floor((k + 1 - 5) / 2) + 1) } : {}))
  calendar[3] = post(4, { platforms: ['LinkedIn', 'Instagram'] })
  const agencyTasks = spawnPostTasksFromCalendar('brand_a', calendar, 12).map((t, i) => {
    const worked = { ...t, status: 'needs_review', payload: { ...t.payload, hook: `Hook ${i}`, caption: calendar[i].outerCaption, hashtags: '#Gist', generatedVisuals: ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="] } }
    return i % 2 ? approveTask(worked) : worked
  })
  const brand = (id, name, cal, tasks) => ({
    id, onboardingStage: 'live', calendarPhase: 'production', strategyApproved: true, researchVerified: true,
    strategy: { oneLineStrategy: 'Summaries you can check', targetAudience: 'Busy readers', persona: 'Direct', coreNarratives: 'Proof' },
    brandInfo: { name, industry: 'B2B SaaS', usp: 'Source-linked summaries', website: 'https://gistt.ink', platforms: ['LinkedIn', 'Instagram'], coreProducts: ['Gist'] },
    calendar: cal, agencyTasks: tasks,
  })
  const alpha = brand('brand_a', 'Gist Alpha', calendar, agencyTasks)
  if (scenario === 'design') {
    alpha.brandInfo = { ...alpha.brandInfo, name: 'Marlow Coffee', industry: 'Coffee', usp: 'Fresh coffee for better mornings' }
    alpha.visualKit = { font: 'Georgia', palette: ['#24180f', '#dfac6a', '#fff4e3'],
      logoDataUrl: logo, directionMode: 'prompt', productShots: [], styleScreenshots: [] }
    alpha.calendar[0] = post(1, { format: 'Static', uploadedPhotoUrl: undefined, platform: 'LinkedIn', platforms: ['LinkedIn'],
      topic: 'Seed Topic 1 end', innerCopyHeadline: 'Start with better beans.', innerCopySubcopy: 'A fresher start to your morning.',
      outerCaption: 'Fresh coffee starts with the beans you choose.', platformCaptions: { LinkedIn: 'Fresh coffee starts with the beans you choose.' },
      captionOptions: ['A cup worth getting up for.', 'Turn a small ritual into a better morning.'] })
    alpha.calendar[1] = post(2, { uploadedPhotoUrl: undefined, carouselSlides: marlowSlides, innerCopyHeadline: marlowSlides[0].headline,
      captionOptions: ['A few small changes make your next cup better.'], cta: 'Save this for your next brew.' })
    alpha.calendar[2] = post(3, { format: 'Text', uploadedPhotoUrl: undefined, captionOptions: ['Another way to introduce the same point.'],
      outerCaption: 'Good coffee is a daily ritual. Find the one small thing that makes yours better.', platformCaptions: { LinkedIn: 'Good coffee is a daily ritual. Find the one small thing that makes yours better.' } })
  }
  if (scenario === 'artwork') {
    const url = 'https://store.example/coffee.jpg'
    const offer = { ...newOffer('offer-fixture', 'Marlow coffee', 'product'), confirmedAt: new Date().toISOString(),
      link: 'https://store.example/marlow', photos: [{ id: 'marlow-photo', url, role: 'main', grade: 'use_as_is', ownPhoto: true }] }
    alpha.brandInfo = { ...alpha.brandInfo, name: 'Marlow Coffee', industry: 'Coffee', offers: [offer] }
    alpha.visualKit = { font: 'Arial', palette: ['#24180f', '#dfac6a', '#fff4e3'],
      logoDataUrl: logo, directionMode: 'prompt', productShots: [], styleScreenshots: [] }
    const text = 'Fresh coffee for better mornings. Save this for your next brew.'
    alpha.calendar[0] = post(1, { uploadedPhotoUrl: url, offerSelection: { offerId: offer.id, photoId: offer.photos[0].id },
      carouselSlides: marlowSlides, innerCopyHeadline: marlowSlides[0].headline, outerCaption: text,
      platformCaptions: { LinkedIn: text, Pinterest: text }, platforms: ['LinkedIn', 'Pinterest'] })
  }
  if (scenario === 'queue') {
    alpha.calendarPhase = 'approval'
    alpha.agencyTasks = []
    alpha.calendar = alpha.calendar.map(slot => ({ id: slot.id, topic: slot.topic, date: slot.date, platform: slot.platform,
      format: 'Static', pillar: slot.pillar, stage1Approved: false, conceptSummary: 'One idea worth sharing.' }))
  }
  if (withMomentMenu) {
    const stamp = new Date().toISOString()
    alpha.chatThreads = [{ id: 'blanc:moment-menus', title: 'Moments', createdAt: stamp, updatedAt: stamp, messages: [{
      id: 'moments-menu:test', momentMenuId: 'moments-menu:test', role: 'niks', mode: 'blanc',
      deskLabel: 'Moments', content: 'Next month: Winter Design Week', createdAt: stamp,
    }] }]
  }
  return { state: { activeBrandId: 'brand_a', brands: { brand_a: alpha, brand_b: brand('brand_b', 'Kaya Beta', [{ ...post(1), id: 'b_1', topic: 'Beta Topic end' }], []) } }, version: 0 }
}

// ------------------------------------------------------------------ Chrome
class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url); this.id = 0; this.pending = new Map(); this.on = new Map()
    this.ready = new Promise((r, j) => { this.ws.onopen = r; this.ws.onerror = j })
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.id) { const p = this.pending.get(m.id); this.pending.delete(m.id); if (p) { if (m.error) p.j(new Error(m.error.message)); else p.r(m.result) } } else this.on.get(m.method)?.(m.params)
    }
  }
  send(method, params = {}) {
    const id = ++this.id
    return new Promise((r, j) => {
      const timer = setTimeout(() => { this.pending.delete(id); j(new Error('Chrome did not answer ' + method)) }, 12000)
      this.pending.set(id, {
        r: value => { clearTimeout(timer); r(value) },
        j: error => { clearTimeout(timer); j(error) },
      })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  async eval(code) {
    const r = await this.send('Runtime.evaluate', { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval failed')
    return r.result.value
  }
  async until(expr, label, ms = 20000) {
    const end = Date.now() + ms
    while (Date.now() < end) { if (await this.eval(`return Boolean(${expr})`).catch(() => false)) return; await sleep(120) }
    const text = await this.eval('return document.body.innerText.slice(0, 1500)').catch(() => '')
    throw new Error(`Timed out: ${label}\n--- page ---\n${text}`)
  }
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'blanc-chrome-'))
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, '--window-size=1440,1000', '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' })
let cdp
const results = []

try {
  let wsUrl
  for (let i = 0; i < 60 && !wsUrl; i++) {
    wsUrl = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')?.webSocketDebuggerUrl).catch(() => null)
    if (!wsUrl) await sleep(200)
  }
  cdp = new Cdp(wsUrl)
  await cdp.ready
  for (const d of ['Page', 'Runtime']) await cdp.send(`${d}.enable`)
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })

  const net = { artwork: null, artworkRequests: 0, bodies: [], reply: null, failActions: false, uploads: 0, failUpload: false, scheduled: [], meta: null, chosen: null, momentItems: [], momentRequests: [], rejectMoment: false }
  const ok = (platform = 'LinkedIn') => ({ http: 200, body: { status: 'published', platform, externalId: 'urn:1', url: 'https://www.linkedin.com/feed/update/urn1', message: `Published to ${platform}.` } })
  await cdp.send('Fetch.enable', { patterns: [`${BASE}/*`, 'https://store.example/studio-artwork/*'].map(urlPattern => ({ urlPattern, requestStage: 'Request' })) })
  cdp.on.set('Fetch.requestPaused', async (p) => {
    const go = () => cdp.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {})
    if (p.request.url.includes('/api/publish')) {
      net.bodies.push(JSON.parse(p.request.postData || '{}'))
      const r = await net.reply()
      if (r.hang) return // never answered: the page's own time limit must end it
      if (r.delay) await sleep(r.delay)
      await cdp.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: r.http, responseHeaders: [{ name: 'content-type', value: 'application/json' }], body: Buffer.from(JSON.stringify(r.body)).toString('base64') }).catch(() => {})
      return
    }
    const answer = (body, code = 200) => cdp.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: code, responseHeaders: [{ name: 'content-type', value: 'application/json' }], body: Buffer.from(JSON.stringify(body)).toString('base64') }).catch(() => {})
    const u = p.request.url
    if (net.artwork && u.includes('/api/studio/pictures')) {
      net.artworkRequests++
      return answer(net.artwork.record)
    }
    if (net.artwork && (u.startsWith('https://store.example/studio-artwork/') || u.includes('/api/proxy-image'))) {
      const src = u.includes('/api/proxy-image') ? new URL(u).searchParams.get('url') : u
      const picture = net.artwork.images.get(src)
      if (picture) return cdp.send('Fetch.fulfillRequest', {
        requestId: p.requestId, responseCode: 200, body: picture.toString('base64'),
        responseHeaders: [{ name: 'content-type', value: 'image/png' }, { name: 'access-control-allow-origin', value: '*' }],
      }).catch(() => {})
    }
    if (net.artwork && u.includes('/api/channels?')) {
      return answer({ connected: true, approved: true, verified: true, targets: [], titles: [], terms: [],
        image: net.artwork.record.urls[0], text: 'Fresh coffee for better mornings.', preview: 'f'.repeat(64) })
    }
    if (u.includes('/api/agent-fyi')) {
      if (p.request.method === 'POST') {
        net.momentRequests.push(JSON.parse(p.request.postData || '{}'))
        if (net.rejectMoment) return answer({ error: 'This moment is no longer available or has too few open slots.' }, 409)
        net.momentItems = []
        return answer({ ok: true, postIds: ['post_3'] })
      }
      return answer({ items: net.momentItems })
    }
    if (u.includes('/api/media/upload')) return net.failUpload ? answer({ ok: false }, 503) : answer({ ok: true, url: `https://store.example/${++net.uploads}.jpg` })
    if (u.includes('/api/schedule')) {
      if (p.request.method === 'POST') {
        const b = JSON.parse(p.request.postData); net.scheduled.push(b)
        return answer({ ok: true, item: { id: `s${net.scheduled.length}`, post_id: b.postId, platform: 'linkedin', run_at: b.runAt, status: 'scheduled', note: null } })
      }
      if (p.request.method === 'DELETE') { net.scheduled.pop(); return answer({ ok: true }) }
      return answer({ ok: true, ready: true, items: [] })
    }
    if (u.includes('/api/auth/meta/status') && net.meta) {
      if (p.request.method === 'POST') { net.chosen = JSON.parse(p.request.postData).pageId; net.meta = { ...net.meta, connected: true, pageName: 'Gist Page', igUsername: 'gist' }; return answer({ ok: true }) }
      return answer(net.meta)
    }
    const isAction = p.request.method === 'POST' && Object.keys(p.request.headers).some((h) => h.toLowerCase() === 'next-action')
    if (net.failActions && isAction) return cdp.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'ConnectionFailed' }).catch(() => {})
    return go()
  })

  const THEME = `document.querySelector('[data-studio-theme]')?.getAttribute('data-studio-theme')`
  let theme = 'black'
  const readBrand = (id = 'brand_a') => cdp.eval(`
    const db = await new Promise((r, j) => { const q = indexedDB.open('keyval-store'); q.onsuccess = () => r(q.result); q.onerror = j })
    const raw = await new Promise((r) => { const q = db.transaction('keyval').objectStore('keyval').get('cadence-brand-storage'); q.onsuccess = () => r(q.result) })
    db.close()
    const b = JSON.parse(raw).state.brands[${JSON.stringify(id)}]
    return { calendar: b.calendar, agencyTasks: b.agencyTasks, chat: (b.chatThreads || []).flatMap((t) => t.messages.map((m) => m.content)) }`)
  const open = async (brand = 'brand_a') => {
    await cdp.send('Page.navigate', { url: `${BASE}/studio?brandId=${brand}` })
    await cdp.until(`document.body?.innerText?.includes(${JSON.stringify(brand === 'brand_a' ? 'Seed Topic 5 end' : 'Beta Topic end')})`, 'studio loaded', 60000)
    await sleep(500)
    if ((await cdp.eval(`return ${THEME}`)) !== theme) {
      await cdp.eval(`[...document.querySelectorAll('button')].find((b) => (b.title || '').includes('Pitch Black and Pure White')).click()`)
      await cdp.until(`${THEME} === ${JSON.stringify(theme)}`, `theme ${theme}`)
    }
  }
  const reset = async (withMomentMenu, scenario) => {
    net.artwork = null; net.artworkRequests = 0
    const initial = seed(withMomentMenu, scenario)
    if (scenario === 'artwork') {
      const brand = initial.state.brands.brand_a
      const draft = brand.calendar[0]
      const pictureBytes = fs.readFileSync(path.join(process.cwd(), 'public/sample/marlow/cover.jpg'))
      const images = await renderSavedPostPictures(postDesign(brand, draft), async () => pictureBytes)
      const urls = images.map((_, index) => `https://store.example/studio-artwork/${index + 1}.png`)
      net.artwork = { record: { key: currentArtworkKey(brand, draft), urls, source: draft.uploadedPhotoUrl, proof: 'local-fixture' },
        images: new Map(urls.map((url, index) => [url, images[index]])) }
    }
    net.bodies = []; net.reply = async () => ok(); net.failActions = false; net.uploads = 0; net.failUpload = false; net.scheduled = []; net.meta = null; net.chosen = null; net.momentItems = []; net.momentRequests = []; net.rejectMoment = false; llmDelay.ms = 0; llmDelay.draft = 0
    await cdp.send('Page.navigate', { url: `${BASE}/login` })
    await cdp.until(`document.readyState === 'complete'`, 'login page', 60000)
    await cdp.eval(`
      await new Promise((r) => { const q = indexedDB.deleteDatabase('keyval-store'); q.onsuccess = q.onerror = q.onblocked = () => r() })
      localStorage.clear(); localStorage.setItem('cadence-brand-storage', ${JSON.stringify(JSON.stringify(initial))})`)
    await open()
  }
  const click = async (text, scope = 'document') => {
    const hit = await cdp.eval(`
      const root = ${scope}; const b = [...root.querySelectorAll('button')].filter((x) => !x.disabled)
      const t = b.find((x) => x.innerText.trim() === ${JSON.stringify(text)}) || b.find((x) => x.innerText.includes(${JSON.stringify(text)}))
      if (!t) return false; t.click(); return true`)
    assert.ok(hit, `button not found: ${text}`)
    await sleep(250)
  }
  const MODAL = `document.querySelector('.fixed.inset-0.z-50')`
  const el = (id) => `document.querySelector('[data-testid="${id}"]')`
  const openPost = async (i) => {
    await click(typeof i === 'string' ? i : `Seed Topic ${i} end`, `document.querySelector('main')`)
    await cdp.until(el('verification-status-badge'), `post ${i} open`)
    await cdp.until(`!${el('post-preview-column')} || ${el('post-picture')}?.naturalWidth || ${el('post-preview-column')}.querySelector('iframe')`, `post ${i} preview ready`, 50000)
  }
  const closePost = () => cdp.eval(`document.querySelector('button[aria-label="Close production view"]')?.click()`).then(() => sleep(250))
  const state = () => cdp.eval(`
    const g = (id) => document.querySelector('[data-testid="' + id + '"]')
    return { badge: g('verification-status-badge')?.dataset.verificationStatus, badgeText: g('verification-status-badge')?.innerText.trim(), pub: g('stage2-publish-btn')?.innerText.trim(), pubOff: ((b) => b ? (b.tagName !== 'BUTTON' || b.disabled) : undefined)(g('stage2-publish-btn')),
      approveOff: g('stage2-approve-btn')?.disabled, notice: g('publish-notice')?.innerText.trim(), tone: g('publish-notice')?.dataset.noticeTone, unknown: g('publish-unknown-box')?.innerText, theme: ${THEME} }`)
  const typeInto = (selector, value) => cdp.eval(`
    const i = ${selector}; if (!i) throw new Error('no input')
    const proto = i.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(i, ${JSON.stringify(value)}); i.dispatchEvent(new Event('input', { bubbles: true }))`)
  const CHAT_INPUT = `[...document.querySelectorAll('input[type=text]')].find((i) => /^(Talk to|Tell) BLANC/.test(i.placeholder))`
  const sendChat = async (text) => {
    await cdp.eval(`[...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'New' || b.innerText.includes('+ New') || b.innerText.trim() === 'New Chat')?.click()`)
    await cdp.until(CHAT_INPUT, 'chat input')
    await typeInto(CHAT_INPUT, text)
    await sleep(150)
    await cdp.eval(`${CHAT_INPUT}.closest('form').requestSubmit()`)
  }
  const goCalendar = async () => {
    await cdp.eval(`[...document.querySelectorAll('nav button')].find((b) => b.innerText.trim().startsWith('Calendar')).click()`)
    await cdp.until(`document.body.innerText.includes('Seed Topic 5 end')`, 'calendar')
  }
  const shot = async (name) => fs.writeFileSync(path.join(OUT, `${name}_${theme}.png`), Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  const openWorkbench = async (title) => {
    await click('Onboarding', `document.querySelector('nav')`)
    await click('Performance')
    await cdp.until(`document.querySelector('table')?.innerText.includes(${JSON.stringify(title)})`, 'performance table')
    await click(title, `document.querySelector('table')`)
    // Every way into a post now opens the one post screen.
    await cdp.until(el('verification-status-badge') + ' && ' + el('stage2-approve-btn'), 'the one post screen opens from Performance')
  }
  const chatDone = async (n = 45000) => { const end = Date.now() + n; while (Date.now() < end) { const b = await readBrand(); if (b.chat.some((c) => c.startsWith('Done.'))) return b; await sleep(200) } throw new Error('chat did not finish') }

  const tests = {
    'R offer and saved channel send the finished file': async () => {
      await openPost(1)
      const picture = el('post-picture')
      const artwork = net.artwork.record
      assert.equal(await cdp.eval(`return ${picture}.src`), artwork.urls[0])
      assert.equal(net.artworkRequests, 1)
      await cdp.eval(`
        const create = URL.createObjectURL.bind(URL)
        URL.createObjectURL = blob => { if (blob instanceof Blob) window.lastDownload = blob; return create(blob) }`)
      await click('Download all images', MODAL)
      await cdp.until('window.lastDownload', 'offer ZIP available')
      const data = await cdp.eval(`return (await new Promise(r => { const reader = new FileReader(); reader.onload = () => r(reader.result); reader.readAsDataURL(window.lastDownload); })).split(',')[1]`)
      const zip = await JSZip.loadAsync(Buffer.from(data, 'base64'))
      assert.equal(Object.keys(zip.files).length, 5)
      for (const [index, name] of Object.keys(zip.files).entries()) {
        assert.deepEqual(await zip.file(name).async('nodebuffer'), net.artwork.images.get(artwork.urls[index]))
      }
      await click('Post on LinkedIn now', MODAL)
      await cdp.until(`${el('publish-notice')}?.dataset.noticeTone === 'published'`, 'offer published in fake')
      assert.deepEqual(net.bodies[0].imageUrls, artwork.urls)
      assert.equal(net.uploads, 0, 'the approved stored artwork never needs another upload')
      await click('Pinterest', MODAL)
      await click('Review Pinterest publishing options', MODAL)
      await cdp.until(`${MODAL}.innerText.includes('Publishing options approved.')`, 'saved channel reviewed')
      await cdp.until(`${MODAL}.innerText.includes('Pinterest uses the cover picture')`, 'cover-only delivery is described')
      net.reply = async () => ok('Pinterest')
      await click('Post on Pinterest now', MODAL)
      await cdp.until(`document.body.innerText.includes('Posted on Pinterest')`, 'Pinterest published in fake')
      assert.deepEqual(net.bodies[1].imageUrls, [artwork.urls[0]])
      await shot('offer-finished-artwork')
    },
    'N finished pictures and text layout': async () => {
      await openPost(1)
      const picture = el('post-picture')
      await cdp.until(`${picture}?.src?.startsWith('data:image/png') && ${picture}?.naturalWidth === 1080 && !${el('stage2-publish-btn')}?.disabled`, 'static picture', 50000)
      await shot('static')
      assert.ok(await cdp.eval(`return ${el('post-preview-column')}.contains(${el('caption-versions')})`))
      const staticPng = await cdp.eval(`return ${picture}.src`)
      await cdp.eval(`
        const create = URL.createObjectURL.bind(URL)
        URL.createObjectURL = blob => { if (blob instanceof Blob) window.lastDownload = blob; return create(blob) }
        const send = window.fetch.bind(window)
        window.fetch = (url, opts) => {
          if (String(url).includes('/api/media/upload')) window.lastPng = opts.body.get('file')
          return send(url, opts)
        }`)
      await click('Download all images', MODAL)
      await cdp.until('window.lastDownload', 'ZIP ready')
      const bytes = async blob => Buffer.from(await cdp.eval(`return (await new Promise(r => { const reader = new FileReader(); reader.onload = () => r(reader.result); reader.readAsDataURL(${blob}); })).split(',')[1]`), 'base64')
      const zip = await JSZip.loadAsync(await bytes('window.lastDownload'))
      const day = (await readBrand()).calendar[0].date
      const name = `marlow-coffee_${day}_linkedin_slide-01.png`
      assert.deepEqual(Object.keys(zip.files), [name])
      const expected = Buffer.from(staticPng.split(',')[1], 'base64')
      assert.deepEqual(await zip.file(name).async('nodebuffer'), expected)
      await click('Post on LinkedIn now', MODAL)
      await cdp.until('window.lastPng', 'publish PNG upload')
      assert.deepEqual(await bytes('window.lastPng'), expected)
      await closePost()
      await openPost(2)
      await cdp.until(`${picture}?.naturalWidth === 1080 && !${el('stage2-publish-btn')}?.disabled`, 'carousel picture', 50000)
      const slidePngs = new Set()
      for (let i = 1; i <= 5; i++) {
        await cdp.eval(`document.querySelector('[aria-label="Slide ${i}"]').click()`)
        await sleep(130)
        const src = await cdp.eval(`return ${picture}.src`)
        slidePngs.add(src)
        fs.writeFileSync(path.join(OUT, `carousel-slide-${i}_${theme}.png`), Buffer.from(src.split(',')[1], 'base64'))
        if (i === 1) await shot('carousel')
      }
      assert.equal(slidePngs.size, 5)
      await cdp.eval('window.lastDownload = null')
      await click('Download all images', MODAL)
      await cdp.until('window.lastDownload', 'carousel ZIP ready')
      const carousel = await JSZip.loadAsync(await bytes('window.lastDownload'))
      assert.deepEqual(Object.keys(carousel.files), Array.from({ length: 5 }, (_, i) => name.replace('01.png', `0${i + 1}.png`)))
      for (const [i, src] of [...slidePngs].entries()) {
        assert.deepEqual(await carousel.file(Object.keys(carousel.files)[i]).async('nodebuffer'), Buffer.from(src.split(',')[1], 'base64'))
      }
      await closePost()
      await openPost(3)
      assert.equal(await cdp.eval(`return Boolean(${el('post-preview-column')})`), false)
      assert.equal(await cdp.eval(`return ${MODAL}.querySelectorAll('textarea').length`), 1)
      assert.ok(await cdp.eval(`return ${MODAL}.contains(${el('caption-versions')})`))
      await shot('text-post')
      assert.ok(imageCalls.some(path => path === '/images/openai/gpt-image-2'))
    },
    'Q approve concepts and queue with three slots': async () => {
      await goCalendar()
      await click('List')
      llmDelay.ms = 2600
      llmDelay.draft = 2600
      await click('Seed Topic 1 end', 'document.querySelector("main")')
      for (let i = 0; i < 3; i++) await click('Keep and next', MODAL)
      await cdp.until(`[...document.querySelectorAll('[data-post-id]')].filter(r => r.innerText.includes('Making')).length === 3`, 'the three approved posts start')
      let afterThree = await readBrand()
      for (let i = 0; i < 12 && afterThree.calendar.filter(p => p.stage1Approved && p.productionStatus === 'producing').length < 3; i++) {
        await sleep(80)
        afterThree = await readBrand()
      }
      assert.equal(afterThree.calendar.filter(p => p.stage1Approved).length, 3)
      const activeThree = afterThree.calendar.filter(p => p.productionStatus === 'producing' || p.pictureStatus === 'making')
      assert.equal(activeThree.length, 3, JSON.stringify(afterThree.calendar.slice(0, 4)
        .map(p => ({ id: p.id, status: p.productionStatus, error: p.productionError, picture: p.pictureStatus }))))
      await cdp.eval("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
      await click('Keep all')
      await cdp.until('document.body.innerText.includes("Keep this tab open.")', 'batch notice')
      await shot('calendar-after-approve-all')
      let batch = await readBrand()
      for (let i = 0; i < 12 && batch.calendar.some(p => !p.stage1Approved); i++) { await sleep(120); batch = await readBrand() }
      assert.equal(batch.calendar.filter(p => p.stage1Approved).length, 12)
      assert.ok(batch.calendar.filter(p => p.productionStatus === 'queued').length >= 9)
      for (let i = 0; i < 10; i++) {
        const active = (await readBrand()).calendar.filter(p => p.productionStatus === 'producing' || p.pictureStatus === 'making')
        assert.ok(active.length <= 3)
        await sleep(150)
      }
      assert.doesNotMatch(await cdp.eval('return document.body.innerText'), /1 check needed/)
      llmDelay.ms = 15
      llmDelay.draft = 15
      await cdp.until('!document.body.innerText.includes("Keep this tab open.")', 'batch completed', 90000)
      const done = await readBrand()
      assert.equal(done.calendar.filter(p => p.designPlan?.length).length, 12, 'every post gets a layout plan')
      const photoPosts = done.calendar.filter(p => p.designPlan?.[0]?.layout === 'photo-hero')
      assert.equal(photoPosts.length, 6)
      assert.ok(photoPosts.every(p => p.generatedImageUrl), 'posts planned with a photo get one')
      assert.ok(done.calendar.filter(p => p.designPlan?.[0]?.layout === 'statement').every(p => !p.generatedImageUrl && !p.pictureStatus?.startsWith('mak')),
        'posts set in type make no picture and cost nothing')
    },
    '17 success': async () => {
      await openPost(1)
      await cdp.eval(`${el('stage2-publish-btn')}.click()`)
      await cdp.until(`${el('publish-notice')}?.dataset.noticeTone === 'published'`, 'published notice')
      let s = await state()
      assert.equal(s.pub, 'Posted on LinkedIn'); assert.equal(s.pubOff, true); assert.equal(net.bodies.length, 1)
      assert.ok(await cdp.eval(`return Boolean([...document.querySelectorAll('a')].find((a) => a.innerText.trim().startsWith('View') && a.href.includes('linkedin')))`))
      assert.deepEqual(net.bodies[0].imageUrls, ['https://store.example/1.jpg', 'https://store.example/2.jpg'], 'both slides go out, in order')
      await shot('17_published')
      await open(); await openPost(1); s = await state()
      assert.equal(s.pub, 'Posted on LinkedIn', 'must survive reload')
      const t = (await readBrand()).agencyTasks.find((x) => x.linkedPostId === 'post_1')
      assert.equal(t.status, 'approved', 'publishing records the approval')
    },
    '18 double click': async () => {
      net.reply = async () => ({ ...ok(), delay: 600 })
      await openPost(1)
      await cdp.eval(`const b = ${el('stage2-publish-btn')}; b.click(); b.click(); b.click()`)
      await cdp.until(`${el('stage2-publish-btn')}?.innerText.includes('Posted on LinkedIn')`, 'published')
      await sleep(400)
      assert.equal(net.bodies.length, 1)
    },
    '19 real timeout (no answer)': async () => {
      net.reply = async () => ({ hang: true })
      await openPost(1)
      const started = Date.now()
      await cdp.eval(`${el('stage2-publish-btn')}.click()`)
      await cdp.until(el('publish-unknown-box'), 'unknown box', 130000)
      assert.ok(Date.now() - started > 100000, 'must be a real client timeout')
      const s = await state()
      assert.match(s.unknown, /It is live/); assert.match(s.unknown, /not live, try again/)
      await sleep(1500)
      assert.equal(net.bodies.length, 1, 'never retried')
      await shot('19_unknown')
      await open(); await openPost(1)
      assert.ok((await state()).unknown, 'must survive reload')
      net.reply = async () => ok()
      await click('It is not live, try again', MODAL)
      await cdp.until(`${el('stage2-publish-btn')}?.innerText.includes('Posted on LinkedIn')`, 'manual retry works')
      assert.equal(net.bodies.length, 2)
    },
    '20 platforms independent': async () => {
      await openPost(4)
      await cdp.eval(`${el('stage2-publish-btn')}.click()`)
      await cdp.until(`${el('stage2-publish-btn')}?.innerText.includes('Posted on LinkedIn')`, 'published')
      await click('Instagram', MODAL)
      const s = await state()
      assert.equal(s.pub, 'Post on Instagram now'); assert.equal(s.pubOff, false)
    },
    '21 edits are checked automatically': async () => {
      await openPost(1)
      assert.equal((await state()).badge, 'passed')
      await shot('21_post_screen')
      await typeInto(`${MODAL}.querySelector('textarea')`, 'Every line in Gist links back to its source. EDITED')
      await sleep(250)
      const s = await state()
      assert.equal(s.badge, 'stale'); assert.equal(s.pubOff, true); assert.equal(s.approveOff, true)
      // Nobody presses a check button: BLANC checks the edited text by itself
      await cdp.until(`${el('verification-status-badge')}?.dataset.verificationStatus === 'passed'`, 'automatic re-check passes', 30000)
      assert.equal((await state()).approveOff, false)
      assert.match((await readBrand()).calendar[0].outerCaption, /EDITED$/, 're-check must not rewrite text')
      await shot('21_checked')
    },
    '22 brand switch mid-publish': async () => {
      let answered = false
      net.reply = async () => { await sleep(3500); answered = true; return ok() }
      await openPost(1)
      await cdp.eval(`${el('stage2-publish-btn')}.click()`)
      while (!net.bodies.length) await sleep(50)
      await cdp.eval(`window.history.pushState(null, '', '/studio?brandId=brand_b')`)
      await cdp.until(`document.body.innerText.includes('Beta Topic end') && !document.body.innerText.includes('Seed Topic 5 end')`, 'brand B on screen')
      assert.equal(answered, false, 'brand B must be on screen while the request is still running')
      while (!answered) await sleep(100)
      await sleep(1000)
      await click('Beta Topic end'); await cdp.until(el('verification-status-badge'), 'B post')
      const b = await state()
      assert.equal(b.pub, 'Post on LinkedIn now'); assert.equal(b.notice, undefined, 'no notice from brand A on brand B')
      assert.equal((await readBrand('brand_b')).calendar[0].publishResults, undefined)
      assert.equal((await readBrand('brand_a')).calendar[0].publishResults.linkedin.status, 'published')
      assert.equal(net.bodies[0].brandId, 'brand_a')
    },
    'A publish and edit while chat runs': async () => {
      let answered = false
      net.reply = async () => { await sleep(5000); answered = true; return ok() }
      llmDelay.ms = 12000
      await openPost(1)
      await cdp.eval(`${el('stage2-publish-btn')}.click()`)
      for (let i = 0; i < 100 && !net.bodies.length; i++) await sleep(50)
      await closePost()
      await sendChat('MOVE post two please')
      assert.equal(answered, false, 'chat must start from a snapshot taken before the publish finished')
      await goCalendar(); await openPost(3)
      await typeInto(`${MODAL}.querySelector('textarea')`, 'Founder wrote this during chat.')
      while (!answered) await sleep(100)
      await sleep(800)
      let b = await readBrand()
      assert.equal(b.calendar.find((p) => p.id === 'post_1').publishResults.linkedin.status, 'published')
      assert.ok(!b.chat.some((c) => c.startsWith('Done.')), 'chat must still be running')
      b = await chatDone(); await sleep(800); b = await readBrand()
      assert.equal(b.calendar.find((p) => p.id === 'post_2').topic, 'Moved by chat')
      assert.equal(b.calendar.find((p) => p.id === 'post_1').publishResults.linkedin.status, 'published')
      assert.equal(b.calendar.find((p) => p.id === 'post_3').outerCaption, 'Founder wrote this during chat.')
      await closePost(); await openPost(1)
      const s = await state()
      assert.equal(s.pub, 'Posted on LinkedIn'); assert.equal(s.pubOff, true)
      assert.equal(net.bodies.length, 1)
    },
    'B global correction keeps work': async () => {
      const before = (await readBrand().catch(() => null))?.agencyTasks || seed().state.brands.brand_a.agencyTasks
      await sendChat('CORRECT this everywhere')
      await chatDone(); await sleep(500)
      const b = await readBrand()
      const posts = b.agencyTasks.filter((t) => t.stage === 'copy')
      assert.equal(posts.length, 12)
      for (const t of before.filter((x) => x.stage === 'copy')) {
        const after = posts.find((x) => x.id === t.id)
        assert.equal(after.status, t.status); assert.equal(after.payload.hook, t.payload.hook)
        assert.deepEqual(after.payload.generatedVisuals, t.payload.generatedVisuals); assert.equal(after.versions.length, t.versions.length)
      }
      await goCalendar(); await openPost(1)
      const s = await state()
      assert.equal(s.badge, 'stale'); assert.equal(s.pubOff, true)
      await shot('B_correction')
    },
    'F change box redraft + exact text, opened from Performance': async () => {
      await openWorkbench('Seed Topic 5 end')
      assert.ok(!(await cdp.eval('return document.body.innerText')).includes('Reject with a reason'), 'Change replaces Reject')
      await typeInto(`[...document.querySelectorAll('input[type=text]')].find((i) => i.placeholder.startsWith('e.g. shorter caption'))`, 'Make the first line about checking in one click')
      await click('Send', MODAL)
      const expected = 'Check the summary in one click.\n\nGist links each line to the sentence it came from.\n\n#Gist #Reading'
      const until = Date.now() + 30000
      while (Date.now() < until && (await readBrand()).calendar.find(p => p.id === 'post_5').outerCaption !== expected) await sleep(200)
      const produced = (await readBrand()).calendar.find(p => p.id === 'post_5')
      assert.equal(produced.outerCaption, expected)
      await cdp.until(`${el('verification-status-badge')}?.dataset.verificationStatus === 'passed'`, 'redraft checked', 30000)
      const checked = (await readBrand()).calendar.find(p => p.id === 'post_5')
      assert.equal(checked.verificationReport.checkedTextHash, computePostTextFingerprint(checked))
      await shot('F_redraft')
      await cdp.until(`${el('stage2-publish-btn')} && !${el('stage2-publish-btn')}.disabled`, 'post now enabled', 30000)
      await cdp.eval(`${el('stage2-publish-btn')}.click()`)
      await sleep(300)
      if (!net.bodies.length) await cdp.eval(`[...document.querySelectorAll('button')].filter((b) => b.innerText.trim() === 'Publish now').pop().click()`)
      for (let i = 0; i < 50 && !net.bodies.length; i++) await sleep(100)
      assert.equal(net.bodies[0].caption, expected, 'sent text must equal checked text')
      assert.equal(net.bodies[0].postId, 'post_5')
    },
    'F2 chat draft': async () => {
      await sendChat('DRAFT post three')
      await cdp.until(`document.body.innerText.includes('I added the update to the post thread.')`, 'post thread handoff', 45000)
      const b = await readBrand()
      assert.equal(b.calendar.find((p) => p.id === 'post_3').outerCaption, 'Read the source, not the summary.\n\nGist shows where every line came from.\n\n#Gist')
      for (const id of ['post_1', 'post_2']) assert.equal(b.calendar.find((p) => p.id === id).verificationReport.status, 'passed')
      const draft = b.calendar.find(p => p.id === 'post_3')
      assert.equal(draft.verificationReport.checkedTextHash, computePostTextFingerprint(draft))
      await click('Open post thread')
      await cdp.until(`document.body.innerText.includes('Gist shows where every line came from.')`, 'post-scoped draft')
      await goCalendar(); await openPost(3)
      const s = await state()
      assert.equal(s.badge, 'passed')
    },
    'M Moments choice survives a failed save and opens the post thread after success': async () => {
      net.momentItems = [{
        id: 'moments-menu:test', agent: 'moments', summary: 'Next month: Winter Design Week',
        momentMenu: { month: '2027-01', cards: [{
          key: 'winter design week', date: '2027-01-15', from: '2027-01-01', until: '2027-01-15',
          moment: { name: 'Winter Design Week', type: 'event', source: 'https://example.com/events' },
          score: { reason: 'Relevant readers.', angle: 'Show a source-linked summary.', production: 'One photo.' },
          proof: { text: 'A checked example', source: 'https://example.com/case' },
        }] },
      }]
      await click('Moments')
      const fyi = `[...document.querySelectorAll('main div')].find(div => div.textContent.includes('Winter Design Week') && div.querySelector('a[href="https://example.com/case"]'))`
      await cdp.until(`${fyi} && document.body.innerText.includes('Add to calendar')`, 'Moments card and proof in the chat')
      net.rejectMoment = true
      await click('Add to calendar', fyi)
      await cdp.until(`${fyi}?.innerText.includes('too few open slots')`, 'rejected choice')
      assert.ok(await cdp.eval(`return ${fyi}.innerText.includes('Add to calendar')`))
      net.rejectMoment = false
      await click('Add to calendar', fyi)
      await cdp.until(`${CHAT_INPUT} && !document.body.innerText.includes('Add to calendar')`, 'post thread handoff')
      assert.equal((await state()).badge, undefined, 'a Moments choice should open the thread without launching drafting again')
      assert.deepEqual(net.momentRequests.map(request => request.choice), ['add', 'add'])
      assert.equal(net.bodies.length, 0)
    },
    'I save fails, nothing sent': async () => {
      net.failActions = true
      await openPost(1)
      await cdp.eval(`${el('stage2-publish-btn')}.click()`)
      await cdp.until(`${el('publish-notice')}?.innerText.includes('Could not save before publishing')`, 'save failed notice', 40000)
      const s = await state()
      assert.equal(s.tone, 'failed'); assert.equal(net.bodies.length, 0); assert.equal(s.pub, 'Post on LinkedIn now'); assert.equal(s.pubOff, false)
      await shot('I_not_saved')
    },
    'images fail, nothing sent': async () => {
      net.failUpload = true
      await openPost(1)
      await cdp.eval(`${el('stage2-publish-btn')}.click()`)
      await cdp.until(`${el('publish-notice')}?.innerText.includes('Could not prepare the images')`, 'image notice', 30000)
      assert.equal(net.bodies.length, 0); assert.equal((await state()).pub, 'Post on LinkedIn now')
    },
    'schedule and cancel': async () => {
      await openPost(2) // already approved: Schedule for later only shows after approval
      await click('Schedule for later', MODAL)
      const soon = new Date(Date.now() + 3 * 86400000); soon.setHours(9, 0, 0, 0)
      const local = `${soon.toLocaleDateString('sv')}T09:00`
      await typeInto(`document.querySelector('input[type="datetime-local"]')`, local)
      await click('Schedule for LinkedIn', MODAL)
      await cdp.until(`document.querySelector('[data-testid="publish-schedule"]')?.innerText.includes('Scheduled for LinkedIn')`, 'scheduled', 30000)
      assert.equal(net.scheduled.at(-1).runAt, soon.toISOString()); assert.equal(net.scheduled.at(-1).imageUrls.length, 2)
      assert.equal(net.bodies.length, 0, 'scheduling publishes nothing')
      await shot('schedule')
      await click('Cancel schedule', MODAL)
      await cdp.until(`document.querySelector('[data-testid="publish-schedule"]')?.innerText.includes('Schedule for later')`, 'cancelled')
    },
    'Meta account must be chosen': async () => {
      net.meta = { connected: false, configured: true, options: [{ pageId: '1', pageName: 'Sandwizzaa', igUsername: 'sw' }, { pageId: '2', pageName: 'Gist Page', igUsername: 'gist' }] }
      await click('Connectors', `document.querySelector('nav')`)
      await cdp.until(`[...document.querySelectorAll('select')].some((x) => x.textContent.includes('Sandwizzaa'))`, 'picker')
      assert.ok((await cdp.eval('return document.body.innerText')).includes('Account for Gist Alpha'))
      await shot('meta_picker')
      await cdp.eval(`const e = [...document.querySelectorAll('select')].find((x) => x.textContent.includes('Sandwizzaa')); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, '2'); e.dispatchEvent(new Event('change', { bubbles: true }))`)
      await cdp.until(`document.body.innerText.includes('@gist')`, 'chosen')
      assert.equal(net.chosen, '2')
      assert.ok(!(await cdp.eval('return document.body.innerText')).includes('Simulate'))
    },
    'theme survives reload': async () => {
      await cdp.send('Page.navigate', { url: `${BASE}/studio?brandId=brand_a` })
      await cdp.until(`document.body?.innerText?.includes('Seed Topic 5 end')`, 'reloaded', 60000)
      assert.equal(await cdp.eval(`return ${THEME}`), theme)
      await click('Schedules', `document.querySelector('nav')`)
      await cdp.until(`document.body.innerText.includes('Preview morning message')`, 'schedules screen')
      await shot('schedules')
    },
    'S approve schedules the post on its day': async () => {
      await openPost(7)
      const date = (await readBrand()).calendar.find(p => p.id === 'post_7').date
      await cdp.eval(`${el('stage2-approve-btn')}.click()`)
      await cdp.until(`${el('publish-notice')}?.innerText.includes('Scheduled for LinkedIn')`, 'approve schedules', 30000)
      assert.equal(net.scheduled.length, 1)
      assert.equal(net.scheduled[0].runAt, new Date(`${date}T09:00`).toISOString())
      assert.equal(net.bodies.length, 0, 'approving publishes nothing now')
      await cdp.until(`${el('publish-schedule')}?.innerText.includes('Scheduled for LinkedIn')`, 'schedule shown')
      assert.equal((await state()).approveOff, true, 'approve turns into Approved')
      await shot('approve_schedules')
    },
    'T every button on the calendar and post screen does something and nothing breaks': async () => {
      const errors = []
      cdp.on.set('Runtime.exceptionThrown', (e) => errors.push(e.exceptionDetails?.exception?.description || e.exceptionDetails?.text))
      // Buttons that send, spend or publish are covered by the scenarios above, not clicked blindly here.
      const SKIP = /Post on|Approve|Keep all|Keep and next|Drop this idea|Send|Download|Make|Remake|Generate|Full Month|Try again|Retry|It is live|not live|Publish now|Delete|Schedule for|Cancel schedule|Ask BLANC|Chat with BLANC|Close|^$/
      const snapshot = () => cdp.eval(`return location.href + '|' + document.body.innerText.length + '|' + document.querySelectorAll('[aria-pressed="true"],[data-studio-active="true"]').length + '|' + (document.activeElement?.outerHTML || '').slice(0, 80) + '|' + document.body.innerText.slice(0, 400) + '|' + [...document.querySelectorAll('[data-testid="post-picture"]')].map(i => i.src.slice(-60)).join(',')`)
      const sweep = async (scopeExpr, label) => {
        const names = await cdp.eval(`const r = ${scopeExpr}; return r ? [...r.querySelectorAll('button')].filter(b => !b.disabled).map(b => (b.innerText.trim() || b.getAttribute('aria-label') || '').slice(0, 60)) : []`)
        const silent = []
        for (const name of [...new Set(names)]) {
          if (SKIP.test(name)) continue
          const before = await snapshot()
          const hit = await cdp.eval(`const r = ${scopeExpr}; const b = r && [...r.querySelectorAll('button')].find(x => !x.disabled && (x.innerText.trim() || x.getAttribute('aria-label') || '').slice(0, 60) === ${JSON.stringify(name)}); if (!b) return false; b.click(); return true`)
          if (!hit) continue
          await sleep(300)
          const after = await snapshot()
          if (before === after) silent.push(name)
          assert.ok(await cdp.eval(`return document.body.innerText.includes('Gist Alpha')`), `${label}: "${name}" broke the page`)
        }
        return silent
      }
      await goCalendar()
      const calendarSilent = await sweep(`document.querySelector('main')`, 'calendar')
      await goCalendar()
      await openPost(1)
      const postSilent = await sweep(MODAL, 'post screen')
      cdp.on.delete('Runtime.exceptionThrown')
      console.log('  calendar buttons with no visible effect:', JSON.stringify(calendarSilent))
      console.log('  post screen buttons with no visible effect:', JSON.stringify(postSilent))
      assert.deepEqual(errors, [], 'no script errors while clicking')
      assert.deepEqual(calendarSilent, [], 'every calendar button does something')
      assert.ok(postSilent.every((n) => /^\d+$/.test(n)), `only the slide dot already showing may look idle: ${postSilent}`)
    },
    'future date asks first': async () => {
      await openPost(12)
      await cdp.eval(`${el('stage2-publish-btn')}.click()`)
      await cdp.until(el('future-date-confirm'), 'confirm box')
      assert.equal(net.bodies.length, 0)
      await click('Publish now', el('future-date-confirm'))
      await cdp.until(`${el('stage2-publish-btn')}?.innerText.includes('Posted on LinkedIn')`, 'published')
      assert.equal(net.bodies.length, 1)
    },
  }

  const only = process.env.ONLY
  for (theme of ['black', 'white']) {
    for (const [name, fn] of Object.entries(tests)) {
      if (only && !name.startsWith(only)) continue
      try {
        await reset(name.startsWith('M Moments'), name.startsWith('N ') ? 'design' : name.startsWith('Q ') ? 'queue' : name.startsWith('R ') ? 'artwork' : '')
        await fn()
        const seen = await cdp.eval(`return ${THEME}`)
        assert.equal(seen, theme, 'theme changed during the test')
        results.push(true); console.log(`PASS [theme=${seen}] ${name}`)
      } catch (err) {
        results.push(false); console.log(`FAIL [theme=${theme}] ${name}\n  ${String(err.message).slice(0, 900)}`)
        await shot(`FAIL_${name.replace(/\W+/g, '_')}`).catch(() => {})
      }
    }
  }
  console.log(`\n${results.filter(Boolean).length}/${results.length} passed. Screenshots: ${OUT}`)
} finally {
  cdp?.ws.close(); chrome.kill('SIGKILL'); llm.close(); llm.closeAllConnections?.()
  await sleep(300)
  fs.rmSync(profile, { recursive: true, force: true })
}
process.exit(results.length && results.every(Boolean) ? 0 : 1)
