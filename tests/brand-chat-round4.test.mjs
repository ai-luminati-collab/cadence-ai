import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { localChat, owner, stranger, workspace } from './helpers/brand-chat-local.mjs'
import { businessLink } from '../src/lib/brand-chat/business-link.ts'
import { collectKitEvidence, editBrandKit, markKitReady, synthesizeBrandKit } from '../src/lib/brand-chat/brand-kit-document.ts'
import { kitSections } from '../src/lib/brand-chat/kit-check.ts'
import { localSlot, monthSlots, seededMonthPost } from '../src/lib/brand-chat/month.ts'
import { recoverPausedPosts, sendOwnerLoops } from '../src/lib/brand-chat/owner-loops.ts'

const scope = {
  channels: [{ channel: 'instagram', postsPerWeek: 2, split: { static: 1, carousel: 1, reel: 0, text: 0 } }],
  competitors: [], promote: [], avoid: [], autopilot: 'check_with_me', evergreenContinuity: false,
}
const now = new Date('2026-12-12T05:00:00Z')
const start = (chat, url = 'https://bluebird.example.com') => {
  const choice = businessLink(url)
  return chat.rpc('start_chat_brand', { p_workspace: workspace, p_actor: owner,
    p_domain: choice.key, p_site: choice.url.href, p_instagram: choice.instagram, p_zone: 'Asia/Kolkata' })
}

test('one input deduplicates a business link while keeping listings distinct', async () => {
  assert.equal(businessLink('https://www.instagram.com/BlueBird/?igsh=tracking').key, businessLink('https://instagram.com/bluebird').key)
  assert.notEqual(businessLink('https://linktr.ee/blueshop').key, businessLink('https://linktr.ee/redshop').key)
  assert.throws(() => businessLink('https://instagram.com/p/post/'), /profile link/)
  const chat = await localChat()
  try {
    const first = await start(chat, 'https://linktr.ee/blueshop')
    const second = await start(chat, 'https://linktr.ee/redshop')
    assert.notEqual(first.brandId, second.brandId)
    assert.equal((await start(chat, 'https://linktr.ee/blueshop?utm_source=ad')).brandId, first.brandId)
    assert.equal((await chat.read(first.brandId)).setup.instagram, '')
  } finally { await chat.db.close() }
})

test('owner review readies a sourced ten-section kit independently of the test drafts', async () => {
  const setup = {
    facts: [
      { type: 'Product', value: 'House loaf', source: 'https://bluebird.example.com/bread' },
      { type: 'Voice', value: 'Log in to check out faster.', source: 'https://bluebird.example.com/cart' },
      { type: 'Voice', value: '{let x = document.body}', source: 'https://bluebird.example.com' },
      { type: 'Colour', value: '#000000', source: 'https://bluebird.example.com' },
      { type: 'Account', value: 'https://instagram.com/bluebird', source: 'https://bluebird.example.com' },
    ], postingScope: scope,
  }
  const facts = collectKitEvidence(setup)
  const cite = facts.find(item => item.quote === 'House loaf').id
  assert.equal(facts.filter(item => item.source === 'website').length, 1)
  const kit = await synthesizeBrandKit(setup, async () => JSON.stringify({
    sections: kitSections.map(name => ({ name, items: name === 'Facts' ? [
      { title: 'House loaf', detail: 'The house loaf is listed.', evidence: [cite], needsOwner: true },
      { title: 'Unknown item', detail: 'A made-up price.', evidence: ['invalid'], needsOwner: true },
    ] : [] })),
  }))
  assert.equal(kit.sections.length, 10)
  assert.equal(kit.sections[0].items.length, 1)
  assert.match(kit.sections[1].question, /Who usually/)
  assert.throws(() => markKitReady(kit), /highlighted items/)
  const fixed = editBrandKit(kit, { section: 'Facts', itemId: kit.reviewQueue[0], action: 'fix', detail: 'The loaf is baked on Fridays.' })
  const ready = markKitReady(fixed)
  assert.notEqual(ready.version, kit.version)
  assert.equal(ready.edits.length, 1)
  assert.equal(ready.evidence.at(-1).confirmed, true)
  assert.ok(ready.readyAt)
})

test('setup, Month approval and daily delivery are versioned, tenant scoped and replay-safe', async () => {
  const chat = await localChat()
  try {
    const { brandId } = await start(chat)
    await chat.step(brandId)
    const ownerHome = await chat.read(brandId)
    const current = { ...ownerHome.setup, onboardingStep: 'findings' }
    await chat.db.query("update brand_documents set data=jsonb_set(data,'{chatOnboarding}',$2::jsonb) where brand_id=$1", [brandId, JSON.stringify(current)])
    const checkpoint = {
      p_brand: brandId, p_actor: owner, p_version: ownerHome.setupVersion, p_request: randomUUID(),
      p_setup: { ...current, onboardingStep: 'goal' }, p_info: null, p_body: 'I saved the findings.', p_job: null,
    }
    await assert.rejects(chat.rpc('save_chat_setup_checkpoint', { ...checkpoint, p_actor: stranger }), { code: '42501' })
    const saved = await chat.rpc('save_chat_setup_checkpoint', checkpoint)
    assert.equal(saved.setup.onboardingStep, 'goal')
    assert.deepEqual(await chat.rpc('save_chat_setup_checkpoint', checkpoint), saved)
    await assert.rejects(chat.rpc('save_chat_setup_checkpoint', { ...checkpoint, p_request: randomUUID() }), { code: '40001' })

    const slot = monthSlots(brandId, scope, 'Asia/Kolkata', now)[0]
    assert.equal(slot.scheduledFor, localSlot(slot.date, 'Asia/Kolkata'))
    const lease = randomUUID()
    const session = { id: randomUUID(), status: 'building', cutoff: slot.date, startedAt: now.toISOString(), kitVersion: 'k1', postIds: [slot.id] }
    await chat.db.query("update brand_documents set data=jsonb_set(data,'{chatOnboarding,monthPlanLease}',$2::jsonb) where brand_id=$1", [brandId, JSON.stringify({ id: lease })])
    const post = { ...seededMonthPost(slot, session, 'House loaf', 'Breakfast'), outerCaption: 'Pick up a loaf in the morning.',
      stage2Ready: true, finishedPictures: { author: 'claude' } }
    const plan = { p_brand: brandId, p_lease: lease, p_session: session, p_posts: [
      { id: slot.id, platform: slot.channel, format: 'static', scheduled_for: slot.scheduledFor, content: post },
    ] }
    assert.equal(await chat.rpc('commit_chat_month_plan', plan), true)
    assert.equal(await chat.rpc('commit_chat_month_plan', plan), false)
    const opening = { p_brand: brandId, p_session: session.id, p_ready: now.toISOString(), p_measured: false }
    assert.equal(await chat.rpc('open_chat_month_review', opening), true)
    assert.equal(await chat.rpc('open_chat_month_review', opening), false)
    const approval = { p_brand: brandId, p_actor: owner, p_session: session.id,
      p_posts: [{ id: slot.id, version: 1, schedule: false, hash: '', urls: [] }] }
    await assert.rejects(chat.rpc('approve_chat_month_posts', { ...approval, p_actor: stranger }), { code: '42501' })
    await assert.rejects(chat.rpc('approve_chat_month_posts', { ...approval, p_posts: [{ ...approval.p_posts[0], version: 9 }] }), { code: '40001' })
    assert.deepEqual(await chat.rpc('approve_chat_month_posts', approval), { approved: 1 })
    assert.deepEqual(await chat.rpc('approve_chat_month_posts', approval), { approved: 0 })
    const after = await chat.read(brandId)
    assert.ok(after.setup.firstMonthApprovedAt)
    const eligible = { post, version: 2, ready: true, slot: slot.scheduledFor, approvedAt: after.setup.firstMonthApprovedAt }
    const input = { brand: { id: brandId, chatOnboarding: after.setup }, now, posts: [eligible], items: [] }
    await sendOwnerLoops(chat.rpc, input)
    await sendOwnerLoops(chat.rpc, input)
    const notes = (await chat.read(brandId)).messages.filter(message => message.payload.loopKind === 'daily')
    assert.equal(notes.length, 1)
    assert.match(notes[0].payload.references[0].href, new RegExp(slot.id))
    assert.equal(notes[0].payload.references[0].role, 'Designer')
    assert.equal((await chat.read(brandId)).messages.filter(message => message.payload.loopKind === 'week').length, 0)
    const teamInput = { ...input, weeklyOnly: true, brand: { ...input.brand, chatTeam: {
      weekly: { date: '2026-12-07', startedAt: now.toISOString(), finishedAt: now.toISOString() },
    } } }
    await sendOwnerLoops(chat.rpc, teamInput)
    await sendOwnerLoops(chat.rpc, teamInput)
    const weekly = (await chat.read(brandId)).messages.filter(message => message.payload.loopKind === 'week')
    assert.equal(weekly.length, 1)
    assert.match(weekly[0].payload.emailPreview.subject, /^No posts went out/)
    assert.match(weekly[0].payload.references[0].href, /tab=week/)
  } finally { await chat.db.close() }
})

test('monthly spend is atomic across providers and a Fal receipt keeps the request ID', async () => {
  const chat = await localChat()
  try {
    const { brandId } = await start(chat)
    const { brandId: second } = await start(chat, 'https://second.example.com')
    const { brandId: third } = await start(chat, 'https://third.example.com')
    const reserve = (provider, reserved, id = randomUUID(), brand = brandId) => chat.rpc('reserve_chat_spend', {
      p_brand: brand, p_id: id, p_run: null, p_provider: provider, p_model: 'test', p_currency: 'USD', p_reserved: reserved,
    })
    for (let i = 0; i < 2; i++) assert.equal(await reserve('claude', 5_000_000), true)
    const fal = randomUUID()
    assert.equal(await reserve('fal', 4_000_000, fal, second), true)
    assert.equal(await reserve('fal', 5_000_000, undefined, second), true)
    assert.equal(await chat.rpc('note_chat_fal_run', { p_id: fal, p_provider_run: 'fal-request-12345' }), true)
    for (let i = 0; i < 2; i++) assert.equal(await reserve('apify', 5_000_000, undefined, third), true)
    assert.equal(await reserve('claude', 1_000_001), false)
    assert.equal(await reserve('fal', 1_000_000, undefined, third), true)
    assert.equal(await reserve('claude', 1, undefined, second), false)
  } finally { await chat.db.close() }
})

test('recovery shelves an expired event and sends a price back for review', () => {
  const setup = { timeZone: 'Asia/Kolkata', pause: { at: '2026-12-07T01:00:00Z' }, monthSession: { cutoff: '2026-12-31' }, postingScope: scope }
  const row = (id, timelyUntil, flags) => ({ id, ready: true, version: 2,
    approvedAt: '2026-12-06', slot: localSlot('2026-12-08', 'Asia/Kolkata'), post: {
      platform: 'Instagram', chatMonth: { timelyUntil, reviewFlags: flags },
    } })
  const result = recoverPausedPosts(setup, [row('expired','2026-12-09',[]), row('price', undefined, ['price']), row('sourdough',undefined,[])], now)
  assert.deepEqual(Object.fromEntries(result.actions.map(item => [item.id, item.state])), { expired: 'shelve', price: 'review', sourdough: 'move' })
  assert.match(result.message, /3 posts didn’t go out/)
})

test('a single timely approval changes its evergreen replacement atomically', async () => {
  const chat = await localChat()
  try {
    const { brandId } = await start(chat)
    await chat.step(brandId)
    const setup = (await chat.read(brandId)).setup
    const lease = randomUUID()
    const session = { id: randomUUID(), status: 'building', cutoff: '2027-02-01', postIds: ['old_evergreen', 'new_timely'] }
    const oldSlot = new Date(Date.now() + 2 * 86_400_000).toISOString()
    const newSlot = new Date(Date.now() + 3 * 86_400_000).toISOString()
    const relocated = new Date(Date.now() + 5 * 86_400_000).toISOString()
    await chat.db.query("update brand_documents set data=jsonb_set(data,'{chatOnboarding}',$2::jsonb) where brand_id=$1",
      [brandId, JSON.stringify({ ...setup, monthPlanLease: { id: lease } })])
    const rows = session.postIds.map((id, index) => ({ id, platform: 'instagram', format: 'static',
      scheduled_for: index ? newSlot : oldSlot, content: { outerCaption: 'Caption', finishedPictures: { author: 'claude' },
        chatMonth: { sessionId: session.id, reviewFlags: index ? ['product'] : [], ...(index ? { replacedPostId: 'old_evergreen' } : {}) } },
    }))
    assert.equal(await chat.rpc('commit_chat_month_plan', { p_brand: brandId, p_lease: lease, p_session: session, p_posts: rows }), true)
    await chat.rpc('open_chat_month_review', { p_brand: brandId, p_session: session.id, p_ready: now.toISOString(), p_measured: false })
    const change = (id, extra = {}) => chat.rpc('approve_chat_month_posts', {
      p_brand: brandId, p_actor: owner, p_session: session.id,
      p_posts: [{ id, version: 1, schedule: false, hash: '', urls: [], ...extra }],
    })
    assert.deepEqual(await change('old_evergreen'), { approved: 1 })
    await assert.rejects(change('new_timely', { replace_id: 'old_evergreen', replace_version: 1, replace_at: relocated }), { code: '40001' })
    const before = await chat.db.query("select id,scheduled_for,approved_at from posts where brand_id=$1 order by id", [brandId])
    assert.equal(before.rows[0].approved_at, null)
    assert.equal(before.rows[1].scheduled_for.toISOString(), oldSlot)
    assert.deepEqual(await change('new_timely', { replace_id: 'old_evergreen', replace_version: 2, replace_at: relocated }), { approved: 1 })
    const after = await chat.db.query("select id,scheduled_for,approved_at from posts where brand_id=$1 order by id", [brandId])
    assert.ok(after.rows[0].approved_at)
    assert.equal(after.rows[1].scheduled_for.toISOString(), relocated)
  } finally { await chat.db.close() }
})

test('a brand can resume each owner checkpoint from a website through Brand Kit ready', async () => {
  const { updateSetup } = await import('../src/lib/brand-chat/setup-actions.ts')
  const chat = await localChat({ overrideWork: {
    read: async () => ({
      facts: [
        { type: 'Name', value: 'Bluebird Bakery', source: 'https://bluebird.example.com' },
        { type: 'Account', platform: 'instagram', value: 'https://www.instagram.com/bluebird/', source: 'https://bluebird.example.com' },
        { type: 'Product', value: 'House loaf', source: 'https://bluebird.example.com/bread', image: 'https://bluebird.example.com/bread.jpg' },
      ],
      reviewFindings: true, instagram: 'bluebird', reelsAvailable: false,
      baseline: { source: 'https://www.instagram.com/bluebird/', date: now.toISOString(), type: 'public', sample: 4,
        followers: 90, postsPerWeek: 1, likes: 10, comments: 2, views: null, strongestFormat: 'Static',
        rating: null, reviewCount: null, sampleLinks: [] },
    }),
    recommend: async () => ({ stage: 'new', ownerTask: null, plans: [{
      channel: 'instagram', action: 'prepare_posts', focus: 'show_the_work', evidence: 'comments',
      cadence: { postsPerWeek: 1, split: { static: 1, carousel: 0, reel: 0, text: 0 } },
      job: 'On Instagram, I’ll show a loaf and how to order one.',
      reason: 'Recent posts averaged {number}, so I’d give people one clear question to answer.',
    }] }),
    synthesizeKit: async (_, setup) => synthesizeBrandKit(setup, async () => JSON.stringify({
      sections: kitSections.map(name => ({ name, items: name === 'Facts' ? [
        { title: 'House loaf', detail: 'The bakery lists a house loaf.', evidence: [collectKitEvidence(setup).find(row => row.quote === 'House loaf').id], needsOwner: true },
      ] : [] })),
    })),
    verifyKit: async () => ({ version: 'separate-check', checkedAt: now.toISOString(), ready: false }),
  } })
  try {
    const { brandId } = await start(chat)
    const change = async action => {
      const found = await chat.db.query('select data, version from brand_documents where brand_id=$1', [brandId])
      const { data, version } = found.rows[0]
      const next = updateSetup({ ...data, id: brandId }, action, () => false, now.toISOString())
      return chat.rpc('save_chat_setup_checkpoint', {
        p_brand: brandId, p_actor: owner, p_version: version, p_request: randomUUID(), p_setup: next.setup,
        p_info: next.info ?? null, p_body: next.message ?? null, p_job: next.job ?? null,
      })
    }
    assert.equal((await chat.read(brandId)).setup.stage, 'reading')
    assert.equal(await chat.step(brandId), true)
    assert.equal((await chat.read(brandId)).setup.onboardingStep, 'findings')
    assert.equal((await change({ action: 'findings', changes: [{ index: 2, choice: 'keep' }] })).setup.onboardingStep, 'goal')
    await chat.say({ brandId, requestId: randomUUID(), body: 'Get more repair bookings. Track comments.' })
    assert.equal(await chat.step(brandId), true)
    assert.equal(await chat.step(brandId), true)
    await chat.say({ brandId, requestId: randomUUID(), body: 'Yes.' })
    assert.equal(await chat.step(brandId), true)
    assert.equal((await chat.read(brandId)).setup.onboardingStep, 'photos')
    assert.equal((await change({ action: 'photos', photos: [{ name: 'House loaf', url: 'https://bluebird.example.com/bread.jpg' }] })).setup.onboardingStep, 'look')
    await change({ action: 'look', choice: 'skip' })
    assert.equal(await chat.step(brandId), true)
    const current = (await chat.read(brandId)).setup
    assert.equal(current.brandKit.sections.length, 10)
    await assert.rejects(change({ action: 'ready_kit' }), /highlighted items/)
    await change({ action: 'edit_kit', section: 'Facts', choice: 'keep', itemId: current.brandKit.reviewQueue[0] })
    assert.ok((await change({ action: 'ready_kit' })).setup.brandKit.readyAt)
    assert.equal((await change({ action: 'connect', choice: 'share' })).setup.onboardingStep, 'prepare_month')
    assert.equal(await chat.step(brandId), true)
    assert.ok((await chat.read(brandId)).setup.brandKit.readyAt)
  } finally { await chat.db.close() }
})


test('Pinterest pin summaries keep valid size-keyed pictures and reject duplicate and video results', async () => {
  const { pictureCandidates } = await import('../src/lib/onboarding/pictures.server.ts')
  const image = 'https://i.pinimg.com/236x/ab/cd/ef/roast.jpg'
  const rows = [
    { id: 'e1_sample', grid_title: 'Roastery window', aggregated_pin_data: { id: '123456' }, images: { '236x': { url: image } } },
    { id: '123457', title: 'Duplicate', imageUrl: image.replace('236x', '736x') },
    { id: '123458', is_video: true, imageUrl: 'https://i.pinimg.com/236x/video.jpg' },
    { id: '123459', images: { '474x': { url: 'https://i.pinimg.com/474x/beans.jpg' } } },
    { id: '123460', title: 'Unknown host', imageUrl: 'https://example.com/photo.jpg' },
    { id: 'e1_opaque', url: null, thumbnailUrl: 'https://i.pinimg.com/236x/counter.jpg', altText: 'Coffee counter' },
  ]
  assert.deepEqual(pictureCandidates(rows, new Set()), [
    { imageUrl: image, pinUrl: 'https://www.pinterest.com/pin/123456/', title: 'Roastery window' },
    { imageUrl: 'https://i.pinimg.com/474x/beans.jpg', pinUrl: 'https://www.pinterest.com/pin/123459/', title: 'Pinterest style reference' },
    { imageUrl: 'https://i.pinimg.com/236x/counter.jpg', pinUrl: 'https://i.pinimg.com/236x/counter.jpg', title: 'Coffee counter' },
  ])
})

test('revisiting a skipped look step adds sourced picks without losing Brand Kit reviews', async () => {
  const { updateSetup } = await import('../src/lib/brand-chat/setup-actions.ts')
  const draft = { version: 'draft', draftedAt: now.toISOString(), sections: kitSections.map(name => ({ name, items: [] })),
    evidence: [], reviewQueue: ['fact'], reviewed: ['fact'], edits: [] }
  const brand = { chatOnboarding: { onboardingStep: 'brand_kit', brandKit: draft, lookPicks: [] } }
  const reopened = updateSetup(brand, { action: 'reopen_look' }, () => false)
  assert.equal(reopened.setup.onboardingStep, 'look')
  const picks = [1, 2, 3].map(id => ({ id: 'pin-' + id, name: 'Coffee at the counter', look: 'Natural light',
    pinUrl: 'https://www.pinterest.com/pin/' + id + '/', dataUrl: 'https://i.pinimg.com/236x/' + id + '.jpg', source: 'pinterest' }))
  const saved = updateSetup({ ...brand, chatOnboarding: reopened.setup, visualKit: { styleScreenshots: picks } },
    { action: 'look', choice: 'use' }, () => false, now.toISOString())
  assert.equal(saved.setup.onboardingStep, 'brand_kit')
  assert.equal(saved.setup.brandKit.evidence.length, 3)
  assert.equal(saved.setup.brandKit.sections.find(section => section.name === 'Look').items[0].detail, 'Natural light')
  assert.deepEqual(saved.setup.brandKit.reviewed, ['fact'])
  assert.equal(saved.job, undefined)
  assert.throws(() => updateSetup({ chatOnboarding: { ...brand.chatOnboarding, brandKit: { ...draft, readyAt: now.toISOString() } } },
    { action: 'reopen_look' }, () => false), /Finish the current/)
})


test('chat photo upload keeps the original bytes and asks for a hosted brand photo', async () => {
  const { uploadChatPhoto } = await import('../src/lib/media-upload.ts')
  const original = globalThis.fetch
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4])
  const url = 'https://storage.example/storage/v1/object/public/brand-media/user/brand_chat_abc/coffee.png'
  try {
    globalThis.fetch = async (target, options) => {
      assert.equal(target, '/api/media/upload')
      assert.equal(options.method, 'POST')
      assert.equal(options.body.get('brandId'), 'brand_chat_abc')
      assert.equal(options.body.get('kind'), 'chat-photo')
      const photo = options.body.get('file')
      assert.equal(photo.type, 'image/png')
      assert.deepEqual(new Uint8Array(await photo.arrayBuffer()), bytes)
      return Response.json({ url })
    }
    assert.equal(await uploadChatPhoto(new File([bytes], 'coffee.png', { type: 'application/octet-stream' }), 'brand_chat_abc'), url)
    globalThis.fetch = async () => Response.json({ error: 'The saved photo is unavailable.' }, { status: 503 })
    await assert.rejects(uploadChatPhoto(new File([bytes], 'coffee.png', { type: 'image/png' }), 'brand_chat_abc'), /saved photo is unavailable/)
  } finally {
    globalThis.fetch = original
  }
})


test('Fal receipts settle only provider-reported discounted amounts by request ID', async () => {
  const { falActualCharges } = await import('../src/lib/brand-chat/picture-spend.ts')
  assert.deepEqual(falActualCharges([
    { request_id: 'request-one', cost_total: '0.032', cost_estimate_nano_usd: 40000000 },
    { request_id: 'request-one', cost_estimate_nano_usd: 50000 },
    { request_id: 'request-two', cost_total: 0 },
    { request_id: 'request-three', cost_total: 'unknown' },
  ]), new Map([['request-one', 32050], ['request-two', 0]]))
})


test('the blanc-chat Preview round uses the approved shared owner cap without a duplicate workspace debit', async () => {
  const prev = [process.env.VERCEL_ENV, process.env.VERCEL_GIT_COMMIT_REF]
  const { reserveBrandChatWorkspace } = await import('../src/lib/brand-chat/production.ts')
  const unused = { from: () => assert.fail('Preview must not debit the workspace estimate again') }
  try {
    process.env.VERCEL_ENV = 'preview'
    process.env.VERCEL_GIT_COMMIT_REF = 'blanc-chat'
    await assert.doesNotReject(reserveBrandChatWorkspace(unused, 'brand_chat_test', 0.5))
  } finally {
    for (const [idx, key] of ['VERCEL_ENV', 'VERCEL_GIT_COMMIT_REF'].entries()) {
      if (prev[idx] === undefined) delete process.env[key]
      else process.env[key] = prev[idx]
    }
  }
})


test('Month copy uses short citations and saves the exact Kit and owner fact IDs', async () => {
  const { writeMonthPost } = await import('../src/lib/brand-chat/month.ts')
  const kit = { version: 'kit', sections: [{ name: 'Facts', items: [{ id: 'item', title: 'Coffee', detail: 'YB-04', evidence: ['kit-proof'] }] }],
    evidence: [{ id: 'kit-proof', quote: 'YB-04, Ratnagiri Estate', source: 'website' }] }
  const post = { id: 'draft', date: '2026-12-17', platform: 'Instagram', format: 'Static', topic: 'Older topic',
    chatMonth: { sessionId: 'month', evidence: [], reviewFlags: [], creativeDirection: 'Use the confirmed tasting notes.' },
    ownerFacts: [{ text: 'Rose, lychee and peach.', source: 'answer', createdAt: now.toISOString() }] }
  let calls = 0
  const saved = await writeMonthPost(post, kit, async (_, input) => {
    const request = JSON.parse(input)
    if (++calls === 1) {
      assert.deepEqual(request.citations.map(row => row.ref), ['E1', 'E2'])
      assert.equal(request.topic, undefined)
      return JSON.stringify({ topic: 'Coffee notes', concept: 'A sourced coffee spotlight', headline: 'YB-04 ☕️',
        body: 'Rose, lychee, peach', caption: 'Which note would you look for? ☕️', carousel: [], evidence: ['E1', 'E2'],
        flags: [], missingQuestion: null })
    }
    assert.deepEqual(request.citations.map(row => row.id), ['kit-proof', 'owner-answer:0'])
    assert.equal(request.draft.headline, 'YB-04')
    assert.equal(request.draft.caption, 'Which note would you look for? ☕️')
    return JSON.stringify({ compliance: { passed: true, reason: 'Sourced', missingQuestion: null, flags: [] }, craft: { passed: true, note: '' } })
  })
  assert.deepEqual(saved.chatMonth.evidence, ['kit-proof', 'owner-answer:0'])
})

test('chat delivery stays manual even for a connected account or an old queue row', async () => {
  const { manualChatDelivery } = await import('../src/lib/brand-chat/manual-delivery.ts')
  assert.equal(manualChatDelivery('brand_chat_test'), true)
  assert.equal(manualChatDelivery('legacy', true), true)
  assert.equal(manualChatDelivery('legacy'), false)
})

test('the client can display a recommendation without loading the server kit checker', async () => {
  const { recommendationReason } = await import('../src/lib/brand-chat/recommendation-metrics.ts')
  const plan = { channel: 'instagram', evidence: 'comments', reason: 'We saw {number}.' }
  assert.equal(recommendationReason({ baseline: { type: 'public', comments: 4 } }, plan), 'We saw 4 comments per post.')
  assert.doesNotMatch(recommendationReason({}, plan), /\{number\}/)
})

test('December owner exception, provider ceilings, shared spend and UTC expiry', async () => {
  const { readFile } = await import('node:fs/promises')
  const sql = await readFile(new URL('../briefs/owner-monthly-caps.sql', import.meta.url), 'utf8')
  const chat = await localChat()
  try {
    const { brandId } = await start(chat)
    const { brandId: second } = await start(chat, 'https://other.example.com')
    const fixed = month => sql.replace("date_trunc('month', now() at time zone 'UTC')::date", "date '" + month + "'")
      .replaceAll('brand_chat_584c942b0bdc4db08c0f0f193030cad3', brandId)
    const ids = ['cfa50db2-00f0-469b-9e31-7d832b522d54', 'b608689f-cfa1-4fd3-9e10-72dc27382952',
      '141fd7e3-3303-47e8-bafb-c138e1a19995', 'a8deca77-2fa1-46bf-a3b5-a05bf5fc31f0']
    for (const [i, id] of ids.entries()) {
      await chat.db.query(`insert into chat_provider_usage
        (id, owner_id, brand_id, month, provider, model, currency, reserved, actual, settled_at, receipt)
        values ($1, $2, $3, '2026-12-01', 'claude', 'test', 'USD', $4, 0, now(), '{"source":"reservation_release"}')`,
        [id, owner, brandId, i === 3 ? 117110 : 120000])
    }
    const reserve = (brand, provider, amount) => chat.rpc('reserve_chat_spend', {
      p_brand: brand, p_id: randomUUID(), p_run: null, p_provider: provider,
      p_model: 'test', p_currency: provider === 'scaleway' ? 'EUR' : 'USD', p_reserved: amount,
    })
    await chat.db.exec(fixed('2026-12-01'))
    const otherWorkspace = randomUUID()
    await chat.db.query("insert into workspaces (id,name,created_by) values ($1,'Other owner',$2)", [otherWorkspace, stranger])
    await chat.db.query("insert into brands (id,workspace_id,name,chat_enabled) values ('brand_chat_other',$1,'Other brand',true)", [otherWorkspace])
    assert.equal(await reserve('brand_chat_other', 'claude', 5000000), true)
    assert.equal(await reserve('brand_chat_other', 'claude', 4000001), false)
    assert.equal(await reserve('brand_chat_other', 'fal', 5000000), true)
    assert.equal(await reserve('brand_chat_other', 'apify', 2000000), true)
    assert.equal(await reserve('brand_chat_other', 'apify', 1), false)
    for (let i = 0; i < 12; i++) {
      assert.equal(await reserve(i % 2 ? second : brandId, i < 7 ? 'claude' : 'fal', 5000000), true)
    }
    assert.equal(await reserve(second, 'apify', 1), false)
    await chat.db.exec(fixed('2027-01-01'))
    assert.equal(await reserve(second, 'fal', 5000000), true)
    assert.equal(await reserve(brandId, 'fal', 1000001), false)
    assert.equal(await reserve(brandId, 'claude', 4000000), true)
    assert.equal(await reserve(second, 'scaleway', 2000001), false)
    assert.equal(await reserve(second, 'scaleway', 2000000), true)
    assert.equal(await reserve(brandId, 'claude', 1), false)
    await chat.db.exec(fixed('2027-02-01'))
    assert.equal(await reserve(brandId, 'claude', 5000000), true)
    assert.equal(await reserve(second, 'claude', 4000001), false)
  } finally { await chat.db.close() }
})

test('queued and direct chat sends stop after authentication, before credentials or transport', async () => {
  const { executePublishRequest } = await import('../src/lib/publish-service.ts')
  const { runScheduledPost } = await import('../src/lib/server/scheduler.ts')
  const { queueYouTube } = await import('../src/lib/channels/queue.ts')
  const unexpected = () => assert.fail('manual sharing must not touch a provider or create a queue row')
  const deps = { authenticate: async () => ({ userId: 'owner' }), readBrandCookie: unexpected,
    claim: unexpected, sendChannel: unexpected, fetchImpl: unexpected, finish: unexpected }
  for (const platform of ['Facebook', 'Instagram', 'LinkedIn', 'YouTube']) {
    const request = { brandId: 'brand_chat_test', platform, postId: 'p', caption: 'Ready', confirmedNotLive: true }
    assert.equal((await executePublishRequest(request, deps)).httpStatus, 409)
    const row = { id: 's', brand_id: 'brand_chat_test', post_id: 'p', platform, run_at: new Date().toISOString() }
    const held = []
    assert.equal(await runScheduledPost(row, {
      readBrand: async () => ({ calendar: [{ id: 'p' }] }), mayPublish: unexpected, publish: deps,
      finishRow: async (id, patch) => held.push([id, patch.status]),
    }), 'needs_attention')
    assert.deepEqual(held, [['s', 'needs_attention']])
  }
  assert.equal(await queueYouTube({ from: unexpected }, 'brand_chat_test', {}, 'owner', 'approval'), false)
})

test('chat brands never fall through to interactive copy and need a reviewable draft', async () => {
  const { chatJobDecision, monthReadiness } = await import('../src/lib/brand-chat/job-state.ts')
  assert.equal(chatJobDecision('brand_chat_abc', {}), 'skip')
  assert.equal(chatJobDecision('brand_chat_abc', { chatMonth: { sessionId: 'month' } }), 'chat')
  assert.equal(chatJobDecision('brand_abc', {}), 'legacy')
  assert.equal(monthReadiness(0, []), 'blocked')
  assert.equal(monthReadiness(3, ['failed', 'failed', 'failed']), 'blocked')
  assert.equal(monthReadiness(2, ['failed', 'held']), 'blocked')
  assert.equal(monthReadiness(2, ['ready']), 'building')
  assert.equal(monthReadiness(2, ['ready', 'pending']), 'building')
  assert.equal(monthReadiness(2, ['failed', 'ready']), 'review')
})

test('stop retrying permanent failures and surface unconfirmed settlements', async () => {
  const { terminalChatFailure } = await import('../src/lib/brand-chat/chat-failure.ts')
  const { ChatSpendLimit, reserveChatSpend } = await import('../src/lib/brand-chat/spend.ts')
  assert.equal(terminalChatFailure(Error('Your session has expired. Please sign in again.')), true)
  assert.equal(terminalChatFailure(new ChatSpendLimit()), true)
  assert.equal(terminalChatFailure({ status: 429 }), false)
  assert.equal(terminalChatFailure({ status: 503 }), false)
  const settle = await reserveChatSpend(async name => name === 'reserve_chat_spend', 'brand_chat_abc', null,
    { provider: 'claude', currency: 'USD', model: 'test', ceiling: 100 })
  await assert.rejects(settle(99, {}), /reconciled/)
})

test('reviewed facts, corrections and Brain answers travel together into the kit', async () => {
  const { setupActionSchema, updateSetup } = await import('../src/lib/brand-chat/setup-actions.ts')
  const { explicitGoalTurn } = await import('../src/lib/brand-chat/turn.ts')
  const { goals, acceptScope } = await import('../src/lib/brand-chat/brain-questions.ts')
  const website = 'https://example.com'
  const brand = { chatOnboarding: { website, onboardingStep: 'findings', facts: [
    { type: 'Product', value: 'Original', source: website },
    { type: 'Location', value: 'Remove me', source: website },
  ] } }
  const change = { action: 'findings', changes: [{ index: 0, choice: 'fix', value: 'Desktop app' }, { index: 1, choice: 'remove' }],
    notes: { Customers: 'People reading long reports', Guardrails: 'No prices' },
    additions: [{ type: 'Competitor', value: 'Example' }] }
  const input = setupActionSchema.parse({ brandId: 'brand_chat_aabbcc', requestId: randomUUID(), version: 1, change })
  const { setup } = updateSetup(brand, input.change, () => false)
  assert.equal(setup.onboardingStep, 'goal')
  assert.deepEqual(setup.knownCompetitors, ['Example'])
  const quotes = collectKitEvidence(setup).map(row => row.quote)
  assert.ok(quotes.includes('People reading long reports') && quotes.includes('No prices') && quotes.includes('Desktop app'))
  assert.ok(!quotes.includes('Remove me') && !quotes.includes('Original'))
  for (const body of goals) assert.equal(explicitGoalTurn({ body, setup }).action, 'set_goal')
  assert.equal(explicitGoalTurn({ body: acceptScope, setup }), null)
  const scope = { ...setup, onboardingStep: 'scope', recommendation: {}, scopeProposal: {} }
  assert.equal(explicitGoalTurn({ setup: scope, body: acceptScope }).action, 'accept_scope')
  assert.equal(explicitGoalTurn({ setup: scope, body: 'Looks good, except Friday' }), null)
})

test('a calendar filter cannot approve hidden, checked-out or flagged posts', async () => {
  const { postsForReview } = await import('../src/lib/brand-chat/post-purpose.ts')
  const rows = ['Discovery', 'Action', 'Action', 'Action'].map((purpose, i) => ({
    id: i, purpose, status: i === 2 ? 'preparing' : 'needs_review', flags: i === 3 ? [{ status: 'needs_check' }] : [],
  }))
  assert.deepEqual(postsForReview(rows, 'Action').ready.map(post => post.id), [1])
  assert.deepEqual(postsForReview(rows, '').ready.map(post => post.id), [0, 1])
})

test('copy and design inputs cannot cite a removed item from revision history', async () => {
  const { activeEvidence } = await import('../src/lib/brand-chat/active-evidence.ts')
  const { kitForAgent } = await import('../src/lib/brand-chat/brand-kit-document.ts')
  const kit = { sections: [{ name: 'Facts', items: [{ id: 'new', evidence: ['a'] }] }],
    evidence: [{ id: 'a', quote: 'current' }, { id: 'b', quote: 'expired' }] }
  assert.deepEqual(activeEvidence(kit).map(row => row.id), ['a'])
  assert.doesNotMatch(kitForAgent(kit), /expired/)
})

test('Gist review caps each part and the whole review, and runs each attempt of a part once', async () => {
  const { reviewBudget, reviewCaps, reviewTotal } = await import('../src/lib/brand-chat/review-budget.ts')
  const { reserveChatSpend } = await import('../src/lib/brand-chat/spend.ts')
  const original = { VERCEL_ENV: process.env.VERCEL_ENV, VERCEL_GIT_COMMIT_REF: process.env.VERCEL_GIT_COMMIT_REF }
  const saved = new Set()
  const rpc = async (name, { p_id }) => {
    if (name === 'settle_chat_spend') return true
    if (saved.has(p_id)) return false
    saved.add(p_id)
    return true
  }
  const charge = (ceiling, provider = 'claude') => reserveChatSpend(rpc, 'brand_chat_abc', null, { provider, model: 'test', currency: 'USD', ceiling })
  const job = (step, stage, attempt = 0, prior = 0, run = 'a'.repeat(32)) => ({ step, stage, run, attempt, prior })
  try {
    process.env.VERCEL_ENV = 'preview'
    process.env.VERCEL_GIT_COMMIT_REF = 'claude/blanc-build'
    assert.throws(() => reviewBudget(job(9, 'caption'), async () => {}))
    assert.throws(() => reviewBudget(job(1, undefined), async () => {}))
    assert.throws(() => reviewBudget(job(0, 'picture'), async () => {}))
    assert.throws(() => reviewBudget(job(1, 'caption', 2), async () => {}))
    assert.throws(() => reviewBudget(job(1, 'caption', 0, -1), async () => {}))
    assert.throws(() => reviewBudget(job(1, 'caption', 0, 0, 'short'), async () => {}))
    await assert.rejects(charge(1))
    assert.equal(reviewTotal, 13_500_000)
    // A photo post: the photo hold stays open (fal bills later) while the design call is held, and a redesign still fits.
    await reviewBudget(job(1, 'picture'), async usage => {
      await (await charge(300_000))(80_000, {})
      await charge(485_000, 'fal')
      await (await charge(230_000))(20_000, {})
      await (await charge(400_000))(100_000, {})
      await charge(400_000)
      assert.equal(usage.photo, true)
      assert.equal(usage.settled + usage.open, 1_085_000)
      await assert.rejects(charge(reviewCaps.picture - 1_085_000 + 1))
    })
    // Each attempt of a part runs once. A retry or a new run gets fresh IDs.
    await assert.rejects(reviewBudget(job(1, 'picture'), async () => charge(1)))
    await reviewBudget(job(1, 'picture', 1), async () => { await (await charge(1))(1, {}) })
    await reviewBudget(job(1, 'picture', 0, 0, 'b'.repeat(32)), async () => { await (await charge(1))(1, {}) })
    // Concurrent reservations in one request are refused until the first is accepted.
    await reviewBudget(job(2, 'caption'), async usage => {
      const first = charge(reviewCaps.caption - 1)
      await assert.rejects(charge(1))
      const settle = await first
      await settle(10, {})
      await charge(reviewCaps.caption - 10)
      await assert.rejects(charge(1))
      assert.equal(usage.open, reviewCaps.caption - 10)
    })
    // The whole review stops at the total, counting what the ledger already holds from earlier parts.
    await reviewBudget(job(3, 'caption', 0, reviewTotal - 500_000), async usage => {
      await assert.rejects(charge(500_001))
      await (await charge(500_000))(100_000, {})
      await charge(400_000)
      await assert.rejects(charge(1))
      assert.equal(usage.settled + usage.open, 500_000)
    })
    await reviewBudget(job(0, undefined), async () => {
      await charge(reviewCaps.plan)
      await assert.rejects(charge(1))
    })
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})
