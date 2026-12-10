import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const { cleanCaptionOption } = await import('../src/lib/caption-options.ts')
const { findBannedCopyPatterns, runDeterministicQC } = await import('../src/lib/qc-gate.ts')
const {
  planSlides,
  enforceCarouselVariety,
  computeSlidesWordsHash,
  isFakeExploreCta,
  DESIGN_LAYOUTS,
} = await import('../src/lib/post-layouts.ts')
const { postDesign } = await import('../src/lib/post-design.ts')
const { renderSavedPostPictures } = await import('../src/lib/server/post-artwork-renderer.ts')
const { selectIndustryTasteEntries, readReferenceLibrary } = await import('../src/lib/reference-library.ts')

test('Phase 4: Other versions strip Angle notes and cap at 2 full readable options with separate Use buttons', () => {
  assert.equal(
    cleanCaptionOption('Angle: Founder proof — Every loaf is fermented for 28 hours before baking.'),
    'Every loaf is fermented for 28 hours before baking.'
  )
  assert.equal(
    cleanCaptionOption('Option 1: Direct angle\nFresh country sourdough comes out of the deck oven at 8 AM.'),
    'Fresh country sourdough comes out of the deck oven at 8 AM.'
  )

  const modalSrc = fs.readFileSync('src/components/studio/Stage2ProductionModal.tsx', 'utf8')
  assert.match(modalSrc, /slice\(0,\s*2\)/, 'Other versions displays at most 2 options')
  assert.match(modalSrc, /Use this version/, 'Each option has its own Use this version button')
  assert.doesNotMatch(modalSrc, /line-clamp-3/, 'Other versions are shown in full, not clipped to 3 lines')
  assert.match(modalSrc, /select-text/, 'Clicking option text lets the owner read/select without auto-swapping')
})

test('Phase 4: Banned-pattern check catches not-X-its-Y, one-line closers, hype words, em dashes, lists of three, and setup metadata', () => {
  const metadataHits = findBannedCopyPatterns('No website. Orders come through WhatsApp every morning.')
  assert.ok(metadataHits.some(h => h.kind === 'setup_metadata'))

  const notXYHits = findBannedCopyPatterns("It's not about baking bread, it's about building community.")
  assert.ok(notXYHits.some(h => h.kind === 'not_x_its_y'))

  const closerHits = findBannedCopyPatterns('We mill our own flour every morning.\nRead that again.')
  assert.ok(closerHits.some(h => h.kind === 'one_line_closer'))

  const hypeHits = findBannedCopyPatterns('A revolutionary approach to morning coffee.')
  assert.ok(hypeHits.some(h => h.kind === 'hype_word'))

  const dashHits = findBannedCopyPatterns('Baked fresh daily — straight from our Bandra oven.')
  assert.ok(dashHits.some(h => h.kind === 'em_dash'))

  const trioHits = findBannedCopyPatterns('No shortcuts. No fillers. No excuses.')
  assert.ok(trioHits.some(h => h.kind === 'list_of_three'))

  const cleanHits = findBannedCopyPatterns('Our country sourdough ferments for 28 hours in small batches and comes out of the oven at 8 AM.')
  assert.equal(cleanHits.length, 0)

  const qc = runDeterministicQC({
    platform: 'LinkedIn',
    format: 'Text',
    caption: 'No website. Orders come through WhatsApp. Revolutionary craft — read that again.',
  })
  assert.equal(qc.passed, false)
  assert.ok(qc.issues.some(i => i.code === 'placeholder_leak' && i.severity === 'blocker'))
  assert.ok(qc.issues.some(i => i.code === 'long_dash' && i.severity === 'blocker'))
})

test('Phase 4: Carousel slides vary layouts, avoid fake Explore buttons, key plans to slide words, and render with brand colours/logo', async () => {
  // Plain 5-slide prose carousel must never repeat adjacent layouts and must use >= 3 distinct layouts
  const proseSlides = [
    { headline: 'Why our loaves take two days', body: 'Slow fermentation changes both crust and crumb.' },
    { headline: 'Day one starts with wild starter', body: 'We mix flour, water, and levain in the afternoon.' },
    { headline: 'Overnight cold proof', body: 'Eighteen hours in the walk-in develops flavour.' },
    { headline: 'Baked dark on hearth stone', body: 'Steam gives the crust its blistered snap.' },
    { headline: 'Pick up a loaf before noon', body: 'Bandra kitchen opens at 8 AM.' },
  ]
  const plan = planSlides({ slides: proseSlides, hasPhoto: false, carousel: true, cta: 'Explore Audit Bakery' })
  assert.equal(plan.length, 5)
  for (let i = 1; i < plan.length; i++) {
    assert.notEqual(plan[i].layout, plan[i - 1].layout, `Slide ${i + 1} must not repeat slide ${i}'s layout`)
  }
  const uniqueLayouts = new Set(plan.map(p => p.layout))
  assert.ok(uniqueLayouts.size >= 3, `Expected >= 3 distinct layouts on 5-slide carousel, got ${uniqueLayouts.size}`)
  assert.equal(plan[4].cta, undefined, 'Fake "Explore [Brand]" CTA must be stripped')
  assert.equal(isFakeExploreCta('Explore Gist'), true)
  assert.equal(isFakeExploreCta('Pick up at Bandra'), false)

  // enforceCarouselVariety also repairs repeated plans returned by an art director
  const monotonous = enforceCarouselVariety([
    { layout: 'cover' },
    { layout: 'statement' },
    { layout: 'statement' },
    { layout: 'statement' },
    { layout: 'closing', cta: 'Explore Gist' },
  ])
  for (let i = 1; i < monotonous.length; i++) {
    assert.notEqual(monotonous[i].layout, monotonous[i - 1].layout)
  }
  assert.ok(new Set(monotonous.map(p => p.layout)).size >= 3)
  assert.equal(monotonous[4].cta, undefined)

  // Keying layout plans to slide words: editing slide text invalidates the old hash and recomputes plans
  const hashA = computeSlidesWordsHash(proseSlides)
  const editedSlides = proseSlides.map((s, idx) =>
    idx === 1 ? { headline: 'How we mix dough', body: '1. Feed levain\n2. Fold gently\n3. Cold proof' } : s
  )
  const hashB = computeSlidesWordsHash(editedSlides)
  assert.notEqual(hashA, hashB)

  const brand = {
    brandInfo: { name: 'Audit Bakery', primaryColorHex: '#FAF4EA', secondaryColorHex: '#9C4221', additionalColors: ['#231B15'] },
    visualKit: {
      colours: [
        { hex: '#FAF4EA', job: 'background' },
        { hex: '#231B15', job: 'text' },
        { hex: '#9C4221', job: 'accent' },
      ],
      font: 'Arial',
    },
  }
  const stalePost = {
    id: 'p_carousel',
    date: '2026-12-10',
    platform: 'Instagram',
    platforms: ['Instagram'],
    format: 'Carousel',
    pillar: 'Craft',
    topic: 'Sourdough',
    outerCaption: 'Slow fermented.',
    carouselSlides: editedSlides.map((s, i) => ({ slideNum: i + 1, ...s })),
    designPlan: plan,
    designPlanHash: hashA,
  }
  const recomputedDesign = postDesign(brand, stalePost)
  assert.equal(recomputedDesign.plans?.[1]?.layout, 'steps', 'Edited numbered-step slide must get a fresh steps plan')

  // All layouts including new editorial-card and split-text render valid PNGs
  assert.ok(DESIGN_LAYOUTS.includes('editorial-card'))
  assert.ok(DESIGN_LAYOUTS.includes('split-text'))
  const pngs = await renderSavedPostPictures({ ...recomputedDesign, font: 'Arial' }, async () => {
    throw new Error('no network in tests')
  })
  assert.equal(pngs.length, 5)
  for (const png of pngs) {
    assert.equal(png.subarray(1, 4).toString(), 'PNG')
  }
})

test('Phase 4: Taste Swipe filters strictly by brand industry (no electric car for a bakery) and handles card errors safely', () => {
  const syntheticEntries = [
    {
      id: 'ev_car_1',
      source: 'lib',
      kind: 'photo',
      industry: 'automotive',
      layout: 'bottom-band',
      layoutNotes: 'sleek electric car in dark garage',
      background: 'concrete garage',
      colours: 'silver, black',
      energy: 'bold',
      setting: 'modern garage with electric car',
      light: 'rim light',
      framing: 'wide shot',
      people: 'none',
      avoid: '',
      mood: 'futuristic',
      scrollStop: 'electric vehicle silhouette',
      vibeCluster: 'dark-moody',
      tags: ['auto', 'ev', 'car'],
    },
    {
      id: 'bakery_1',
      source: 'lib',
      kind: 'photo',
      industry: 'bakery / cafe',
      layout: 'bottom-band',
      layoutNotes: 'warm sourdough loaf on linen',
      background: 'wood table',
      colours: 'warm cream, crust brown',
      energy: 'calm',
      setting: 'artisan kitchen table',
      light: 'morning window light',
      framing: 'overhead close-up',
      people: 'none',
      avoid: '',
      mood: 'warm',
      scrollStop: 'fresh blistered crust',
      vibeCluster: 'tactile-craft',
      tags: ['bakery', 'food', 'sourdough'],
    },
    {
      id: 'saas_1',
      source: 'lib',
      kind: 'graphic',
      industry: 'B2B SaaS software',
      layout: 'top-left',
      layoutNotes: 'clean dashboard card',
      background: 'white',
      colours: 'blue, white',
      energy: 'calm',
      setting: 'minimal studio',
      light: 'flat',
      framing: 'centered',
      people: 'none',
      avoid: '',
      mood: 'crisp',
      scrollStop: 'clean typography',
      vibeCluster: 'editorial-minimal',
      tags: ['saas', 'software'],
    },
  ]

  const bakeryPicks = selectIndustryTasteEntries(syntheticEntries, {
    brandName: 'Audit Bakery',
    industry: 'Artisanal Sourdough Bakery',
    goal: 'Sell fresh sourdough loaves in Mumbai',
  })
  assert.ok(bakeryPicks.some(e => e.id === 'bakery_1'))
  assert.ok(!bakeryPicks.some(e => e.id === 'ev_car_1'), 'Bakery must never receive an electric car card')
  assert.ok(!bakeryPicks.some(e => e.id === 'saas_1'), 'Bakery must never receive an incompatible SaaS card')

  // Also test against the real reference library on disk: a bakery gets zero automotive/car entries
  const realEntries = readReferenceLibrary()
  if (realEntries.length > 0) {
    const realBakeryPicks = selectIndustryTasteEntries(realEntries, {
      brandName: 'Audit Bakery',
      industry: 'Bakery',
    })
    for (const entry of realBakeryPicks) {
      const text = [entry.industry, entry.setting, entry.scrollStop, ...entry.tags].join(' ')
      assert.doesNotMatch(text, /\b(electric car|electric vehicle|automotive|garage|sedan|suv)\b/i)
    }
  }

  // Taste generation loop catches per-card failures instead of crashing after card 1
  const onboardingSrc = fs.readFileSync('src/app/(dashboard)/onboarding/v2/page.tsx', 'utf8')
  assert.match(onboardingSrc, /single failed or timed-out card must never abort/i)
  const swipeSrc = fs.readFileSync('src/components/onboarding/TasteSwipe.tsx', 'utf8')
  assert.match(swipeSrc, /taste-stalled-fallback/)
  assert.match(swipeSrc, /onError=/)
})

test('Phase 4: Mobile calendar switches to a readable list view on phone viewports (< 768px)', () => {
  const calSrc = fs.readFileSync('src/components/studio/StudioCalendarView.tsx', 'utf8')
  assert.match(calSrc, /matchMedia\('\(max-width: 767px\)'\)/)
  assert.match(calSrc, /effectiveViewMode = isCompactViewport \? 'table' : viewMode/)
  assert.match(calSrc, /data-testid="calendar-list-view"/)
  assert.match(calSrc, /data-testid="calendar-empty-filter"/)
})
