import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const {
  getOpenPostQuestions,
  hasOpenPostQuestions,
  isLegacyOfferCardIssue,
  isOfferCardQuestion,
  resolvePostQuestion,
} = await import('../src/lib/post-questions.ts')
const { missingFactQuestion } = await import('../src/lib/required-fact-copy.ts')
const { calendarPostState, getVerificationStatus } = await import('../src/lib/verification-status.ts')
const { postStage } = await import('../src/lib/post-stage.ts')
const { GET: reelsGet } = await import('../src/app/api/reels/route.ts')

test('Needs your answer ONLY shows when real answerable questions exist, never for Offer cards or empty blockers', () => {
  const base = {
    id: 'p1',
    date: '2026-12-15',
    platform: 'Instagram',
    format: 'Static',
    pillar: 'Craft',
    topic: 'Fresh sourdough',
    stage1Approved: true,
    stage2Ready: true,
    outerCaption: 'Fresh loaves out of the oven.',
    productionStatus: 'ready',
  }

  // 1. Legacy Offer-card question is filtered out completely.
  const offerQuestionPost = {
    ...base,
    pendingQuestions: ['Which Offer card is this post about?'],
  }
  assert.equal(isOfferCardQuestion('Which Offer card is this post about?'), true)
  assert.deepEqual(getOpenPostQuestions(offerQuestionPost), [])
  assert.equal(hasOpenPostQuestions(offerQuestionPost), false)
  assert.notEqual(calendarPostState(offerQuestionPost), 'Needs your answer')

  // 2. Legacy Offer-card verification blocker no longer blocks a post.
  const legacyBlocked = {
    ...base,
    verificationReport: {
      status: 'blocked',
      passed: false,
      factualPassed: true,
      guardrailPassed: false,
      formatPassed: true,
      checkedAt: '2026-12-10T10:00:00Z',
      modelUsed: 'test',
      checkedTextHash: undefined,
      issues: [{ severity: 'blocker', category: 'guardrail_violation', phrase: 'Offer card', reason: 'Choose the Offer card this post is about.', suggestedFix: 'Pick offer' }],
    },
  }
  assert.equal(isLegacyOfferCardIssue(legacyBlocked.verificationReport.issues[0]), true)
  assert.equal(getVerificationStatus(legacyBlocked), 'stale')
  assert.notEqual(calendarPostState(legacyBlocked), 'Needs your answer')

  // 3. Blocked report with a non-question issue shows "Needs review", not "Needs your answer".
  const realBlocker = {
    ...base,
    verificationReport: {
      status: 'blocked',
      passed: false,
      factualPassed: false,
      guardrailPassed: true,
      formatPassed: true,
      checkedAt: '2026-12-10T10:00:00Z',
      modelUsed: 'test',
      issues: [{ severity: 'blocker', category: 'unsupported_claim', phrase: 'award-winning', reason: 'Unverified claim', suggestedFix: 'Remove claim' }],
    },
  }
  assert.equal(calendarPostState(realBlocker), 'Needs review')

  // 4. Real open questions return one entry per question and trigger "Needs your answer".
  const multiQ = {
    ...base,
    pendingQuestions: ['What time does the workshop start?', 'Where in Mumbai is it held?'],
    pendingQuestionFields: ['when', 'where'],
    needsDetails: true,
  }
  const open = getOpenPostQuestions(multiQ)
  assert.equal(open.length, 2)
  assert.equal(calendarPostState(multiQ), 'Needs your answer')
  assert.equal(postStage(multiQ, new Set()), 'attention')
})

test('resolvePostQuestion saves one answer at a time, preserving remaining questions and clearing hold when done', () => {
  const post = {
    id: 'p2',
    date: '2026-12-18',
    platform: 'Instagram',
    format: 'Static',
    pillar: 'Event',
    topic: 'Saturday sourdough pop-up',
    stage1Approved: true,
    pendingQuestions: ['What time does it start?', 'Where is the pop-up?'],
    pendingQuestionFields: ['when', 'where'],
    needsDetails: true,
    holdReason: 'Missing event details',
  }

  const open = getOpenPostQuestions(post)
  assert.equal(open.length, 2)

  // Answer only the first question — second question stays open!
  const step1 = resolvePostQuestion(post, open[0].id, '10 a.m. to 2 p.m.')
  assert.ok(step1)
  assert.equal(step1.remainingCount, 1)
  const afterStep1 = { ...post, ...step1.patch }
  assert.equal(afterStep1.pendingQuestions.length, 1)
  assert.equal(afterStep1.pendingQuestions[0], 'Where is the pop-up?')
  assert.equal(afterStep1.needsDetails, true)
  assert.ok(afterStep1.ownerFacts.some(f => f.text.includes('10 a.m. to 2 p.m.')))

  // Answer the second question — hold and needsDetails clear cleanly!
  const open2 = getOpenPostQuestions(afterStep1)
  assert.equal(open2.length, 1)
  const step2 = resolvePostQuestion(afterStep1, open2[0].id, 'Bandra West, Mumbai')
  assert.ok(step2)
  assert.equal(step2.remainingCount, 0)
  const afterStep2 = { ...afterStep1, ...step2.patch }
  assert.deepEqual(afterStep2.pendingQuestions, [])
  assert.equal(afterStep2.needsDetails, false)
  assert.equal(afterStep2.holdReason, undefined)
  assert.equal(hasOpenPostQuestions(afterStep2), false)
})

test('missingFactQuestion covers every required-facts field cleanly', () => {
  assert.equal(missingFactQuestion('event or session timing'), 'What date and time is the event or session?')
  assert.equal(missingFactQuestion('contact or booking'), 'How should people book or contact you?')
  assert.equal(missingFactQuestion('start and end'), 'When does this start and end?')
  assert.equal(missingFactQuestion('details to confirm'), 'What specific details should readers know about this post?')
})

test('GET /api/reels returns 200 with enabled: false when reels rendering is disabled (no 404 noise)', async () => {
  const prev = process.env.BLANC_REELS_ENABLED
  delete process.env.BLANC_REELS_ENABLED
  try {
    const req = new Request('http://localhost:3005/api/reels?brandId=brand_1&postId=post_1')
    // NextRequest-like wrapper with nextUrl
    Object.defineProperty(req, 'nextUrl', { value: new URL(req.url) })
    const res = await reelsGet(req)
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.enabled, false)
    assert.deepEqual(body.library, [])
  } finally {
    if (prev !== undefined) process.env.BLANC_REELS_ENABLED = prev
  }
})

test('Stage2ProductionModal removes impossible Reel render gate and Offer card picker', async () => {
  const src = await readFile(new URL('../src/components/studio/Stage2ProductionModal.tsx', import.meta.url), 'utf8')
  assert.ok(!src.includes('Render and check the reel before publishing'), 'Impossible Reel render gate must be removed')
  assert.ok(!src.includes('Add an Offer card'), 'Add an Offer card link must be removed')
  assert.ok(!src.includes('post-offer-link'), 'Offer card picker must be removed')
  assert.ok(src.includes('data-testid="open-questions-panel"'), 'Dedicated per-question panel must exist')
  assert.ok(src.includes('data-testid={`question-save-${idx}`}'), 'Every open question must have its own Save button')
})
