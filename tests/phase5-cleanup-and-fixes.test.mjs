import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const { computeLiveCalendarStats } = await import('../src/lib/calendar-stats.ts')
const { imageProfile } = await import('../src/lib/image-profile.ts')
const { postDesign } = await import('../src/lib/post-design.ts')
const { GET: getInbox } = await import('../src/app/api/inbox/route.ts')

test('Phase 5: Guided Setup goes Strategy Fork -> Strategy Deck -> Calendar without 03. Logo & Visual Kit, and Brand Settings keeps logo editing', () => {
  const studioSrc = fs.readFileSync('src/app/(dashboard)/studio/page.tsx', 'utf8')
  assert.doesNotMatch(studioSrc, /03\. Logo & Visual Kit/)
  assert.match(studioSrc, /01\. Strategy Fork/)
  assert.match(studioSrc, /02\. Strategy Deck/)
  assert.match(studioSrc, /03\. Calendar/)
  assert.match(studioSrc, /brand\.onboardingStage === 'visual_kit' \? 'calendar'/)

  const settingsSrc = fs.readFileSync('src/components/studio/StudioSettingsView.tsx', 'utf8')
  assert.match(settingsSrc, /BrandKitEditor/, 'Brand Settings must keep logo upload & visual kit editing reachable')
  assert.match(settingsSrc, /brand-settings-visual-kit/)

  // Step 5 logo, colours, and font flow directly into imageProfile and postDesign
  const kit = {
    logoName: 'bakery.svg',
    logoDataUrl: 'data:image/svg+xml;utf8,<svg/>',
    font: 'Fraunces',
    colours: [
      { hex: '#FAF4EA', job: 'background' },
      { hex: '#9C4221', job: 'accent' },
      { hex: '#231B15', job: 'text' },
    ],
    productShots: [],
    styleScreenshots: [{ id: 'ref_1', name: 'ref.png', dataUrl: 'https://example.com/ref.png' }],
    directionMode: 'hunt',
  }
  const profile = imageProfile({ name: 'Audit Bakery', industry: 'Bakery' }, kit)
  assert.equal(profile.font, 'Fraunces')
  assert.equal(profile.palette.background, '#FAF4EA')
  assert.equal(profile.palette.accent, '#9C4221')
  assert.equal(profile.palette.ink, '#231B15')
  assert.equal(profile.logos[0], kit.logoDataUrl)

  const design = postDesign(
    { brandInfo: { name: 'Audit Bakery', industry: 'Bakery' }, visualKit: kit },
    { id: 'p1', date: '2026-12-10', platform: 'Instagram', format: 'Static', pillar: 'Craft', topic: 'Sourdough' },
  )
  assert.equal(design.font, 'Fraunces')
  assert.equal(design.logo, kit.logoDataUrl)
  assert.equal(design.palette.accent, '#9C4221')
})

test('Phase 5: Offers UI is retired while keeping DB data; onboarding products stay source of truth', () => {
  const offersPage = fs.readFileSync('src/app/(dashboard)/offers/page.tsx', 'utf8')
  assert.match(offersPage, /router\.replace/)
  assert.doesNotMatch(offersPage, /OfferImportPanel/)

  const sidebar = fs.readFileSync('src/components/layout/Sidebar.tsx', 'utf8')
  assert.doesNotMatch(sidebar, /href: '\/offers'/)

  const inboxView = fs.readFileSync('src/components/studio/InboxView.tsx', 'utf8')
  assert.doesNotMatch(inboxView, /Open Offer card/)

  const fyi = fs.readFileSync('src/components/studio/AgentFyi.tsx', 'utf8')
  assert.doesNotMatch(fyi, /href="\/offers"/)
})

test('Phase 5: Internal jargon is stripped from user-facing screens while Brand Brain 3D, Slack/MCP, Inbox, Boosts, Billing, and Schedules stay', () => {
  const uiFiles = [
    'src/app/(dashboard)/studio/page.tsx',
    'src/app/(dashboard)/dashboard/page.tsx',
    'src/components/studio/StudioSettingsView.tsx',
    'src/components/studio/TodayApprovalsView.tsx',
    'src/components/studio/StudioPerformanceView.tsx',
    'src/components/studio/StrategyForkStage.tsx',
    'src/components/studio/StrategyDeckPresenter.tsx',
    'src/components/studio/VisualKitStage.tsx',
  ]
  const bannedUi = [
    'BLANC Autonomous OS',
    'Zero auto-approvals · 3D Brain Active',
    'Agency OS',
    'Cloud Saved',
    'Syncing Cloud DB...',
    'Loading your saved brands from cloud database...',
    'Scaleway Primary',
    'OpenAI Fallback',
    'Nano Banana',
    'FLUX.2 Pro',
    'Planner, Copywriter, Art Director, and QC Gate',
    'QC Gate Passed',
  ]
  for (const file of uiFiles) {
    const content = fs.readFileSync(file, 'utf8')
    for (const phrase of bannedUi) {
      assert.equal(content.includes(phrase), false, `${file} must not contain jargon "${phrase}"`)
    }
  }

  // Verify kept features remain intact
  const brainSrc = fs.readFileSync('src/components/studio/BrandBrainWorkspace.tsx', 'utf8')
  assert.match(brainSrc, /CorticalBrain3D/, 'Brand Brain must keep the 3D view')

  const connectorsSrc = fs.readFileSync('src/components/studio/ConnectorsMcpView.tsx', 'utf8')
  assert.match(connectorsSrc, /Slack/i)
  assert.match(connectorsSrc, /MCP/i)

  const studioSrc = fs.readFileSync('src/app/(dashboard)/studio/page.tsx', 'utf8')
  assert.match(studioSrc, /label: 'Inbox'/)
  assert.match(studioSrc, /label: 'Boosts'/)
  assert.match(studioSrc, /label: 'Billing'/)
  assert.match(studioSrc, /label: 'Schedules'/)
})

test('Phase 5: Today & Queue and Performance share one live calendar state function and ignore deleted ideas', () => {
  const calendar = [
    { id: 'p_keep_1', date: '2026-12-01', platform: 'Instagram', format: 'Static', pillar: 'Proof', topic: 'Live post 1', stage1Approved: true, stage2Ready: true, outerCaption: 'Caption 1' },
    { id: 'p_keep_2', date: '2026-12-03', platform: 'LinkedIn', format: 'Text', pillar: 'Craft', topic: 'Live post 2', stage1Approved: true, stage2Ready: true, outerCaption: 'Caption 2', publishStatus: 'published' },
  ]
  const tasksWithDeletedOrphan = [
    { id: 't1', status: 'needs_review', linkedPostId: 'p_keep_1', payload: { postId: 'p_keep_1' } },
    { id: 't2', status: 'approved', linkedPostId: 'p_keep_2', payload: { postId: 'p_keep_2' } },
    { id: 't_deleted', status: 'needs_review', linkedPostId: 'p_deleted_idea', payload: { postId: 'p_deleted_idea' } },
  ]
  const stats = computeLiveCalendarStats(calendar, tasksWithDeletedOrphan, 'Software')
  assert.equal(stats.totalPosts, 2, 'Deleted idea task must not inflate totalPosts')
  assert.equal(stats.approvedCount, 1)
  assert.equal(stats.unapprovedCount, 1)
  assert.equal(stats.publishedCount, 1)
  assert.equal(stats.liveTasks.some(t => t.id === 't_deleted'), false)
})

test('Phase 5: /api/inbox returns 200 (never 404 noise) when disabled, and Inbox/Boosts render clear empty states', async () => {
  const prev = process.env.INBOX_ENABLED
  delete process.env.INBOX_ENABLED
  try {
    const res = await getInbox(new Request('http://localhost/api/inbox?brandId=brand_1&mode=capability'))
    assert.equal(res.status, 200, 'Disabled /api/inbox must return 200 instead of 404 noise')
    const data = await res.json()
    assert.equal(data.enabled, false)
  } finally {
    if (prev !== undefined) process.env.INBOX_ENABLED = prev
  }

  const inboxSrc = fs.readFileSync('src/components/studio/InboxView.tsx', 'utf8')
  assert.match(inboxSrc, /Connect Instagram to see replies here\./)
  const boostsSrc = fs.readFileSync('src/components/studio/BoostsView.tsx', 'utf8')
  assert.match(boostsSrc, /boosts-empty-state/)
})
