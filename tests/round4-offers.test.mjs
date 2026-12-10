import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { stopPass } from './helpers/stop-pass.mjs'

const { available, newOffer, readOffers, selectPhoto } = await import('../src/lib/offers/catalog.ts')
const { offerCopyIssues, recheckOffer, offerAutopilotAllowed } = await import('../src/lib/offers/checks.ts')
const { productOffer, shopProducts, shopifyScope, shopifyTopics, shopifyEnabled, shopHmac, sameSignature, oauthMessage } = await import('../src/lib/offers/shopify.ts')
const { parseProductPage, readWebsite, ownerSite, robotsAllows, reviewWebsiteCatalog } = await import('../src/lib/offers/website.ts')
const { parseSpreadsheet } = await import('../src/lib/offers/intake.ts')
const { offersFromMenu, offersFromPhotos } = await import('../src/lib/offers/vision.ts')
const { draftOfferPosts, offerForSlot } = await import('../src/lib/offers/planning.ts')
const { generateFalVisual } = await import('../src/lib/fal-visual-router.ts')
const { compareSceneDetails, generateOfferScene } = await import('../src/lib/offers/scenes.ts')
const { applyOwnerEditReview, resolveFeedback, runOwnerEditLearning } = await import('../src/lib/learning/review.ts')
const { baselineForEdit, captureUnconfirmedFactEdit, recordOwnerFeedback } = await import('../src/lib/learning/owner-edits.ts')
const { runPostVerificationAudit } = await import('../src/lib/post-audit.ts')
const { runScheduledPost, scheduleHash } = await import('../src/lib/server/scheduler.ts')
const { computePostTextFingerprint } = await import('../src/lib/verification-status.ts')
const { publishToPlatform } = await import('../src/lib/publish-platforms.ts')

const now = new Date('2027-01-01T09:00:00.000Z')
const day = offset => new Date(+now + offset * 86_400_000).toISOString().slice(0, 10)
const stamp = now.toISOString()
const logo = (id, extra = {}) => ({ id, url: `https://images.example.test/${id}.jpg`, role: 'main', grade: 'use_as_is', ownPhoto: true, ...extra })
const site = new URL('https://shop.example.test/products/original')
const normalized = (offer, extra = {}) => ({ ...offer, confirmedAt: stamp,
  priceSource: offer.priceSource || 'owner', priceConfirmedAt: offer.price || offer.priceOnRequest ? stamp : undefined, ...extra })
const profile = offers => ({ id: 'fixture-brand', brandInfo: { name: 'Fixture Shop', industry: 'Retail', platforms: ['Instagram'], offers }, calendar: [] })
const productPage = (source, name, amount = '45.00', extra = {}) => {
  const json = { '@context': 'https://schema.org', '@type': 'Product', name, image: [`https://images.example.test/${source}.jpg`],
    offers: { '@type': 'Offer', priceCurrency: source === 'woocommerce' ? 'EUR' : 'USD', price: amount }, ...extra }
  switch (source) {
    case 'woocommerce': return `<html lang="de-DE"><script type="application/ld+json">${JSON.stringify({ '@graph': [{ '@type': 'WebPage' }, json] })}</script>`
    case 'wix': return `<html lang="en"><script id="wix-structured-data" type="application/ld+json">${JSON.stringify([json])}</script>`
    case 'squarespace': return `<html lang="en-US"><script type="application/ld+json" data-sqsp="product">${JSON.stringify({ ...json, offers: [json.offers] })}</script>`
    default: return `<html lang="en"><script type="application/ld+json">${JSON.stringify(json)}</script>`
  }
}

const shopProduct = (id, name, colors = ['Sage', 'Rust']) => ({ id: `gid://shopify/Product/${id}`, title: name, status: 'ACTIVE',
  onlineStoreUrl: `https://shop.example.test/products/${id}`, variants: { nodes: colors.map((title, index) => ({ id: `${id}:${index}`, title,
    price: '45.00', inventoryQuantity: 10, inventoryItem: { tracked: true }, image: { id: `${id}:${title}`, url: logo(`${id}-${title}`).url } })) } })
const photos = (name, owner = true) => ['main', 'detail'].map((role, index) => ({ ...logo(`${name}-${index}`), role, ownPhoto: owner,
  ...(owner ? {} : { rightsConfirmed: false }) }))
const gradeResponse = { groups: [{ name: 'Linen Kurti', category: 'clothing', photos: [
  { index: 0, role: 'main', grade: 'use_as_is', supplier: false },
  { index: 1, role: 'detail', grade: 'not_usable', reshootTip: 'Use daylight.', supplier: false },
] }] }
const recordVision = result => async schema => schema.parse(result)
const gradeOffer = async (name, extra = {}) => {
  const [card] = await offersFromPhotos(photos(name).map(photo => ({ readUrl: photo.url, storedUrl: photo.url, owner: photo.ownPhoto })),
    recordVision({ groups: [{ ...gradeResponse.groups[0], name }] }))
  return normalized(card, { priceOnRequest: true, ...extra })
}
const menuOffer = async (name, type = 'service', timing) => {
  const [card] = await offersFromMenu([logo('menu').url], recordVision({ lines: [{ name, type, price: 'USD 45.00', timing }] }))
  return normalized(card)
}
const websiteOffer = (name, source = 'squarespace') => normalized(parseProductPage(productPage(source, name), site)[0])

const stress = [
  ['Shopify fashion (300 SKUs, six colors)', 'Shopify', async () => {
    const names = ['Sage', 'Rust', 'Black', 'Blue', 'Sand', 'Olive']
    let call = 0
    const fetcher = async (_, details) => {
      const { variables } = JSON.parse(details.body)
      assert.equal(variables.after, call ? String(call) : null)
      const start = call++ * 3
      return Response.json({ data: { shop: { currencyCode: 'USD' }, products: { nodes: Array.from({ length: 3 }, (_, index) => shopProduct(start + index, `Tunic ${start + index}`, names)),
        pageInfo: { hasNextPage: call < 100, endCursor: String(call) } } } })
    }
    const offers = await shopProducts({ shop: 'clothes.myshopify.com', token: 'fixture' }, now, fetcher)
    assert.equal(offers.length, 300)
    assert.ok(offers.every(offer => offer.variants.length === 6))
    return normalized(offers[0], { photos: offers[0].photos.map(photo => ({ ...photo, ownPhoto: true })) })
  }],
  ['Shopify beauty with active ingredients', 'Shopify', () => normalized(productOffer(shopProduct(12, 'Daily SPF'), 'USD', now), { claimsBanned: ['cures eczema'] })],
  ['Instagram-only kurti seller', 'photos', async () => {
    const card = await gradeOffer('Linen Kurti')
    assert.equal(card.price, undefined)
    assert.equal(card.photos[1].grade, 'not_usable')
    assert.equal(card.photos[1].reshootTip, 'Use daylight.')
    return card
  }],
  ['Seasonal home baker', 'menu', async () => ({ ...await menuOffer('Winter loaf', 'product'), window: { start: day(0), end: day(13) } })],
  ['One-of-a-kind handmade jewellery', 'photos', async () => ({ ...await gradeOffer('Silver pendant'), stock: 'one_of_a_kind' })],
  ['Made-to-order or preorder', 'Shopify', () => {
    const item = shopProduct(33, 'Custom lamp', ['Default Title'])
    item.variants.nodes[0] = { ...item.variants.nodes[0], inventoryQuantity: 0, inventoryPolicy: 'CONTINUE' }
    return normalized(productOffer(item, 'USD', now), { leadTime: 'Two weeks' })
  }],
  ['Salon with a service menu', 'menu', async () => ({ ...await menuOffer('Silk blow dry'), photos: [logo('before-after', { beforeAfter: true })] })],
  ['Gym with batch timings', 'menu', async () => {
    const offer = await menuOffer('HIIT batch', 'event', 'Jan 5 at 6:30 am')
    assert.equal(offer.timing, 'Jan 5 at 6:30 am')
    return offer
  }],
  ['Dropshipper with supplier photos', 'website', () => websiteOffer('Pendant lamp')],
  ['Squarespace ceramics', 'website', () => websiteOffer('Wheel-thrown bowl', 'squarespace')],
  ['WooCommerce shop in two languages', 'website', () => {
    const offer = websiteOffer('Handgemachte Seife', 'woocommerce')
    assert.equal(offer.language, 'de-DE')
    assert.equal(offer.price, 'EUR 45.00')
    return offer
  }],
  ['Restaurant with one-day specials', 'menu', async () => ({ ...await menuOffer('Friday soup', 'product'), window: { start: day(0), end: day(0) } })],
  ['B2B consultant without photos', 'manual', () => normalized(newOffer('manual', 'Strategy workshop', 'service'), { price: 'USD 500', priceConfirmedAt: stamp })],
  ['Marketplace-only seller', 'spreadsheet', () => {
    const [offer] = parseSpreadsheet('name\tprice\tlink\tstock\nCanvas tote\tUSD 45.00\thttps://www.etsy.com/listing/52\tunknown', now)
    assert.equal(offer.link, 'https://www.etsy.com/listing/52')
    return normalized(offer)
  }],
  ['Subscription box with a window', 'website', () => normalized(websiteOffer('January pantry box', 'shopify'), { window: { start: day(0), end: day(13) } })],
  ['Shopify store with no active products', 'Shopify to photos', async () => {
    const shop = { shop: 'locked.myshopify.com', token: 'fixture' }
    const empty = await shopProducts(shop, now, async () => Response.json({ data: { shop: { currencyCode: 'USD' }, products: { nodes: [], pageInfo: { hasNextPage: false } } } }))
    assert.deepEqual(empty, [])
    await assert.rejects(shopProducts(shop, now, async () => new Response(null, { status: 403 })), /could not be read/)
    return gradeOffer('Fallback item')
  }],
]

for (const [name, intake, getOffer] of stress) test(`seller fixture: ${name} via ${intake}`, async () => {
  const primary = await getOffer()
  const rest = normalized(newOffer('rest', 'Rest offer'), { focus: 'rest' })
  const heroTwo = normalized(newOffer('second-hero', 'Another hero'), { focus: 'hero', price: 'USD 15', priceConfirmedAt: stamp })
  const push = normalized(newOffer('push', 'Windowed push'), { focus: 'push', window: { start: day(4), end: day(4) } })
  const normal = normalized(newOffer('normal', 'Normal offer'))
  const current = { ...primary, focus: 'hero' }
  const brand = profile([current, heroTwo, push, normal, rest])
  const introductory = draftOfferPosts(brand, brand.brandInfo.offers, 'confirmed-fixture', now)
  assert.equal(introductory.length, 3)
  assert.equal(introductory[0].offerSelection.offerId, current.id)
  assert.ok(current.confirmedAt)
  const post = introductory[0]
  if (current.priceOnRequest) assert.match(post.outerCaption, /DM for price/)
  assert.doesNotMatch(post.outerCaption, /few left|hurry|last chance/)
  assert.deepEqual(offerCopyIssues(current, post.offerSelection, post.outerCaption, post.uploadedPhotoUrl ? [post.uploadedPhotoUrl] : [], +now), [])
  assert.ok(offerCopyIssues(current, post.offerSelection, 'USD 9999', [], +now).some(issue => /price/.test(issue)))
  assert.ok(offerCopyIssues(current, post.offerSelection, 'Only a few left', [], +now).some(issue => /scarcity/.test(issue)))
  assert.ok(offerCopyIssues(current, post.offerSelection, 'Nice photo.', ['https://images.example.test/another-offer.jpg'], +now).some(issue => /photo/.test(issue)))
  if (post.offerSelection.variantId) {
    assert.equal(post.uploadedPhotoUrl, selectPhoto(current, post.offerSelection.variantId).url)
    assert.ok(offerCopyIssues(current, post.offerSelection, 'Color: Unlisted red.', [], +now).some(issue => /variant/.test(issue)))
  }
  const withPlan = []
  for (let i = 0; i < 14; i++) {
    const slot = i % 2 === 0 ? offerForSlot(brand.brandInfo.offers, withPlan, day(i)) : undefined
    withPlan.push({ id: String(i), date: day(i), pillar: slot ? slot.offer.focus : 'education', offerSelection: slot?.selection })
  }
  assert.equal(withPlan.filter(slot => !slot.offerSelection).length, 7)
  assert.equal(withPlan.filter(slot => slot.pillar === 'hero').length, 5)
  assert.deepEqual(withPlan.filter(slot => slot.pillar === 'push').map(slot => slot.date), [day(4)])
  assert.equal(withPlan.filter(slot => slot.pillar === 'normal').length, 1)
  assert.equal(withPlan.some(slot => slot.offerSelection?.offerId === rest.id), false)
  assert.ok(withPlan.filter(slot => slot.offerSelection).every(slot => available(brand.brandInfo.offers.find(offer => offer.id === slot.offerSelection.offerId), slot.date)))
  if (current.window?.end === day(0)) assert.equal(withPlan.filter(slot => slot.offerSelection?.offerId === current.id).length, 1)
})

for (const storefront of ['shopify', 'woocommerce', 'wix', 'squarespace']) test(`${storefront} Product JSON-LD fixture`, () => {
  const [offer] = parseProductPage(productPage(storefront, 'Café bowl'), site)
  assert.equal(offer.name, 'Café bowl')
  assert.equal(offer.link, site.href)
  assert.equal(offer.stock, 'unknown')
  assert.equal(offer.priceSource, 'website')
  assert.equal(offer.priceConfirmedAt, undefined)
  assert.deepEqual(offerCopyIssues(offer, undefined, 'USD 45.00'), ['The price in the post must match the confirmed Offer card.'])
})

test('website crawl respects robots, product sitemap, redirects, and the owner’s domain', async () => {
  const home = ownerSite('https://shop.example.test', 'https://www.shop.example.test/about')
  const calls = []
  const pages = {
    '/robots.txt': 'User-agent: *\nDisallow: /products/private\nAllow: /products/private-public$\nSitemap: https://shop.example.test/sitemap.xml',
    '/': '<html><a href="/products/private">Private</a></html>',
    '/sitemap.xml': '<sitemapindex><sitemap><loc>https://shop.example.test/sitemap_products.xml</loc></sitemap></sitemapindex>',
    '/sitemap_products.xml': '<urlset><loc>https://shop.example.test/products/private</loc><loc>https://shop.example.test/products/private-public</loc><loc>https://foreign.example.test/products/external</loc></urlset>',
    '/products/private-public': '<meta property="og:type" content="product"><meta content="Bowl &amp; dish" property="og:title"><meta property="product:availability" content="in stock">',
  }
  const found = await readWebsite(home, async url => {
    calls.push(url.href)
    return { status: pages[url.pathname] ? 200 : 404, text: pages[url.pathname] || '' }
  })
  assert.deepEqual(found.map(offer => [offer.name, offer.stock]), [['Bowl & dish', 'in']])
  assert.ok(calls.every(url => !url.includes('foreign.') && !url.endsWith('/private')))
  assert.throws(() => ownerSite('https://etsy.com/listing/42'), /marketplaces/)
  assert.throws(() => ownerSite('https://shop.example.test', 'https://another.example.test'), /own HTTPS/)
  assert.equal(robotsAllows('User-agent: *\nDisallow: /p/*draft$\n', new URL('/p/item-draft', home)), false)
})

test('legacy offers keep descriptions, prices and old service notes without asserting stock or confirmation', () => {
  const [product, service] = readOffers({ productCatalog: [{ name: 'Case', description: 'Canvas', priceRange: 'USD 20', features: ['Stitched edge'] }],
    serviceOfferings: [{ name: 'Repair', deliverables: ['Resew seams'] }], productImages: [{ id: 'photo', url: logo('photo').url, linkedProductName: 'Case' }] })
  assert.deepEqual([product.description, product.price, product.priceConfirmedAt, product.stock], ['Canvas', 'USD 20', undefined, 'unknown'])
  assert.deepEqual(product.claimsAllowed, ['Stitched edge'])
  assert.equal(product.photos[0].id, 'photo')
  assert.deepEqual(service.included, ['Resew seams'])
})

test('Shopify uses read scopes, disables by default, and validates OAuth and webhook signatures', t => {
  const configured = process.env.SHOPIFY_ENABLED
  delete process.env.SHOPIFY_ENABLED
  t.after(() => { if (configured !== undefined) process.env.SHOPIFY_ENABLED = configured })
  assert.equal(shopifyEnabled(), false)
  assert.equal(shopifyScope, 'read_products,read_inventory')
  assert.deepEqual(shopifyTopics, ['PRODUCTS_UPDATE', 'PRODUCTS_DELETE', 'INVENTORY_LEVELS_UPDATE'])
  const message = oauthMessage(new URLSearchParams('shop=fixture.myshopify.com&timestamp=10&hmac=received&code=123'))
  assert.equal(message, 'code=123&shop=fixture.myshopify.com&timestamp=10')
  const signed = shopHmac('{"id":1}', 'fixture', 'base64')
  assert.equal(sameSignature(signed, shopHmac('{"id":1}', 'fixture', 'base64')), true)
  assert.equal(sameSignature(signed, shopHmac('{"id":2}', 'fixture', 'base64')), false)
})

test('small catalogs rotate all seven angles and use permitted variant-specific media', () => {
  const one = normalized(newOffer('one', 'Bowl'), { focus: 'hero' })
  const history = []
  for (let i = 0; i < 7; i++) {
    const row = offerForSlot([one], history, day(i))
    history.push({ date: day(i), offerSelection: row.selection })
  }
  assert.equal(new Set(history.map(post => post.offerSelection.angle)).size, 7)
  const color = normalized(productOffer(shopProduct(9, 'Color chair'), 'USD', now))
  assert.equal(selectPhoto(color, color.variants[1].id), undefined, 'rights required')
  const photos = color.photos.map(photo => ({ ...photo, rightsConfirmed: true }))
  assert.equal(selectPhoto({ ...color, photos }, color.variants[1].id).id, color.variants[1].photoIds[0])
  assert.equal(selectPhoto({ ...color, photos }, 'wrong'), undefined)
  assert.equal(selectPhoto({ ...one, photos: [logo('before-after', { beforeAfter: true })] }), undefined)
})

const checkedOffer = normalized(newOffer('serum', 'Daily SPF'), { price: 'USD 45.00', priceConfirmedAt: stamp, stock: 'in', stockCheckedAt: stamp,
  photos: [logo('tube'), logo('tube-back')], detailList: [{ feature: 'SPF number', value: 'SPF 50', exact: true }], detailListConfirmed: true })
const offerDraft = { id: 'product-draft', date: day(0), platform: 'Instagram', format: 'Static', topic: 'Daily SPF',
  offerSelection: { offerId: checkedOffer.id, photoId: 'tube', price: 'USD 45.00' }, uploadedPhotoUrl: logo('tube').url, outerCaption: 'Daily SPF\nUSD 45.00' }

test('all picture requests use GPT Image 2, even with legacy model overrides', async t => {
  const old = process.env.FAL_KEY
  process.env.FAL_KEY = 'fixture'
  t.after(() => { if (old) process.env.FAL_KEY = old; else delete process.env.FAL_KEY })
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) })
    return Response.json({ images: [{ url: 'https://fal.media/check.jpg' }] })
  })
  const opts = { brandName: 'Brand', industry: 'Retail', subjectPrompt: 'bottle in a setting', aspect: '4:5' }
  const refs = Array.from({ length: 17 }, (_, index) => logo(String(index)).url)
  for (const engine of ['nano-banana-2.1', 'gpt-image-2']) {
    assert.ok((await generateFalVisual({ ...opts, requestedEngine: engine })).ok)
    assert.ok((await generateFalVisual({ ...opts, requestedEngine: engine, referenceImageUrls: refs })).ok)
  }
  assert.deepEqual(calls.map(call => call.url), [
    'https://queue.fal.run/openai/gpt-image-2', 'https://queue.fal.run/openai/gpt-image-2/edit',
    'https://queue.fal.run/openai/gpt-image-2', 'https://queue.fal.run/openai/gpt-image-2/edit',
  ])
  assert.equal(calls[0].body.image_urls, undefined)
  assert.equal(calls[1].body.image_urls.length, 16)
  assert.deepEqual(calls[3].body.image_size, { width: 1024, height: 1280 })
  assert.equal(calls[3].body.aspect_ratio, undefined)
  assert.equal(calls[3].body.quality, 'high')
})

test('SPF 30 cannot pass a scene for SPF 50, even if a model says the values match', async () => {
  const result = { complete: true, matches: [{ index: 0, observed: 'SPF 30', matches: true }] }
  assert.match(compareSceneDetails(checkedOffer.detailList, result), /should read SPF 50.*SPF 30/)
  const prompts = []
  const made = await generateOfferScene({ offer: checkedOffer, brandId: 'brand', brandName: 'Brand', industry: 'Retail', prompt: 'Bathroom shelf', placement: 'in a setting' }, {
    generate: async input => { prompts.push(input); return { ok: true, data: { imageUrl: 'https://fal.media/bad.jpg' } } },
    check: async () => result,
    layout: async (_, real) => `https://images.example.test/layout/${real.id}.jpg`,
  })
  assert.equal(prompts.length, 4)
  assert.ok(prompts.every(input => input.referenceImageUrls.length === 2 && input.requestedEngine === 'gpt-image-2'))
  assert.match(prompts[1].subjectPrompt, /Fix the previous mismatch: SPF number should read SPF 50.*SPF 30/)
  assert.equal(made.scene.aiMade, false)
  assert.equal(made.scene.url, 'https://images.example.test/layout/tube.jpg')
  assert.deepEqual(made.checks.map(check => check.passed), [false, false, false, false, true])
  assert.equal(JSON.stringify(made).includes('bad.jpg'), false)
})

test('accuracy check reads exact text in code, even when the model merges rows', () => {
  const details = [
    { feature: 'shape', value: 'rectangular', exact: false },
    { feature: 'label text', value: 'SPF 50', exact: true },
    { feature: 'label text', value: 'PA++++', exact: true },
  ]
  // Live vision models often return one combined row. A correct label must still pass on exact text...
  const merged = { complete: true, matches: [{ index: 0, observed: "rectangular tube, label reads 'SPF 50', 'PA++++'", matches: true }] }
  assert.equal(compareSceneDetails(details, merged), null)
  // ...a wrong number must fail even when the model claims everything matches...
  const wrong = { complete: true, matches: [{ index: 0, observed: "rectangular tube, label reads 'SPF 30', 'PA++++'", matches: true }] }
  assert.match(compareSceneDetails(details, wrong), /should read SPF 50/)
  // ...a near-miss label is not a substring pass...
  const shortPa = { complete: true, visibleText: ['SPF 50', 'PA+++'], matches: [{ index: 0, observed: 'rectangular', matches: true }] }
  assert.match(compareSceneDetails(details, shortPa), /should read PA\+\+\+\+/)
  // ...and SPF 500 does not count as SPF 50.
  const bigger = { complete: true, visibleText: ['SPF 500', 'PA++++'], matches: [{ index: 0, observed: 'rectangular', matches: true }] }
  assert.match(compareSceneDetails(details, bigger), /should read SPF 50/)
  const extraPlus = { complete: true, visibleText: ['SPF 50', 'PA+++++'], matches: [{ index: 0, observed: 'rectangular', matches: true }] }
  assert.match(compareSceneDetails(details, extraPlus), /should read PA\+\+\+\+/)
  // Non-exact details still need their own row.
  const noShape = { complete: true, visibleText: ['SPF 50', 'PA++++'], matches: [] }
  assert.match(compareSceneDetails(details, noShape), /shape should be rectangular/)
  assert.match(compareSceneDetails(details, { ...merged, complete: false }), /obscured/)
})

test('only a checked and explicitly approved scene can be reused and sent', async () => {
  const opts = { offer: checkedOffer, brandId: 'brand', brandName: 'Brand', industry: 'Retail', placement: 'held', prompt: 'On a shelf' }
  const result = await generateOfferScene(opts, {
    generate: async () => ({ ok: true, data: { imageUrl: 'https://fal.media/checked.jpg' } }),
    check: async () => ({ complete: true, matches: [{ index: 0, observed: 'SPF 50', matches: true }] }),
    store: async () => logo('scene').url,
  })
  assert.equal(result.scene.approvedAt, undefined)
  assert.match(offerCopyIssues({ ...checkedOffer, scenes: [result.scene] }, offerDraft.offerSelection, 'Daily SPF', [result.scene.url])[0], /belongs/)
  const approved = { ...result.scene, approvedAt: stamp }
  const fresh = { ...checkedOffer, scenes: [approved] }
  assert.deepEqual(offerCopyIssues(fresh, offerDraft.offerSelection, 'Daily SPF', [approved.url]), [])
  assert.match(offerCopyIssues(fresh, offerDraft.offerSelection, 'Fits like a glove.', [approved.url])[0], /fit or sizing/)
  const again = await generateOfferScene({ ...opts, offer: fresh }, { generate: () => assert.fail('fresh generation') })
  assert.equal(again.scene.id, approved.id)
  const edited = { ...fresh, detailList: [{ ...fresh.detailList[0], value: 'SPF 30' }] }
  assert.match(offerCopyIssues(edited, offerDraft.offerSelection, 'Daily SPF', [approved.url])[0], /belongs/)
})

test('Instagram sends the AI disclosure on a checked scene', async () => {
  const args = []
  const published = await publishToPlatform({ platform: 'Instagram', text: 'Daily SPF', imageUrls: [logo('scene').url], aiMade: true,
    credentials: { accessToken: 'fixture', igUserId: 'account' }, fetchImpl: async (url, input) => {
      args.push([url, input?.body ? JSON.parse(input.body) : undefined])
      return Response.json({ id: 'ok', status_code: 'FINISHED' })
    } })
  assert.equal(published.status, 'published')
  assert.match(args[0][0], /v27\.0\/account\/media/)
  assert.equal(args[0][1].is_ai_generated, true)
})

test('pre-publish recheck stops out-of-stock, changed price and one-of-a-kind offers', async () => {
  const brand = profile([checkedOffer])
  const options = { now: +now }
  const check = (post, state, extra = {}) => recheckOffer(brand, post, post.outerCaption, [logo('tube').url], { ...options, source: async () => state, ...extra })
  assert.match(await check(offerDraft, { ...checkedOffer, stock: 'out' }), /out of stock/)
  assert.match(await check(offerDraft, null), /removed/)
  assert.match(await check(offerDraft, { ...checkedOffer, price: 'USD 51.00' }), /from USD 45\.00 to USD 51\.00/)
  const one = { ...checkedOffer, stock: 'one_of_a_kind' }
  assert.match(await check(offerDraft, one), /still available/)
  assert.equal(await check({ ...offerDraft, offerAvailableAt: stamp }, one), null)
  assert.match(await check({ ...offerDraft, offerAvailableAt: stamp }, one, { autopilot: true }), /still available/)
  assert.equal(offerAutopilotAllowed(profile([one]), offerDraft, +now), false)
  assert.equal(offerAutopilotAllowed(brand, offerDraft, +now), true)
  const outage = { ...options, source: async () => { throw new Error('offline') } }
  assert.match(await recheckOffer(brand, offerDraft, offerDraft.outerCaption, [], outage), /could not be reached/)
  assert.equal(await recheckOffer(brand, offerDraft, 'Daily SPF', [], outage), null)
})

test('a scheduled offer hold writes one FYI and makes zero platform calls', async () => {
  const draft = { ...offerDraft, stage2Ready: true }
  draft.verificationReport = { status: 'passed', passed: true, modelUsed: 'fixture', checkedTextHash: computePostTextFingerprint(draft), issues: [] }
  let brand = { ...profile([checkedOffer]), calendar: [draft] }
  const row = { id: 'due', brand_id: brand.id, post_id: draft.id, platform: 'Instagram', run_at: stamp,
    text_hash: scheduleHash(draft, 'Instagram'), image_urls: [draft.uploadedPhotoUrl], created_by: 'owner' }
  let finished
  const deps = { now: () => +now, readBrand: async () => brand, mayPublish: async () => true,
    readOffer: async () => ({ ...checkedOffer, stock: 'out' }), updateBrand: async (_, change) => { brand = change(brand); return true },
    finishRow: async (_, patch) => { finished = patch }, publish: { readBrandCookie: () => assert.fail('platform was contacted') } }
  assert.equal(await runScheduledPost(row, deps), 'needs_attention')
  assert.equal(await runScheduledPost(row, deps), 'needs_attention')
  assert.match(finished.note, /out of stock/)
  assert.equal(brand.agentItems.length, 1)
})

const edited = (index, extra = {}) => ({ id: `edit-${index}`, postId: `post-${index}`, before: 'Freshly made 🍰', after: 'Freshly made',
  at: stamp, format: 'Static', ...extra })

test('three emoji removals create one proposal; one removal creates none; No suppresses for 60 days', async t => {
  for (const key of ['SCALEWAY_API_KEY', 'ZDR_API_KEY', 'PREM_API_KEY']) {
    const configured = process.env[key]
    delete process.env[key]
    t.after(() => { if (configured !== undefined) process.env[key] = configured })
  }
  const doc = profile([])
  const one = { ...doc, ownerDraftEdits: [edited(0)] }
  assert.equal((await runOwnerEditLearning(one, now)).change(one).agentItems, undefined)
  const three = { ...doc, ownerDraftEdits: [edited(0), edited(1), edited(2, { reason: 'No emojis', after: '' })] }
  const reviewed = (await runOwnerEditLearning(three, now)).change(three)
  assert.equal(reviewed.agentItems.length, 1)
  assert.match(reviewed.agentItems[0].summary, /same edit in 3 drafts/)
  assert.equal(applyOwnerEditReview(reviewed, [], now).agentItems.length, 1)
  const declined = resolveFeedback(reviewed, reviewed.agentItems[0].id, 'no', now)
  assert.equal(applyOwnerEditReview(declined, [], new Date(day(59))).agentItems.length, 1)
  assert.equal(applyOwnerEditReview(declined, [], new Date(day(61))).agentItems.length, 2)
  const accepted = resolveFeedback(reviewed, reviewed.agentItems[0].id, 'yes', now)
  assert.equal(accepted.brandInfo.learnedEditRules.length, 1)
  const audit = await runPostVerificationAudit({ brandInfo: accepted.brandInfo, content: { outerCaption: 'Freshly made 🍰', platform: 'Instagram', format: 'Static' },
    runStopOverride: stopPass, runJsonOverride: async () => ({ ok: true, model: 'fixture', data: { factualPassed: true, guardrailPassed: true, formatPassed: true, issues: [] } }) })
  assert.equal(audit.verificationReport.status, 'blocked')
  assert.ok(audit.verificationReport.issues.some(issue => issue.phrase === 'Learned rule' && /emoji/.test(issue.reason)))
  const deleted = resolveFeedback(accepted, accepted.brandInfo.learnedEditRules[0].id, 'delete', now)
  assert.deepEqual(deleted.brandInfo.learnedEditRules, [])
})

test('draft edit history preserves its original text and a fact requires separate confirmation', () => {
  const draft = { ...offerDraft, stage2Ready: true }
  const changed = { ...draft, outerCaption: 'Daily SPF\nUSD 47.00', draftEditBaseline: baselineForEdit(draft, { outerCaption: 'Daily SPF\nUSD 47.00' }) }
  assert.equal(baselineForEdit(changed, { outerCaption: 'Daily SPF\nUSD 49.00' }).text, draft.outerCaption)
  const initial = { ...profile([checkedOffer]), calendar: [changed] }
  const pending = captureUnconfirmedFactEdit(initial, changed.id, now)
  assert.equal(pending.ownerDraftEdits[0].factOnly, true)
  assert.equal(pending.calendar[0].draftEditBaseline.text, draft.outerCaption)
  const recorded = recordOwnerFeedback(initial, changed.id, now)
  assert.equal(recorded.ownerDraftEdits[0].before, draft.outerCaption)
  assert.equal(recorded.ownerDraftEdits[0].after, changed.outerCaption)
  assert.equal(recordOwnerFeedback(recorded, changed.id, now), recorded)
  const event = { ...recorded.ownerDraftEdits[0], assessed: true, fact: { offerId: checkedOffer.id, field: 'price', before: 'USD 45.00', after: 'USD 47.00' } }
  const offered = applyOwnerEditReview(recorded, [event], now)
  assert.equal(offered.brandInfo.offers[0].price, 'USD 45.00')
  const confirmed = resolveFeedback(offered, offered.agentItems[0].id, 'yes', now)
  assert.equal(confirmed.brandInfo.offers[0].price, 'USD 47.00')
})


test('website changes require confirmation and preserve owner photo and focus data', () => {
  const original = websiteOffer('Bowl')
  const owner = { ...original, focus: 'hero', photos: [logo('owner-photo')] }
  const brand = profile([owner])
  const updates = reviewWebsiteCatalog(brand, [{ ...original, price: 'USD 55.00', stock: 'out' }])
  assert.equal(updates.length, 1)
  assert.equal(updates[0].price, 'USD 55.00')
  assert.equal(updates[0].focus, 'hero')
  assert.equal(updates[0].photos[0].id, 'owner-photo')
  assert.equal(brand.brandInfo.offers[0].price, original.price)
})

test('price, urgency and discount wording is judged by meaning, not by one spelling', () => {
  const now = Date.now()
  const at = new Date(now).toISOString()
  const saree = { ...newOffer('saree', 'Banarasi silk saree'), price: '₹4,999', priceConfirmedAt: at, confirmedAt: at, link: 'https://example-sarees.in/p/banarasi' }
  const flag = copy => offerCopyIssues(saree, undefined, copy, [], now)
  for (const same of ['Our Banarasi silk saree, ₹4,999.', 'Banarasi silk saree at Rs. 4,999 only.', 'Banarasi silk saree for INR 4999.']) assert.deepEqual(flag(same), [], same)
  for (const wrong of ['Now ₹3,999!', 'Price: 3999', 'Banarasi silk saree @ 3999/-', 'Get it for just 3,999 rupees', 'Only $4999.']) {
    assert.match(flag(wrong)[0] || '', /price in the post must match/, wrong)
  }
  assert.match(flag('Only a few pieces left!')[0] || '', /scarcity/)
  assert.match(flag('Flat 20% off this week.')[0] || '', /discount or offer/)
  assert.deepEqual(offerCopyIssues({ ...saree, claimsAllowed: ['Flat 20% off till Sunday'] }, undefined, 'Flat 20% off till Sunday.', [], now), [])
  for (const plain of ['Weaving takes 2 weeks. Open at 11am.', 'We weave for just 2 hours a day on the border.', 'Woven since 1998, 6 yards long.',
    'Pairs well with our 50 ml oil.', 'Visit shop no. 12, Lajpat Nagar.', 'Blend: 20% cotton, 80% silk.']) assert.deepEqual(flag(plain), [], plain)
})

test('unlinked offer claims in copy or artboard text hold automation and trigger one owner question', async () => {
  const { produceStage2PostSpecialist } = await import('../src/lib/specialist-agents.ts')
  const { pickOfferQuestion, unlinkedOfferHold } = await import('../src/lib/offers/checks.ts')
  const brand = profile([checkedOffer])
  const base = { ...offerDraft, offerSelection: undefined, topic: checkedOffer.name, outerCaption: 'A closer look.' }
  for (const text of ['Price: 3999', '@ 3999/-', 'A few pieces left', 'Back in stock', 'Free shipping']) {
    for (const post of [{ ...base, outerCaption: text }, { ...base, codeArtboardHtml: '<p>' + text + '</p>' }]) {
      assert.equal(offerAutopilotAllowed(brand, post, +now), false)
      assert.equal(await recheckOffer(brand, post, post.outerCaption, [], { now: +now }), unlinkedOfferHold)
      // Offer-card questions are retired from post production: never ask "Which Offer card is this post about?".
      const res = await produceStage2PostSpecialist({ brandInfo: profile([]).brandInfo, post, interactive: true }).catch(() => ({ ok: false, error: 'offline' }))
      assert.ok(!('questions' in res && res.questions?.includes(pickOfferQuestion)))
    }
  }
  assert.equal(await recheckOffer(brand, base, base.outerCaption, [], { now: +now }), null)
})

test('BLANC picks the Offer card a post is about instead of asking the owner', async () => {
  const { autoOfferFor, autoOfferSelection } = await import('../src/lib/offers/checks.ts')
  const free = { ...checkedOffer, id: 'free', name: 'Free', price: '$0', focus: undefined }
  const pro = { ...checkedOffer, id: 'pro', name: 'Pro', price: '$9', focus: undefined }
  const post = (extra) => ({ ...offerDraft, offerSelection: undefined, topic: 'Your screen stays private', outerCaption: 'Nothing leaves your Mac.', ...extra })
  assert.equal(autoOfferFor([], post()), undefined)
  assert.equal(autoOfferFor([pro], post())?.id, 'pro', 'one offer is always the one')
  assert.equal(autoOfferFor([free, pro], post({ topic: 'Why Pro pays for itself' }))?.id, 'pro', 'topic names it')
  assert.equal(autoOfferFor([free, pro], post({ outerCaption: 'Start on the Free plan today.' }))?.id, 'free', 'copy names it')
  assert.equal(autoOfferFor([free, pro], post({ outerCaption: 'All of it for $9 a month.' }))?.id, 'pro', 'price matches it')
  assert.equal(autoOfferFor([free, { ...pro, focus: 'push' }], post())?.id, 'pro', 'the pushed offer wins a tie')
  assert.equal(autoOfferFor([free, pro], post())?.id, 'free', 'otherwise the first offer on the list')
  assert.equal(autoOfferFor([{ ...free, removedAt: now.toISOString() }, pro], post())?.id, 'pro', 'removed offers are skipped')
  assert.equal(autoOfferSelection(pro).offerId, 'pro')
})

test('an IPv6-only website has a clear fallback and is only resolved for IPv4', async () => {
  const { readWebsite } = await import('../src/lib/offers/website.ts')
  for (const noAddresses of [false, true]) {
    let calls = 0
    await assert.rejects(readWebsite(new URL('https://v6.example'), undefined, async (name, opts) => {
      calls++
      assert.equal(name, 'v6.example')
      assert.deepEqual(opts, { family: 4, all: true })
      if (noAddresses) return []
      throw Object.assign(new Error('lookup failed'), { code: 'ENOTFOUND' })
    }), { message: "We can't read this site. Use photos or a spreadsheet instead." })
    assert.equal(calls, 1)
  }
})

test('a page anchor on the confirmed link is the same page, but a hash route is not', () => {
  const at = new Date().toISOString()
  const card = { ...newOffer('a', 'Banarasi silk saree'), price: '₹4,999', priceConfirmedAt: at, confirmedAt: at, link: 'https://kashiweaves.in/p/banarasi' }
  assert.deepEqual(offerCopyIssues(card, undefined, 'Shop: https://kashiweaves.in/p/banarasi/#reviews'), [])
  const spa = { ...card, link: 'https://shop.example.in/#/p/banarasi' }
  assert.match(offerCopyIssues(spa, undefined, 'Shop: https://shop.example.in/#/p/kanjivaram')[0] || '', /confirmed listing/)
  assert.deepEqual(offerCopyIssues(spa, undefined, 'Shop: https://shop.example.in/#/p/banarasi'), [])
})
