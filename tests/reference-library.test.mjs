import assert from 'node:assert/strict'
import test from 'node:test'

const {
  formatReferenceExamples,
  libraryLayoutDistribution,
  libraryVibeClusters,
  matchReferenceExamples,
  readReferenceLibrary,
} = await import('../src/lib/reference-library.ts')
const { sceneRequest } = await import('../src/lib/art-director.ts')

test('reference library loads all tagged curated entries with required craft fields and zero exposed URLs', () => {
  const entries = readReferenceLibrary()
  assert.ok(entries.length >= 190, `expected >= 190 tagged references, got ${entries.length}`)
  for (const entry of entries) {
    assert.ok(entry.id && entry.kind && entry.layout && entry.vibeCluster, `missing core fields on ${entry.id}`)
    assert.ok(entry.scrollStop.length >= 10, `missing scrollStop on ${entry.id}`)
    assert.ok(entry.mood.length >= 2, `missing mood on ${entry.id}`)
    assert.doesNotMatch(entry.scrollStop, /https?:\/\//i, 'no third-party URLs in written patterns')
  }
  const clusters = libraryVibeClusters(entries)
  assert.ok(clusters.length >= 4, 'multiple distinct vibe clusters discovered from library')
  const layouts = libraryLayoutDistribution(entries)
  assert.ok(Object.values(layouts).reduce((a, b) => a + b, 0) === entries.length)
})

test('reference library matcher returns 3 to 5 diverse, industry-relevant examples across different brands', () => {
  const saas = matchReferenceExamples({ industry: 'AI Summariser / Desktop Reading Utility', format: 'Carousel', feel: 'quiet minimal editorial', limit: 4 })
  assert.equal(saas.length, 4)
  assert.ok(new Set(saas.map(e => e.id)).size === 4, 'all matched entries are unique')
  assert.ok(new Set(saas.map(e => e.vibeCluster)).size >= 2, 'results span diverse vibe clusters')

  const jewellery = matchReferenceExamples({ industry: 'Luxury Jewellery', format: 'Static', productPhoto: true, feel: 'editorial still life', limit: 4 })
  assert.equal(jewellery.length, 4)
  assert.notDeepEqual(saas.map(e => e.id), jewellery.map(e => e.id), 'different industries get different reference matches')

  const formatted = formatReferenceExamples(saas)
  assert.match(formatted, /Why it stops the scroll:/)
  assert.doesNotMatch(formatted, /https?:\/\/|instagram\.com|pinterest\.com|data:image/i)
  for (const entry of saas) {
    assert.doesNotMatch(
      [entry.layoutNotes, entry.setting, entry.scrollStop].join(' '),
      /\b(phone image|phone screen|app screen|call-to-action|checkmark icon)\b/i,
      `screen-product brand should not receive UI/phone ad reference ${entry.id}`,
    )
  }
})

test('art director sceneRequest automatically includes 3 to 5 matching library examples', () => {
  const req = sceneRequest({
    brandName: 'Gist',
    industry: 'AI Summariser / Desktop Reading Utility',
    aspect: '4:5',
    post: {
      platform: 'LinkedIn',
      format: 'Carousel',
      topic: 'That stat in your report links directly to the source sentence',
      headline: 'Every summary line links back to its source sentence.',
    },
  })
  assert.match(req, /Curated reference examples from BLANC's library/)
  assert.match(req, /1\. \[/)
  assert.match(req, /4\. \[/)
  assert.match(req, /Why it stops the scroll:/)
  assert.doesNotMatch(req, /https?:\/\/|instagram\.com|pinterest\.com|data:image/i)
})
