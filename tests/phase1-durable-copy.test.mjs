import test from 'node:test'
import assert from 'node:assert/strict'

const {
  BUDGETS,
  COULD_NOT_FINISH_MESSAGE,
  applyCopyResultToBrand,
  computeCopyInputHash,
  expireCopyJobInBrand,
  hasActiveCopyJob,
  markCopyJobStartedInBrand,
  reconcileStaleProductionPost,
} = await import('../src/lib/copy-jobs.ts')
const { mergeBrandThreeWay } = await import('../src/lib/brand-merge.ts')
const { mergeUnsavedLocalOnReload } = await import('../src/lib/sync/brandSync.ts')
const { ProductionQueue } = await import('../src/lib/production-queue.ts')
const { runCopyProduction } = await import('../src/lib/studio-production-client.ts')
const { calendarPostState } = await import('../src/lib/verification-status.ts')

function sampleBrand() {
  return {
    id: 'brand_test',
    calendar: [
      {
        id: 'p1',
        date: '2026-12-15',
        platform: 'Instagram',
        format: 'Static',
        pillar: 'Craft',
        topic: 'Morning sourdough loaves leaving the oven',
        stage1Approved: true,
      },
    ],
    agencyTasks: [
      {
        id: 'task_p1',
        brandId: 'brand_test',
        kind: 'post',
        title: 'Morning sourdough loaves',
        status: 'draft',
        payload: { postId: 'p1', topic: 'Morning sourdough loaves leaving the oven' },
        versions: [],
        createdAt: '2026-12-10T00:00:00Z',
        updatedAt: '2026-12-10T00:00:00Z',
      },
    ],
  }
}

test('copy_start deduplicates active jobs by requestId or inputHash and allows new revisions', () => {
  const brand = sampleBrand()
  const now = Date.parse('2026-12-10T12:00:00Z')
  const hash1 = computeCopyInputHash(brand.calendar[0])

  const first = markCopyJobStartedInBrand(brand, 'p1', {
    jobId: 'job_1',
    requestId: 'req_1',
    inputHash: hash1,
  }, now)
  assert.equal(first.reused, false)
  assert.equal(first.jobId, 'job_1')
  assert.ok(first.next)
  assert.equal(hasActiveCopyJob(first.next.calendar[0], now + 10_000), true)

  // Duplicate tab or transport retry reuses the active job instead of double-starting.
  const dup = markCopyJobStartedInBrand(first.next, 'p1', {
    jobId: 'job_2',
    requestId: 'req_2',
    inputHash: hash1,
  }, now + 10_000)
  assert.equal(dup.reused, true)
  assert.equal(dup.jobId, 'job_1')
  assert.equal(dup.next, null)

  // New revision instruction produces a distinct hash and starts a fresh job.
  const hash2 = computeCopyInputHash(brand.calendar[0], 'Make the first line warmer')
  assert.notEqual(hash1, hash2)
  const revised = markCopyJobStartedInBrand(first.next, 'p1', {
    jobId: 'job_3',
    requestId: 'req_3',
    inputHash: hash2,
  }, now + 10_000)
  assert.equal(revised.reused, false)
  assert.equal(revised.jobId, 'job_3')
  assert.equal(revised.next.calendar[0].copyJobId, 'job_3')
})

test('applyCopyResultToBrand saves finished copy on server, ignores superseded jobs and deleted posts', () => {
  const brand = sampleBrand()
  const now = Date.parse('2026-12-10T12:00:00Z')
  const started = markCopyJobStartedInBrand(brand, 'p1', {
    jobId: 'job_1',
    inputHash: computeCopyInputHash(brand.calendar[0]),
  }, now)

  const produced = {
    format: 'Static',
    deliverableMode: 'type_editorial',
    innerCopyHeadline: 'Fresh from the 5 a.m. oven',
    innerCopySubcopy: 'Six ingredients, naturally fermented.',
    outerCaption: 'Six ingredients and twelve hours of patience. Our sourdough loaves leave the oven at 5 a.m.',
    platformCaptions: { Instagram: 'Six ingredients and twelve hours of patience.' },
    qcReport: { score: 94, passed: true, issues: [], slopHits: [], summary: 'ok', checkedAt: '2026-12-10T12:01:00Z', autoRetryCount: 0, visionChecked: false },
    verificationReport: { status: 'passed', passed: true, factualPassed: true, guardrailPassed: true, formatPassed: true, checkedAt: '2026-12-10T12:01:00Z', modelUsed: 'test-model', issues: [] },
    modelUsed: 'test-model',
  }

  // Superseded job cannot overwrite.
  const superseded = applyCopyResultToBrand(started.next, 'p1', 'old_job', { kind: 'ready', data: produced })
  assert.equal(superseded, null)

  // Matching job saves post + task atomically.
  const saved = applyCopyResultToBrand(started.next, 'p1', 'job_1', { kind: 'ready', data: produced })
  assert.ok(saved)
  assert.equal(saved.calendar[0].stage2Ready, true)
  assert.equal(saved.calendar[0].productionStatus, 'ready')
  assert.equal(saved.calendar[0].copyJobStatus, 'ready')
  assert.equal(saved.calendar[0].outerCaption, produced.outerCaption)
  assert.equal(saved.agencyTasks[0].status, 'needs_review')

  // Deleted post is never resurrected.
  const deletedDoc = { ...started.next, calendar: [] }
  assert.equal(applyCopyResultToBrand(deletedDoc, 'p1', 'job_1', { kind: 'ready', data: produced }), null)
})

test('reconcileStaleProductionPost clears stale Making/queued flags after reload unless a real job is active', () => {
  const now = Date.parse('2026-12-10T12:05:00Z')

  // 1. Stale legacy queued/producing with no active server job -> failed with Retry copy.
  const staleProducing = reconcileStaleProductionPost({
    id: 'p_stale',
    date: '2026-12-15',
    platform: 'Instagram',
    format: 'Static',
    pillar: 'Craft',
    topic: 'Test',
    stage1Approved: true,
    productionStatus: 'producing',
  }, now)
  assert.equal(staleProducing.productionStatus, 'failed')
  assert.equal(staleProducing.productionError, COULD_NOT_FINISH_MESSAGE)
  assert.equal(calendarPostState(staleProducing), COULD_NOT_FINISH_MESSAGE)

  // 2. Active server job whose deadline is in the future stays producing.
  const liveJob = reconcileStaleProductionPost({
    id: 'p_live',
    date: '2026-12-15',
    platform: 'Instagram',
    format: 'Static',
    pillar: 'Craft',
    topic: 'Test',
    stage1Approved: true,
    productionStatus: 'producing',
    copyJobId: 'job_live',
    copyJobStatus: 'running',
    copyJobDeadlineAt: new Date(now + 60_000).toISOString(),
  }, now)
  assert.equal(liveJob.productionStatus, 'producing')

  // 3. Expired server job flips cleanly to failed with Retry.
  const expiredJob = reconcileStaleProductionPost({
    id: 'p_expired',
    date: '2026-12-15',
    platform: 'Instagram',
    format: 'Static',
    pillar: 'Craft',
    topic: 'Test',
    stage1Approved: true,
    productionStatus: 'producing',
    copyJobId: 'job_exp',
    copyJobStatus: 'running',
    copyJobDeadlineAt: new Date(now - 1_000).toISOString(),
  }, now)
  assert.equal(expiredJob.productionStatus, 'failed')
  assert.equal(expiredJob.productionError, COULD_NOT_FINISH_MESSAGE)

  // 4. Stale pictureStatus === 'making' after reload with no image becomes failed with Retry.
  const stalePic = reconcileStaleProductionPost({
    id: 'p_pic',
    date: '2026-12-15',
    platform: 'Instagram',
    format: 'Static',
    pillar: 'Craft',
    topic: 'Test',
    stage1Approved: true,
    stage2Ready: true,
    outerCaption: 'Ready text',
    productionStatus: 'ready',
    pictureStatus: 'making',
  }, now)
  assert.equal(stalePic.pictureStatus, undefined)
  assert.equal(stalePic.pictureError, COULD_NOT_FINISH_MESSAGE)

  // 5. Server expiry helper marks overdue job failed.
  const brand = sampleBrand()
  brand.calendar[0] = {
    ...brand.calendar[0],
    productionStatus: 'producing',
    copyJobId: 'job_old',
    copyJobStatus: 'running',
    copyJobDeadlineAt: new Date(now - 5000).toISOString(),
  }
  const expiredBrand = expireCopyJobInBrand(brand, 'p1', 'job_old', now)
  assert.ok(expiredBrand)
  assert.equal(expiredBrand.calendar[0].productionStatus, 'failed')
  assert.equal(expiredBrand.calendar[0].productionError, COULD_NOT_FINISH_MESSAGE)
})

test('three-way merge keeps server-completed copy over stale browser producing status (Astra §9.3)', () => {
  const base = { calendar: [{ id: 'p1', productionStatus: 'queued', stage2Ready: false, outerCaption: '' }] }
  const local = { calendar: [{ id: 'p1', productionStatus: 'producing', stage2Ready: false, outerCaption: '' }] }
  const server = {
    calendar: [{
      id: 'p1',
      productionStatus: 'ready',
      stage2Ready: true,
      copyJobStatus: 'ready',
      outerCaption: 'finished',
    }],
  }
  const merged = mergeBrandThreeWay(base, local, server)
  assert.equal(merged.calendar[0].productionStatus, 'ready')
  assert.equal(merged.calendar[0].stage2Ready, true)
  assert.equal(merged.calendar[0].outerCaption, 'finished')
})

test('reload while saving preserves 12 newly added Full Month ideas (AG-05)', () => {
  const existing = Array.from({ length: 7 }, (_, i) => ({
    id: `old_${i}`,
    date: `2026-12-${String(i + 11).padStart(2, '0')}`,
    platform: 'Instagram',
    format: 'Static',
    pillar: 'Craft',
    topic: `Old idea ${i}`,
  }))
  const added = Array.from({ length: 12 }, (_, i) => ({
    id: `new_${i}`,
    date: `2026-12-${String(i + 18).padStart(2, '0')}`,
    platform: 'LinkedIn',
    format: 'Text',
    pillar: 'Story',
    topic: `Full month idea ${i}`,
  }))
  const server = { id: 'b1', calendar: existing, calendarExpandedToMonth: false }
  const local = { id: 'b1', calendar: [...existing, ...added], calendarExpandedToMonth: true }

  const recovered = mergeUnsavedLocalOnReload(local, server)
  assert.equal(recovered.calendar.length, 19)
  assert.equal(recovered.calendarExpandedToMonth, true)
})

test('ProductionQueue enforces time budget so a hung job releases its slot', async () => {
  const queue = new ProductionQueue(1, 40)
  const neverResolves = queue.add('hung', () => new Promise(() => {}))
  let secondRan = false
  const second = queue.add('next', async () => { secondRan = true })

  await assert.rejects(neverResolves, /Could not finish\. Try again/)
  await second
  assert.equal(secondRan, true)
  assert.equal(queue.has('hung'), false)
  assert.equal(BUDGETS.copyTotalMs, 240_000)
})

test('runCopyProduction starts durable job and recovers finished post across transient poll failures', async () => {
  const originalFetch = globalThis.fetch
  let callCount = 0
  const stepsSeen = []
  globalThis.fetch = async (_url, init) => {
    callCount++
    const body = JSON.parse(String(init?.body || '{}'))
    stepsSeen.push(body.step)
    if (body.step === 'copy_start') {
      return new Response(JSON.stringify({
        success: true,
        status: 'running',
        jobId: 'copy_job_42',
        deadlineAt: new Date(Date.now() + 60_000).toISOString(),
      }), { status: 202 })
    }
    if (body.step === 'copy_poll' && callCount === 2) {
      // Simulate dropped connection / 502 mid-write
      return new Response('gateway timeout', { status: 502 })
    }
    if (body.step === 'copy_poll' && callCount === 3) {
      return new Response(JSON.stringify({ success: true, status: 'running', jobId: 'copy_job_42' }), { status: 200 })
    }
    return new Response(JSON.stringify({
      success: true,
      status: 'done',
      jobId: 'copy_job_42',
      post: {
        id: 'p1',
        stage1Approved: true,
        stage2Ready: true,
        productionStatus: 'ready',
        outerCaption: 'Saved safely on the server.',
      },
    }), { status: 200 })
  }

  try {
    const outcome = await runCopyProduction({
      brandId: 'brand_test',
      brandInfo: { name: 'Audit Bakery', industry: 'Bakery', primaryAudiences: [], primaryGoals: [], tone: [], communicationStyle: '', platforms: ['Instagram'], referenceUrls: [] },
      post: { id: 'p1', date: '2026-12-15', platform: 'Instagram', format: 'Static', pillar: 'Craft', topic: 'Sourdough' },
    }, { pollIntervalMs: 10 })

    assert.equal(outcome.success, true)
    assert.equal(outcome.status, 'done')
    assert.equal(outcome.post.outerCaption, 'Saved safely on the server.')
    assert.deepEqual(stepsSeen, ['copy_start', 'copy_poll', 'copy_poll', 'copy_poll'])
  } finally {
    globalThis.fetch = originalFetch
  }
})
