import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const { planSlides, planNeedsPhoto, withPhotoCover, listItems, leadingFigure, DESIGN_LAYOUTS } = await import('../src/lib/post-layouts.ts')
const { parseLayoutPlan, directLayouts, layoutRequest } = await import('../src/lib/layout-director.ts')
const { postDesign, pictureInputs } = await import('../src/lib/post-design.ts')
const { renderSavedPostPictures } = await import('../src/lib/server/post-artwork-renderer.ts')

const gistCarousel = {
  platform: 'Instagram', format: 'Carousel', topic: 'Why you can check every Gist summary', cta: 'Download Gist',
  caption: 'Every point links back to the sentence it came from.',
  slides: [
    { headline: 'Why you can check every Gist summary', body: 'A summary you cannot check is just a confident guess.' },
    { headline: 'How it works', body: '1. Select any text\n2. Double tap Shift\n3. Read a short summary' },
    { headline: '2 taps to the gist of any page', body: '' },
    { headline: 'Try Gist on your next long read', body: '' },
  ],
}

test('layouts read from the words: lists become steps, figures lead, the last slide asks', () => {
  assert.deepEqual(listItems('1. Select any text\n2. Double tap Shift'), { items: ['Select any text', 'Double tap Shift'], numbered: true })
  assert.deepEqual(listItems('- Long intros\n- Filler'), { items: ['Long intros', 'Filler'], numbered: false })
  assert.equal(listItems('Just one sentence.').items.length, 0)
  assert.equal(leadingFigure('62% of readers skim'), '62%')
  assert.equal(leadingFigure('How it works'), '')
  const plan = planSlides({ slides: gistCarousel.slides, hasPhoto: false, carousel: true, cta: 'Download Gist' })
  assert.deepEqual(plan.map(p => p.layout), ['cover', 'steps', 'big-number', 'closing'])
  assert.deepEqual(plan[1].items, ['Select any text', 'Double tap Shift', 'Read a short summary'])
  assert.equal(plan[3].cta, 'Download Gist')
  assert.equal(leadingFigure('2 taps to the gist'), '2 taps', 'the unit word stays with a bare number')
  assert.equal(leadingFigure('1 page a day'), '1 page')
  // A bare digit with nothing after it reads badly as a giant figure, so it stays a statement.
  assert.equal(planSlides({ slides: [{ headline: '2026' }], hasPhoto: false, carousel: false })[0].layout, 'statement')
  assert.equal(planSlides({ slides: [{ headline: 'Fresh beans' }], hasPhoto: true, carousel: false })[0].layout, 'photo-hero')
})

test('type-led plans need no picture; an owner photo takes the first slide', () => {
  assert.equal(planNeedsPhoto(undefined), true, 'posts made before layouts keep making a picture')
  assert.equal(planNeedsPhoto([{ layout: 'cover' }, { layout: 'steps', items: ['a', 'b'] }]), false)
  assert.equal(planNeedsPhoto([{ layout: 'framed-photo' }]), true)
  assert.deepEqual(withPhotoCover([{ layout: 'cover', eyebrow: 'Gist' }, { layout: 'closing' }]),
    [{ layout: 'photo-hero', eyebrow: 'Gist' }, { layout: 'closing' }])
  assert.equal(withPhotoCover(undefined), undefined)
})

test('the layout director arranges the post’s words and cannot invent facts', () => {
  const answer = (slides) => JSON.stringify({ thinking: 'x', slides })
  const good = parseLayoutPlan(answer([
    { layout: 'cover', eyebrow: 'Checkable summaries' },
    { layout: 'steps', items: ['Select any text', 'Double tap Shift', 'Read a short summary'] },
    { layout: 'big-number', figure: '2 taps' },
    { layout: 'closing', cta: 'Download Gist' },
  ]), gistCarousel)
  assert.deepEqual(good.map(p => p.layout), ['cover', 'steps', 'big-number', 'closing'])

  const invented = parseLayoutPlan(answer([
    { layout: 'stat-row', stats: [{ value: '98%', label: 'accuracy' }, { value: '10x', label: 'faster' }] },
    { layout: 'list', items: ['Trusted by 5,000 teams', 'SOC 2 certified'] },
    { layout: 'big-number', figure: '3 taps' },
    { layout: 'photo-hero' },
  ]), gistCarousel)
  assert.equal(invented[0].layout, 'cover', 'made-up figures are refused')
  assert.equal(invented[1].layout, 'steps', 'made-up rows are refused, the copy plan is used')
  assert.equal(invented[2].layout, 'big-number')
  assert.equal(invented[2].figure, '2 taps', 'a figure not in the headline is refused, the copy figure is used')
  assert.equal(invented[3].layout, 'closing', 'a carousel shows a photo on slide 1 only')
  assert.equal(parseLayoutPlan('not json', gistCarousel), null)
  const request = layoutRequest(gistCarousel)
  for (const layout of DESIGN_LAYOUTS) assert.match(request, new RegExp(`- ${layout}:`))
  assert.match(request, /never add a fact, number, name or promise/)
})

test('director falls back to the copy plan when the model fails', async () => {
  const failing = async () => { throw new Error('timeout') }
  const result = await directLayouts(gistCarousel, {}, failing)
  assert.equal(result.planned, false)
  assert.deepEqual(result.plan.map(p => p.layout), ['cover', 'steps', 'big-number', 'closing'])
  const single = await directLayouts({ topic: 'Beans', slides: [{ headline: 'Fresh beans' }] }, { hasProductPhoto: true }, failing)
  assert.equal(single.plan[0].layout, 'photo-hero', 'a product photo still leads when the director is down')
})

test('every layout renders a full-size picture, and old posts keep their design binding shape', async () => {
  const post = {
    id: 'p1', date: '2026-12-10', platform: 'Instagram', platforms: ['Instagram'], format: 'Carousel', pillar: 'Proof', topic: gistCarousel.topic,
    carouselSlides: gistCarousel.slides.map((s, i) => ({ slideNum: i + 1, ...s })), outerCaption: gistCarousel.caption,
  }
  const brand = { brandInfo: { name: 'Gist', primaryColorHex: '#FFFFFF', secondaryColorHex: '#1E44A8', additionalColors: ['#0E1116'] } }
  assert.equal(postDesign(brand, post).plans, undefined, 'no plan, no change for existing posts')
  const plans = [
    { layout: 'cover', eyebrow: 'Checkable summaries' },
    { layout: 'steps', items: ['Select any text', 'Double tap Shift', 'Read a short summary'] },
    { layout: 'comparison', left: { title: 'A plain summary', points: ['Sounds sure', 'No way to check'] }, right: { title: 'A Gist summary', points: ['Each point links back', 'Numbers checked'] } },
    { layout: 'closing', cta: 'Download Gist' },
  ]
  const design = postDesign(brand, { ...post, designPlan: plans })
  assert.deepEqual(design.plans.map(p => p.layout), ['cover', 'steps', 'comparison', 'closing'])
  assert.match(pictureInputs(brand, { ...post, designPlan: plans }), /post-artwork-v3/)
  const extra = ['big-number', 'quote', 'list', 'stat-row', 'statement', 'framed-photo', 'photo-hero', 'poster', 'split']
  const slides = [...design.slides, ...extra.map(() => ({ headline: '2 taps to the gist', body: 'Select the text, double tap Shift.' }))]
  const allPlans = [...plans, ...extra.map(layout => ({ layout, figure: '2 taps', items: ['One', 'Two'], stats: [{ value: '2', label: 'taps' }, { value: '1', label: 'summary' }] }))]
  const pngs = await renderSavedPostPictures({ ...design, font: 'Arial', slides, plans: allPlans }, async () => { throw new Error('no network in tests') })
  assert.equal(pngs.length, slides.length)
  for (const png of pngs) {
    assert.equal(png.subarray(1, 4).toString(), 'PNG')
    assert.equal(png.readUInt32BE(16), 1080)
    assert.equal(png.readUInt32BE(20), 1350)
  }
})

test('production plans layouts first and skips the picture when no slide needs one', () => {
  const studio = fs.readFileSync('src/app/(dashboard)/studio/page.tsx', 'utf8')
  assert.match(studio, /planPostLayoutAction\(/)
  assert.match(studio, /!planNeedsPhoto\(post\.designPlan\)/)
  const modal = fs.readFileSync('src/components/studio/Stage2ProductionModal.tsx', 'utf8')
  assert.equal((modal.match(/withPhotoCover\(post\.designPlan\)/g) || []).length, 2, 'every way an owner adds a photo puts it on slide 1')
})

test('opening a draft respects queued picture work and type-only plans', async () => {
  const { shouldAutoStartPicture } = await import('../src/lib/post-layouts.ts')
  const type = [{ layout: 'statement' }]
  const photo = [{ layout: 'photo-hero' }]
  for (const stored of [false, true]) {
    assert.equal(shouldAutoStartPicture(undefined, stored, true), false, 'layout pending')
    assert.equal(shouldAutoStartPicture(photo, stored, true), false)
    assert.equal(shouldAutoStartPicture(photo, stored, false), true)
    assert.equal(shouldAutoStartPicture(undefined, stored, false), true, 'legacy draft')
    assert.equal(shouldAutoStartPicture(type, stored, false), stored)
    assert.equal(shouldAutoStartPicture(type, stored, true), stored, 'queue skips type-only plans')
  }
})
