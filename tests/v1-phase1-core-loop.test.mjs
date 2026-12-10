import test from 'node:test'
import assert from 'node:assert/strict'

const posts = await import('../src/lib/posts/index.ts')
const { runScheduledPost } = await import('../src/lib/server/scheduler.ts')

import { makeFakeSupabase } from './helpers/fake-supabase.mjs'

test('A & C: 6 concurrent RequestPost + single-post versioned saves lose zero rows and never touch brand_documents', async () => {
  const db = makeFakeSupabase({
    brand_documents: [{ brand_id: 'brand_audit', version: 1, data: { id: 'brand_audit', calendar: [], postsMigratedAt: '2026-12-10T00:00:00.000Z' } }],
  })

  const formats = ['static', 'carousel', 'reel', 'text', 'static', 'carousel']
  const created = await Promise.all(
    formats.map((format, idx) =>
      posts.requestPostWithOptions(
        {
          brandId: 'brand_audit',
          platform: format === 'text' ? 'linkedin' : 'instagram',
          format,
          source: 'plan',
          brief: { topic: `Post ${idx + 1} for Audit Bakery`, mustUse: [`Fact ${idx + 1}`] },
          planSlot: `2026-W51:instagram:${idx + 1}`,
        },
        { client: db, dispatch: false },
      ),
    ),
  )

  assert.equal(created.length, 6)
  assert.equal(db.tables.posts.length, 6)
  assert.equal(db.tables.post_jobs.length, 6)
  assert.equal(db.writeCounts.brand_documents, 0)

  // Concurrent updates across all 6 posts never collide.
  const saves = await Promise.all(
    created.map(({ postId }, idx) =>
      posts.updatePostRowVersioned(
        'brand_audit',
        postId,
        (row) => ({ content: { ...row.content, outerCaption: `Final caption #${idx + 1}` } }),
        db,
      ),
    ),
  )

  assert.ok(saves.every((s) => s.ok && s.version === 2))
  assert.equal(db.writeCounts.brand_documents, 0)

  const views = await posts.listPostViews('brand_audit', db)
  assert.equal(views.length, 6)
  assert.ok(views.every((v) => v.state === 'being_made' && typeof v.etaSeconds === 'number'))
})

test('A: one-time migration moves legacy calendar posts + open questions into rows and stops brand_documents calendar writes', async () => {
  const db = makeFakeSupabase({
    brand_documents: [
      {
        brand_id: 'brand_legacy',
        version: 3,
        data: {
          id: 'brand_legacy',
          calendar: [
            {
              id: 'p_old_1',
              date: '2026-12-18',
              platform: 'Instagram',
              format: 'Static',
              pillar: 'Craft',
              topic: 'Fresh sourdough',
              stage1Approved: true,
              pendingQuestions: ['What time does the first batch come out?'],
              copyJobId: 'legacy_job',
              copyJobStatus: 'running',
            },
          ],
        },
      },
    ],
  })

  // Before migration: fallback reads legacy calendar.
  const before = await posts.listBrandPosts('brand_legacy', db)
  assert.equal(before.migrated, false)
  assert.equal(before.posts.length, 1)
  assert.equal(before.posts[0].id, 'p_old_1')

  // Run one-time migration.
  const mig = await posts.migrateBrandPostsToTable('brand_legacy', db)
  assert.equal(mig.ok, true)
  assert.equal(mig.migratedPosts, 1)
  assert.equal(mig.migratedQuestions, 1)
  assert.equal(db.tables.posts.length, 1)
  assert.equal(db.tables.posts[0].content.copyJobId, undefined)
  assert.equal(db.tables.owner_questions.length, 1)
  assert.equal(db.tables.owner_questions[0].prompt, 'What time does the first batch come out?')
  assert.deepEqual(db.tables.brand_documents[0].data.calendar, [])

  // After migration: reads come exclusively from `posts`.
  const after = await posts.listBrandPosts('brand_legacy', db)
  assert.equal(after.migrated, true)
  assert.equal(after.posts.length, 1)
})

test('B: post_jobs deduplicates active input_hash and sweeper retries up to 3x then marks failed with plain reason', async () => {
  const db = makeFakeSupabase({
    posts: [
      {
        id: 'p_retry',
        brand_id: 'brand_audit',
        platform: 'instagram',
        format: 'static',
        scheduled_for: null,
        source: 'manual',
        plan_slot: null,
        idea_id: null,
        content: { id: 'p_retry', date: '2026-12-20', platform: 'Instagram', format: 'Static', pillar: 'Craft', topic: 'Croissants', stage1Approved: true },
        approved_at: null,
        approved_by: null,
        published_at: null,
        published_url: null,
        version: 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ],
  })

  const first = await posts.enqueuePostJob({ brandId: 'brand_audit', postId: 'p_retry', kind: 'copy', inputHash: 'hash_abc' }, db)
  const dup = await posts.enqueuePostJob({ brandId: 'brand_audit', postId: 'p_retry', kind: 'copy', inputHash: 'hash_abc' }, db)
  assert.equal(first.ok, true)
  assert.equal(dup.ok, true)
  assert.equal(dup.reused, true)
  assert.equal(db.tables.post_jobs.length, 1)

  // Simulate worker crash mid-run on attempt 1 past deadline -> sweeper retries!
  const job = db.tables.post_jobs[0]
  job.status = 'running'
  job.attempt = 1
  job.deadline_at = new Date(Date.now() - 60_000).toISOString()

  let dispatched = 0
  const sweep1 = await posts.sweepStalePostJobs(db, {
    dispatchJob: async () => { dispatched++ },
  })
  assert.equal(sweep1.retried, 1)
  assert.equal(sweep1.failed, 0)
  assert.equal(dispatched, 1)
  assert.equal(db.tables.post_jobs[0].status, 'queued')

  // Simulate attempt 3 (max_attempts) past deadline -> sweeper marks failed with plain words!
  job.status = 'running'
  job.attempt = 3
  job.deadline_at = new Date(Date.now() - 60_000).toISOString()

  const sweep2 = await posts.sweepStalePostJobs(db)
  assert.equal(sweep2.failed, 1)
  assert.equal(db.tables.post_jobs[0].status, 'failed')
  assert.ok(db.tables.post_jobs[0].error)
  assert.doesNotMatch(db.tables.post_jobs[0].error, /!|unexpected error|500|ETIMEDOUT/i)

  const view = await posts.getPostView('brand_audit', 'p_retry', db)
  assert.equal(view?.state, 'couldnt_finish')
  assert.ok(view?.plainError)
})

test('D: postState computes ScreenState strictly from facts and ignores stale flags', () => {
  const baseRow = {
    id: 'p_facts',
    platform: 'instagram',
    format: 'static',
    approved_at: null,
    published_at: null,
    published_url: null,
    content: {
      id: 'p_facts',
      date: '2026-12-20',
      platform: 'Instagram',
      format: 'Static',
      pillar: 'Craft',
      topic: 'Rye loaf',
      stage1Approved: true,
      stage2Ready: true,
      outerCaption: 'Baked fresh every morning.',
      // Stale legacy flags that MUST NOT lie:
      needsDetails: true,
      pendingQuestions: ['Old ghost question'],
      productionStatus: 'producing',
    },
  }

  // No active job and no open owner_questions row => strictly `ready`!
  const clean = posts.postState({ post: baseRow, jobs: [], openQuestions: [], scheduled: null })
  assert.equal(clean.state, 'ready')

  // Open owner_questions row => `needs_you` with questionId!
  const needsYou = posts.postState({
    post: baseRow,
    jobs: [],
    openQuestions: [{ id: 'q_1', status: 'open', postId: 'p_facts' }],
    scheduled: null,
  })
  assert.equal(needsYou.state, 'needs_you')
  assert.equal(needsYou.questionId, 'q_1')

  // Approved with scheduled_posts row => `scheduled`!
  const scheduled = posts.postState({
    post: { ...baseRow, approved_at: '2026-12-10T10:00:00.000Z' },
    jobs: [],
    openQuestions: [],
    scheduled: { id: 'sp_1', status: 'scheduled', run_at: '2026-12-20T09:00:00.000Z' },
  })
  assert.equal(scheduled.state, 'scheduled')

  // Published URL => `posted`!
  const posted = posts.postState({
    post: { ...baseRow, published_at: '2026-12-20T09:01:00.000Z', published_url: 'https://instagram.com/p/abc' },
    jobs: [],
    openQuestions: [],
    scheduled: null,
  })
  assert.equal(posted.state, 'posted')
})

test('F: all four formats normalize cleanly (slide 1 never blank, varied carousel layouts, reel shoot sheet, LinkedIn text_only)', () => {
  const carousel = posts.normalizeProducedPostForFormat({
    id: 'p_car',
    date: '2026-12-20',
    platform: 'Instagram',
    format: 'Carousel',
    pillar: 'Craft',
    topic: 'How we ferment sourdough',
    carouselSlides: [
      { slideNum: 1, headline: '', body: '', visualNote: '' },
      { slideNum: 2, headline: 'Step 1: Natural starter', body: 'Fed twice daily.', visualNote: '' },
      { slideNum: 3, headline: 'Step 2: Cold proof', body: '18 hours at 4C.', visualNote: '' },
      { slideNum: 4, headline: 'Step 3: Stone deck bake', body: 'Crisp crust every time.', visualNote: '' },
    ],
  })
  assert.ok(carousel.carouselSlides[0].headline.trim().length > 0, 'slide 1 must never be blank')
  assert.equal(carousel.designPlan?.length, 4)
  const uniqueLayouts = new Set(carousel.designPlan.map((p) => p.layout))
  assert.ok(uniqueLayouts.size >= 2, 'carousel slides must vary through the layout picker')

  const staticPost = posts.normalizeProducedPostForFormat({
    id: 'p_static',
    date: '2026-12-20',
    platform: 'Instagram',
    format: 'Static',
    pillar: 'Product',
    topic: 'Weekend butter croissants',
  })
  assert.equal(staticPost.designPlan?.length, 1)
  assert.ok(staticPost.innerCopyHeadline)

  const reelPost = posts.normalizeProducedPostForFormat({
    id: 'p_reel',
    date: '2026-12-20',
    platform: 'Instagram',
    format: 'Reel',
    pillar: 'Craft',
    topic: 'Inside the morning bake',
  })
  assert.equal(reelPost.deliverableMode, 'reel_shoot')
  assert.ok((reelPost.reelShootSheet?.shots?.length || 0) >= 3)

  const linkedinText = posts.normalizeProducedPostForFormat({
    id: 'p_li',
    date: '2026-12-20',
    platform: 'LinkedIn',
    format: 'Text',
    pillar: 'Founder',
    topic: 'Why we cut our menu in half',
  })
  assert.equal(linkedinText.deliverableMode, 'text_only')
})

test('H: expiring login triggers 24h owner_question and waiting schedule instead of failing; disconnected approve shows Ready. Post it yourself', async () => {
  const now = Date.parse('2026-12-10T12:00:00.000Z')
  const db = makeFakeSupabase({
    brand_connections: [
      { brand_id: 'brand_audit', provider: 'meta', expires_at: '2026-12-11T08:00:00.000Z' },
    ],
    posts: [
      {
        id: 'p_manual',
        brand_id: 'brand_audit',
        platform: 'instagram',
        format: 'static',
        scheduled_for: '2026-12-22T09:00:00.000Z',
        source: 'plan',
        plan_slot: null,
        idea_id: null,
        content: {
          id: 'p_manual',
          date: '2026-12-22',
          platform: 'Instagram',
          format: 'Static',
          pillar: 'Product',
          topic: 'Holiday box',
          outerCaption: 'Pre-orders are open.',
          stage1Approved: true,
          stage2Ready: true,
        },
        approved_at: null,
        approved_by: null,
        published_at: null,
        published_url: null,
        version: 1,
        created_at: new Date(now).toISOString(),
        updated_at: new Date(now).toISOString(),
      },
    ],
  })

  const warn = await posts.checkExpiringConnectionsAndAsk(db, now)
  assert.equal(warn.asked, 1)
  assert.equal(db.tables.owner_questions.length, 1)
  assert.match(db.tables.owner_questions[0].prompt, /expires tomorrow/i)

  // Disconnected approve returns Ready. Post it yourself.
  const approved = await posts.approvePostRow({ brandId: 'brand_audit', postId: 'p_manual', userId: null, client: db })
  assert.equal(approved.ok, true)
  assert.equal(approved.manualPosting, true)
  assert.equal(approved.message, 'Ready. Post it yourself')

  // Scheduler keeps waiting instead of failing when login expired.
  let finishPatch = null
  let askedReconnect = false
  const postObj = {
    id: 'p_manual',
    date: '2026-12-10',
    platform: 'LinkedIn',
    format: 'Text',
    deliverableMode: 'text_only',
    pillar: 'Product',
    topic: 'Holiday box',
    outerCaption: 'Pre-orders are open.',
    verificationReport: { status: 'passed', modelUsed: 'test-model', passed: true, factualPassed: true, guardrailPassed: true, formatPassed: true, checkedAt: new Date(now).toISOString(), issues: [] },
  }
  const { computePostTextFingerprint } = await import('../src/lib/verification-status.ts')
  postObj.verificationReport.checkedTextHash = computePostTextFingerprint(postObj)
  const { scheduleHash } = await import('../src/lib/server/scheduler.ts')

  const status = await runScheduledPost(
    {
      id: 'sched_1',
      brand_id: 'brand_audit',
      post_id: 'p_manual',
      platform: 'linkedin',
      run_at: new Date(now - 60_000).toISOString(),
      text_hash: scheduleHash(postObj, 'linkedin'),
      image_urls: [],
      created_by: 'u1',
    },
    {
      now: () => now,
      readBrand: async () => ({ id: 'brand_audit', brandInfo: { name: 'Audit Bakery' }, calendar: [postObj] }),
      updateBrand: async () => true,
      mayPublish: async () => true,
      askReconnect: async () => { askedReconnect = true },
      publish: {
        readBrandCookie: async () => null,
        claim: async () => ({ kind: 'claimed', id: 'l1' }),
        finish: async () => {},
      },
      finishRow: async (_id, patch) => { finishPatch = patch },
    },
  )
  assert.equal(status, 'waiting_reconnect')
  assert.equal(askedReconnect, true)
  assert.equal(finishPatch?.status, 'scheduled')
})

test('I & J: calendar lays out 4 weeks from BrandPlan and posted metrics format as one plain line', async () => {
  const plan = posts.buildDefaultFakePlan('brand_audit', { platforms: ['Instagram', 'LinkedIn'], coreProducts: ['Sourdough', 'Croissant'] })
  const slots = posts.buildCalendarSlotsFromPlan(plan, { startDate: '2026-12-14', weeks: 4 })
  // Instagram 3/wk * 4 = 12, LinkedIn 2/wk * 4 = 8 => 20 slots
  assert.equal(slots.length, 20)
  assert.equal(slots.filter((s) => s.platform === 'instagram').length, 12)
  assert.equal(slots.filter((s) => s.platform === 'linkedin').length, 8)
  assert.equal(slots.filter((s) => s.platform === 'linkedin' && s.format === 'text').length, 4)
  assert.ok(slots.every((s) => /^\d{4}-W\d{2}:(instagram|linkedin):\d+$/.test(s.planSlot)))

  assert.equal(
    posts.formatMetricsOneLine({ likes: 42, comments: 5, shares: 2, saves: 3, views: 0, reach: 1240, engagementRate: 4.1, snapshots: [], lastUpdatedAt: '2026-12-10T00:00:00Z' }),
    '1,240 reach, 3 saves',
  )
})

test('A (hardening): once postsMigratedAt is set, neither client brandSync nor server updateBrandDocumentVersioned can write posts back into brand_documents', async () => {
  const { updateBrandDocumentVersioned } = await import('../src/lib/server/brand-document.ts')
  const { brandsForServerDocumentSave } = await import('../src/stores/brand.ts')

  const samplePost = {
    id: 'p_leak_check',
    date: '2026-12-20',
    platform: 'Instagram',
    format: 'Static',
    pillar: 'Craft',
    topic: 'Sourdough',
  }

  // 1. Client sync filter strips calendar ONLY for migrated brands
  const clientPayload = brandsForServerDocumentSave({
    migrated_brand: {
      id: 'migrated_brand',
      postsMigratedAt: '2026-12-10T00:00:00.000Z',
      calendar: [samplePost],
    },
    legacy_brand: {
      id: 'legacy_brand',
      calendar: [samplePost],
    },
  })
  assert.deepEqual(clientPayload.migrated_brand.calendar, [])
  assert.equal(clientPayload.legacy_brand.calendar.length, 1)

  // 2. Server versioned brand document updater enforces calendar: [] when postsMigratedAt is set
  const db = makeFakeSupabase({
    brand_documents: [
      {
        brand_id: 'migrated_brand',
        version: 4,
        data: {
          id: 'migrated_brand',
          postsMigratedAt: '2026-12-10T00:00:00.000Z',
          brandInfo: { name: 'Audit Bakery' },
          calendar: [],
        },
      },
    ],
  })

  const res = await updateBrandDocumentVersioned(
    'migrated_brand',
    (doc) => ({
      ...doc,
      brandInfo: { ...doc.brandInfo, name: 'Audit Bakery Updated' },
      calendar: [samplePost],
    }),
    db,
  )
  assert.equal(res.ok, true)
  assert.deepEqual(db.tables.brand_documents[0].data.calendar, [])
  assert.equal(db.tables.brand_documents[0].data.brandInfo.name, 'Audit Bakery Updated')
})
