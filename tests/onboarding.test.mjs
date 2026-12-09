import test from 'node:test'
import assert from 'node:assert/strict'

const { compileAntiSlopVisualPrompt } = await import('../src/lib/fal-visual-router.ts')
const { sceneRequest } = await import('../src/lib/art-director.ts')
const { buildScopedBrainContext } = await import('../src/lib/agent-runtime.ts')
const { runPostVerificationAudit } = await import('../src/lib/post-audit.ts')
const {
  BRAND_KIT_MAX_CHARS,
  buildPlaybackSentence,
  formatBrandKitForAgent,
  isOnboardingComplete,
  parseTasteTraitsFromFeel,
  resolveBrandPlatforms,
  summariseTasteAnswers,
} = await import('../src/lib/brand-kit.ts')
const { GOOGLE_FONTS, matchWebsiteFont, searchGoogleFonts } = await import('../src/lib/google-fonts.ts')
const { STYLE_PATTERN_FIELDS } = await import('../src/lib/style-patterns.ts')
const { getTasteCardPlanAction } = await import('../src/actions/taste.ts')
const {
  fakeFindPages,
  fakeRunOnboardingAudit,
  fakeScanCompetitors,
} = await import('../src/components/onboarding/fakes.ts')

test('art director request and visual prompt contain the full brand kit, never cut at 220 chars', () => {
  const longBrief =
    'Warm paper editorial compositions with generous margins, subtle grain, natural morning window light on timber tables, restrained typography, real tactile notebooks and coffee cups, crisp visual hierarchy, zero glossy 3D renders, zero glowing neon shapes, and calm negative space around the main focal point so headlines breathe easily across both mobile and desktop feeds.'
  assert.ok(longBrief.length > 300, 'fixture brief must exceed 220 characters')

  const kit = {
    font: 'Plus Jakarta Sans',
    fontUrl: 'https://example.com/plus-jakarta-sans.woff2',
    logoName: 'acme-logo.svg',
    logoDataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    colours: [
      { hex: '#FFF8EE', job: 'background', note: 'Warm paper base' },
      { hex: '#1B1B1F', job: 'text', note: 'Primary ink' },
      { hex: '#2A3BFF', job: 'accent', note: 'Highlight cobalt' },
    ],
    palette: ['#FFF8EE', '#1B1B1F', '#2A3BFF'],
    voice: {
      oneLine: 'Calm, specific, and plain-spoken',
      useWords: ['source', 'clear', 'proof'],
      neverWords: ['seamless', 'synergy', 'game-changer'],
    },
    rules: [
      'Always anchor every claim to one concrete example',
      'Never use stock handshakes or generic laptop smiles',
    ],
    externalBrief: longBrief,
    productShots: [],
    styleScreenshots: [],
    directionMode: 'prompt',
  }

  const artRequest = sceneRequest({
    brandName: 'Gist',
    industry: 'Coffee Roastery',
    aspect: '4:5',
    visualKit: kit,
    palette: kit.palette,
    post: { platform: 'Instagram', format: 'Static', topic: 'Fresh roast dates' },
  })
  assert.match(artRequest, /Plus Jakarta Sans/)
  assert.match(artRequest, /Warm paper base/)
  assert.match(artRequest, /Calm, specific, and plain-spoken/)
  assert.match(artRequest, /Always anchor every claim to one concrete example/)
  assert.ok(artRequest.includes('both mobile and desktop feeds'), 'full brief past 220 chars must reach art director')

  const compiled = compileAntiSlopVisualPrompt({
    brandName: 'Marlow',
    industry: 'Coffee Roastery',
    subjectPrompt: 'Freshly ground beans in morning light',
    engine: 'gpt-image-2',
    visualKit: kit,
  })
  assert.ok(compiled.includes('both mobile and desktop feeds'), 'fal prompt must keep full brief past 220 chars')

  // Very long kit is summarised cleanly and logged
  const hugeKit = { ...kit, externalBrief: longBrief.repeat(20) }
  const logged = []
  const origInfo = console.info
  console.info = (...args) => logged.push(args.join(' '))
  try {
    const summarised = formatBrandKitForAgent(hugeKit, { scope: 'art' })
    assert.ok(summarised.length <= BRAND_KIT_MAX_CHARS)
    assert.ok(logged.some((line) => line.includes('[BLANC:brand-kit]') && line.includes('summarised')))
  } finally {
    console.info = origInfo
  }
})

test('copywriter brain context and checker receive full brand kit rules and banned words', async () => {
  const brandInfo = {
    name: 'Marlow Coffee',
    industry: 'Coffee Roastery',
    website: 'https://marlow.example',
    coreProducts: ['Morning Roast'],
    primaryAudiences: ['Home brewers'],
    primaryGoals: ['Subscriptions'],
    tone: ['Calm'],
    communicationStyle: 'Plain',
    platforms: ['Instagram', 'LinkedIn'],
    referenceUrls: [],
  }
  const visualKit = {
    font: 'Lora',
    colours: [{ hex: '#FFF8EE', job: 'background' }],
    palette: ['#FFF8EE'],
    voice: {
      oneLine: 'Calm and honest',
      useWords: ['fresh', 'roast'],
      neverWords: ['synergistic'],
    },
    rules: ['Never mention instant coffee'],
    productShots: [],
    styleScreenshots: [],
    directionMode: 'prompt',
  }

  const copyBrain = buildScopedBrainContext({ brandInfo, visualKit }, 'copy')
  assert.match(copyBrain, /BRAND KIT \(READ-ONLY\)/)
  assert.match(copyBrain, /synergistic/)
  assert.match(copyBrain, /Never mention instant coffee/)

  let capturedEvidence = ''
  await runPostVerificationAudit({
    brandInfo,
    visualKit,
    content: {
      platform: 'LinkedIn',
      format: 'Static',
      outerCaption: 'Our synergistic Morning Roast is roasted fresh on Tuesdays.',
    },
    runStopOverride: async () => ({ ok: true, data: { passed: true }, model: 'fake' }),
    runJsonOverride: async (opts) => {
      capturedEvidence = opts.user
      return {
        ok: true,
        data: { factualPassed: true, guardrailPassed: true, formatPassed: true, issues: [] },
        model: 'fake',
      }
    },
  })
  assert.match(capturedEvidence, /BRAND KIT/)
  assert.match(capturedEvidence, /Never mention instant coffee/)
  assert.match(capturedEvidence, /synergistic/)
})

test('resolveBrandPlatforms respects owner ticks verbatim (BLA-19)', () => {
  assert.deepEqual(
    resolveBrandPlatforms({ platforms: ['Instagram', 'LinkedIn', 'Facebook', 'X'] }),
    ['Instagram', 'LinkedIn', 'Facebook', 'X']
  )
  assert.deepEqual(resolveBrandPlatforms({ platforms: ['LinkedIn'] }), ['LinkedIn'])
  assert.deepEqual(resolveBrandPlatforms({ platforms: [] }, ['Instagram']), ['Instagram'])
})

test('Google Fonts catalog ships metadata and matches website fonts cleanly', () => {
  assert.ok(GOOGLE_FONTS.length > 1000, `expected >1000 Google Fonts, got ${GOOGLE_FONTS.length}`)
  const exact = matchWebsiteFont('Playfair Display')
  assert.equal(exact.exact, true)
  assert.equal(exact.matchedFont, 'Playfair Display')
  assert.equal(exact.note, undefined)

  const paid = matchWebsiteFont('Circular')
  assert.equal(paid.exact, false)
  assert.equal(paid.matchedFont, 'Plus Jakarta Sans')
  assert.equal(paid.note, 'Your site uses Circular. The closest free match is Plus Jakarta Sans.')

  const results = searchGoogleFonts('jakarta', 'sans', 10)
  assert.ok(results.some((r) => r.family === 'Plus Jakarta Sans'))
})

test('taste card plan uses library clusters, all style fields, and 1-in-4 contrast after first 8', async () => {
  const wave1 = await getTasteCardPlanAction({ brandName: 'Gist', industry: 'B2B Software' })
  assert.equal(wave1.length, 20)
  for (const card of wave1) {
    for (const key of STYLE_PATTERN_FIELDS) {
      assert.ok(card.tags[key], `missing style pattern tag ${key} on ${card.cardId}`)
    }
    assert.ok(['graphics', 'people', 'balance'].includes(card.tags.mix))
    assert.ok(['real', 'none'].includes(card.tags.faces))
  }
  const secondWave = wave1.slice(8, 20)
  const contrastIndices = secondWave.map((c, idx) => (c.isContrast ? idx : -1)).filter((i) => i >= 0)
  assert.deepEqual(contrastIndices, [3, 7, 11], 'expected 1 contrast card in every 4 after the first 8')

  const sampleAnswers = wave1.slice(0, 8).map((c, idx) => ({
    cardId: c.cardId,
    url: `https://example.com/${c.cardId}.png`,
    tags: { ...c.tags, energy: 'calm', mix: 'graphics', faces: 'none', colours: 'warm cream' },
    answer: idx % 2 === 0 ? 'love' : 'like',
    at: new Date().toISOString(),
  }))
  const summary = summariseTasteAnswers(sampleAnswers)
  assert.equal(summary.summaryLine, 'Calm, mostly graphic, no faces, warm colours')
  assert.match(summary.profilePatch.feel, /Calm, mostly graphic/)
})

test('existing finished and legacy brands skip onboarding while unfinished brands resume', () => {
  const legacyBrand = {
    id: 'legacy_1',
    hasOnboarded: true,
    researchVerified: true,
    brandInfo: { name: 'Legacy Co', industry: 'SaaS', primaryAudiences: [], primaryGoals: [], tone: [], communicationStyle: '', platforms: ['LinkedIn'], referenceUrls: [] },
  }
  const finishedNewBrand = {
    id: 'new_done',
    hasOnboarded: true,
    researchVerified: true,
    brandInfo: {
      name: 'Done Co',
      industry: 'SaaS',
      primaryAudiences: [],
      primaryGoals: [],
      tone: [],
      communicationStyle: '',
      platforms: ['LinkedIn', 'Instagram'],
      referenceUrls: [],
      onboarding: { step: 8, done: ['playback'], startedAt: '2026-12-09T00:00:00Z', finishedAt: '2026-12-09T00:10:00Z' },
      competitorHandles: [{ id: 'c1', name: 'Hootsuite', handles: {}, addedAt: '2026-12-09T00:00:00Z', approvedAt: '2026-12-09T00:02:00Z' }],
    },
    visualKit: { voice: { oneLine: 'Calm and plain-spoken', useWords: [], neverWords: [] }, productShots: [], styleScreenshots: [], directionMode: 'prompt' },
  }
  const unfinishedBrand = {
    id: 'wip_1',
    hasOnboarded: false,
    researchVerified: false,
    brandInfo: {
      name: 'WIP Co',
      industry: '',
      primaryAudiences: [],
      primaryGoals: [],
      tone: [],
      communicationStyle: '',
      platforms: [],
      referenceUrls: [],
      onboarding: { step: 5, done: ['welcome', 'website', 'platforms', 'competitors'], startedAt: '2026-12-09T00:00:00Z' },
    },
  }

  assert.equal(isOnboardingComplete(legacyBrand), true)
  assert.equal(isOnboardingComplete(finishedNewBrand), true)
  assert.equal(isOnboardingComplete(unfinishedBrand), false)

  const playback = buildPlaybackSentence(finishedNewBrand)
  assert.match(playback, /^Done Co:/)
  assert.match(playback, /LinkedIn and Instagram/)
  assert.match(playback, /watching Hootsuite/)
  assert.match(playback, /Right\?$/)

  // Owner edits made via "Change" (e.g. Calm -> Bold) saved in imageProfile.feel must win over raw tasteAnswers
  const editedTasteBrand = {
    ...finishedNewBrand,
    brandInfo: {
      ...finishedNewBrand.brandInfo,
      tasteAnswers: [
        {
          cardId: 'taste_card_1',
          url: 'https://example.com/1.png',
          tags: { energy: 'calm', mix: 'graphics', faces: 'none', colours: 'warm cream' },
          answer: 'love',
          at: '2026-12-09T00:05:00Z',
        },
      ],
      imageProfile: {
        palette: { background: '#FFF8EE', accent: '#2A3BFF', ink: '#1B1B1F' },
        font: 'Fraunces',
        logos: [],
        feel: 'Bold, mostly graphic, no faces, warm colours; mood: refined',
        people: 'No people',
        settings: 'editorial',
        avoid: 'clutter',
        lessons: [],
        history: [],
      },
    },
  }
  const editedPlayback = buildPlaybackSentence(editedTasteBrand)
  assert.match(editedPlayback, /\bbold,/i, 'playback sentence must honour edited Bold feel')
  assert.deepEqual(parseTasteTraitsFromFeel(editedTasteBrand.brandInfo.imageProfile.feel), {
    energy: 'bold',
    mix: 'graphics',
    faces: 'none',
    colours: 'warm',
  })
})

test('security guards: brandKit uses Jina + checkBrandAccess, taste rebuilds plan server-side, OAuth clears popup cookie', async () => {
  const fs = await import('node:fs')
  const brandKitSrc = fs.readFileSync(new URL('../src/actions/brandKit.ts', import.meta.url), 'utf8')
  const tasteSrc = fs.readFileSync(new URL('../src/actions/taste.ts', import.meta.url), 'utf8')
  const metaConnectSrc = fs.readFileSync(new URL('../src/app/api/auth/meta/connect/route.ts', import.meta.url), 'utf8')
  const liConnectSrc = fs.readFileSync(new URL('../src/app/api/auth/linkedin/connect/route.ts', import.meta.url), 'utf8')

  assert.match(brandKitSrc, /extractWebsiteContent/, 'detectWebsiteBrandKitAction must read websites via Jina')
  assert.equal(/fetch\(safeUrl/.test(brandKitSrc), false, 'detectWebsiteBrandKitAction must not directly fetch owner website')
  assert.match(brandKitSrc, /detectWebsiteBrandKitAction[\s\S]*checkBrandAccess\(params\.brandId,\s*'edit'\)\s*\n\s*if\s*\(!access\.ok\)/)
  assert.match(brandKitSrc, /selectGoogleFontAction[\s\S]*checkBrandAccess\(params\.brandId,\s*'edit'\)\s*\n\s*if\s*\(!access\.ok\)/)

  assert.equal(/subjectPrompt\s*:\s*params\.subjectPrompt/.test(tasteSrc), false, 'startTasteCardAction must ignore browser subjectPrompt')
  assert.match(tasteSrc, /startTasteCardAction[\s\S]*getTasteCardPlanAction/)
  assert.match(tasteSrc, /Unknown taste card/)

  assert.match(metaConnectSrc, /cookies\.delete\('blanc_oauth_popup'\)/)
  assert.match(liConnectSrc, /cookies\.delete\('blanc_oauth_popup'\)/)
})

test('onboarding fakes cover scan (6 found, exclude, fail), findPages (2 of 3), and audit (normal, thin, failed)', async () => {
  const firstScan = await fakeScanCompetitors('brand_1')
  assert.equal(firstScan.status, 'found')
  assert.equal(firstScan.competitors.length, 6)

  const secondScan = await fakeScanCompetitors('brand_1', ['Hootsuite', 'Buffer'])
  assert.equal(secondScan.status, 'found')
  assert.equal(secondScan.competitors.some((c) => c.name === 'Hootsuite' || c.name === 'Buffer'), false)

  const failedScan = await fakeScanCompetitors('brand_failscan')
  assert.equal(failedScan.status, 'failed')
  assert.deepEqual(failedScan.competitors, [])

  const found = await fakeFindPages('brand_1', 'Gist', 'https://gistt.ink')
  assert.ok(found?.handles.instagram)
  assert.ok(found?.handles.linkedin)
  assert.equal(found?.handles.facebook, undefined)

  const audit = await fakeRunOnboardingAudit('brand_1', { brandName: 'Gist', competitorNames: ['Hootsuite'] })
  assert.ok(audit.accounts.some((a) => a.status === 'read' && a.enoughData))
  assert.ok(audit.accounts.some((a) => a.status === 'read' && !a.enoughData))
  assert.ok(audit.accounts.some((a) => a.status === 'failed'))
})

test('an empty Instagram pull says the reason Apify gave, and taste cards come from the real library, not new pictures', async () => {
  const { runAudit } = await import('../src/lib/competitors/audit.ts')
  const audit = await runAudit([{ side: 'brand', name: 'Gist', handles: { instagram: 'https://www.instagram.com/readthegist.app/' } }],
    async () => ({ posts: [], reason: 'Profile is private' }), new Date('2026-12-09T00:00:00Z'))
  assert.equal(audit.accounts[0].postsRead, 0)
  assert.match(audit.accounts[0].note, /Gist hasn't posted on Instagram yet/)
  const fs = await import('node:fs')
  const taste = fs.readFileSync('src/actions/taste.ts', 'utf8')
  assert.match(taste, /const fromLibrary = await libraryTastePlan\(params\)/)
  assert.match(taste, /if \(planItem\.libraryUrl\) return \{ success: true, status: 'done', url: planItem\.libraryUrl \}/)
  const api = fs.readFileSync('src/components/onboarding/onboarding-api.ts', 'utf8')
  assert.ok(api.indexOf('if (params.planItem.libraryUrl)') < api.indexOf("'startTasteCardAction'"), 'library cards return before any generation')
})

test('slow onboarding and studio calls run side by side through listed routes, not the one-at-a-time action line', async () => {
  const fs = await import('node:fs')
  const api = fs.readFileSync('src/components/onboarding/onboarding-api.ts', 'utf8')
  for (const job of ['startBrandDeepResearch', 'pollDeepResearch', 'researchBrand', 'scanCompetitors', 'runOnboardingAudit', 'detectWebsiteBrandKitAction', 'startTasteCardAction']) {
    assert.match(api, new RegExp("run<[^>]+>+\\('" + job + "'"), job + ' goes through the parallel route')
  }
  const studio = fs.readFileSync('src/app/(dashboard)/studio/page.tsx', 'utf8')
  for (const job of ['verifyPostAction', 'generateTwoWeekSprintCalendarAction', 'generatePresentationStrategyAction', 'generateFullMonthCalendarAction']) {
    assert.match(studio, new RegExp("parallelCall<[^>]+>+\\('/api/studio/run', '" + job + "'"), job + ' goes through the parallel route')
  }
  const { runListedJob } = await import('../src/lib/parallel-call.ts')
  const jobs = { echo: async (a, b) => ({ a, b }) }
  const call = body => runListedJob(new Request('http://x/api', { method: 'POST', body: JSON.stringify(body) }), jobs)
  assert.deepEqual(await (await call({ job: 'echo', args: ['x', null] })).json(), { result: { a: 'x' } }, 'null goes back to undefined')
  assert.equal((await call({ job: 'constructor', args: [] })).status, 400, 'only listed jobs')
  assert.equal((await call({ job: 'toString', args: [] })).status, 400)
  assert.equal((await call({ job: 'nope', args: [] })).status, 400)
  assert.equal((await call({ job: 'echo', args: 'x' })).status, 400)
  const failing = { locked: async () => { throw new Error('Unauthorized') }, broken: async () => { throw new Error('db down') } }
  const callFailing = job => runListedJob(new Request('http://x/api', { method: 'POST', body: JSON.stringify({ job, args: [] }) }), failing)
  assert.equal((await callFailing('locked')).status, 401)
  const broken = await callFailing('broken')
  assert.equal(broken.status, 500)
  assert.deepEqual(await broken.json(), { error: 'Could not finish that. Try again.' }, 'no inner error text reaches the browser')
  const onboardingRoute = fs.readFileSync('src/app/api/onboarding/run/route.ts', 'utf8')
  assert.doesNotMatch(onboardingRoute, /agencySuite|publish|billing/i, 'onboarding route lists only onboarding jobs')
})

test('a kit that names a Google font never draws with another font file', async () => {
  const { fontFileFor } = await import('../src/lib/google-fonts.ts')
  const own = 'https://x.supabase.co/storage/v1/object/public/brand-media/u/b/fonts/inter-1733800000000.woff2'
  const oldUpload = 'https://x.supabase.co/storage/v1/object/public/brand-media/u/b/fonts/1733700000000_ab12cd.ttf'
  assert.equal(fontFileFor('Inter', own), own)
  assert.equal(fontFileFor('Inter', oldUpload), undefined, 'Inter with an old Afacad upload loads Inter by name')
  assert.equal(fontFileFor('Afacad Custom', oldUpload), oldUpload, 'an uploaded custom font keeps its file')
  assert.equal(fontFileFor('Inter', undefined), undefined)
  const editor = (await import('node:fs')).readFileSync(new URL('../src/components/onboarding/BrandKitEditor.tsx', import.meta.url), 'utf8')
  assert.match(editor, /updateKit\(\{ font: family, fontUrl: undefined \}\)/)
})

test('brand kit choices: palettes from the brand colour, four fonts, voices with samples, readable bold palette', async () => {
  const { paletteOptions, fontOptions, voiceOptions, brandAccent, lightness, KIT_SCREENS, RULE_SUGGESTIONS } = await import('../src/components/onboarding/kit-picks.ts')
  assert.deepEqual(KIT_SCREENS.map((s) => s.id), ['logo', 'colours', 'font', 'voice', 'rules'])
  const drafted = [{ hex: '#FFF8EE', job: 'background' }, { hex: '#1A1A1A', job: 'text' }, { hex: '#2A3BFF', job: 'accent' }]
  const palettes = paletteOptions(drafted)
  assert.equal(palettes.length, 4)
  assert.equal(palettes[0].id, 'website', 'the website palette comes first')
  assert.equal(brandAccent(drafted), '#2A3BFF')
  for (const p of palettes) assert.ok(p.colours.every((c) => /^#[0-9A-F]{6}$/.test(c.hex)), p.id)
  const bold = paletteOptions([{ hex: '#FFD400', job: 'accent' }]).find((p) => p.id === 'bold')
  assert.equal(bold.colours.find((c) => c.job === 'text').hex, '#141414', 'dark text on a bright yellow post')
  assert.ok(lightness('#FFFFFF') > lightness('#111111'))
  assert.equal(paletteOptions([])[0].id, 'light', 'no drafted colours still gives choices')
  const fonts = fontOptions('Plus Jakarta Sans')
  assert.equal(fonts.length, 4)
  assert.equal(new Set(fonts.map((f) => f.family.toLowerCase())).size, 4, 'no duplicate fonts')
  const voices = voiceOptions('Gist', { oneLine: 'Calm and exact.', useWords: [], neverWords: [] })
  assert.equal(voices[0].label, 'From your website')
  assert.ok(voices.every((v) => v.sample && v.oneLine))
  assert.ok(RULE_SUGGESTIONS.length >= 6)
})

test('calendar: one state per post, ideas first, two light gates only', async () => {
  const { postStage, postStageLabel } = await import('../src/lib/post-stage.ts')
  const none = new Set()
  const base = { id: 'p1', date: '2026-12-12', platform: 'Instagram', format: 'Static', topic: 'x', pillar: 'y' }
  assert.equal(postStage(base, none), 'idea')
  assert.equal(postStageLabel(base, none), 'Idea')
  assert.equal(postStage({ ...base, stage1Approved: true, productionStatus: 'producing' }, none), 'making')
  assert.equal(postStage({ ...base, stage1Approved: true, productionStatus: 'failed' }, none), 'attention')
  assert.equal(postStage({ ...base, stage1Approved: true, pendingQuestions: [{ id: 'q' }] }, none), 'attention')
  assert.equal(postStage({ ...base, publishStatus: 'published' }, none), 'posted')
  const fs = await import('node:fs')
  const view = fs.readFileSync('src/components/studio/StudioCalendarView.tsx', 'utf8')
  for (const gone of ['Approve all and send to the designer', 'Enter Live Workspace', 'Calendar Approval', 'Content Production', 'Preview 1 Draft']) {
    assert.ok(!view.includes(gone), `old gate copy is gone: ${gone}`)
  }
  assert.ok(view.includes('Keep and next') && view.includes('Drop this idea'))
})
