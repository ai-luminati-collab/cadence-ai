import test from 'node:test'
import assert from 'node:assert/strict'

import { compileActiveBeliefsPrompt, buildResearchSeedBeliefs } from '../src/lib/belief-compiler.ts'
import { detectSectorCartridge, buildSectorContextPrompt } from '../src/lib/sector-cartridges.ts'
import {
  runDeterministicQC,
  shouldAutoRetryQC,
  MAX_QC_AUTO_RETRIES,
  normalizePlatformFormat,
  classifyDeliverableMode,
  reconcilePillarWeights,
  selectChannelNativePlatforms,
} from '../src/lib/qc-gate.ts'
import {
  applyTaskRevision,
  approveTask,
  computeEditRetentionScore,
  analyzeInlineEdit,
  spawnPostTasksFromCalendar,
  deriveTeamStatuses,
} from '../src/lib/task-lifecycle.ts'
import { shouldTriggerBlanc, computeCompositeScore } from '../src/lib/brand-os-evolution.ts'
import { parseInlineXmlToolCalls, stripToolCallXml } from '../src/lib/tool-call-parser.ts'
import { getBrandOAuthCookieName } from '../src/lib/oauth-brand-store.ts'

// ── 1. Loop 1: Reasons Graph Belief Compiler ──────────────────────

test('compileActiveBeliefsPrompt filters retired/expired/low-confidence and respects platform scope', () => {
  const now = new Date('2026-11-28T12:00:00Z')
  const beliefs = [
    {
      id: '1', brandId: 'b1', kind: 'constitution', polarity: 'do',
      statement: 'Never sound pretentious about coffee', scope: {}, confidence: 0.95,
      status: 'active', needsReview: false, reviewReason: null, subjectUserId: null,
      origin: 'user', version: 1, validFrom: '2026-01-01T00:00:00Z', validTo: null,
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: '2', brandId: 'b1', kind: 'rule', polarity: 'avoid',
      statement: 'Never use the word elevate', scope: { platform: 'instagram' }, confidence: 0.9,
      status: 'active', needsReview: false, reviewReason: null, subjectUserId: null,
      origin: 'blanc', version: 1, validFrom: '2026-01-01T00:00:00Z', validTo: null,
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: '3', brandId: 'b1', kind: 'fact', polarity: 'neutral',
      statement: 'Retired old price', scope: {}, confidence: 0.9,
      status: 'retired', needsReview: false, reviewReason: null, subjectUserId: null,
      origin: 'research', version: 1, validFrom: '2026-01-01T00:00:00Z', validTo: null,
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: '4', brandId: 'b1', kind: 'fact', polarity: 'neutral',
      statement: 'Expired promo offer', scope: {}, confidence: 0.9,
      status: 'active', needsReview: false, reviewReason: null, subjectUserId: null,
      origin: 'research', version: 1, validFrom: '2026-01-01T00:00:00Z', validTo: '2026-10-01T00:00:00Z',
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
    },
  ]

  const igPrompt = compileActiveBeliefsPrompt(beliefs, { platform: 'Instagram', now })
  assert.match(igPrompt, /Never sound pretentious about coffee/)
  assert.match(igPrompt, /Never use the word elevate/)
  assert.doesNotMatch(igPrompt, /Retired old price/)
  assert.doesNotMatch(igPrompt, /Expired promo offer/)

  const liPrompt = compileActiveBeliefsPrompt(beliefs, { platform: 'LinkedIn', now })
  assert.match(liPrompt, /Never sound pretentious about coffee/)
  assert.doesNotMatch(liPrompt, /Never use the word elevate/)
})

test('buildResearchSeedBeliefs produces deterministic idempotent keys', () => {
  const research = {
    summary: 'Specialty cold brew concentrate for busy metro operators.',
    uspHypothesis: '12-second café-grade cold brew at ₹48/pour.',
    coreProducts: ['Classic Black', 'Jaggery Oat', 'Cardamom Cold Brew'],
    audienceInsight: '25-36 metro founders & PMs replacing ₹340 café deliveries.',
    competitorAnalysis: 'Blue Tokai, Sleepy Owl',
    suggestedTone: ['Dry', 'Warm'],
    visualDirective: 'Matte 35mm desk light, never sterile marble.',
  }
  const seeds1 = buildResearchSeedBeliefs(research)
  const seeds2 = buildResearchSeedBeliefs(research)
  assert.ok(seeds1.length >= 6)
  assert.deepEqual(seeds1.map((s) => s.originKey), seeds2.map((s) => s.originKey))
  assert.ok(seeds1.some((s) => s.statement.includes('Classic Black')))
})

// ── 2. Composable Sector Cartridges ───────────────────────────────

test('detectSectorCartridge routes industries accurately and injects live sector pulse', () => {
  assert.equal(detectSectorCartridge('D2C Cold Brew Coffee').key, 'd2c_fnb')
  assert.equal(detectSectorCartridge('B2B SaaS Analytics').key, 'b2b_saas')
  assert.equal(detectSectorCartridge('Skincare & Cosmetics').key, 'd2c_beauty_fashion')
  assert.equal(detectSectorCartridge('UPI Payments Fintech').key, 'fintech_bfsi')
  assert.equal(detectSectorCartridge('Luxury Real Estate').key, 'real_estate_local')
  assert.equal(detectSectorCartridge('Protein & Wellness').key, 'health_wellness')
  assert.equal(detectSectorCartridge('Custom Industrial Ceramics').key, 'dynamic_general')
  // Regression: AI/SaaS app mentioning "morning coffee" in summary must NOT be classified as F&B!
  assert.equal(
    detectSectorCartridge('AI Productivity Software', 'Read reports over your morning coffee with source-linked summaries').key,
    'b2b_saas'
  )

  const prompt = buildSectorContextPrompt(detectSectorCartridge('D2C Cold Brew Coffee'), {
    sectorKey: 'd2c_fnb',
    updatedAt: '2026-11-28',
    risingFormats: ['Receipt math statics'],
    saturatedAngles: ['ASMR pour without hook'],
    culturalHooks: ['8:30 AM commute'],
    summary: 'Value-first visual hooks winning saves.',
  })
  assert.match(prompt, /LIVE WEEKLY SECTOR PULSE/)
  assert.match(prompt, /Receipt math statics/)
})

// ── 3. Automated Pre-Delivery QC Gate ─────────────────────────────

test('runDeterministicQC catches AI slop, placeholder leaks, X length, and enforces max-1-retry cap', () => {
  const bad = runDeterministicQC({
    platform: 'X (Twitter)',
    format: 'Text',
    hook: 'Elevate your morning with this game-changer [Insert Brand]!',
    caption: 'In today’s fast-paced world, the the seamless experience will unleash your potential. '.repeat(5),
    hashtags: '#one #two #three #four #five',
  })

  assert.equal(bad.passed, false)
  assert.ok(bad.slopHits.length >= 3)
  assert.ok(bad.issues.some((i) => i.code === 'placeholder_leak'))
  assert.ok(bad.issues.some((i) => i.code === 'length_violation'))
  assert.ok(bad.issues.some((i) => i.code === 'duplicate_word'))
  assert.ok(bad.issues.some((i) => i.code === 'hashtag_overload'))
  assert.equal(shouldAutoRetryQC(bad), true)

  const retriedOnce = runDeterministicQC({
    platform: 'X (Twitter)',
    format: 'Text',
    hook: '[Insert Brand]',
    autoRetryCount: MAX_QC_AUTO_RETRIES,
  })
  assert.equal(retriedOnce.passed, false)
  assert.equal(shouldAutoRetryQC(retriedOnce), false)
})

test('runDeterministicQC passes crisp zero-slop human copy', () => {
  const clean = runDeterministicQC({
    platform: 'Instagram',
    format: 'Carousel',
    hook: '"Notes of bergamot" is why normal people still buy instant coffee.',
    caption: 'We spent 9 months fixing the 18-hour steep so your 8:15 AM cold brew takes 12 seconds and costs ₹48.',
    hashtags: '#kojicoffee #coldbrew',
  })
  assert.equal(clean.passed, true)
  assert.equal(clean.score, 10)
  assert.equal(clean.slopHits.length, 0)
})

// ── 4. Task Lifecycle, Inline Edit Learning (Loop 2) & Blanc (Loop 3) ─

test('task revision, approval, inline edit learning, team status, and Blanc trigger work end-to-end', () => {
  const posts = [
    { id: 'p1', date: '2026-12-01', platform: 'Instagram', format: 'Carousel', pillar: 'Anti-Thesis', topic: 'Why Coffee Ads Sound Identical' },
    { id: 'p2', date: '2026-12-03', platform: 'LinkedIn', format: 'Text', pillar: 'Craft', topic: 'Scrapping 400L Before Launch' },
  ]
  const tasks = spawnPostTasksFromCalendar('brand_1', posts, 10)
  assert.equal(tasks.length, 2)
  assert.equal(tasks[0].currentVersion, 1)

  const revised = applyTaskRevision(tasks[0], {
    newPayload: { ...tasks[0].payload, hook: 'New sharp hook' },
    authorRole: 'copywriter',
    changeSummary: 'Sharpened hook per founder feedback',
    feedbackPrompt: 'Make it punchier',
  })
  assert.equal(revised.currentVersion, 2)
  assert.equal(revised.versions.length, 2)
  assert.equal(revised.status, 'needs_review')

  const approved = approveTask(revised)
  assert.equal(approved.status, 'approved')
  assert.equal(approved.needsRecheck, false)

  assert.equal(computeEditRetentionScore('hello world', 'hello world'), 1)
  const signal = analyzeInlineEdit(
    'hook',
    'Elevate your entire morning routine with our unbelievable handcrafted brew right now!',
    '12 seconds. Cold water. Real coffee.'
  )
  assert.equal(signal.isSubstantialEdit, true)
  assert.ok(signal.candidateRuleHint && signal.candidateRuleHint.length > 10)

  const team = deriveTeamStatuses([revised, tasks[1]], 'qc_gate')
  assert.equal(team.qc_gate.state, 'working')
  assert.equal(team.copywriter.state, 'review')

  const lowScore = computeCompositeScore({
    editRate: 0.4,
    rejectionRate: 0.5,
    ruleChurn: 0.5,
    toneStability: 0.5,
    strategyStability: 0.6,
  })
  assert.ok(lowScore < 0.65)
  assert.equal(shouldTriggerBlanc('stabilized', [lowScore, lowScore, lowScore]), true)
  assert.equal(shouldTriggerBlanc('calibration', [lowScore, lowScore, lowScore]), false)
})

import { stripReasoningTags, getZdrConfig } from '../src/lib/zdr-provider.ts'
import { stripLongDashes, sanitizeObjectNoDashes, hasLongDash } from '../src/lib/text-hygiene.ts'
import {
  partitionBrainMemory,
  upsertNetDiff,
  verifyAppliedBrainRules,
  detectBrainMaintenanceItems,
  findConflictingRule,
} from '../src/lib/brain-curator.ts'
import { renderEditorialVisualSvgDataUrl } from '../src/lib/visual-renderer.ts'
import { sanitizeArtboardHtml, buildHybridPhotoOverlayHtml } from '../src/lib/code-visual-utils.ts'
import { selectFalEngine, compileAntiSlopVisualPrompt } from '../src/lib/fal-visual-router.ts'
import { generateStrategyPptxBuffer, generateCustomPresentationPdfBytes } from '../src/lib/pptx-exporter.ts'
import { convertStrategyDeckToCustomDeck, auditPresentationDeck } from '../src/lib/presentation-agent.ts'
import { getSelectiveSocialSkill } from '../src/lib/skills/social-first-skill.ts'
import JSZip from 'jszip'
import fs from 'node:fs'
import path from 'node:path'

test('zdr-provider strips reasoning <think> blocks cleanly and detects Prem/Scaleway config', () => {
  const cleaned = stripReasoningTags('<think>Let me analyze Gist...</think>\n{"summary": "Clean JSON"}')
  assert.equal(cleaned, '{"summary": "Clean JSON"}')

  const origPrem = process.env.PREM_API_KEY
  const origScw = process.env.SCALEWAY_API_KEY
  try {
    process.env.SCALEWAY_API_KEY = 'scw_test_key'
    process.env.PREM_API_KEY = 'prem_test_key'
    const scwCfg = getZdrConfig()
    assert.equal(scwCfg?.provider, 'scaleway')
    assert.equal(scwCfg?.baseURL, 'https://api.scaleway.ai/v1')

    delete process.env.SCALEWAY_API_KEY
    const premCfg = getZdrConfig()
    assert.equal(premCfg?.provider, 'prem')
    assert.equal(premCfg?.baseURL, 'https://gateway.prem.io/openai')
  } finally {
    if (origPrem === undefined) delete process.env.PREM_API_KEY
    else process.env.PREM_API_KEY = origPrem
    if (origScw === undefined) delete process.env.SCALEWAY_API_KEY
    else process.env.SCALEWAY_API_KEY = origScw
  }
})

test('text-hygiene removes all long dashes and QC Gate blocks any long dash', () => {
  const sample = 'Gist \u2014 the only AI summary \u2013 built for proof.'
  assert.equal(hasLongDash(sample), true)
  const cleaned = stripLongDashes(sample)
  assert.equal(hasLongDash(cleaned), false)
  assert.equal(cleaned, 'Gist, the only AI summary, built for proof.')

  const nested = sanitizeObjectNoDashes({ title: sample, items: ['A \u2014 B'] })
  assert.equal(hasLongDash(JSON.stringify(nested)), false)

  const qc = runDeterministicQC({
    platform: 'LinkedIn',
    format: 'Text',
    hook: 'Check every stat \u2014 never guess.',
    caption: 'Real proof beats hype.',
  })
  assert.equal(qc.passed, false)
  assert.ok(qc.issues.some((i) => i.code === 'long_dash'))

  // Regression: QC Gate catches AI copywriting cadence slop (not just single banned words)
  const cadenceSlop = runDeterministicQC({
    platform: 'LinkedIn',
    format: 'Text',
    hook: 'Three incumbents, three different lies.',
    caption: 'Not a link to a PDF. The sentence, verified. Receipts are the floor. Memory is the ceiling. One line, two ICPs, zero compromise.',
  })
  assert.equal(cadenceSlop.passed, false)
  assert.ok(cadenceSlop.slopHits.length >= 3)
})

test('pre-deploy hygiene gate: dynamic scan for zero long dashes, zero legacy naming, zero INR in UI, fast AI pipeline, and cloud persistence', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')

  function walkTsFiles(relDir) {
    const abs = path.join(root, relDir)
    if (!fs.existsSync(abs)) return []
    const stat = fs.statSync(abs)
    if (stat.isFile()) return [relDir]
    const out = []
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const childRel = path.join(relDir, entry.name)
      if (entry.isDirectory()) out.push(...walkTsFiles(childRel))
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(childRel)
    }
    return out
  }

  const scanTargets = [
    'src/app/page.tsx',
    'src/app/docs',
    'src/app/login',
    'src/app/privacy',
    'src/app/terms',
    'src/app/data-deletion',
    'src/app/(dashboard)/dashboard',
    'src/app/(dashboard)/studio',
    'src/app/(dashboard)/onboarding/v2',
    'src/components/landing',
    'src/components/site',
    'src/app/not-found.tsx',
    'src/components/studio',
    'src/app/api/auth',
    'src/app/api/mcp',
    'src/app/api/publish',
    'src/app/api/webhooks/slack',
    'src/app/api/cron/trend-competitor-radar',
    'src/app/api/cron/morning-ping',
    'src/actions/agencySuite.ts',
    'src/lib/blanc-agent.ts',
    'src/lib/agent-runtime.ts',
    'src/lib/specialist-agents.ts',
    'src/lib/verification-agent.ts',
    'src/lib/skills/social-first-skill.ts',
    'src/lib/brain-curator.ts',
    'src/lib/visual-renderer.ts',
    'src/lib/pptx-exporter.ts',
    'src/lib/presentation-agent.ts',
    'src/lib/zdr-provider.ts',
    'src/lib/sync/brandSync.ts',
    'src/lib/text-hygiene.ts',
    'src/lib/sector-cartridges.ts',
    'src/lib/task-lifecycle.ts',
    'src/lib/belief-compiler.ts',
    'src/lib/qc-gate.ts',
  ]

  const files = Array.from(new Set(scanTargets.flatMap(walkTsFiles)))
  assert.ok(files.length >= 35, `Expected dynamic scan to cover >=35 files, got ${files.length}`)

  for (const rel of files) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8')
    assert.equal(/[\u2014\u2013]/.test(content), false, `Long dash found in ${rel}`)
    assert.equal(/\bNIKS\b/.test(content), false, `Legacy "NIKS" label found in ${rel}`)
    assert.equal(/Blanc Mode/i.test(content), false, `Legacy "Blanc Mode" label found in ${rel}`)
    assert.equal(/\bCadence\b/.test(content), false, `Legacy "Cadence" brand label found in ${rel}`)
    assert.equal(/@cadence\b/i.test(content), false, `Legacy "@cadence" handle found in ${rel}`)
    if (rel.startsWith('src/app/') || rel.startsWith('src/components/')) {
      assert.equal(/₹/.test(content), false, `Non-USD currency symbol "₹" found in UI file ${rel}`)
    }
  }

  // Timeout & performance guard: interactive agency actions must use fast Sonnet pipeline (never 65s+ Opus)
  const agencySuite = fs.readFileSync(path.join(root, 'src/actions/agencySuite.ts'), 'utf8')
  assert.equal(/askExpertAgentPremium/.test(agencySuite), false, 'Interactive agencySuite must use askFastStructuredAgent to stay under Vercel 60s limit')

  // Cloud persistence guard: brandSync must self-heal on flush and both dashboard + studio must sync on mount
  const brandSync = fs.readFileSync(path.join(root, 'src/lib/sync/brandSync.ts'), 'utf8')
  assert.match(brandSync, /if \(!enabled\)\s*\{\s*const hydrated = await loadFromServer/, 'brandSync.flush must auto-bootstrap when !enabled')
  const dashSrc = fs.readFileSync(path.join(root, 'src/app/(dashboard)/dashboard/page.tsx'), 'utf8')
  const studioSrc = fs.readFileSync(path.join(root, 'src/app/(dashboard)/studio/page.tsx'), 'utf8')
  assert.match(dashSrc, /syncBrandsFromServer/, 'Dashboard must pull saved brands from Supabase on mount')
  assert.match(studioSrc, /syncBrandsFromServer/, 'Studio must pull saved brands from Supabase on mount')

  // Public legal routes guard: middleware must allow /privacy, /terms, /data-deletion without auth redirect
  const mwSrc = fs.readFileSync(path.join(root, 'src/proxy.ts'), 'utf8')
  const sbMwSrc = fs.readFileSync(path.join(root, 'src/lib/supabase/middleware.ts'), 'utf8')
  for (const route of ['docs', 'privacy', 'terms', 'data-deletion']) {
    assert.ok(mwSrc.includes(route), `src/proxy.ts must exempt /${route}`)
    assert.ok(sbMwSrc.includes(`/${route}`), `src/lib/supabase/middleware.ts must allow /${route} publicly`)
  }
})

test('brain-curator separates facts vs voice rules, collapses net diffs, verifies proof pills, and detects stale/conflicting rules', () => {
  const rules = [
    { id: 'f1', kind: 'fact', polarity: 'neutral', statement: 'Gist Mac App supports PDFs and Slack', status: 'active' },
    { id: 'r1', kind: 'rule', polarity: 'do', statement: 'Keep LinkedIn hooks under 12 words', status: 'active', createdAt: '2026-01-01T00:00:00Z' },
    { id: 'r2', kind: 'rule', polarity: 'avoid', statement: 'Never use the word "elevate"', status: 'active', overrideCount: 4 },
  ]
  const part = partitionBrainMemory(rules, 'PDF summary workflow')
  assert.equal(part.relevantFacts.length, 1)
  assert.equal(part.activeVoiceRules.length, 2)

  // Repeated saves on same post collapse into 1 net diff
  let buf = []
  let res = upsertNetDiff(buf, { postId: 'p1', platform: 'LinkedIn', field: 'hook', originalText: 'Long generic AI opener here', finalText: 'Short proof hook' })
  buf = res.nextBuffer
  res = upsertNetDiff(buf, { postId: 'p1', platform: 'LinkedIn', field: 'hook', originalText: 'Short proof hook', finalText: 'Shorter proof hook' })
  assert.equal(res.nextBuffer.length, 1)
  assert.equal(res.readyForBatchCuration, false)

  // Deterministic proof pills ONLY show genuinely verified rules (never lying!)
  const okPills = verifyAppliedBrainRules({
    hook: 'Check every source sentence in one click.',
    caption: 'Built for Gist Mac App analysts.',
    rules,
    coreProducts: ['Gist Mac App'],
  })
  assert.ok(okPills.some((p) => p.verificationMethod === 'word_limit'))

  const tooLongPills = verifyAppliedBrainRules({
    hook: 'This opening hook is deliberately way longer than twelve words so the verifier must never lie about obeying it.',
    caption: 'Normal caption.',
    rules,
  })
  assert.equal(tooLongPills.some((p) => p.verificationMethod === 'word_limit'), false)

  // Conflict & maintenance detection
  const conflict = findConflictingRule('Write long LinkedIn hooks with 25 words', rules)
  assert.equal(conflict?.id, 'r1')
  const maint = detectBrainMaintenanceItems(rules, new Date('2026-11-29T00:00:00Z'))
  assert.ok(maint.some((m) => m.reason === 'overridden_4x'))
  assert.ok(maint.some((m) => m.reason === 'stale_60d'))
})

test('visual-renderer produces crisp SVG data URLs across all 4 editorial layouts', () => {
  for (const layout of ['editorial_proof', 'comparison_split', 'carousel_cover', 'metric_receipt']) {
    const url = renderEditorialVisualSvgDataUrl({
      brandName: 'Gist',
      platform: 'LinkedIn',
      format: 'Carousel',
      pillar: 'Source-Verified Proof',
      bucketName: 'Accuracy Breakdown',
      headline: 'Check every source sentence in one click.',
      subcopy: 'Every summary bullet links directly to the exact line in your document.',
      layout,
      aspect: '4:5',
      theme: 'black',
    })
    assert.ok(url.startsWith('data:image/svg+xml;base64,'))
    const decoded = Buffer.from(url.replace('data:image/svg+xml;base64,', ''), 'base64').toString('utf8')
    assert.match(decoded, /GIST/)
    assert.equal(/[\u2014\u2013]/.test(decoded), false)
  }
})

test('pptx-exporter generates a valid 7-slide OpenXML .pptx archive with zero long dashes', async () => {
  const bytes = await generateStrategyPptxBuffer({
    brandName: 'Gist',
    industry: 'B2B SaaS & Tech',
    sectorLabel: 'B2B SaaS & Tech',
    deck: {
      brandTagline: 'Source-Verified Summaries For Analysts',
      northStar: 'Every claim links to the exact source line.',
      missionVision: 'Eliminate AI hallucination anxiety for working analysts.',
      coreProducts: ['Gist Mac App', 'Gist Chrome Extension'],
      coreIcps: [
        { name: 'Investment Analysts', pain: 'Checking 60-page PDFs', trigger: 'One wrong stat ruins a memo' },
        { name: 'Product Managers', pain: 'Long Slack threads', trigger: 'Need instant citations' },
      ],
      testIcp: { name: 'Legal Associates', hypothesis: 'High demand for clickable clause proof' },
      narrativeAngle: 'AI tools summarize fast and hallucinate quietly. Gist verifies every number inline.',
      competitorsDo: ['Generic chat wrappers', 'Unverified bullet dumps'],
      weDo: ['Clickable source citations', 'Hard 30-word clarity cap'],
      toneTraits: ['Direct', 'Credible', 'Observant'],
      sampleGoodLine: 'Every summary bullet links to the exact sentence.',
      sampleBadLine: 'Elevate your seamless workflow today.',
      bannedWords: ['elevate', 'seamless', 'unlock'],
      platforms: [
        { name: 'LinkedIn', role: 'Operator proof', cadence: '3x / week', formats: ['Text Post', 'Carousel'] },
      ],
      pillars: [
        {
          title: 'Source-Verified Proof',
          ratio: '50%',
          summary: 'Show clickable citations catching silent AI errors.',
          selected: true,
          buckets: [
            { name: 'Accuracy Breakdowns', cadence: '3x / month', formats: ['Carousel'], angle: 'Real error vs source link', selected: true },
          ],
        },
      ],
    },
  })
  assert.ok(bytes.byteLength > 2000)
  const zip = await JSZip.loadAsync(bytes)
  assert.ok(zip.file('[Content_Types].xml'))
  assert.ok(zip.file('ppt/presentation.xml'))
  for (let i = 1; i <= 7; i++) {
    const slideXml = await zip.file(`ppt/slides/slide${i}.xml`)?.async('string')
    assert.ok(slideXml && slideXml.includes('<p:sld'), `Missing slide ${i}`)
    assert.equal(/[\u2014\u2013]/.test(slideXml), false, `Long dash found in slide ${i}`)
  }
  const coverXml = await zip.file('ppt/slides/slide1.xml')?.async('string')
  assert.match(coverXml || '', /Gist/)

  // Also verify Presentation Director conversion, Craft Audit, and Vector PDF export
  const customDeck = convertStrategyDeckToCustomDeck({
    brandName: 'Gist',
    industry: 'B2B SaaS & Tech',
    sectorLabel: 'B2B SaaS & Tech',
    deck: {
      brandTagline: 'Source-Verified Summaries',
      northStar: 'Every claim links to the exact source line.',
      missionVision: 'Eliminate AI hallucination anxiety.',
      coreProducts: ['Gist Mac App'],
      coreIcps: [{ name: 'Investment Analysts', pain: 'Checking PDFs', trigger: 'One wrong stat ruins a memo' }],
      testIcp: { name: 'Legal Associates', hypothesis: 'Clickable clause proof' },
      narrativeAngle: 'Gist verifies every number inline.',
      competitorsDo: ['Generic chat wrappers'],
      weDo: ['Clickable source citations'],
      toneTraits: ['Direct', 'Credible'],
      sampleGoodLine: 'Every summary bullet links to the exact sentence.',
      sampleBadLine: 'Generic filler line.',
      bannedWords: ['hype', 'fluff'],
      platforms: [{ name: 'LinkedIn', role: 'Operator proof', cadence: '3x / week', formats: ['Carousel'] }],
      pillars: [{ title: 'Source Proof', ratio: '50%', summary: 'Show clickable citations.', selected: true }],
    },
  })
  assert.equal(customDeck.slides.length, 7)
  assert.ok(auditPresentationDeck(customDeck.slides).score >= 8.0)
  const pdfBytes = generateCustomPresentationPdfBytes(customDeck)
  assert.ok(pdfBytes.byteLength > 1500)
  assert.equal(Buffer.from(pdfBytes.slice(0, 4)).toString('utf8'), '%PDF')
})

test('social-first-skill selects relevant case studies by platform and format with zero long dashes', () => {
  const reelSkill = getSelectiveSocialSkill({ platform: 'Instagram', format: 'Reel' })
  assert.match(reelSkill, /SOCIAL-FIRST THINKING FRAMEWORK/)
  assert.match(reelSkill, /SELECTED REFERENCE PATTERNS FOR THIS JOB:/)
  assert.match(reelSkill, /INSTAGRAM REEL/)
  assert.equal(/[\u2014\u2013]/.test(reelSkill), false)

  const liSkill = getSelectiveSocialSkill({ platform: 'LinkedIn', format: 'Carousel' })
  assert.match(liSkill, /LINKEDIN CAROUSEL/)
  assert.equal(/[\u2014\u2013]/.test(liSkill), false)
})

test('audit regressions: blocks [link to docs], #NoHallucinations guardrail, skipped claims, reconciles 100% pillars, channel allowlist, deliverable modes, and unclipped visuals', () => {
  // 1. Literal placeholder [link to docs] must fail QC
  const placeholderRes = runDeterministicQC({
    platform: 'LinkedIn',
    format: 'Text',
    hook: 'Verify where inference runs.',
    caption: 'Read the full attestation architecture here: [link to docs]',
  })
  assert.equal(placeholderRes.passed, false)
  assert.ok(placeholderRes.issues.some((i) => i.code === 'placeholder_leak'))

  // 2. Stored hard guardrail & hashtag normalization (#NoHallucinations) must fail QC
  const guardrailRes = runDeterministicQC({
    platform: 'LinkedIn',
    format: 'Carousel',
    hook: 'Every claim links to the exact source sentence.',
    caption: 'Clean summaries built for analysts.',
    hashtags: '#GistApp #NoHallucinations',
    avoidRules: ['Never promise no hallucinations or on-device processing'],
  })
  assert.equal(guardrailRes.passed, false)
  assert.ok(guardrailRes.issues.some((i) => i.code === 'fact_mismatch'))

  // 3. Inhibitory ("No, Skip") claim must fail QC if resurfaced
  const inhibitedRes = runDeterministicQC({
    platform: 'LinkedIn',
    format: 'Text',
    hook: 'Series-V40 ships with ISO 7368 cavity fit.',
    caption: 'Includes full batch traceability on every valve.',
    inhibitedClaims: ['batch traceability'],
  })
  assert.equal(inhibitedRes.passed, false)
  assert.ok(inhibitedRes.issues.some((i) => i.code === 'fact_mismatch'))

  // 4. Pillar weight reconciliation guarantees exact 100%
  const reconciled = reconcilePillarWeights([
    { title: 'A', ratio: '35%' },
    { title: 'B', ratio: '30%' },
    { title: 'C', ratio: '20%' },
  ])
  const sum = reconciled.reduce((acc, p) => acc + parseInt(p.ratio, 10), 0)
  assert.equal(sum, 100)

  // 5. Impossible platform/format combos & consumer visual channel fit
  assert.deepEqual(normalizePlatformFormat('Instagram', 'Thread'), { platform: 'Instagram', format: 'Carousel' })
  assert.deepEqual(normalizePlatformFormat('GitHub', 'Static'), { platform: 'LinkedIn', format: 'Static' })
  const qsrPlatforms = selectChannelNativePlatforms('Mumbai QSR', 'Visits and orders', ['LinkedIn', 'Instagram'])
  assert.equal(qsrPlatforms.includes('LinkedIn'), false)
  assert.equal(qsrPlatforms.includes('Instagram'), true)

  // 6. Deliverable mode honesty
  assert.equal(classifyDeliverableMode({ platform: 'X', format: 'Thread', industry: 'B2B SaaS' }), 'text_only')
  assert.equal(classifyDeliverableMode({ platform: 'Instagram', format: 'Static', industry: 'Mumbai QSR' }), 'photo_required')
  assert.equal(classifyDeliverableMode({ platform: 'Instagram', format: 'Reel', industry: 'Luxury Hospitality' }), 'reel_shoot')
  assert.equal(classifyDeliverableMode({ platform: 'LinkedIn', format: 'Static', industry: 'B2B SaaS' }), 'type_editorial')

  // 7. Visual renderer: unclipped "THE ORDINARY" wordmark & zero SaaS "cluttered workflows" on Aman
  const ordinarySvg = Buffer.from(
    renderEditorialVisualSvgDataUrl({
      brandName: 'The Ordinary',
      platform: 'Instagram',
      format: 'Static',
      headline: 'The label is the headline.',
      subcopy: 'Plain ingredient education.',
      layout: 'editorial_proof',
      theme: 'white',
    }).replace('data:image/svg+xml;base64,', ''),
    'base64'
  ).toString('utf8')
  assert.match(ordinarySvg, /THE ORDINARY/)

  const amanSvg = Buffer.from(
    renderEditorialVisualSvgDataUrl({
      brandName: 'Aman',
      platform: 'Instagram',
      format: 'Static',
      headline: 'At the pace of the landscape.',
      subcopy: 'Crowded resorts vs quiet architecture.',
      layout: 'comparison_split',
      theme: 'black',
    }).replace('data:image/svg+xml;base64,', ''),
    'base64'
  ).toString('utf8')
  assert.equal(/cluttered workflows|TYPICAL NOISE/i.test(amanSvg), false)
})

test('gemini 7.3/10 phase-1 audit regressions: active pillars 100%, deduplicated hashtags, brand-scoped async writes, zero ISO 7368 placeholder, Document View Slide 06, and chat error honesty', () => {
  // AUD-15: Active pillars MUST sum to exact 100% even when inactive pillars exist (never 78%)
  const mixedPillars = reconcilePillarWeights([
    { title: 'Active 1', ratio: '33%', selected: true },
    { title: 'Active 2', ratio: '25%', selected: true },
    { title: 'Active 3', ratio: '20%', selected: true },
    { title: 'Paused 1', ratio: '10%', selected: false },
    { title: 'Paused 2', ratio: '7%', selected: false },
    { title: 'Paused 3', ratio: '5%', selected: false },
  ])
  const activeSum = mixedPillars
    .filter((p) => p.selected !== false)
    .reduce((acc, p) => acc + parseInt(p.ratio, 10), 0)
  const pausedSum = mixedPillars
    .filter((p) => p.selected === false)
    .reduce((acc, p) => acc + parseInt(p.ratio, 10), 0)
  assert.equal(activeSum, 100, `Expected active pillars to sum to 100%, got ${activeSum}%`)
  assert.equal(pausedSum, 0, `Expected paused pillars to be 0%, got ${pausedSum}%`)

  // AUD-18: 4 repeated hashtags across caption + hashtags + hex colors must NEVER trigger HASHTAG_OVERLOAD (was miscounted as 16)
  const tagRes = runDeterministicQC({
    platform: 'LinkedIn',
    format: 'Static',
    hook: 'Keep model weights inside your own VPC.',
    caption: 'Keep model weights inside your own VPC. Palette #0A0A0A #FFFFFF.\n#SovereignAI #PrivateCloud #EnterpriseAI #PremAI',
    bodyText: 'Built for regulated engineering teams. #SovereignAI #PrivateCloud #EnterpriseAI #PremAI',
    hashtags: '#SovereignAI #PrivateCloud #EnterpriseAI #PremAI',
  })
  assert.equal(
    tagRes.issues.some((i) => i.code === 'hashtag_overload'),
    false,
    '4 unique hashtags must not trigger hashtag_overload'
  )

  // AUD-22c: Comparison Split must NOT truncate "Ours is grilled fresh."
  const sandwichSvg = Buffer.from(
    renderEditorialVisualSvgDataUrl({
      brandName: 'Sandwizzaa',
      platform: 'Instagram',
      format: 'Static',
      headline: 'Mumbai monsoon grilled toastie.',
      subcopy: 'Soggy delivery toast vs Ours is grilled fresh with molten cheese and house chutney.',
      layout: 'comparison_split',
      theme: 'black',
    }).replace('data:image/svg+xml;base64,', ''),
    'base64'
  ).toString('utf8')
  assert.match(sandwichSvg, /fresh/i, 'Comparison Split must wrap longer right-column copy without truncating "fresh"')

  // Static code guards for AUD-13, AUD-14, AUD-16, AUD-17, AUD-18, AUD-19, AUD-20, AUD-21, AUD-22
  const root = process.cwd()
  const studioSrc = fs.readFileSync(path.join(root, 'src/app/(dashboard)/studio/page.tsx'), 'utf8')
  const brainSrc = fs.readFileSync(path.join(root, 'src/components/studio/BrandBrainWorkspace.tsx'), 'utf8')
  const stage2Src = fs.readFileSync(path.join(root, 'src/components/studio/Stage2ProductionModal.tsx'), 'utf8')
  const deckSrc = fs.readFileSync(path.join(root, 'src/components/studio/StrategyDeckPresenter.tsx'), 'utf8')
  const blancAgentSrc = fs.readFileSync(path.join(root, 'src/lib/blanc-agent.ts'), 'utf8')
  const verifierSrc = fs.readFileSync(path.join(root, 'src/lib/verification-agent.ts'), 'utf8')
  const dashSrc = fs.readFileSync(path.join(root, 'src/app/(dashboard)/dashboard/page.tsx'), 'utf8')
  const calSrc = fs.readFileSync(path.join(root, 'src/components/studio/StudioCalendarView.tsx'), 'utf8')

  // AUD-13: Brand-scoped mutators + keyed components in studio
  assert.match(studioSrc, /setStrategyDeckForBrand\(targetBrandId/, 'runStrategyBriefing must scope deck writes by targetBrandId')
  assert.match(studioSrc, /appendNiksMessageForBrand\(targetBrandId/, 'Async handlers must scope Live Feed writes by targetBrandId')
  assert.match(studioSrc, /<BrandBrainWorkspace\s+key=\{brand\.id\}/, 'BrandBrainWorkspace must be keyed by brand.id')
  assert.match(studioSrc, /<StrategyDeckPresenter\s+key=\{brand\.id\}/, 'StrategyDeckPresenter must be keyed by brand.id')

  // AUD-14: Blank Strategy Deck recovery + false-positive chat guard
  assert.match(studioSrc, /Build 6-Slide Strategy Presentation/, 'Strategy tab must render a recovery CTA when deck is null')
  assert.match(blancAgentSrc, /allToolsFailed && !anyWorkspaceMutation/, 'BLANC chat must refuse false-positive Done replies when tools failed')

  // AUD-16 & AUD-22d: Auto-Fix strict mode + zero static ISO 7368 placeholder leak
  assert.match(stage2Src, /AUTO_FIX_VERIFICATION:/, 'Stage 2 Auto-Fix must invoke strict deletion mode')
  assert.equal(/ISO 7368/.test(stage2Src), false, 'Stage2ProductionModal must not contain static ISO 7368 placeholder')
  assert.equal(/ISO 7368/.test(verifierSrc), false, 'verification-agent must not hardcode ISO 7368 example')

  // AUD-17 & AUD-20: Brand Brain timeout guard + Cancel resets saving
  assert.match(brainSrc, /loadSeqRef/, 'BrandBrainWorkspace must guard async loads with request sequence ref')
  assert.match(brainSrc, /setPendingConflict\(null\)\s*\n\s*setSaving\(false\)/, 'Conflict modal Cancel must reset saving state')

  // AUD-18: Verifier phantom-phrase grounding filter
  assert.match(verifierSrc, /existsInDraft/, 'Adversarial verifier must filter phantom tokens not present in draft text')

  // AUD-19: Dashboard uses native <a> / hard navigation while syncing so Server Actions never drop Click #1
  assert.match(dashSrc, /<a\s+href=\{`\/studio\?brandId=/, 'Dashboard must use native anchor href for reliable Click #1 navigation during sync')

  // AUD-22a & AUD-22b: YT Short label + Document View Slide 06
  assert.match(calSrc, /includes\('youtube'\) && post\.format === 'Reel' \? 'Short'/, 'YouTube Reels must display as Short')
  assert.match(deckSrc, /06\. Sign-Off, Channels/, 'Strategy Document View must include Slide 06')
})

test('round-3 hardening regressions (AUD-23..AUD-25): zero implicit brand archiving, allowlist catalog never bans verified products like Fluso, server-side deck persistence, frame-1 URL brand lock, and non-flashing Brain badge', () => {
  // AUD-24 (NEW-P1-1): Positive catalog allowlist containing "NEVER invent others" MUST NEVER ban verified products!
  const flusoRes = runDeterministicQC({
    platform: 'LinkedIn',
    format: 'Static',
    hook: 'Deploy Fluso and Enclave inside your private VPC.',
    caption: 'Prem Studio and Fluso give regulated engineering teams sovereign control.\n#SovereignAI #PremAI',
    avoidRules: [
      'Verified Product/Service Catalog (NEVER invent others): Enclave, Fluso, Prem Studio',
      'Never promise no hallucinations or on-device processing',
    ],
    coreProducts: ['Enclave', 'Fluso', 'Prem Studio'],
  })
  assert.equal(flusoRes.passed, true, `Verified product Fluso must NOT be flagged as banned guardrail: ${JSON.stringify(flusoRes.issues)}`)
  assert.equal(flusoRes.issues.some((i) => i.code === 'fact_mismatch'), false)

  // Still catches genuine banned phrase on the very next rule!
  const genuineBanRes = runDeterministicQC({
    platform: 'LinkedIn',
    format: 'Static',
    hook: 'Deploy Fluso with zero risk.',
    caption: 'Prem Studio promises on-device processing with #NoHallucinations.',
    avoidRules: [
      'Verified Product/Service Catalog (NEVER invent others): Enclave, Fluso, Prem Studio',
      'Never promise no hallucinations or on-device processing',
    ],
    coreProducts: ['Enclave', 'Fluso', 'Prem Studio'],
  })
  assert.equal(genuineBanRes.passed, false)
  assert.ok(genuineBanRes.issues.some((i) => i.code === 'fact_mismatch'))

  const root = process.cwd()
  const brandSyncSrc = fs.readFileSync(path.join(root, 'src/lib/sync/brandSync.ts'), 'utf8')
  const agencySrc = fs.readFileSync(path.join(root, 'src/actions/agencySuite.ts'), 'utf8')
  const studioSrc = fs.readFileSync(path.join(root, 'src/app/(dashboard)/studio/page.tsx'), 'utf8')
  const brainSrc = fs.readFileSync(path.join(root, 'src/components/studio/BrandBrainWorkspace.tsx'), 'utf8')
  const deckSrc = fs.readFileSync(path.join(root, 'src/components/studio/StrategyDeckPresenter.tsx'), 'utf8')

  // AUD-23 (NEW-P0-1): pushChanges must NEVER implicitly call archiveBrand()
  const pushChangesBlock = brandSyncSrc.slice(brandSyncSrc.indexOf('async function pushChanges'), brandSyncSrc.indexOf('async function saveWithMerge'))
  assert.equal(/await\s+archiveBrand\(/.test(pushChangesBlock), false, 'pushChanges must NEVER implicitly archive brands missing from a partial local snapshot')
  assert.match(brandSyncSrc, /export async function archiveBrandOnServer/, 'Explicit archiveBrandOnServer must exist for user-confirmed deletion only')

  // AUD-13 & AUD-14: Server-side brandId persistence + frame-1 URL brand lock + hydration timeout guard
  assert.match(agencySrc, /patchBrandDocumentFields\(brandId,/, 'generatePresentationStrategyAction must persist directly to brandId on the server')
  assert.match(studioSrc, /const effectiveBrandId = urlBrandParam/, 'Studio must lock brand selection to ?brandId= on render frame #1')
  assert.match(studioSrc, /const hydrateTimer = setTimeout/, 'Studio cloud hydration must have a timeout guard so loader never hangs indefinitely')

  // AUD-15: StrategyDeckPresenter must reconcile active pillars on render too
  assert.match(deckSrc, /const displayPillars = useMemo\(\(\) => reconcilePillarWeights/, 'StrategyDeckPresenter must reconcile active pillars to 100% on initial render')

  // AUD-25 (NEW-P2-1): BrandBrainWorkspace must show Syncing state while loading instead of flashing stale count
  assert.match(brainSrc, /loading \? 'Syncing Brand Brain\.\.\.'/, 'BrandBrainWorkspace badge must avoid flashing stale count before DB load finishes')
})

test('phase 2 visual studio & calm verification UX: HTML sanitizer blocks XSS, fal.ai 4-engine router selects optimal engine, Hybrid overlay renders cleanly, calm Verification bar collapsed by default, and P2 nits fixed', () => {
  // 1. Tier 1 HTML sanitizer blocks scripts, iframes, event handlers, and javascript: URLs while preserving clean artboard markup
  const dirty = '```html\n<div style="width:1080px;height:1350px" onclick="alert(1)"><script>steal()</script><iframe src="https://evil.test"></iframe><a href="javascript:alert(2)">Proof</a><p>Clean metric card</p></div>\n```'
  const clean = sanitizeArtboardHtml(dirty)
  assert.equal(/<script|<iframe|onclick=|javascript:/i.test(clean), false, `Sanitizer failed to strip XSS: ${clean}`)
  assert.match(clean, /Clean metric card/)

  // 2. Tier 2 fal.ai 4-Engine Auto-Router routes accurately by job type & respects manual overrides
  assert.equal(
    selectFalEngine({ industry: 'Mumbai QSR / Grilled Sandwiches', prompt: 'Macro melted cheese pull toastie' }),
    'flux-2-pro'
  )
  assert.equal(
    selectFalEngine({ industry: 'D2C Skincare', prompt: 'Place dropper bottle on wet slate studio shot', hasReferencePhotos: true }),
    'nano-banana-2.1'
  )
  assert.equal(
    selectFalEngine({ industry: 'B2B SaaS', prompt: 'Clean flat editorial vector illustration of private VPC' }),
    'recraft-v3'
  )
  assert.equal(
    selectFalEngine({ industry: 'Luxury Fashion', prompt: 'Surreal conceptual ad magazine cover poster' }),
    'gpt-image-2'
  )
  assert.equal(
    selectFalEngine({ requestedEngine: 'nano-banana-2.1', industry: 'B2B SaaS', prompt: 'Anything' }),
    'nano-banana-2.1'
  )

  const compiled = compileAntiSlopVisualPrompt({
    brandName: 'Sandwizzaa',
    industry: 'Mumbai QSR',
    subjectPrompt: 'Grilled masala toastie on cast iron',
    engine: 'flux-2-pro',
    preferTextFree: true,
  })
  assert.match(compiled, /ZERO embedded text/i)
  assert.match(compiled, /35mm editorial photography/i)

  // 3. Tier 3 Hybrid Photo + Code Overlay builds exact 1080x1350 composite markup
  const hybrid = buildHybridPhotoOverlayHtml({
    photoUrl: 'data:image/png;base64,iVBORw0KGgo=',
    brandName: 'Sandwizzaa',
    platform: 'Instagram',
    format: 'Static',
    headline: 'Hot off the grill.',
    subcopy: 'Mumbai masala chutney and molten cheddar.',
    aspect: '4:5',
  })
  assert.equal(hybrid.width, 1080)
  assert.equal(hybrid.height, 1350)
  assert.match(hybrid.html, /SANDWIZZAA/)
  assert.match(hybrid.html, /Hot off the grill\./)

  // 4. Comparison Split 3-line top headline wrap prevents trailing word clipping ("like")
  const splitSvg = Buffer.from(
    renderEditorialVisualSvgDataUrl({
      brandName: 'Sandwizzaa',
      platform: 'Instagram',
      format: 'Static',
      headline: 'Cold sandwich vs. grilled now: what your lunch actually looks like',
      subcopy: 'Soggy desk sandwich vs Ours is grilled fresh with molten cheese.',
      layout: 'comparison_split',
      theme: 'black',
    }).replace('data:image/svg+xml;base64,', ''),
    'base64'
  ).toString('utf8')
  assert.match(splitSvg, /like/, 'Comparison Split top headline must wrap cleanly without clipping final word "like"')

  // 5. Calm Verification UI (collapsed by default, no screaming red stack trace) + native <- Brands link
  const root = process.cwd()
  const stage2Src = fs.readFileSync(path.join(root, 'src/components/studio/Stage2ProductionModal.tsx'), 'utf8')
  const studioSrc = fs.readFileSync(path.join(root, 'src/app/(dashboard)/studio/page.tsx'), 'utf8')
  assert.match(stage2Src, /useState\(false\).*\n.*newReelUrl|showVerificationDetails, setShowVerificationDetails\] = useState\(false\)/, 'Verification details must start collapsed')
  assert.equal(/Adversarial Verification Gate/.test(stage2Src), false, 'Noisy all-caps Verification Gate box header should be replaced by calm 1-row bar')
  assert.match(stage2Src, /Code Artboard/, 'Stage 2 modal must expose Tier 1 Code Artboard tab')
  assert.match(stage2Src, /AI Photo \(fal\.ai\)/, 'Stage 2 modal must expose Tier 2 fal.ai tab')
  assert.match(stage2Src, /Real Photo \/ Hybrid/, 'Stage 2 modal must expose Tier 3 Real Photo / Hybrid tab')
  assert.match(studioSrc, /<a\s+href="\/dashboard"/, 'Studio <- Brands link must use native anchor href so Guided Setup never drops navigation')
})

test('round-4 final launch polish regressions (AUD-26..AUD-33): true PNG export + proxy allowlist, verification loopholes closed, sequential Stage 2 + mutually exclusive counts, canonical brand domain guard, and UI polish', () => {
  // AUD-29: Canonical Brand Domain Guard flags lookalike mutated brand domain (prem-ai.com vs premai.io)
  const mutatedDomainRes = runDeterministicQC({
    platform: 'X',
    format: 'Text',
    brandName: 'PremAI',
    canonicalWebsite: 'https://premai.io',
    hook: 'Deploy sovereign models with Enclave.',
    caption: 'Run encrypted GPU inference today at https://prem-ai.com/enclave #SovereignAI',
  })
  assert.equal(mutatedDomainRes.passed, false, 'Mutated lookalike domain prem-ai.com MUST be blocked when canonical website is premai.io')
  assert.ok(
    mutatedDomainRes.issues.some((i) => i.code === 'fact_mismatch' && /prem-ai\.com/i.test(i.message) && /premai\.io/i.test(i.message)),
    `Expected canonical domain mismatch issue, got: ${JSON.stringify(mutatedDomainRes.issues)}`
  )

  // Canonical website & subpaths MUST pass cleanly
  const validDomainRes = runDeterministicQC({
    platform: 'X',
    format: 'Text',
    brandName: 'PremAI',
    canonicalWebsite: 'https://premai.io',
    hook: 'Deploy sovereign models with Enclave.',
    caption: 'Run encrypted GPU inference inside your VPC at premai.io/enclave #SovereignAI',
  })
  assert.equal(validDomainRes.passed, true, `Canonical domain premai.io/enclave must pass: ${JSON.stringify(validDomainRes.issues)}`)

  const root = process.cwd()
  const proxySrc = fs.readFileSync(path.join(root, 'src/app/api/proxy-image/route.ts'), 'utf8')
  const previewSrc = fs.readFileSync(path.join(root, 'src/components/studio/CodeArtboardPreview.tsx'), 'utf8')
  const approvalsSrc = fs.readFileSync(path.join(root, 'src/components/studio/TodayApprovalsView.tsx'), 'utf8')
  const stage2Src = fs.readFileSync(path.join(root, 'src/components/studio/Stage2ProductionModal.tsx'), 'utf8')
  const calSrc = fs.readFileSync(path.join(root, 'src/components/studio/StudioCalendarView.tsx'), 'utf8')
  const studioSrc = fs.readFileSync(path.join(root, 'src/app/(dashboard)/studio/page.tsx'), 'utf8')
  const agencySrc = fs.readFileSync(path.join(root, 'src/actions/agencySuite.ts'), 'utf8')
  const deckSrc = fs.readFileSync(path.join(root, 'src/components/studio/StrategyDeckPresenter.tsx'), 'utf8')
  const brain3dSrc = fs.readFileSync(path.join(root, 'src/components/studio/CorticalBrain3D.tsx'), 'utf8')
  const brainWsSrc = fs.readFileSync(path.join(root, 'src/components/studio/BrandBrainWorkspace.tsx'), 'utf8')
  const dashSrc = fs.readFileSync(path.join(root, 'src/app/(dashboard)/dashboard/page.tsx'), 'utf8')

  // AUD-26: True 2x raster PNG export via html2canvas + authenticated /api/proxy-image allowlist
  assert.match(proxySrc, /requireAuth/, '/api/proxy-image must require authentication')
  assert.match(proxySrc, /fal\.media/, '/api/proxy-image must allowlist fal.media hosts')
  assert.match(previewSrc, /import\('html2canvas'\)/, 'CodeArtboardPreview must use html2canvas for true raster PNG export')
  assert.match(previewSrc, /\/api\/proxy-image\?url=/, 'CodeArtboardPreview must proxy cross-origin images before canvas export')
  assert.equal(/\.html`/.test(previewSrc), false, 'CodeArtboardPreview must NOT silently fall back to downloading .html files')

  // AUD-27: Verification governance loopholes closed + Escape key + aligned count
  assert.match(approvalsSrc, /item\.blockedByVerification/, 'TodayApprovalsView must gate Approve behind blockedByVerification')
  assert.match(approvalsSrc, /Open To Fix/, 'TodayApprovalsView must render Open To Fix CTA for unverified posts')
  assert.match(approvalsSrc, /line-clamp-2/, 'TodayApprovalsView must cleanly clamp detail snippets')
  assert.match(stage2Src, /markVerificationStale/, 'Stage2ProductionModal must persist stale verification state on manual edits')
  assert.match(stage2Src, /getVerificationLabel/, 'Stage2ProductionModal must render canonical verification status labels')
  assert.match(stage2Src, /e\.key === 'Escape'/, 'Stage2ProductionModal must close on Escape key')
  assert.match(calSrc, /e\.key === 'Escape'/, 'StudioCalendarView Stage 1 popup must close on Escape key')

  // AUD-28: Sequential Stage 2 batch + 75s timeout + mutually exclusive counts + channel-aware copy
  assert.match(studioSrc, /75000/, 'Stage 2 production timeout must be bumped to 75000ms')
  assert.match(calSrc, /const readyStage2Count/, 'StudioCalendarView must compute mutually exclusive ready/failed/queued counts')
  assert.match(calSrc, /const hasReelsInCalendar/, 'StudioCalendarView batch copy must be channel-aware for Reels')
  assert.match(calSrc, /cell\.posts\.length > 1/, 'Calendar date cells must omit stray count badge when only 1 post is scheduled')

  // AUD-29: Concise default CTA + deck-bound platform formats
  assert.match(agencySrc, /function buildConciseDefaultCta/, 'agencySuite must synthesize concise CTA instead of leaking raw onboarding goals')
  assert.match(agencySrc, /function coerceFormatToDeckPlatform/, 'agencySuite must respect deck.platforms allowed formats')

  // AUD-30..33: UI polish regressions
  assert.match(studioSrc, /sticky top-0 h-screen overflow-y-auto/, 'Studio left rail must stay sticky during long Document View scrolls')
  assert.match(deckSrc, /title: 'Positioning'/, 'Strategy slide tabs must use concise non-truncating titles')
  assert.match(brain3dSrc, /bg-emerald-400/, 'CorticalBrain3D legend must show colored swatches')
  assert.match(brainWsSrc, /Rule Polarity/, 'BrandBrainWorkspace must label Polarity and Kind dropdowns')
  assert.match(dashSrc, /Loading workspace name/, 'Dashboard must show skeleton instead of flashing BLANC WORKSPACE before sync')
})

test('round-5 founder live-test regressions (AUD-34..AUD-38): OAuth brandId preservation, fal.ai /edit ref routing, launch calendar rebuild + drawer deck rendering, PPTX normAutofit + sync Google Slides, and Calendar-first home + Chats sidebar', () => {
  const root = process.cwd()
  const metaConnectSrc = fs.readFileSync(path.join(root, 'src/app/api/auth/meta/connect/route.ts'), 'utf8')
  const metaCallbackSrc = fs.readFileSync(path.join(root, 'src/app/api/auth/meta/callback/route.ts'), 'utf8')
  const liConnectSrc = fs.readFileSync(path.join(root, 'src/app/api/auth/linkedin/connect/route.ts'), 'utf8')
  const liCallbackSrc = fs.readFileSync(path.join(root, 'src/app/api/auth/linkedin/callback/route.ts'), 'utf8')
  const connSrc = fs.readFileSync(path.join(root, 'src/components/studio/ConnectorsMcpView.tsx'), 'utf8')
  const falSrc = fs.readFileSync(path.join(root, 'src/lib/fal-visual-router.ts'), 'utf8')
  const stage2Src = fs.readFileSync(path.join(root, 'src/components/studio/Stage2ProductionModal.tsx'), 'utf8')
  const agentSrc = fs.readFileSync(path.join(root, 'src/lib/blanc-agent.ts'), 'utf8')
  const pptxSrc = fs.readFileSync(path.join(root, 'src/lib/pptx-exporter.ts'), 'utf8')
  const deckSrc = fs.readFileSync(path.join(root, 'src/components/studio/StrategyDeckPresenter.tsx'), 'utf8')
  const studioSrc = fs.readFileSync(path.join(root, 'src/app/(dashboard)/studio/page.tsx'), 'utf8')
  const brandStoreSrc = fs.readFileSync(path.join(root, 'src/stores/brand.ts'), 'utf8')

  // AUD-34: Meta & LinkedIn OAuth preserve brandId via cookie + ConnectorsMcpView flushes sync + Studio strips stale kickoff
  assert.match(metaConnectSrc, /blanc_oauth_brand_id/, 'Meta OAuth connect must save brandId cookie')
  assert.match(metaCallbackSrc, /blanc_oauth_brand_id/, 'Meta OAuth callback must restore brandId in redirect URL')
  assert.match(liConnectSrc, /blanc_oauth_brand_id/, 'LinkedIn OAuth connect must save brandId cookie')
  assert.match(liCallbackSrc, /blanc_oauth_brand_id/, 'LinkedIn OAuth callback must restore brandId in redirect URL')
  assert.match(connSrc, /flushBrandSync/, 'ConnectorsMcpView must flush Cloud DB sync before OAuth redirect')
  assert.match(connSrc, /\?brandId=\$\{encodeURIComponent\(brandId\)\}/, 'ConnectorsMcpView must pass brandId to OAuth connect URL')
  assert.match(studioSrc, /sp\.delete\('kickoff'\)/, 'Studio must strip stale ?kickoff= param so reloads never reset to Strategy Fork')
  assert.match(studioSrc, /const returningFromOAuth/, 'Studio must stay in live stage when returning from Meta/LinkedIn OAuth')

  // AUD-35: fal.ai routes reference-backed jobs to real /edit endpoints + Stage 2 includes styleScreenshots + visible thumbnail strip
  assert.match(falSrc, /google\/nano-banana-2\.1\/edit/, 'fal-visual-router must call google/nano-banana-2.1/edit for reference images')
  assert.match(falSrc, /fal-ai\/flux-2-pro\/edit/, 'fal-visual-router must call fal-ai/flux-2-pro/edit for reference images')
  assert.equal(
    selectFalEngine({ industry: 'B2B SaaS & Tech', prompt: 'Clean modern launch visual', hasReferencePhotos: true }),
    'nano-banana-2.1',
    'Auto router must pick reference-capable nano-banana-2 when reference images are attached'
  )
  assert.match(stage2Src, /visualKit\?\.styleScreenshots/, 'Stage2ProductionModal must attach visualKit.styleScreenshots to fal.ai')
  assert.match(stage2Src, /References \(\{attachedFalRefs\.length\}\/6\)/, 'Stage2ProductionModal must render live reference thumbnail strip in fal.ai tab')

  // AUD-36: BLANC agent supports replace_all calendar rebuild + guards create_presentation + Chat Drawer renders PresentationPreviewCard
  assert.match(agentSrc, /act === 'replace_all'/, 'blanc-agent must support replace_all calendar rebuilds for launch sequences')
  assert.match(agentSrc, /const explicitlyAskedForDeck/, 'blanc-agent must guard create_presentation unless user explicitly requested a deck')
  const drawerIdx = studioSrc.indexOf('SLIDE-OVER BLANC DRAWER')
  assert.ok(drawerIdx > 0 && studioSrc.slice(drawerIdx).includes('<ChatMessageBubble'), 'Slide-over Chat Drawer must render shared ChatMessageBubble (which includes PresentationPreviewCard)')

  // AUD-37: PPTX has normAutofit + clampCopy + Google Slides popup opens synchronously before await
  assert.match(pptxSrc, /<a:normAutofit\/>/, 'PPTX shapes must include <a:normAutofit/> to prevent text box overflow')
  assert.match(pptxSrc, /function clampCopy/, 'PPTX exporter must clamp long strings cleanly')
  assert.match(deckSrc, /const slidesPopup =\s*\n\s*format === 'slides' \? window\.open/, 'Google Slides popup must open synchronously in click gesture')

  // AUD-38: Calendar-first live home + persisted chatThreads + left-rail Chats section under Onboarding
  assert.match(brandStoreSrc, /export interface BrandChatThread/, 'brand store must define persisted BrandChatThread')
  assert.match(studioSrc, /return 'calendar'/, 'Live workspace default tab must be calendar (not chat wall)')
  assert.match(studioSrc, /Dedicated Multi-Thread Chats Section/, 'Left rail must render Chats section with + New button under Onboarding')
})

test('round-6 CMO & P0 trust-breaker regressions (AUD-39..AUD-45): XML tool_call fallback execution, Calendar sync integrity, hydration/theme/bfcache fixes, zero visual taxonomy leaks, distinct Comparison Split slots, and calm non-10/10 states', () => {
  // AUD-44: Zero internal taxonomy on rendered SVG & Hybrid graphics + zero headline duplication in Comparison Split
  const slideSvg = Buffer.from(
    renderEditorialVisualSvgDataUrl({
      brandName: 'PremAI',
      platform: 'LinkedIn',
      format: 'Static',
      pillar: 'Real Use Cases, Real Results [SCREEN RECORDING/STATIC PROOF CARD]',
      bucketName: 'Customer Workflow Snippets [SCREEN RECORDING/STATIC PROOF CARD]',
      headline: 'Deploy private inference inside your VPC',
      subcopy: 'Cloud APIs expose regulated prompts. PremAI runs inside your own VPC.',
      layout: 'carousel_cover',
      theme: 'black',
    }).replace('data:image/svg+xml;base64,', ''),
    'base64'
  ).toString('utf8')
  assert.equal(/SCREEN RECORDING|LINKEDIN · STATIC|INSTAGRAM · STATIC/i.test(slideSvg), false, 'Rendered SVG must NEVER leak internal format/platform taxonomy')

  const splitSvg = Buffer.from(
    renderEditorialVisualSvgDataUrl({
      brandName: 'Sandwizzaa',
      platform: 'Instagram',
      format: 'Static',
      pillar: 'Hot Off The Grill',
      headline: 'Same time. Two sandwiches. One hot, one not.',
      subcopy: 'Same time. Two sandwiches. One hot, one not.',
      layout: 'comparison_split',
      theme: 'black',
    }).replace('data:image/svg+xml;base64,', ''),
    'base64'
  ).toString('utf8')
  const headlineOccurrences = (splitSvg.match(/Same time\./g) || []).length
  assert.equal(headlineOccurrences, 1, 'Comparison Split must NEVER duplicate the top headline inside the left column')
  assert.equal(/INSTAGRAM · STATIC/i.test(splitSvg), false, 'Comparison Split footer must NOT stamp INSTAGRAM · STATIC')

  const hybrid = buildHybridPhotoOverlayHtml({
    photoUrl: 'data:image/png;base64,iVBORw0KGgo=',
    brandName: 'Sandwizzaa',
    platform: 'Instagram',
    format: 'Static',
    pillar: 'Fresh Off The Grill [STATIC]',
    headline: 'Molten cheddar on toasted masala bread.',
    subcopy: 'Grilled fresh to order.',
    aspect: '4:5',
  })
  assert.equal(/INSTAGRAM · STATIC|\[STATIC\]/i.test(hybrid.html), false, 'Hybrid Photo Overlay must NEVER stamp INSTAGRAM · STATIC or bracketed tags')

  const root = process.cwd()
  const agentSrc = fs.readFileSync(path.join(root, 'src/lib/blanc-agent.ts'), 'utf8')
  const syncSrc = fs.readFileSync(path.join(root, 'src/lib/sync/brandSync.ts'), 'utf8')
  const studioSrc = fs.readFileSync(path.join(root, 'src/app/(dashboard)/studio/page.tsx'), 'utf8')
  const dashSrc = fs.readFileSync(path.join(root, 'src/app/(dashboard)/dashboard/page.tsx'), 'utf8')
  const cssSrc = fs.readFileSync(path.join(root, 'src/app/globals.css'), 'utf8')
  const connSrc = fs.readFileSync(path.join(root, 'src/components/studio/ConnectorsMcpView.tsx'), 'utf8')
  const specSrc = fs.readFileSync(path.join(root, 'src/lib/specialist-agents.ts'), 'utf8')
  const stage2Src = fs.readFileSync(path.join(root, 'src/components/studio/Stage2ProductionModal.tsx'), 'utf8')
  const cardSrc = fs.readFileSync(path.join(root, 'src/components/studio/PresentationPreviewCard.tsx'), 'utf8')

  // AUD-39: XML <tool_call> fallback parser & stripper (shared across blanc-agent and agent-runtime)
  assert.match(agentSrc, /parseInlineXmlToolCalls/, 'blanc-agent must parse inline XML <tool_call> payloads from Qwen')
  assert.match(agentSrc, /stripToolCallXml/, 'blanc-agent must strip any raw <tool_call> XML before replying')

  // AUD-40: Deep-cloned sync snapshots + drained flush loop + fresh store reads in handleSendChat
  assert.match(syncSrc, /while \(latest\)/, 'brandSync flush must drain queued snapshots sequentially')
  assert.match(syncSrc, /JSON\.parse\(json\)/, 'brandSync must deep-clone synced snapshots to prevent reference mutation')
  assert.match(studioSrc, /const freshBrand = useBrandStore\.getState\(\)\.brands\[targetBrandId\]/, 'handleSendChat must read live Zustand brand state')

  // AUD-41..43: Direct Dashboard nav + Studio persist hydration guard + theme contrast + bfcache reset
  assert.match(dashSrc, /window\.location\.assign\(targetUrl\)/, 'Dashboard must use direct navigation so Click #1 never drops')
  assert.match(studioSrc, /useBrandStore\.persist\.onFinishHydration/, 'Studio must wait for persist hydration before showing No brand selected')
  assert.match(cssSrc, /--studio-accent-ink:/, 'globals.css must define explicit --studio-accent-ink token')
  assert.match(cssSrc, /\[data-studio-theme='white'\] \[data-studio-active='true'\]/, 'globals.css must enforce active pill contrast in Pure White mode')
  assert.match(connSrc, /window\.addEventListener\('pageshow'/, 'ConnectorsMcpView must reset OAuth busy state on pageshow bfcache Back')

  // AUD-44..45: One Post = One Product Wedge + calm non-10/10 badges + Run Now timeout
  assert.match(specSrc, /ONE POST = ONE PRODUCT WEDGE, ONE TENSION/, 'Copywriter prompt must enforce One Post = One Product Wedge')
  assert.equal(/Verified \(\$\{post\.qcScore/.test(stage2Src), false, 'Stage2ProductionModal must use calm Verified badge without self-awarded 10/10 score')
  assert.equal(/Craft \{deck\.audit\.score\}\/10/.test(cardSrc), false, 'PresentationPreviewCard must use calm Executive Deck label without self-awarded 10/10 score')
  assert.match(studioSrc, /userEditedCaptionInFlight/, 'Background Stage 2 completion must not overwrite in-progress manual caption edits')
  assert.match(studioSrc, /setTimeout\(resolve, 35000\)/, 'Schedules Run Now must have a timeout guard so it never sticks on Running...')
})

test('round-7 root-cause hardening regressions (AUD-46..AUD-54): per-brand OAuth isolation, shared XML tool parser, brand-scoped async writes, Supabase Storage uploads, light-mode contrast tokens, unified ChatMessageBubble, and legacy V1 redirects', () => {
  // AUD-46: Runtime check for strict per-brand OAuth cookie isolation
  const metaBrandA = getBrandOAuthCookieName('meta', 'brand_alpha_1')
  const metaBrandB = getBrandOAuthCookieName('meta', 'brand_beta_2')
  const liBrandA = getBrandOAuthCookieName('linkedin', 'brand_alpha_1')
  assert.notEqual(metaBrandA, metaBrandB, 'Meta OAuth cookies MUST be isolated per brandId')
  assert.notEqual(metaBrandA, liBrandA, 'Meta and LinkedIn OAuth cookies MUST be separate')
  assert.equal(getBrandOAuthCookieName('meta', null), null, 'Missing brandId must never fall back to a shared global OAuth cookie')

  // AUD-47: Runtime check for shared <tool_call> XML fallback parser & stripper
  const parsedCalls = parseInlineXmlToolCalls(
    'Thinking...\n<tool_call>{"name":"manage_calendar_posts","arguments":{"action":"replace_all","posts":[{"topic":"Launch Day"}]}}</tool_call>\nDone.'
  )
  assert.equal(parsedCalls.length, 1, 'parseInlineXmlToolCalls must extract XML tool call payloads')
  assert.equal(parsedCalls[0].function.name, 'manage_calendar_posts')
  const stripped = stripToolCallXml('Ready.<tool_call>{"name":"foo","arguments":{}}</tool_call> All set.')
  assert.equal(stripped.includes('<tool_call>'), false, 'stripToolCallXml must remove raw <tool_call> XML')

  const root = process.cwd()
  const runtimeSrc = fs.readFileSync(path.join(root, 'src/lib/agent-runtime.ts'), 'utf8')
  const publishSrc = fs.readFileSync(path.join(root, 'src/app/api/publish/route.ts'), 'utf8')
  const metaStatusSrc = fs.readFileSync(path.join(root, 'src/app/api/auth/meta/status/route.ts'), 'utf8')
  const liStatusSrc = fs.readFileSync(path.join(root, 'src/app/api/auth/linkedin/status/route.ts'), 'utf8')
  const connSrc = fs.readFileSync(path.join(root, 'src/components/studio/ConnectorsMcpView.tsx'), 'utf8')
  const uploadApiSrc = fs.readFileSync(path.join(root, 'src/app/api/media/upload/route.ts'), 'utf8')
  const kitSrc = fs.readFileSync(path.join(root, 'src/components/studio/VisualKitStage.tsx'), 'utf8')
  const stage2Src = fs.readFileSync(path.join(root, 'src/components/studio/Stage2ProductionModal.tsx'), 'utf8')
  const studioSrc = fs.readFileSync(path.join(root, 'src/app/(dashboard)/studio/page.tsx'), 'utf8')
  const cssSrc = fs.readFileSync(path.join(root, 'src/app/globals.css'), 'utf8')
  const importModalSrc = fs.readFileSync(path.join(root, 'src/components/studio/BrandMemoryImportModal.tsx'), 'utf8')
  const chatBubbleSrc = fs.readFileSync(path.join(root, 'src/components/studio/ChatMessageBubble.tsx'), 'utf8')
  const perfSrc = fs.readFileSync(path.join(root, 'src/components/studio/StudioPerformanceView.tsx'), 'utf8')

  // AUD-46 & AUD-52: Authenticated per-brand publish & status + honest X connector state
  assert.match(publishSrc, /checkBrandAccess\(brandId, 'publish'\)/, '/api/publish must require publish permission for the brand')
  assert.match(publishSrc, /getConnection\(brandId, provider, req\)/, '/api/publish must read the connection of exactly this brand')
  assert.match(metaStatusSrc, /connectionStatus\(req, 'meta'\)/, 'Meta status API must be per brand')
  assert.match(liStatusSrc, /connectionStatus\(req, 'linkedin'\)/, 'LinkedIn status API must be per brand')
  assert.match(connSrc, /\/api\/auth\/meta\/status\?brandId=/, 'ConnectorsMcpView must scope Meta status check to brandId')
  assert.match(connSrc, /Not Available Yet/, 'ConnectorsMcpView must show an honest unavailable state for X instead of a fake toggle')
  assert.match(studioSrc, /runPublishAttempt\(/, 'Studio publish handler must go through the shared publish attempt')

  // AUD-47: Secondary agent runtime also uses shared XML parser
  assert.match(runtimeSrc, /parseInlineXmlToolCalls/, 'agent-runtime must use shared parseInlineXmlToolCalls fallback')
  assert.match(runtimeSrc, /stripToolCallXml/, 'agent-runtime must strip XML tool_call blocks from final text')

  // AUD-48 & AUD-51: Brand-scoped async mutators + client timeout guards
  assert.match(studioSrc, /setTrendRadarForBrand\(\s*targetBrandId/, 'handleRunTrendScan must write trendRadar scoped to targetBrandId')
  assert.match(studioSrc, /setCalendarExpandedToMonthForBrand\(\s*targetBrandId/, 'handleExpandFullMonth must write expanded flag scoped to targetBrandId')
  assert.match(studioSrc, /setSchedulesForBrand\(\s*targetBrandId/, 'handleRunScheduleNow must write schedules scoped to targetBrandId')
  assert.match(studioSrc, /withClientTimeout\(/, 'Studio async actions must use withClientTimeout guard')
  assert.match(stage2Src, /withClientTimeout\(/, 'Stage2ProductionModal visual actions must use withClientTimeout guard')

  // AUD-49: Supabase Storage upload API + media helper wired in VisualKitStage & Stage2ProductionModal
  assert.match(uploadApiSrc, /requireAuth\(/, '/api/media/upload must require authentication')
  assert.match(uploadApiSrc, /brand-media/, '/api/media/upload must upload to brand-media storage bucket')
  assert.match(kitSrc, /compressAndUploadBrandImage/, 'VisualKitStage must upload images via compressAndUploadBrandImage')
  assert.match(stage2Src, /compressAndUploadBrandImage/, 'Stage2ProductionModal must upload photos/refs via compressAndUploadBrandImage')

  // AUD-50: Pure White theme semantic alert tokens & zero hardcoded dark BrandMemoryImportModal
  assert.match(cssSrc, /--studio-warn-ink:/, 'globals.css must define --studio-warn-ink for light/dark readability')
  assert.match(cssSrc, /--studio-ok-ink:/, 'globals.css must define --studio-ok-ink for light/dark readability')
  assert.equal(importModalSrc.includes('bg-[#0A0A0A]'), false, 'BrandMemoryImportModal must use CSS theme tokens instead of hardcoded bg-[#0A0A0A]')
  assert.equal(/text-amber-200|text-amber-300/.test(stage2Src), false, 'Stage2ProductionModal must not use dark-only text-amber-200/300 classes')

  // AUD-53: Legacy V1 routes cleanly redirect into V2 Studio / Onboarding
  for (const route of ['analytics', 'calendar', 'performance', 'settings', 'strategy', 'trends', 'workspace', 'onboarding']) {
    const pageSrc = fs.readFileSync(path.join(root, 'src/app/(dashboard)', route, 'page.tsx'), 'utf8')
    assert.match(pageSrc, /redirect\('\/(studio|onboarding\/v2)/, `Legacy route /${route} must cleanly redirect into V2`)
  }

  // AUD-54: Shared ChatMessageBubble + zero remaining /10 self-grades in Performance View
  assert.match(chatBubbleSrc, /<PresentationPreviewCard/, 'Shared ChatMessageBubble must render PresentationPreviewCard')
  assert.equal(/\/10/.test(perfSrc), false, 'StudioPerformanceView must not display self-awarded /10 scores')
})
