import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const {
  newOffer,
  offerFacts,
  readOffers,
  selectedPrice,
} = await import('../src/lib/offers/catalog.ts')
const {
  applyPriceAnswerToOffer,
  applyUploadedPhotoToOffer,
  buildNewOffersFromOnboardingDrafts,
  inferOfferType,
  mergeImportedIntoDrafts,
  seedOnboardingOfferDrafts,
} = await import('../src/lib/offers/remember.ts')
const {
  PRICE_QUESTION,
  savedFacts,
  selectQuestions,
} = await import('../src/lib/required-facts.ts')

test('Step 7 names become offers with no duplicates, inferred types, and existing offers never deleted', () => {
  const existing = [
    {
      ...newOffer('offer_existing_1', 'Morning Roast', 'product'),
      price: '$24',
      priceSource: 'owner',
      priceConfirmedAt: '2026-12-01T00:00:00.000Z',
      confirmedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      ...newOffer('offer_existing_2', 'Archived Mug', 'product'),
      price: '$18',
      priceSource: 'owner',
      priceConfirmedAt: '2026-12-01T00:00:00.000Z',
      confirmedAt: '2026-12-01T00:00:00.000Z',
    },
  ]

  assert.equal(inferOfferType('Starter Pack Bundle'), 'bundle')
  assert.equal(inferOfferType('Latte Art Workshop'), 'event')
  assert.equal(inferOfferType('Brand Audit Consulting'), 'service')
  assert.equal(inferOfferType('House Blend'), 'product')

  // Owner keeps Morning Roast (different casing), adds Starter Pack Bundle & Barista Workshop,
  // and removes Archived Mug from the Step 7 draft list.
  const drafts = [
    { id: 'd1', name: 'morning roast', type: 'product' },
    { id: 'd2', name: 'Starter Pack Bundle', type: 'bundle' },
    { id: 'd3', name: 'starter pack bundle', type: 'bundle' }, // duplicate inside drafts
    { id: 'd4', name: 'Barista Workshop', type: 'event' },
    { id: 'd5', name: '   ', type: 'product' },
  ]

  let seq = 0
  const created = buildNewOffersFromOnboardingDrafts(drafts, existing, () => `onboarding:${++seq}`)

  // Morning Roast already exists (case-insensitive) -> NOT duplicated.
  // Duplicate inside drafts -> deduplicated.
  assert.deepEqual(
    created.map((o) => ({ name: o.name, type: o.type })),
    [
      { name: 'Starter Pack Bundle', type: 'bundle' },
      { name: 'Barista Workshop', type: 'event' },
    ]
  )
  // No price invented on newly created onboarding offers
  assert.equal(created[0].price, undefined)
  assert.equal(created[0].priceConfirmedAt, undefined)

  // Existing offers (including Archived Mug removed from the Step 7 draft list) remain untouched
  const merged = [...existing, ...created]
  assert.equal(merged.length, 4)
  assert.equal(merged.find((o) => o.id === 'offer_existing_1')?.price, '$24')
  assert.equal(merged.find((o) => o.id === 'offer_existing_2')?.name, 'Archived Mug')
  assert.equal(merged.find((o) => o.id === 'offer_existing_2')?.removedAt, undefined)

  // Imported offers merge into drafts cleanly without duplicating names
  const imported = [
    { ...newOffer('sheet:1', 'Barista Workshop', 'event'), price: '$60' },
    { ...newOffer('sheet:2', 'Cold Brew Bottle', 'product'), price: '$6' },
  ]
  const mergedDrafts = mergeImportedIntoDrafts(
    seedOnboardingOfferDrafts(['Barista Workshop'], [], { industry: 'Coffee' }),
    imported
  )
  assert.equal(mergedDrafts.length, 2)
  assert.equal(mergedDrafts[0].importedOffer?.price, '$60')
  assert.equal(mergedDrafts[1].name, 'Cold Brew Bottle')
})

test('Step 8 Yes goes to Studio kickoff=fork, never /offers', () => {
  const onboardingPageSrc = fs.readFileSync(
    new URL('../src/app/(dashboard)/onboarding/v2/page.tsx', import.meta.url),
    'utf8'
  )
  const playbackSrc = fs.readFileSync(
    new URL('../src/components/onboarding/StepPlayback.tsx', import.meta.url),
    'utf8'
  )
  assert.match(onboardingPageSrc, /router\.push\(`\/studio\?kickoff=fork&brandId=\$\{encodeURIComponent\(brandId\)\}`\)/)
  assert.equal(/router\.push\(`\/offers\?onboarding=1/.test(onboardingPageSrc), false)
  assert.match(playbackSrc, /Next, BLANC plans your first month\./)
})

test('price answer on a linked post saves to offer (and variant) and a second post asks no price question', () => {
  const baseOffer = {
    ...newOffer('offer_coffee', 'Morning Roast', 'product'),
    confirmedAt: '2026-12-09T00:00:00.000Z',
    link: 'https://northwind.example/morning-roast',
  }

  // Post 1 has a single pending price question matching PRICE_QUESTION
  const post1 = {
    offerSelection: { offerId: 'offer_coffee' },
    pendingQuestions: [PRICE_QUESTION],
    pendingQuestionFields: ['price'],
    needsDetails: true,
  }

  const savedOffer = applyPriceAnswerToOffer({
    post: post1,
    offers: [baseOffer],
    answer: '  $24  ',
    now: '2026-12-09T12:00:00.000Z',
  })

  assert.ok(savedOffer, 'expected updated offer')
  assert.equal(savedOffer.price, '$24')
  assert.equal(savedOffer.priceSource, 'owner')
  assert.equal(savedOffer.priceConfirmedAt, '2026-12-09T12:00:00.000Z')
  assert.equal(savedOffer.priceOnRequest, false)
  assert.equal(selectedPrice(savedOffer), '$24')

  // Second post about the same offer: savedFacts + offerFacts now contain the confirmed price,
  // so selectQuestions / missingFields asks NO price question.
  const brandInfo = {
    name: 'Northwind Coffee',
    industry: 'Coffee Roastery',
    website: 'https://northwind.example',
    offers: [savedOffer],
  }
  const secondPostFacts = [
    ...savedFacts({ brandInfo }),
    ...offerFacts(savedOffer),
    'Launching this Friday',
    'Order online at https://northwind.example/morning-roast',
  ]
  const assessment = {
    type: 'launch',
    evidence: {
      product: 'Morning Roast',
      price: '',
      when: 'Launching this Friday',
      'how to buy': 'Order online at https://northwind.example/morning-roast',
    },
    questions: {
      product: '',
      price: PRICE_QUESTION,
      when: '',
      'how to buy': '',
    },
  }
  const checkBefore = selectQuestions(
    assessment,
    [
      ...savedFacts({ brandInfo: { ...brandInfo, offers: [baseOffer] } }),
      ...offerFacts(baseOffer),
      'Launching this Friday',
      'Order online at https://northwind.example/morning-roast',
    ],
    true
  )
  assert.deepEqual(checkBefore.questions, [PRICE_QUESTION], 'unpriced offer should ask price question')

  const checkSecondPost = selectQuestions(assessment, secondPostFacts, true)
  assert.equal(checkSecondPost.needsDetails, false)
  assert.deepEqual(checkSecondPost.questions, [], 'second post about same offer must not ask price again')

  // Variant case: post linked to a variant updates ONLY that variant's price
  const variantOffer = {
    ...newOffer('offer_beans', 'House Blend', 'product'),
    confirmedAt: '2026-12-09T00:00:00.000Z',
    variants: [
      { id: 'var_250g', name: '250g', photoIds: [], stock: 'in' },
      { id: 'var_1kg', name: '1kg', photoIds: [], stock: 'in' },
    ],
  }
  const updatedVariantOffer = applyPriceAnswerToOffer({
    post: {
      offerSelection: { offerId: 'offer_beans', variantId: 'var_1kg' },
      pendingQuestions: [PRICE_QUESTION],
      pendingQuestionFields: ['price'],
      needsDetails: true,
    },
    offers: [variantOffer],
    answer: 'INR 1,250',
    now: '2026-12-09T12:05:00.000Z',
  })
  assert.ok(updatedVariantOffer)
  assert.equal(updatedVariantOffer.price, undefined)
  assert.equal(updatedVariantOffer.priceSource, 'owner')
  assert.equal(updatedVariantOffer.priceConfirmedAt, '2026-12-09T12:05:00.000Z')
  assert.equal(selectedPrice(updatedVariantOffer, 'var_1kg'), 'INR 1,250')
  assert.equal(selectedPrice(updatedVariantOffer, 'var_250g'), undefined)

  // Second post for that same variant asks no price question either
  const variantSecondPostCheck = selectQuestions(
    {
      ...assessment,
      evidence: { ...assessment.evidence, product: 'House Blend' },
    },
    [
      ...offerFacts(updatedVariantOffer, 'var_1kg'),
      'Launching this Friday',
      'Order online at https://northwind.example/morning-roast',
    ],
    true
  )
  assert.deepEqual(variantSecondPostCheck.questions, [])
})

test('price answer is NOT saved when ambiguous, multi-question, non-price, unlinked, or skip', () => {
  const offer = {
    ...newOffer('offer_1', 'Morning Roast', 'product'),
    confirmedAt: '2026-12-09T00:00:00.000Z',
  }

  // Multiple pending questions -> cannot tie answer to price alone
  assert.equal(
    applyPriceAnswerToOffer({
      post: {
        offerSelection: { offerId: 'offer_1' },
        pendingQuestions: [PRICE_QUESTION, 'Where should people buy or sign up?'],
        pendingQuestionFields: ['price', 'how to buy'],
        needsDetails: true,
      },
      offers: [offer],
      answer: '$24 on our site',
    }),
    null
  )

  // Non-price question
  assert.equal(
    applyPriceAnswerToOffer({
      post: {
        offerSelection: { offerId: 'offer_1' },
        pendingQuestions: ['Where should people buy or sign up?'],
        pendingQuestionFields: ['how to buy'],
        needsDetails: true,
      },
      offers: [offer],
      answer: 'https://northwind.example',
    }),
    null
  )

  // Unlinked post
  assert.equal(
    applyPriceAnswerToOffer({
      post: {
        pendingQuestions: [PRICE_QUESTION],
        pendingQuestionFields: ['price'],
        needsDetails: true,
      },
      offers: [offer],
      answer: '$24',
    }),
    null
  )

  // Skip instruction never saved as price
  assert.equal(
    applyPriceAnswerToOffer({
      post: {
        offerSelection: { offerId: 'offer_1' },
        pendingQuestions: [PRICE_QUESTION],
        pendingQuestionFields: ['price'],
        needsDetails: true,
      },
      offers: [offer],
      answer: 'skip, just write it',
    }),
    null
  )

  // Multiple automatic missing facts -> do not save
  assert.equal(
    applyPriceAnswerToOffer({
      post: {
        offerSelection: { offerId: 'offer_1' },
        pendingQuestions: [],
        needsDetails: true,
        automaticMissingFacts: ['price', 'when'],
      },
      offers: [offer],
      answer: '$24',
    }),
    null
  )
})

test('uploaded post photo remembers on linked offer with grading and own-photo rules', () => {
  const offer = newOffer('offer_1', 'Morning Roast', 'product')

  // Without grading AND without owner ticking ownPhoto -> do NOT add
  assert.equal(
    applyUploadedPhotoToOffer({
      offer,
      photoUrl: 'https://cdn.example/photo1.jpg',
      ownPhotoTicked: false,
      graded: null,
    }),
    null
  )

  // Without grading WITH owner ticking ownPhoto -> added as main + use_as_is
  const first = applyUploadedPhotoToOffer({
    offer,
    photoUrl: 'https://cdn.example/photo1.jpg',
    ownPhotoTicked: true,
    graded: null,
    photoId: 'p1',
  })
  assert.ok(first)
  assert.equal(first.photo.role, 'main')
  assert.equal(first.photo.grade, 'use_as_is')
  assert.equal(first.photo.ownPhoto, true)

  // Second photo when offer already has main -> role is 'in-use', uses grading result
  const second = applyUploadedPhotoToOffer({
    offer: first.offer,
    photoUrl: 'https://cdn.example/photo2.jpg',
    ownPhotoTicked: true,
    graded: { grade: 'use_after_cleanup', ownPhoto: true },
    photoId: 'p2',
  })
  assert.ok(second)
  assert.equal(second.photo.role, 'in-use')
  assert.equal(second.photo.grade, 'use_after_cleanup')
  assert.equal(second.offer.photos.length, 2)
})

test('existing brands keep their offers untouched and startTasteCardAction reads brand server-side', () => {
  const existingBrand = {
    offers: [
      {
        ...newOffer('shopify:123', 'Signature Blend', 'product'),
        price: 'USD 32',
        priceSource: 'store',
        priceConfirmedAt: '2026-11-01T00:00:00.000Z',
        confirmedAt: '2026-11-01T00:00:00.000Z',
      },
    ],
  }
  const read = readOffers(existingBrand)
  assert.equal(read.length, 1)
  assert.equal(read[0].price, 'USD 32')

  const tasteSrc = fs.readFileSync(new URL('../src/actions/taste.ts', import.meta.url), 'utf8')
  assert.match(tasteSrc, /readSavedBrandIdentity\(params\.brandId\)/)
  assert.equal(/startTasteCardAction\(params:\s*\{[^}]*brandName\s*:/s.test(tasteSrc), false, 'startTasteCardAction must not accept brandName from browser')
  assert.equal(/startTasteCardAction\(params:\s*\{[^}]*industry\s*:/s.test(tasteSrc), false, 'startTasteCardAction must not accept industry from browser')
})

test('owner price and photo from a post change only that field on the saved offer, never the whole card', async () => {
  const { ownerPriceUpdate } = await import('../src/lib/offers/remember.ts')
  const saved = {
    ...newOffer('offer_live', 'Morning Roast', 'product'),
    description: 'Edited in another tab',
    variants: [{ id: 'v_250', name: '250 g', photoIds: [], stock: 'unknown' }],
  }
  const priced = ownerPriceUpdate(saved, '  $24  ', undefined, '2026-12-09T10:00:00.000Z')
  assert.equal(priced.price, '$24')
  assert.equal(priced.priceSource, 'owner')
  assert.equal(priced.description, 'Edited in another tab')
  assert.equal(priced.confirmedAt, saved.confirmedAt)
  const variant = ownerPriceUpdate(saved, '$12', 'v_250', '2026-12-09T10:00:00.000Z')
  assert.equal(variant.variants[0].price, '$12')
  assert.equal(variant.price, undefined)
  assert.equal(ownerPriceUpdate(saved, '$12', 'missing_variant'), null)
  assert.equal(ownerPriceUpdate(saved, '   '), null)

  const route = fs.readFileSync('src/app/api/offers/route.ts', 'utf8')
  const remember = route.slice(route.indexOf("method === 'remember'"), route.indexOf("method === 'confirm'"))
  assert.match(remember, /readOffers\(live\.brandInfo\)/)
  assert.match(remember, /ownBrandMedia\(photo\.url, access\.userId, brandId\)/)
  assert.doesNotMatch(remember, /confirmedAt:/)
  for (const file of ['src/app/(dashboard)/studio/page.tsx', 'src/components/studio/Stage2ProductionModal.tsx']) {
    const source = fs.readFileSync(file, 'utf8')
    assert.match(source, /method: 'remember'/)
    assert.doesNotMatch(source, /offers: \[updated(Offer|\.offer)\]/)
  }
})
