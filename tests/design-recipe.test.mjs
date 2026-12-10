import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const { normaliseRecipe, parseRecipeReply, recipeLine, RECIPE_OPTIONS, RECIPE_READER_PROMPT } = await import('../src/lib/design-recipe.ts')
const { loadRecipeLibrary, recipeCounts, layoutGaps, unusedLayouts, findRecipes, RECIPE_FIELDS, recipeValue } = await import('../src/lib/recipe-library.ts')

const reading = {
  layout: 'statement',
  headline: { weight: 'Black', case: 'ALL CAPS', size: 'huge', typeface: 'Sans-Serif', align: 'centred' },
  textAmount: 'headline',
  colour: { background: 'dark', palette: 'duo', accent: 'some', contrast: 'high' },
  whitespace: 'airy',
  image: { role: 'none', subject: 'person', treatment: 'film', textOnImage: 'busy' },
  device: 'bold-claim',
  anchors: ['heavy caps line across the middle third', 'thin yellow rule under the line', 'brand mark @shop bottom right', 'empty dark ground all round'],
  topic: 'spring sale — new prices',
  confidence: 'high',
}

test('a reading becomes a recipe in our words, with synonyms mapped', () => {
  const r = normaliseRecipe(reading)
  assert.equal(r.headline.weight, 'heavy')
  assert.equal(r.headline.case, 'upper')
  assert.equal(r.headline.typeface, 'sans')
  assert.equal(r.headline.align, 'center')
  assert.equal(r.topic, 'spring sale, new prices', 'no dashes')
})

test('parts that contradict each other are put right', () => {
  const r = normaliseRecipe(reading)
  assert.deepEqual(r.image, { role: 'none', subject: 'none', treatment: 'none', textOnImage: 'no' }, 'no picture means nothing about a picture')
  const noText = normaliseRecipe({ ...reading, textAmount: 'none' })
  assert.equal(noText.headline.weight, 'none')
  const photoAsGround = normaliseRecipe({ ...reading, colour: { ...reading.colour, background: 'photo' } })
  assert.equal(photoAsGround.image.role, 'full-bleed', 'a photo ground means a full-bleed picture')
  const wrongLayout = normaliseRecipe({ ...reading, layout: 'photo-hero' })
  assert.equal(wrongLayout.confidence, 'low', 'a photo layout with no photo is not trusted')
})

test('details that point at a source are dropped, and thin readings are refused', () => {
  const r = normaliseRecipe(reading)
  assert.equal(r.anchors.length, 3)
  assert.ok(r.anchors.every(a => !a.includes('@')))
  assert.equal(normaliseRecipe({ ...reading, anchors: ['big type', 'www.shop.com logo'] }), null)
  assert.equal(normaliseRecipe(null), null)
})

test('unknown layouts keep their name as a gap', () => {
  const r = normaliseRecipe({ ...reading, layout: 'magazine spread', layoutGap: 'Two Page Spread' })
  assert.equal(r.layout, 'other')
  assert.equal(r.layoutGap, 'two page spread')
  assert.equal(normaliseRecipe(reading).layoutGap, undefined)
})

test('the reader reply is parsed out of extra text', () => {
  const r = parseRecipeReply('<think>hm</think>Here it is: ' + JSON.stringify(reading) + ' done')
  assert.equal(r.layout, 'statement')
  assert.equal(parseRecipeReply('no json here'), null)
})

test('the recipe line borrows the look, never the content', () => {
  const line = recipeLine(normaliseRecipe(reading))
  assert.match(line, /huge heavy sans headline/)
  assert.doesNotMatch(line, /spring sale/)
})

test('the reader prompt names every option', () => {
  for (const layout of RECIPE_OPTIONS.layout) assert.ok(RECIPE_READER_PROMPT.includes(layout))
  for (const device of RECIPE_OPTIONS.device) assert.ok(RECIPE_READER_PROMPT.includes(device))
})

test('the recipe library covers the reference library and every recipe passes the checks', () => {
  const entries = JSON.parse(fs.readFileSync('src/knowledge-base/reference-library/entries.json', 'utf8'))
  const file = JSON.parse(fs.readFileSync('src/knowledge-base/reference-library/recipes.json', 'utf8'))
  const library = loadRecipeLibrary()
  const ids = new Set(entries.map(e => e.id))
  const skipped = new Set(file.skipped.map(s => s.id))
  assert.equal(Object.keys(library).length, Object.keys(file.recipes).length, 'no stored recipe is thrown out on load')
  for (const id of Object.keys(library)) assert.ok(ids.has(id), `${id} is a library picture`)
  for (const id of ids) assert.ok(library[id] || skipped.has(id), `${id} has a recipe or a reason`)
  for (const [id, recipe] of Object.entries(file.recipes)) assert.deepEqual(normaliseRecipe(recipe), recipe, `${id} is stored already checked`)
})

test('counting recipes shows patterns and the layouts we lack', () => {
  const all = Object.values(loadRecipeLibrary())
  const counts = recipeCounts(all)
  assert.deepEqual(Object.keys(counts), RECIPE_FIELDS)
  for (const field of RECIPE_FIELDS) assert.equal(counts[field].reduce((sum, [, n]) => sum + n, 0), all.length)
  const gaps = layoutGaps(all)
  assert.equal(gaps.reduce((sum, [, n]) => sum + n, 0), all.filter(r => r.layout === 'other').length)
  assert.ok(!unusedLayouts(all).includes('photo-hero'))
  const typeOnly = findRecipes(loadRecipeLibrary(), { 'image.role': 'none' })
  assert.ok(typeOnly.length > 0 && typeOnly.every(([, r]) => recipeValue(r, 'image.subject') === 'none'))
})
