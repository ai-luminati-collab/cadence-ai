import { stopPass } from './helpers/stop-pass.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import module from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')

// Allow Node's native TS runner to resolve extensionless relative imports and '@/...' aliases
module.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const targetBase = path.join(repoRoot, 'src', specifier.slice(2))
      for (const ext of ['.ts', '.tsx', '.js', '/index.ts']) {
        if (fs.existsSync(targetBase + ext)) {
          return { url: pathToFileURL(targetBase + ext).href, shortCircuit: true }
        }
      }
    }
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file://')) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL))
      const resolvedBase = path.resolve(parentDir, specifier)
      if (!fs.existsSync(resolvedBase)) {
        for (const ext of ['.ts', '.tsx', '.js', '/index.ts']) {
          if (fs.existsSync(resolvedBase + ext)) {
            return { url: pathToFileURL(resolvedBase + ext).href, shortCircuit: true }
          }
        }
      }
    }
    return nextResolve(specifier, context)
  },
})

const {
  parsePublishResult,
  getEffectivePublishEntry,
  mergeCalendarPublishResult,
  STALE_PUBLISHING_MS,
} = await import('../src/lib/publish-contract.ts')
const { executePublishRequest } = await import('../src/lib/publish-service.ts')
const {
  getVerificationStatus,
  computePostTextFingerprint,
  markVerificationStale,
  reconcileVerificationResult,
} = await import('../src/lib/verification-status.ts')
const { runAdversarialVerificationAgent } = await import('../src/lib/verification-agent.ts')
const { runPostVerificationAudit } = await import('../src/lib/post-audit.ts')

function fakeResponse(status, body, headersMap = {}) {
  const hdrs = new Headers(headersMap)
  const textBody = typeof body === 'string' ? body : JSON.stringify(body)
  return new Response(textBody, { status, headers: hdrs })
}

// ============================================================
// PUBLISH CONTRACT (Tests 1 - 2)
// ============================================================

test('1. publish-contract: each of the 5 statuses parses correctly', () => {
  const published = parsePublishResult(
    {
      status: 'published',
      platform: 'LinkedIn',
      externalId: 'urn:li:share:123',
      url: 'https://www.linkedin.com/feed/update/urn%3Ali%3Ashare%3A123',
      message: 'Published to LinkedIn.',
    },
    true
  )
  assert.equal(published.status, 'published')
  assert.equal(published.externalId, 'urn:li:share:123')
  assert.equal(published.url, 'https://www.linkedin.com/feed/update/urn%3Ali%3Ashare%3A123')

  const notConnected = parsePublishResult(
    { status: 'not_connected', platform: 'LinkedIn', message: 'Connect LinkedIn first.' },
    false
  )
  assert.equal(notConnected.status, 'not_connected')
  assert.equal(notConnected.message, 'Connect LinkedIn first.')

  const needsMedia = parsePublishResult(
    { status: 'needs_media', platform: 'Instagram', message: 'HTTPS image required.' },
    false
  )
  assert.equal(needsMedia.status, 'needs_media')

  const failed = parsePublishResult(
    { status: 'failed', platform: 'Facebook', message: 'Facebook rejected the post.' },
    false
  )
  assert.equal(failed.status, 'failed')

  const unknown = parsePublishResult(
    { status: 'unknown', platform: 'Instagram', message: 'Could not confirm this post.' },
    false
  )
  assert.equal(unknown.status, 'unknown')

  // published with httpOk=false MUST downgrade to unknown, never published
  const bogusPublished = parsePublishResult(
    { status: 'published', platform: 'LinkedIn', externalId: 'urn:1', url: null, message: 'Published' },
    false
  )
  assert.equal(bogusPublished.status, 'unknown')
})

test('2. publish-contract: {}, null, HTML, and old queued_pending_oauth shape all give unknown', () => {
  for (const bad of [
    {},
    null,
    '<html><body>502 Bad Gateway</body></html>',
    { ok: true, mode: 'queued_pending_oauth', message: 'Approved & queued' },
    { ok: true, mode: 'published_live', platform: 'LinkedIn', externalId: '123' },
  ]) {
    const res = parsePublishResult(bad, true, 'LinkedIn')
    assert.equal(res.status, 'unknown', `Expected unknown for payload: ${JSON.stringify(bad)}`)
  }
})

// ============================================================
// PUBLISH ROUTE / SERVICE WITH MOCKED FETCH & AUTH (Tests 3 - 9)
// ============================================================

const signedInAuth = async () => ({ userId: 'user_test_1' })

test('3. publish route: LinkedIn 201 returns published with externalId (and 200 without id still published)', async () => {
  let calls = 0
  const res = await executePublishRequest(
    { brandId: 'brand_a', platform: 'LinkedIn', caption: 'Real proof beats buzzwords.' },
    {
      authenticate: signedInAuth,
      readBrandCookie: (provider, brandId) =>
        provider === 'linkedin' && brandId === 'brand_a'
          ? { accessToken: 'fake_li_token', personUrn: 'urn:li:person:abc' }
          : null,
      fetchImpl: async () => {
        calls++
        return fakeResponse(201, {}, { 'x-restli-id': 'urn:li:share:998877' })
      },
    }
  )

  assert.equal(calls, 1)
  assert.equal(res.httpStatus, 200)
  assert.equal(res.body.status, 'published')
  assert.equal(res.body.externalId, 'urn:li:share:998877')
  assert.match(res.body.url, /^https:\/\/www\.linkedin\.com\/feed\/update\//)

  // LinkedIn 2xx with no x-restli-id is still published with externalId null
  const noIdRes = await executePublishRequest(
    { brandId: 'brand_a', platform: 'LinkedIn', caption: 'Second post.' },
    {
      authenticate: signedInAuth,
      readBrandCookie: (provider, brandId) =>
        provider === 'linkedin' && brandId === 'brand_a'
          ? { accessToken: 'fake_li_token', personUrn: 'urn:li:person:abc' }
          : null,
      fetchImpl: async () => fakeResponse(200, {}),
    }
  )
  assert.equal(noIdRes.httpStatus, 200)
  assert.equal(noIdRes.body.status, 'published')
  assert.equal(noIdRes.body.externalId, null)
})

test('4. publish route: LinkedIn 401 -> failed; LinkedIn 500 and thrown network error -> unknown', async () => {
  const cookieReader = (provider, brandId) =>
    provider === 'linkedin' && brandId === 'brand_a'
      ? { accessToken: 'fake_li_token', personUrn: 'urn:li:person:abc' }
      : null

  const r401 = await executePublishRequest(
    { brandId: 'brand_a', platform: 'LinkedIn', caption: 'Test 401' },
    {
      authenticate: signedInAuth,
      readBrandCookie: cookieReader,
      fetchImpl: async () => fakeResponse(401, { message: 'Revoked access token' }),
    }
  )
  assert.equal(r401.httpStatus, 502)
  assert.equal(r401.body.status, 'failed')

  const r500 = await executePublishRequest(
    { brandId: 'brand_a', platform: 'LinkedIn', caption: 'Test 500' },
    {
      authenticate: signedInAuth,
      readBrandCookie: cookieReader,
      fetchImpl: async () => fakeResponse(500, { message: 'Internal error' }),
    }
  )
  assert.equal(r500.httpStatus, 504)
  assert.equal(r500.body.status, 'unknown')

  const rNet = await executePublishRequest(
    { brandId: 'brand_a', platform: 'LinkedIn', caption: 'Test network throw' },
    {
      authenticate: signedInAuth,
      readBrandCookie: cookieReader,
      fetchImpl: async () => {
        throw new Error('ECONNRESET')
      },
    }
  )
  assert.equal(rNet.httpStatus, 504)
  assert.equal(rNet.body.status, 'unknown')
})

test('5. publish route: Instagram container error -> failed; media_publish timeout -> unknown; permalink error -> still published', async () => {
  const metaCookie = (provider, brandId) =>
    provider === 'meta' && brandId === 'brand_a'
      ? { accessToken: 'fake_meta_tok', igUserId: 'ig_123' }
      : null

  // Container error -> failed
  const containerErr = await executePublishRequest(
    {
      brandId: 'brand_a',
      platform: 'Instagram',
      caption: 'IG post',
      imageUrl: 'https://cdn.example.com/photo.jpg',
    },
    {
      authenticate: signedInAuth,
      readBrandCookie: metaCookie,
      fetchImpl: async () => fakeResponse(500, { error: { message: 'Container failed' } }),
    }
  )
  assert.equal(containerErr.httpStatus, 502)
  assert.equal(containerErr.body.status, 'failed')

  // media_publish timeout -> unknown
  let stepCalls = 0
  const publishTimeout = await executePublishRequest(
    {
      brandId: 'brand_a',
      platform: 'Instagram',
      caption: 'IG post',
      imageUrl: 'https://cdn.example.com/photo.jpg',
    },
    {
      authenticate: signedInAuth,
      readBrandCookie: metaCookie,
      fetchImpl: async (url) => {
        stepCalls++
        if (String(url).includes('/media_publish')) {
          throw new Error('TimeoutError: request timed out')
        }
        return fakeResponse(200, { id: 'creation_1' })
      },
    }
  )
  assert.equal(stepCalls, 3, 'create, wait until ready, publish once')
  assert.equal(publishTimeout.httpStatus, 504)
  assert.equal(publishTimeout.body.status, 'unknown')

  // Permalink error MUST NOT turn a published post into an error
  const permalinkErr = await executePublishRequest(
    {
      brandId: 'brand_a',
      platform: 'Instagram',
      caption: 'IG post',
      imageUrl: 'https://cdn.example.com/photo.jpg',
    },
    {
      authenticate: signedInAuth,
      readBrandCookie: metaCookie,
      fetchImpl: async (url) => {
        const u = String(url)
        if (u.includes('/media_publish')) return fakeResponse(200, { id: 'ig_media_777' })
        if (u.includes('fields=permalink')) throw new Error('Permalink network blip')
        return fakeResponse(200, { id: 'creation_2' })
      },
    }
  )
  assert.equal(permalinkErr.httpStatus, 200)
  assert.equal(permalinkErr.body.status, 'published')
  assert.equal(permalinkErr.body.externalId, 'ig_media_777')
  assert.equal(permalinkErr.body.url, null)
})

test('6. publish route: Facebook 400 -> failed with exactly 1 outbound call (no fallthrough)', async () => {
  const prevAyrshare = process.env.AYRSHARE_API_KEY
  process.env.AYRSHARE_API_KEY = 'fake_global_ayrshare_key'
  let calls = 0
  try {
    const res = await executePublishRequest(
      { brandId: 'brand_a', platform: 'Facebook', caption: 'FB page update' },
      {
        authenticate: signedInAuth,
        readBrandCookie: (provider, brandId) =>
          provider === 'meta' && brandId === 'brand_a'
            ? { accessToken: 'fake_meta_tok', pageId: 'page_555' }
            : null,
        fetchImpl: async (url) => {
          if (!String(url).includes('fields=access_token')) calls++
          return fakeResponse(400, { error: { message: 'Invalid page permission' } })
        },
      }
    )
    assert.equal(calls, 1, 'Facebook 400 must make exactly 1 publishing call and never fall through')
    assert.equal(res.httpStatus, 502)
    assert.equal(res.body.status, 'failed')
  } finally {
    if (prevAyrshare === undefined) delete process.env.AYRSHARE_API_KEY
    else process.env.AYRSHARE_API_KEY = prevAyrshare
  }
})

test('7. publish route: Brand A connected and Brand B selected -> not_connected, zero outbound calls', async () => {
  let calls = 0
  const res = await executePublishRequest(
    { brandId: 'brand_b', platform: 'LinkedIn', caption: 'Should never post on Brand A' },
    {
      authenticate: signedInAuth,
      readBrandCookie: (provider, brandId) =>
        provider === 'linkedin' && brandId === 'brand_a'
          ? { accessToken: 'brand_a_token', personUrn: 'urn:li:person:brand_a' }
          : null,
      fetchImpl: async () => {
        calls++
        return fakeResponse(201, {})
      },
    }
  )
  assert.equal(calls, 0)
  assert.equal(res.httpStatus, 409)
  assert.equal(res.body.status, 'not_connected')
})

test('8. publish route: X with X_ACCESS_TOKEN set -> not_connected, zero outbound calls', async () => {
  const prevX = process.env.X_ACCESS_TOKEN
  process.env.X_ACCESS_TOKEN = 'fake_global_x_token'
  let calls = 0
  try {
    const res = await executePublishRequest(
      { brandId: 'brand_a', platform: 'X', caption: 'Short tweet' },
      {
        authenticate: signedInAuth,
        readBrandCookie: () => null,
        fetchImpl: async () => {
          calls++
          return fakeResponse(201, { data: { id: 'tweet_1' } })
        },
      }
    )
    assert.equal(calls, 0)
    assert.equal(res.httpStatus, 409)
    assert.equal(res.body.status, 'not_connected')
    assert.equal(res.body.message, 'X publishing is not available yet.')
  } finally {
    if (prevX === undefined) delete process.env.X_ACCESS_TOKEN
    else process.env.X_ACCESS_TOKEN = prevX
  }
})

test('9. publish route: signed out -> 401, zero outbound calls', async () => {
  let calls = 0
  const res = await executePublishRequest(
    { brandId: 'brand_a', platform: 'LinkedIn', caption: 'Unauthorized attempt' },
    {
      authenticate: async () => ({ errorStatus: 401, errorMessage: 'Sign in to publish.' }),
      readBrandCookie: () => ({ accessToken: 'fake', personUrn: 'urn:li:person:x' }),
      fetchImpl: async () => {
        calls++
        return fakeResponse(201, {})
      },
    }
  )
  assert.equal(calls, 0)
  assert.equal(res.httpStatus, 401)
})

// ============================================================
// VERIFICATION TRUTH (Tests 10 - 16)
// ============================================================

const sampleBaseDraft = {
  brandName: 'Gist',
  industry: 'B2B SaaS',
  platform: 'LinkedIn',
  format: 'Carousel',
  claimBank: [{ id: 'c1', claim: 'Source-linked summaries', source: 'founder', approved: true, createdAt: '2026-12-01' }],
  verifiedProducts: ['Gist'],
  hardGuardrails: [],
  inhibitedClaims: [],
  draftPayload: {
    innerCopyHeadline: 'Every bullet links back to the source sentence',
    innerCopySubcopy: 'Verify claims in one click inside Gist.',
    outerCaption: 'Every bullet in Gist links straight back to the source sentence so your team never guesses.',
  },
}

test('10. verification: AI call fails twice -> unavailable, passed false, all sub-flags false, zero invented issues', async () => {
  let attempts = 0
  const report = await runAdversarialVerificationAgent({
    ...sampleBaseDraft,
    runStopOverride:stopPass, runJsonOverride: async () => {
      attempts++
      return { ok: false, error: 'Scaleway 503 Service Unavailable' }
    },
  })
  assert.equal(attempts, 2, 'Verifier must retry exactly once before returning unavailable')
  assert.equal(report.status, 'unavailable')
  assert.equal(report.passed, false)
  assert.equal(report.factualPassed, false)
  assert.equal(report.guardrailPassed, false)
  assert.equal(report.formatPassed, false)
  assert.equal(report.issues.length, 0)
  assert.equal(report.modelUsed, undefined)
})

test('11. verification: {}, missing flags, and flags as strings all give unavailable', async () => {
  const malformedPayloads = [
    {},
    { factualPassed: true, guardrailPassed: true, issues: [] }, // missing formatPassed
    { factualPassed: 'true', guardrailPassed: true, formatPassed: true, issues: [] }, // string flag
    { factualPassed: true, guardrailPassed: true, formatPassed: true, issues: 'none' }, // non-array issues
  ]

  for (const bad of malformedPayloads) {
    let calls = 0
    const report = await runAdversarialVerificationAgent({
      ...sampleBaseDraft,
      runStopOverride:stopPass, runJsonOverride: async () => {
        calls++
        return { ok: true, data: bad, model: 'qwen3-235b' }
      },
    })
    assert.equal(calls, 2, 'Malformed schema must retry once')
    assert.equal(report.status, 'unavailable', `Expected unavailable for ${JSON.stringify(bad)}`)
    assert.equal(report.passed, false)
  }
})

test('12. verification: deterministic blocker + AI failure -> blocked (never unavailable)', async () => {
  const audit = await runPostVerificationAudit({
    brandInfo: { name: 'Gist', industry: 'B2B SaaS', coreProducts: ['Gist'], website: 'https://gist.app' },
    activeRules: [],
    claimBank: [],
    inhibitedClaims: [],
    content: {
      platform: 'LinkedIn',
      format: 'Static',
      innerCopyHeadline: 'Check out [link to docs]',
      outerCaption: 'Read more at [link to docs] before Friday.',
    },
    runStopOverride:stopPass, runJsonOverride: async () => ({ ok: false, error: 'Upstream timeout' }),
  })
  assert.equal(audit.verificationReport.status, 'blocked')
  assert.equal(audit.verificationReport.passed, false)
  assert.equal(audit.qcReport.passed, false)
  assert.equal(audit.qcReport.summary.includes('Verified'), false)
})

test('13. verification: old saved report with passed true and no modelUsed -> unavailable', () => {
  const legacyPost = {
    stage2Ready: true,
    outerCaption: 'Legacy saved caption.',
    verificationReport: {
      passed: true,
      factualPassed: true,
      guardrailPassed: true,
      formatPassed: true,
      checkedAt: '2026-11-30T10:00:00Z',
      issues: [],
    },
  }
  assert.equal(getVerificationStatus(legacyPost), 'unavailable')
  assert.equal(getVerificationStatus({ stage2Ready: true, outerCaption: 'No report at all' }), 'unavailable')
})

test('14. verification: editing each text field makes status stale, including after JSON save and reload', () => {
  const basePost = {
    stage2Ready: true,
    innerCopyHeadline: 'Original headline',
    innerCopySubcopy: 'Original subcopy',
    carouselSlides: [
      { slideNum: 1, headline: 'Slide 1 title', body: 'Slide 1 body' },
      { slideNum: 2, headline: 'Slide 2 title', body: 'Slide 2 body' },
    ],
    reelShootSheet: {
      hookLine: 'Original hook',
      ctaLine: 'Original CTA',
      shots: [{ onScreenText: 'Shot 1 text', spokenLine: 'Shot 1 spoken' }],
    },
    outerCaption: 'Original outer caption',
    platformCaptions: { LinkedIn: 'Original LI caption', Instagram: 'Original IG caption' },
    hashtags: '#Gist',
  }

  const hash = computePostTextFingerprint(basePost)
  const verifiedPost = {
    ...basePost,
    verificationReport: {
      status: 'passed',
      passed: true,
      factualPassed: true,
      guardrailPassed: true,
      formatPassed: true,
      checkedAt: '2026-12-01T10:00:00Z',
      modelUsed: 'qwen3-235b',
      checkedTextHash: hash,
      issues: [],
    },
  }

  assert.equal(getVerificationStatus(verifiedPost), 'passed')

  const fieldMutations = [
    ['outerCaption', { ...verifiedPost, outerCaption: 'Edited outer caption' }],
    [
      'platformCaptions',
      {
        ...verifiedPost,
        platformCaptions: { ...verifiedPost.platformCaptions, Instagram: 'Edited IG caption' },
      },
    ],
    [
      'carouselSlides',
      {
        ...verifiedPost,
        carouselSlides: [
          verifiedPost.carouselSlides[0],
          { slideNum: 2, headline: 'Slide 2 EDITED', body: 'Slide 2 body' },
        ],
      },
    ],
    ['innerCopyHeadline', { ...verifiedPost, innerCopyHeadline: 'Edited headline' }],
    ['innerCopySubcopy', { ...verifiedPost, innerCopySubcopy: 'Edited subcopy' }],
    [
      'reelShootSheet',
      {
        ...verifiedPost,
        reelShootSheet: {
          ...verifiedPost.reelShootSheet,
          shots: [{ onScreenText: 'Shot 1 EDITED', spokenLine: 'Shot 1 spoken' }],
        },
      },
    ],
    ['hashtags', { ...verifiedPost, hashtags: '#Gist #NewTag' }],
  ]

  for (const [label, mutated] of fieldMutations) {
    // Simulate localStorage/cloud JSON save + reload
    const reloaded = JSON.parse(JSON.stringify(mutated))
    assert.equal(
      getVerificationStatus(reloaded),
      'stale',
      `Editing ${label} must turn verification status stale even after JSON save/reload`
    )
    const explicitlyStale = JSON.parse(
      JSON.stringify({ ...mutated, verificationReport: markVerificationStale(mutated.verificationReport) })
    )
    assert.equal(getVerificationStatus(explicitlyStale), 'stale')
  }
})

test('15. verification: audit / verifyPostAction flow returns the input text byte-for-byte unchanged', async () => {
  const exactCaption = 'Founder exact wording with intentional line breaks.\n\nSecond paragraph stays untouched.'
  const exactHeadline = 'Exact Slide 1 Title'
  const exactSlides = [
    { slideNum: 1, headline: 'Exact Slide 1 Title', body: 'Exact slide 1 body.' },
    { slideNum: 2, headline: 'Exact Slide 2 Title', body: 'Exact slide 2 body.' },
  ]
  const inputContent = {
    platform: 'LinkedIn',
    format: 'Carousel',
    innerCopyHeadline: exactHeadline,
    innerCopySubcopy: 'Exact subcopy.',
    carouselSlides: exactSlides,
    outerCaption: exactCaption,
    platformCaptions: { LinkedIn: exactCaption },
    hashtags: '#Proof',
  }
  const beforeBytes = JSON.stringify(inputContent)

  const audit = await runPostVerificationAudit({
    brandInfo: { name: 'Gist', industry: 'B2B SaaS', coreProducts: ['Gist'], website: 'https://gist.app' },
    activeRules: [],
    claimBank: [],
    inhibitedClaims: [],
    content: inputContent,
    runStopOverride:stopPass, runJsonOverride: async () => ({
      ok: true,
      model: 'qwen3-235b',
      data: { factualPassed: true, guardrailPassed: true, formatPassed: true, issues: [] },
    }),
  })

  assert.equal(JSON.stringify(inputContent), beforeBytes, 'Verification audit must never mutate input text')
  assert.equal(audit.verificationReport.status, 'passed')
  assert.equal(audit.verificationReport.passed, true)
  assert.equal(audit.checkedTextHash, computePostTextFingerprint(inputContent))
})

test('16. verification: text changed while check was running discards result and keeps stale', () => {
  const postAtStart = {
    stage2Ready: true,
    outerCaption: 'Caption version 1',
    innerCopyHeadline: 'Headline v1',
    verificationReport: markVerificationStale(null),
  }
  const preCheckHash = computePostTextFingerprint(postAtStart)

  // User edits caption while async verifyPostAction is in flight
  const livePostWhenDone = {
    ...postAtStart,
    outerCaption: 'Caption version 2 edited mid-check',
  }
  const incomingPassedReport = {
    status: 'passed',
    passed: true,
    factualPassed: true,
    guardrailPassed: true,
    formatPassed: true,
    checkedAt: '2026-12-01T10:05:00Z',
    modelUsed: 'qwen3-235b',
    checkedTextHash: preCheckHash,
    issues: [],
  }

  const reconciled = reconcileVerificationResult(livePostWhenDone, preCheckHash, incomingPassedReport)
  assert.equal(reconciled.accepted, false)
  assert.equal(reconciled.report.status, 'stale')
  assert.equal(reconciled.report.passed, false)
  assert.equal(getVerificationStatus({ ...livePostWhenDone, verificationReport: reconciled.report }), 'stale')

  // Bonus check: stale 'publishing' entry > 2 minutes turns into 'unknown' cleanly
  const oldPublishingPost = {
    platform: 'LinkedIn',
    publishResults: {
      linkedin: { status: 'publishing', at: new Date(Date.now() - STALE_PUBLISHING_MS - 5000).toISOString() },
    },
  }
  assert.equal(getEffectivePublishEntry(oldPublishingPost, 'LinkedIn')?.status, 'unknown')
  const merged = mergeCalendarPublishResult(
    { platform: 'LinkedIn', publishStatus: 'draft' },
    'LinkedIn',
    { status: 'published', at: '2026-12-01T10:00:00Z', externalId: 'urn:li:share:1', url: 'https://linkedin.com/1' }
  )
  assert.equal(merged.publishStatus, 'published')
  assert.equal(merged.publishedUrl, 'https://linkedin.com/1')
})
