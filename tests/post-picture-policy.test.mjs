import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { makeFinishedPostPictures, isFinishedPictureBatch } from '../src/lib/server/post-picture-pipeline.ts'
import { uploadFinishedPictureBatch } from '../src/lib/server/store-post-pictures.ts'
import { basePhotoPrompt, briefSchema, designSchema, logoSignsOff, lookSchema, photoCheckSchema, settleLogo } from '../src/lib/post-picture-contract.ts'
import sharp from 'sharp'
import { renderClaudePicture } from '../src/lib/server/post-artwork-renderer.ts'
import { newOffer } from '../src/lib/offers/catalog.ts'

const photoUrl = 'https://fixture.test/tube.jpg'
const product = {
  ...newOffer('tea', 'Green Tea'), confirmedAt: '2026-12-10T12:00:00.000Z',
  photos: [{ id: 'tube', url: photoUrl, ownPhoto: true, grade: 'use_as_is', role: 'main' }],
  detailList: [{ feature: 'Pack size', value: '250 g', exact: true }],
}
const brand = { id: 'fixture', brandInfo: { name: 'Brand', industry: 'Tea shop', offers: [product] } }
const post = { id: 'p', platform: 'Instagram', topic: 'A quiet morning', format: 'Static', innerCopyHeadline: 'Pour slowly', outerCaption: 'Pour slowly.' }
const graphic = { kind: 'graphic', productId: null, subject: '', setting: '', lighting: '', framing: '' }
const photo = { kind: 'product', productId: 'tea', subject: 'Tea pouch', setting: 'On a pale ash table', lighting: 'Soft side light', framing: 'Close still life' }
const plan = slides => ({ idea: 'A quiet morning', concept: 'A quiet still life', slides })
const type = { kind: 'type', word: 'headline', x: 80, y: 690, w: 840, h: 230, size: 64, weight: 700, color: '#342010', align: 'left', lineHeight: 1.2 }
const graphicDesign = { background: '#fcf4e9', marks: [type] }
const photoDesign = { ...graphicDesign, marks: [{ kind: 'photo', x: 80, y: 60, w: 840, h: 550, fit: 'contain' }, type] }
const photoResult = endpoint => ({ ok: true, data: { endpoint, imageUrl: 'https://fixture.test/base.png' } })
const verified = { usable: true, reason: '', visibleText: ['250 g'], matches: [] }

test('a carousel uses a Claude brief and Claude code for each slide and only edits the exact product photo', async () => {
  let rendered = 0
  const calls = []
  const batch = await makeFinishedPostPictures({
    brand, post: { ...post, format: 'Carousel', carouselSlides: [{ headline: 'Pour slowly' }, { headline: 'Take a breath' }] },
  }, {
    claude: async (_, __, input, ___, schema) => {
      calls.push(schema)
      if (schema === briefSchema) return plan([photo, graphic])
      if (schema === photoCheckSchema) return verified
      return Array.isArray(input) ? photoDesign : graphicDesign
    },
    photo: async input => {
      assert.equal(input.requestedEngine, 'gpt-image-2')
      assert.deepEqual(input.referenceImageUrls, [photoUrl])
      assert.doesNotMatch(input.basePhotoPrompt, /Pour slowly|Take a breath/)
      return photoResult('openai/gpt-image-2/edit')
    },
    render: async (_, options) => {
      rendered++
      if (rendered === 1) assert.equal(options.photo, 'https://fixture.test/base.png')
      else assert.equal(options.photo, undefined)
      return Buffer.from('fixture')
    },
  })
  // Each slide gets one look at its rendered picture; a look that fails to parse keeps the picture.
  assert.deepEqual(calls, [briefSchema, photoCheckSchema, designSchema, lookSchema, designSchema, lookSchema])
  assert.equal(batch.slides.length, 2)
  assert.equal(isFinishedPictureBatch(batch), false)
  await assert.rejects(uploadFinishedPictureBatch({}, 'fixture', batch), /Claude must finish/)
})

test('Claude looks at the rendered picture once and redraws it when a creative director would not post it', async () => {
  const calls = []
  const pngs = [Buffer.from('first'), Buffer.from('second')]
  let rendered = 0
  const batch = await makeFinishedPostPictures({ brand, post }, {
    claude: async (_, system, input, __, schema, max, call) => {
      calls.push([schema, call?.step, call?.effort])
      if (schema === briefSchema) return plan([graphic])
      if (schema === lookSchema) {
        assert.equal(input[1].source.data, pngs[0].toString('base64'))
        return { good: false, fixes: ['Set the headline larger and higher', ' '] }
      }
      if (call?.step === 'picture_look_redesign') {
        assert.match(system, /Set the headline larger and higher/)
        assert.match(system, /You drew this picture before as/)
        assert.equal(max, 12_000)
      }
      return graphicDesign
    },
    photo: async () => assert.fail('a graphic post needs no photo'),
    render: async () => pngs[rendered++],
  })
  assert.deepEqual(calls, [
    [briefSchema, 'picture_brief', 'medium'], [designSchema, 'picture_design', 'high'],
    [lookSchema, 'picture_look', 'medium'], [designSchema, 'picture_look_redesign', 'high'],
  ])
  assert.equal(batch.slides[0].png.toString(), 'second')
})

test('a failed look keeps the checked picture, and a short time budget lowers the thinking effort', async () => {
  const calls = []
  const batch = await makeFinishedPostPictures({ brand, post, budgetMs: 70_000 }, {
    claude: async (_, __, ___, ____, schema, max, call) => {
      calls.push([schema, call?.effort])
      assert.ok(call.timeoutMs <= 70_000)
      if (schema === briefSchema) return plan([graphic])
      if (schema === lookSchema) throw new Error('look unavailable')
      return graphicDesign
    },
    photo: async () => assert.fail('a graphic post needs no photo'),
    render: async () => Buffer.from('only'),
  })
  assert.deepEqual(calls, [[briefSchema, 'medium'], [designSchema, 'medium'], [lookSchema, 'medium']])
  assert.equal(batch.slides[0].png.toString(), 'only')
  await assert.rejects(makeFinishedPostPictures({ brand, post, budgetMs: 5_000 }, {
    claude: async () => assert.fail('no call starts without time to finish'), photo: async () => assert.fail(), render: async () => assert.fail(),
  }), /ran out of time/)
})

test('graphic-only art uses no image model and renders Claude drawing code', async () => {
  const batch = await makeFinishedPostPictures({ brand, post }, {
    claude: async (_, __, ___, ____, schema) => schema === briefSchema ? plan([graphic]) : graphicDesign,
    photo: () => assert.fail('graphic requested a photograph'),
    render: renderClaudePicture,
  })
  assert.equal(batch.slides[0].png.subarray(1, 4).toString(), 'PNG')
})

test('Claude corrects bad coordinates without another base photo', async () => {
  let pictures = 0
  let designs = 0
  const { slides } = await makeFinishedPostPictures({ brand, post }, {
    claude: async (_, prompt, __, ___, schema) => {
      if (schema === briefSchema) return plan([photo])
      if (schema === photoCheckSchema) return verified
      // A picture the creative director would post goes out without another drawing.
      if (schema === lookSchema) return { good: true, fixes: [] }
      designs++
      if (designs === 1) return { ...photoDesign, marks: [{ ...photoDesign.marks[0], y: -5 }, ...photoDesign.marks.slice(1)] }
      assert.match(prompt, /first design failed validation at marks\.0\.y/)
      return photoDesign
    },
    photo: async () => { pictures++; return photoResult('openai/gpt-image-2/edit') },
    render: async () => Buffer.from('picture'),
  })
  assert.equal(slides.length, 1)
  assert.equal(designs, 2)
  assert.equal(pictures, 1)
})

test('a text request cannot reach the photo model, and other models cannot produce the base', async () => {
  for (const instruction of ['add a headline', 'write text on top', 'place the logo', 'use “HELLO” in the sky', 'paint a sign with the slogan']) {
    assert.throws(() => basePhotoPrompt({ ...photo, setting: instruction }, true), /clean photo brief/)
  }
  await assert.rejects(makeFinishedPostPictures({ brand, post }, {
    claude: async () => plan([photo]), photo: async () => photoResult('other/image/edit'), render: () => assert.fail('unapproved model rendered'),
  }), /base photo is temporarily unavailable/)
})

test('unavailable Claude, missing design, mismatched product and missing carousel brief cannot create pictures', async () => {
  for (const [scenario, expected] of [
    ['brief', /Claude unavailable/], ['design', /Claude unavailable/], ['product', /product and picture check/], ['slides', /brief every picture/],
  ]) {
    await assert.rejects(makeFinishedPostPictures({ brand, post }, {
      claude: async (_, __, ___, ____, schema) => {
        if (schema === briefSchema) {
          if (scenario === 'brief') throw Error('Claude unavailable')
          return scenario === 'slides' ? plan([photo, graphic]) : plan([photo])
        }
        if (schema === photoCheckSchema) return scenario === 'product' ? { ...verified, visibleText: ['25 g'] } : verified
        throw Error('Claude unavailable')
      },
      photo: async () => photoResult('openai/gpt-image-2/edit'),
      render: () => assert.fail(scenario + ' rendered'),
    }), expected)
  }
})

test('production still paths cannot call a model transport or a template author directly', async () => {
  const root = new URL('../src/', import.meta.url)
  async function entries(dir) {
    const files = await readdir(new URL(dir, root), { withFileTypes: true })
    return (await Promise.all(files.map(file => {
      const path = dir + file.name
      return file.isDirectory() ? entries(path + '/') : [path]
    }))).flat()
  }
  const allow = new Set(['lib/fal-visual-router.ts', 'lib/server/post-picture-pipeline.ts', 'actions/taste.ts'])
  const files = (await entries('')).filter(path => /\.tsx?$/.test(path))
  for (const path of files) {
    const code = await readFile(new URL(path, root), 'utf8')
    if (!allow.has(path)) assert.doesNotMatch(code, /\b(?:generateFalVisual|startFalVisualJob)\(/, path)
    if (!path.startsWith('lib/reels/')) assert.doesNotMatch(code, /(?:images\.generate|images\.edit)\(/, path)
    if (/^app\/api\//.test(path)) assert.doesNotMatch(code, /\b(?:renderSavedPostPictures|composePostPictures)\(/, path)
  }
  const claude = await readFile(new URL('lib/code-visual-engine.ts', root), 'utf8')
  assert.match(claude, /Anthropic/)
  assert.doesNotMatch(claude, /callZdrChat|scaleway|runSpecialistJson|planSlides|fallback/i)
})

test('the open-model provider refuses still brief and design jobs before any request', async () => {
  const { callZdrChat } = await import('../src/lib/zdr-provider.ts')
  for (const job of ['art_director', 'design_to_code']) {
    await assert.rejects(callZdrChat({ job, system: 'test', user: 'test' }), /Claude authors still-picture/)
  }
})

test('a chat brand signs its pictures with the real logo from its website, small and clear in a corner, never a lettered name', async () => {
  const png = await sharp({ create: { width: 64, height: 64, channels: 4, background: '#1E44A8' } }).png().toBuffer()
  const site = 'data:image/png;base64,' + png.toString('base64')
  const chatBrand = (image) => ({ id: 'fixture', brandInfo: { name: 'Brand', industry: 'Tea shop' },
    chatOnboarding: { facts: [{ type: 'Logo', value: image, source: 'https://fixture.test', image }] } })
  const corner = { kind: 'logo', x: 840, y: 40, w: 100, h: 100 }
  const run = async (image, marks) => {
    const asked = []
    const drawn = []
    const batch = await makeFinishedPostPictures({ brand: chatBrand(image), post }, {
      claude: async (_, __, input, ___, schema) => {
        if (schema === briefSchema) return plan([graphic])
        if (schema === lookSchema) return { good: true, fixes: [] }
        asked.push(JSON.parse(input).hasLogo)
        return { ...graphicDesign, marks }
      },
      photo: () => assert.fail('graphic requested a photograph'),
      render: async (code, input) => { drawn.push(input.logo); return renderClaudePicture(code, input) },
    })
    return { batch, asked, drawn }
  }
  const signed = await run(site, [type, corner])
  assert.deepEqual(signed.asked, [true])
  assert.deepEqual(signed.drawn, [site])
  assert.equal(signed.batch.slides[0].png.subarray(1, 4).toString(), 'PNG')
  // A logo file that cannot be drawn leaves the picture without a logo instead of failing it.
  const unreadable = await run('data:image/png;base64,AAAA', [type])
  assert.deepEqual(unreadable.asked, [false])
  assert.deepEqual(unreadable.drawn, [undefined])
  assert.throws(() => designSchema.parse({ background: '#ffffff', marks: [{ ...type, word: 'brand' }] }))
  assert.equal(logoSignsOff(corner, [type]), true)
  assert.equal(logoSignsOff({ ...corner, x: 450, y: 450 }, [type]), false, 'centre of the picture')
  assert.equal(logoSignsOff({ ...corner, w: 400, h: 200 }, [type]), false, 'too large')
  assert.equal(logoSignsOff({ ...corner, y: 800 }, [type]), false, 'on top of the words')
  assert.equal(logoSignsOff({ ...corner, x: 900 }, [type]), false, 'past the margin')
  // A badly placed logo is moved to a clear corner by code, or left out when no corner is clear.
  const centred = { ...corner, x: 450, y: 450 }
  const moved = settleLogo({ background: '#ffffff', marks: [type, centred] }).marks.find(mark => mark.kind === 'logo')
  assert.ok(moved && logoSignsOff(moved, [type]))
  const full = { ...type, x: 40, y: 40, w: 920, h: 920 }
  assert.deepEqual(settleLogo({ background: '#ffffff', marks: [full, centred] }).marks, [full])
  const placed = await run(site, [type, centred])
  assert.deepEqual(placed.drawn, [site])
})
