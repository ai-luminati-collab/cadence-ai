import assert from 'node:assert/strict'
import test from 'node:test'

const { stylePatternBrief, readStylePatterns } = await import('../src/lib/style-patterns.ts')
const { compileAntiSlopVisualPrompt, generateFalVisual, isScreenProductBrand, pollFalVisualJob, selectFalEngine, signFalVisualJob, startFalVisualJob, verifyFalVisualJob } = await import('../src/lib/fal-visual-router.ts')

test('style reader keeps only the shared patterns, one line', () => {
  const brief = stylePatternBrief('Here you go: {"background":"soft cream paper","colours":"cream, ink black, one coral accent","energy":"still, calm","setting":"tidy desk","light":"window light from the left","framing":"close crop, lots of space","mood":"quiet focus"}')
  assert.match(brief, /^background: soft cream paper; colours: cream/)
  assert.match(brief, /mood: quiet focus$/)
  assert.equal(stylePatternBrief('{"background":"none","colours":"n/a"}'), '', 'too little to go on gives nothing')
  assert.equal(stylePatternBrief('not json'), '')
})

test('style reader skips unusable references without calling a model', async () => {
  assert.equal(await readStylePatterns(['https://x.test/logo.svg', 'data:image/gif;base64,AAAA']), '')
})

test('pictures take inspiration from patterns and never copy', () => {
  const prompt = compileAntiSlopVisualPrompt({ brandName: 'Gist', industry: 'Mac productivity app', subjectPrompt: 'Ending the day with a clear head',
    engine: 'gpt-image-2', preferTextFree: true, stylePatterns: 'background: soft cream; colours: cream and coral; mood: calm' })
  assert.match(prompt, /inspiration from the brand's style patterns \(background: soft cream/)
  assert.match(prompt, /not a template/)
  assert.match(prompt, /real moment from life/)
  assert.match(prompt, /Do not draw app screens/)
  assert.doesNotMatch(prompt, /faithfully preserve|exact aesthetic/i)
})

test('physical brands are not told to avoid screens', () => {
  const prompt = compileAntiSlopVisualPrompt({ brandName: 'Ethereal by UG', industry: 'jewellery', subjectPrompt: 'Ring on a hand', engine: 'gpt-image-2' })
  assert.doesNotMatch(prompt, /app screens/)
  assert.equal(isScreenProductBrand('jewellery'), false)
  assert.equal(isScreenProductBrand('SaaS'), true)
})

test('app brands get a real photographic scene by default', () => {
  assert.equal(selectFalEngine({ industry: 'Mac productivity app', prompt: 'Ending the day with a clear head' }), 'gpt-image-2')
  assert.equal(selectFalEngine({ industry: 'Mac productivity app', prompt: 'flat vector illustration of a clock' }), 'gpt-image-2')
})

test('style references never reach the image model; product photos stay exact', async () => {
  const saved = { fetch: globalThis.fetch, key: process.env.FAL_KEY }
  let sent
  process.env.FAL_KEY = 'test-key'
  globalThis.fetch = async (url, init) => {
    sent = { url: String(url), body: JSON.parse(init.body) }
    return new Response(JSON.stringify({ images: [{ url: 'https://fal.test/out.png' }] }), { status: 200 })
  }
  try {
    const styleOnly = await generateFalVisual({ brandName: 'Gist', industry: 'Mac productivity app', subjectPrompt: 'Clear head', stylePatterns: 'mood: calm; light: soft; colours: cream' })
    assert.equal(styleOnly.ok, true)
    assert.equal(sent.body.image_urls, undefined, 'no pictures sent when only style patterns exist')
    assert.doesNotMatch(sent.url, /\/edit$/)

    await generateFalVisual({ brandName: 'Ethereal by UG', industry: 'jewellery', subjectPrompt: 'Ring at dinner',
      referenceImageUrls: ['https://shop.test/ring.jpg'], hasProductPhotos: true })
    assert.deepEqual(sent.body.image_urls, ['https://shop.test/ring.jpg'])
    assert.match(sent.body.prompt, /Keep the product exactly as it is/)
    assert.match(sent.body.prompt, /do not reuse the photo's background/)
  } finally {
    globalThis.fetch = saved.fetch
    if (saved.key === undefined) delete process.env.FAL_KEY
    else process.env.FAL_KEY = saved.key
  }
})

const { designSkills, directScene, parseScene, sceneRequest } = await import('../src/lib/art-director.ts')
const { sceneBriefText } = await import('../src/lib/fal-visual-router.ts')

const gistScene = {
  thinking: 'Show the sensation of time lost.', copyIdea: 'Copying interrupts reading.', connection: 'A cold mug shows time passing.', layout: 'top-left',
  subject: 'a woman in her thirties in a grey knit jumper', action: 'leaning back from her laptop and rubbing her eyes',
  place: 'at a kitchen table late in the evening', proofDetail: 'a cold half-drunk mug of tea next to a printed report',
  composition: 'subject on the left third, table edge leading in', textSpace: 'the dark wall in the top third',
  camera: '35mm at eye level, a few steps back, shallow depth of field', light: 'one warm lamp from the right, cool glow from the screen',
  colour: 'warm cream and deep charcoal with a coral mug as the accent', mood: 'tired, end of a long day',
  avoid: ['readable screen content', 'stock smile'],
}

test('art director has all four design skills', () => {
  const skills = designSkills()
  for (const title of ['Scene direction', 'Composition and layout', 'Colour and light', 'Camera and craft']) assert.match(skills, new RegExp(`# Skill: ${title}`))
})

test('the art director is told the brand, the post and the style patterns', () => {
  const request = sceneRequest({ brandName: 'Gist', industry: 'Mac productivity app', aspect: '4:5', stylePatterns: 'mood: calm',
    post: { platform: 'LinkedIn', format: 'Carousel', topic: 'The 45 seconds you waste', caption: 'Summarising should not mean leaving the paragraph.' } })
  assert.match(request, /never its screen/)
  assert.match(request, /LinkedIn Carousel, 4:5/)
  assert.match(request, /style patterns \(take the feel, never copy\): mood: calm/)
  assert.match(sceneRequest({ brandName: 'Ethereal by UG', industry: 'jewellery', productPhoto: true, post: { topic: 'Rings for dinner' } }), /Decide how it best serves this post/)
})

test('a scene becomes photographer sentences in a fixed order', () => {
  const text = sceneBriefText(gistScene)
  assert.match(text, /^A woman in her thirties in a grey knit jumper, leaning back from her laptop and rubbing her eyes, at a kitchen table late in the evening\./)
  assert.match(text, /A true-to-life detail: a cold half-drunk mug/)
  assert.match(text, /Keep the dark wall in the top third calm and evenly toned, free of objects, for a headline/)
  assert.ok(text.indexOf('Camera:') < text.indexOf('Light:') && text.indexOf('Light:') < text.indexOf('Mood:'))
  assert.equal(sceneBriefText({ ...gistScene, subject: '', place: '' }), '', 'too thin to trust')
})

test('scene replies are parsed safely', () => {
  assert.equal(parseScene('no json here'), null)
  assert.equal(parseScene('{"subject":"","place":""}'), null)
  assert.deepEqual(parseScene(`Sure: ${JSON.stringify(gistScene)}`)?.avoid, ['readable screen content', 'stock smile'])
})

test('with a scene, the picture prompt leads with the scene and leaves the brand name out', () => {
  const prompt = compileAntiSlopVisualPrompt({ brandName: 'Gist', industry: 'Mac productivity app', subjectPrompt: 'The 45 seconds you waste',
    engine: 'gpt-image-2', preferTextFree: true, scene: { ...gistScene, proofDetail: 'a small Gist card beside a cold mug' }, stylePatterns: 'mood: calm' })
  assert.match(prompt, /^A real photograph for a Mac productivity app brand\. A woman in her thirties/)
  assert.doesNotMatch(prompt, /Gist/)
  assert.match(prompt, /Also avoid: readable screen content; stock smile\./)
  assert.match(prompt, /ZERO embedded text/)
})

test('no scene means the plain prompt is still made', async () => {
  const saved = process.env.SCALEWAY_API_KEY
  delete process.env.SCALEWAY_API_KEY
  try {
    assert.equal(await directScene({ brandName: 'Gist', industry: 'app', post: { topic: 'x' } }), null)
  } finally {
    if (saved !== undefined) process.env.SCALEWAY_API_KEY = saved
  }
})

const { DESIGN_JUDGEMENT, designSkill } = await import('../src/lib/art-director.ts')
const fsTest = await import('node:fs')

test('every design surface thinks first: judgement, not a checklist', () => {
  assert.match(DESIGN_JUDGEMENT, /not a checklist/)
  assert.match(DESIGN_JUDGEMENT, /Think first, about THIS brand and THIS post/)
  assert.match(DESIGN_JUDGEMENT, /should not look like copies of each other/)
  assert.match(designSkill('05'), /# Skill: Graphic design for slides/)
  assert.equal(designSkill('99'), '')
  const slides = fsTest.readFileSync(new URL('../src/lib/code-visual-engine.ts', import.meta.url), 'utf8')
  assert.match(slides, /\$\{DESIGN_JUDGEMENT\}/)
  assert.match(slides, /designSkill\('05'\)/)
  assert.match(slides, /"thinking":/)
  assert.match(slides, /Never a plain flat card with centred text/)
  const writer = fsTest.readFileSync(new URL('../src/actions/agencySuite.ts', import.meta.url), 'utf8')
  assert.equal((writer.match(/\$\{DESIGN_JUDGEMENT\}\\n\\n\$\{designSkill\('01'\)\}/g) || []).length, 2, 'both post writers get the scene skill')
})

test('the chosen kind of picture leads the scene; the reasoning stays out of the picture prompt', () => {
  const text = sceneBriefText({ ...gistScene, approach: 'a real moment', thinking: 'Tired professionals feel this at night.' })
  assert.match(text, /^Kind of picture: a real moment\. A woman in her thirties/)
  assert.doesNotMatch(text, /Tired professionals/)
  assert.equal(parseScene(JSON.stringify({ ...gistScene, approach: 'flat lay', thinking: 'why' }))?.approach, 'flat lay')
})

test('product scenes get art direction while the product rules still win', async () => {
  const { generateOfferScene } = await import('../src/lib/offers/scenes.ts')
  const prompts = []
  const offer = { id: 'o1', name: 'Rose serum', detailListConfirmed: true, detailList: [{ label: 'Size', value: '30 ml', exact: true }],
    photos: [{ id: 'p1', url: 'https://shop.test/a.jpg', ownPhoto: true }, { id: 'p2', url: 'https://shop.test/b.jpg', ownPhoto: true }], variants: [], scenes: [] }
  await generateOfferScene({ brandId: 'b', brandName: 'Brand', industry: 'skincare', offer, prompt: 'Bathroom shelf', placement: 'in a setting' }, {
    direct: async () => gistScene,
    generate: async (args) => { prompts.push(args.subjectPrompt); return { ok: false, error: 'stop', needsApiKey: true } },
  }).catch(() => null)
  assert.ok(prompts.length > 0, 'a picture was requested')
  assert.match(prompts[0], /Art direction: Kind of picture|Art direction: A woman in her thirties/)
  assert.match(prompts[0], /Preserve the product pixel-for-pixel/)
})

const { captionOptionsRequest, parseCaptionOptions } = await import('../src/lib/caption-options.ts')

test('other caption versions keep the facts and change the angle', () => {
  const request = captionOptionsRequest({ brandName: 'Any brand', industry: 'bakery', tone: ['warm'], platform: 'Instagram', format: 'Static',
    topic: 'Sourdough on Saturdays', caption: 'Fresh sourdough every Saturday from 8am. Come early.', rules: ['Never use emojis'] })
  assert.match(request, /Think first/)
  assert.match(request, /clearly different angle/)
  assert.match(request, /Add no new claims, prices or results/)
  assert.match(request, /Never use emojis/)
  const current = 'Fresh sourdough every Saturday from 8am. Come early.'
  const parsed = parseCaptionOptions(JSON.stringify({ thinking: 'x', options: [current, 'Saturday, 8am. The sourdough goes fast, so come early.',
    'short', 'Saturday, 8am. The sourdough goes fast, so come early.', 'Ever had sourdough still warm? Saturdays from 8am.', 'Third one that is long enough.', 'Fourth one that is long enough too.'] }), current)
  assert.deepEqual(parsed, ['Saturday, 8am. The sourdough goes fast, so come early.', 'Ever had sourdough still warm? Saturdays from 8am.', 'Third one that is long enough.'])
  assert.deepEqual(parseCaptionOptions('nope', current), [])
})

test('the post screen is one picture, one caption, other versions and one edit box; BLANC does the checks', () => {
  const modal = fsTest.readFileSync(new URL('../src/components/studio/Stage2ProductionModal.tsx', import.meta.url), 'utf8')
  for (const gone of ['Code Artboard', 'AI Photo (fal.ai)', 'Real Photo / Hybrid', 'Run check', 'Run Check To Approve', 'Attach Reference', 'Inner Copy'])
    assert.equal(modal.includes(gone), false, `${gone} should be gone`)
  assert.match(modal, /startOnce\(`produce:\$\{post\.id\}`\)/, 'makes the post when opened')
  assert.doesNotMatch(modal, /startOnce\(`picture:\$\{post\.id\}`\)/, 'opening a post never starts a paid picture')
  assert.match(modal, /fixes < 2 && startOnce\(`fix:/, 'fixes what the check finds, at most twice')
  assert.match(modal, /PICTURE_WORDS\.test\(instruction\)/, 'the edit box can change the picture too')
})

test('scene critic reads all copy and the image profile, then requests one rewrite', async () => {
  const calls = []
  const revised = { ...gistScene, subject: 'a pile of marked paragraphs beside a sand timer' }
  const result = await directScene({ brandName: 'Brand', industry: 'Productivity',
    post: { topic: 'Copying', headline: '45 seconds', caption: 'Stay in the document.', slides: [{ headline: 'One last jump', body: 'Back to the source.' }] },
    imageProfile: { palette: { background: '#ffeeff', accent: '#111111', ink: '#112233' }, font: 'Georgia',
      logos: [], feel: 'Editorial and dry', people: 'No people', settings: 'Worktable', avoid: 'Screens', history: [], lessons: [] },
  }, async request => {
    calls.push(request)
    return { text: JSON.stringify(calls.length === 1 ? gistScene : calls.length === 2
      ? { thinking: 'The gesture is vague.', copy: 2, brand: 3, note: 'Show the time lost with an object.' } : revised) }
  })
  assert.deepEqual(result, { ...revised, approach: '' })
  assert.equal(calls.length, 3)
  for (const value of ['45 seconds', 'Stay in the document.', 'Back to the source.', 'Editorial and dry', 'copyIdea', 'connection']) {
    assert.ok(calls[0].user.includes(value), value)
  }
  assert.match(calls[2].user, /Show the time lost with an object/)
})

test('production queue runs three jobs, deduplicates and starts the next when a slot opens', async () => {
  const { ProductionQueue } = await import('../src/lib/production-queue.ts')
  const queue = new ProductionQueue()
  const started = []
  const release = []
  const jobs = Array.from({ length: 6 }, (_, n) => queue.add(String(n), () => new Promise(resolve => {
    started.push(n)
    release[n] = resolve
  })))
  assert.equal(queue.add('0', () => assert.fail('duplicate')), jobs[0])
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(started, [0, 1, 2])
  release[1]()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(started, [0, 1, 2, 3])
  for (const n of [0, 2, 3]) release[n]()
  await new Promise(resolve => setImmediate(resolve))
  for (const n of [4, 5]) release[n]()
  await Promise.all(jobs)
})

test('a post the owner opens jumps the line instead of waiting silently behind the batch', async () => {
  const { ProductionQueue } = await import('../src/lib/production-queue.ts')
  const queue = new ProductionQueue(1)
  const started = []
  const release = {}
  const make = n => () => new Promise(resolve => { started.push(n); release[n] = resolve })
  const jobs = ['a', 'b', 'c', 'd'].map(n => queue.add(n, make(n)))
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(queue.isWaiting('d'), true)
  assert.equal(queue.add('d', () => assert.fail('duplicate'), { front: true }), jobs[3], 'same job, not a second one')
  release.a()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(started, ['a', 'd'], 'd went before b and c')
  for (const n of ['d', 'b', 'c']) { release[n]?.(); await new Promise(resolve => setImmediate(resolve)) }
  release.c?.()
  await Promise.all(jobs)
})

test('studio waits as long as the server for strategy and calendar, and shows a waiting post as waiting', async () => {
  const fs = await import('node:fs')
  const page = fs.readFileSync('src/app/(dashboard)/studio/page.tsx', 'utf8')
  assert.doesNotMatch(page, /timed out after 45s\. Click Retry/)
  assert.match(page, /const BRIEFING_WAIT_MS = 295_000/)
  assert.match(page, /\{ front: !automatic \}/)
  const modal = fs.readFileSync('src/components/studio/Stage2ProductionModal.tsx', 'utf8')
  assert.match(modal, /post\.productionStatus === 'queued'/)
  assert.match(modal, /Make this one next/)
})

const { getSceneDiagnostics, imageProfile, profileStyleHints } = await import('../src/lib/image-profile.ts')

test('profileStyleHints sends clean visual language to the image model, never raw JSON or default fallback hexes', () => {
  const unconfigured = imageProfile({ name: 'Gist', industry: 'Mac productivity app' })
  const hints = profileStyleHints(unconfigured)
  assert.doesNotMatch(hints, /[{}]/)
  assert.doesNotMatch(hints, /Arial|logos|history|lessons|#141518|#17212d/i)
  const configured = imageProfile({ name: 'Marlow', industry: 'Coffee roaster', primaryColorHex: '#2c1e16', secondaryColorHex: '#d48b3c', visualDirective: 'Warm morning light, tactile ceramic' })
  const configuredHints = profileStyleHints(configured)
  assert.match(configuredHints, /Warm morning light/)
  assert.match(configuredHints, /#2c1e16/)
  assert.doesNotMatch(configuredHints, /[{}]/)
  const prompt = compileAntiSlopVisualPrompt({
    brandName: 'Gist', industry: 'Mac productivity app', subjectPrompt: 'Clear head', engine: 'gpt-image-2',
    stylePatterns: '{"palette":{"background":"#17212d"},"font":"Arial","logos":0} mood: quiet editorial',
  })
  assert.doesNotMatch(prompt, /"palette"|"font"|"logos"/)
  assert.match(prompt, /mood: quiet editorial/)
})

test('non-photographic art director approaches are not contradicted by a real-photograph opening', () => {
  const prompt = compileAntiSlopVisualPrompt({
    brandName: 'Gist', industry: 'Mac productivity app', subjectPrompt: '50 words max', engine: 'gpt-image-2',
    scene: { ...gistScene, approach: 'editorial graphic collage with paper cut-out shapes' },
  })
  assert.match(prompt, /^An editorial visual for a Mac productivity app brand\./)
})

test('generateFalVisual polls fal.ai Queue API until COMPLETED and fetches response_url', async () => {
  const saved = { fetch: globalThis.fetch, key: process.env.FAL_KEY }
  const calls = []
  process.env.FAL_KEY = 'test-key'
  globalThis.fetch = async (url, init) => {
    const u = String(url)
    calls.push({ method: init?.method || 'GET', url: u })
    if (u === 'https://queue.fal.run/openai/gpt-image-2') {
      return new Response(JSON.stringify({
        request_id: 'req-123',
        status_url: 'https://queue.fal.run/openai/gpt-image-2/requests/req-123/status',
        response_url: 'https://queue.fal.run/openai/gpt-image-2/requests/req-123',
      }), { status: 200 })
    }
    if (u.endsWith('/status')) {
      return new Response(JSON.stringify({ status: 'COMPLETED' }), { status: 200 })
    }
    if (u.endsWith('/requests/req-123')) {
      return new Response(JSON.stringify({ images: [{ url: 'https://v3.fal.media/files/out.png' }] }), { status: 200 })
    }
    return new Response('unexpected', { status: 404 })
  }
  try {
    const res = await generateFalVisual({ brandName: 'Gist', industry: 'Mac productivity app', subjectPrompt: 'Clear head', timeoutMs: 15_000 })
    assert.equal(res.ok, true)
    assert.equal(res.data.imageUrl, 'https://v3.fal.media/files/out.png')
    assert.deepEqual(calls.map(c => c.method), ['POST', 'GET', 'GET'])
  } finally {
    globalThis.fetch = saved.fetch
    if (saved.key === undefined) delete process.env.FAL_KEY
    else process.env.FAL_KEY = saved.key
  }
})

test('directScene keeps a valid non-stock first scene if rewrite fails and records critic diagnostics', async () => {
  let n = 0
  const scene = await directScene({
    brandName: 'Gist', industry: 'Mac productivity app',
    post: { topic: 'Source-linked summaries', headline: 'Check the source line', caption: 'Stay in the document.' },
  }, async () => {
    n++
    if (n === 1) return { text: JSON.stringify(gistScene) }
    if (n === 2) return { text: JSON.stringify({ thinking: 'Could be sharper.', copy: 3, brand: 4, note: 'Tighter crop on hands.' }) }
    throw new Error('upstream timeout')
  })
  assert.ok(scene, 'valid first scene must not be discarded when rewrite fails')
  assert.equal(scene.subject, gistScene.subject)
  const diag = getSceneDiagnostics(scene)
  assert.equal(diag?.criticCopy, 3)
  assert.equal(diag?.criticBrand, 4)
  assert.equal(diag?.criticNote, 'Tighter crop on hands.')
  assert.equal(diag?.rewritten, false)
})

test('startFalVisualJob + pollFalVisualJob complete in short separate requests and reject non-fal queue URLs', async () => {
  const saved = { fetch: globalThis.fetch, key: process.env.FAL_KEY }
  let polls = 0
  process.env.FAL_KEY = 'test-key'
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u === 'https://queue.fal.run/openai/gpt-image-2') {
      return new Response(JSON.stringify({
        request_id: 'req-abc-123',
        status_url: 'https://queue.fal.run/openai/gpt-image-2/requests/req-abc-123/status',
        response_url: 'https://queue.fal.run/openai/gpt-image-2/requests/req-abc-123',
      }), { status: 200 })
    }
    if (u.endsWith('/status')) {
      polls++
      return new Response(JSON.stringify({ status: polls < 2 ? 'IN_PROGRESS' : 'COMPLETED' }), { status: 200 })
    }
    if (u.endsWith('/requests/req-abc-123')) {
      return new Response(JSON.stringify({ images: [{ url: 'https://v3b.fal.media/files/final.png' }] }), { status: 200 })
    }
    return new Response('unexpected', { status: 404 })
  }
  try {
    const started = await startFalVisualJob({ brandName: 'Gist', industry: 'Mac productivity app', subjectPrompt: 'Clear head' })
    assert.equal(started.ok, true)
    assert.equal(started.status, 'queued')
    const first = await pollFalVisualJob(started.job)
    assert.deepEqual(first, { ok: true, status: 'pending' })
    const second = await pollFalVisualJob(started.job)
    assert.equal(second.ok, true)
    assert.equal(second.status, 'done')
    assert.equal(second.data.imageUrl, 'https://v3b.fal.media/files/final.png')
    const rejected = await pollFalVisualJob({ ...started.job, statusUrl: 'https://evil.example/status' })
    assert.equal(rejected.ok, false)

    const token = signFalVisualJob(started.job, 'brand-1')
    assert.equal(verifyFalVisualJob(token, 'brand-1')?.requestId, 'req-abc-123')
    assert.equal(verifyFalVisualJob(token, 'brand-2'), null, 'token bound to another brand must fail')
    assert.equal(verifyFalVisualJob(token.slice(0, -2) + 'xx', 'brand-1'), null, 'tampered token must fail')
    const expiredToken = signFalVisualJob({ ...started.job, startedAt: Date.now() - 20 * 60_000 }, 'brand-1')
    assert.equal(verifyFalVisualJob(expiredToken, 'brand-1'), null, 'expired job token must fail')
  } finally {
    globalThis.fetch = saved.fetch
    if (saved.key === undefined) delete process.env.FAL_KEY
    else process.env.FAL_KEY = saved.key
  }
})

test('screen-product brand visualDirective UI/brand leaks are scrubbed before hitting the image model', () => {
  const prompt = compileAntiSlopVisualPrompt({
    brandName: 'Gist',
    industry: 'AI Summariser / Desktop Reading Utility',
    subjectPrompt: 'Source-linked reading',
    engine: 'gpt-image-2',
    stylePatterns: 'visual feel: Show the Gist panel in context, hovering beside real text in apps like Mail, Safari, or PDFs. Use clean, minimal UI. Warm daylight on timber.',
    visualKit: {
      palette: [],
      externalBrief: 'Show the Gist dashboard interface clearly. Calm natural grain.',
      productShots: [],
      styleScreenshots: [],
    },
  })
  assert.doesNotMatch(prompt, /\bGist\b/i)
  assert.doesNotMatch(prompt, /panel in context|minimal ui|dashboard interface/i)
  assert.match(prompt, /Warm daylight on timber/)
  assert.match(prompt, /Calm natural grain\./)
})

test('a settled production job releases its key before an immediate retry', async () => {
  const { ProductionQueue } = await import('../src/lib/production-queue.ts')
  const queue = new ProductionQueue(1)
  let runs = 0
  try {
    await queue.add('brand:p', async () => { throw new Error('dropped') })
    assert.fail('expected rejection')
  } catch (error) {
    assert.equal(error.message, 'dropped')
    assert.equal(queue.has('brand:p'), false)
  }
  await queue.add('brand:p', async () => { runs++ })
  assert.equal(queue.has('brand:p'), false)
  assert.equal(runs, 1)
})

test('a failed brand save stops offer picture generation before any request', async t => {
  const { makePostPicture } = await import('../src/lib/post-pictures.ts')
  const request = t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected request') })
  await assert.rejects(makePostPicture({
    brandId: 'brand', info: { offers: [{ id: 'offer', name: 'Tea' }] },
    post: { id: 'p', topic: 'Tea', offerSelection: { offerId: 'offer' } },
    sync: async () => false,
  }), /save the draft/i)
  assert.equal(request.mock.callCount(), 0)
})
