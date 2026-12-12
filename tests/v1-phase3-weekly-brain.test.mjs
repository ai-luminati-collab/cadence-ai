import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const { createFakePostAdapter } = await import('../src/lib/ideas/post-adapter.ts')
const { saveWeeklyIdeas, saveDailyQuestion } = await import('../src/lib/ideas/engine.ts')
const { executeOwnerItemAction, listOpenIdeasAndNotesForAdmin } = await import('../src/lib/ideas/actions.ts')
const { runQuestionsOverTime } = await import('../src/lib/ideas/questions-over-time.ts')
const { findVoiceViolations } = await import('../src/lib/ideas/voice.ts')
const { explainTopCompetitorPosts } = await import('../src/lib/competitors/agent.ts')
const { filterVerifiedBrandSignals, signalsToIdeaCandidates } = await import(
  '../src/lib/server/routines.ts'
)
const { saveWeeklyLearningNote } = await import('../src/lib/agents/learning-note.ts')
const { buildNextWeekPostRequests } = await import('../src/lib/agents/plan.ts')
const { hasStayedPastOnboarding, runWeeklyAgentBridges } = await import('../src/lib/agents/deep-research.ts')
const { runWeeklyBrainForBrand } = await import('../src/lib/agents/scheduler.ts')

/**
 * Lightweight in-memory Supabase stub supporting select/insert/update/upsert/filters/count
 * for `owner_questions`, `brand_plans`, `beliefs`, `belief_versions`, `belief_evidence`,
 * `posts`, `post_jobs`, `reel_jobs`, `brands`, and `change_log`.
 */
function createMemoryDb(seed = {}) {
  const tables = {
    brands: [...(seed.brands || [])],
    brand_plans: [...(seed.brand_plans || [])],
    owner_questions: [...(seed.owner_questions || [])],
    beliefs: [...(seed.beliefs || [])],
    belief_versions: [...(seed.belief_versions || [])],
    belief_evidence: [...(seed.belief_evidence || [])],
    posts: [...(seed.posts || [])],
    post_jobs: [...(seed.post_jobs || [])],
    reel_jobs: [...(seed.reel_jobs || [])],
    change_log: [...(seed.change_log || [])],
    sales_events: [],
    sales_attributions: [],
  }

  function queryBuilder(tableName) {
    if (!tables[tableName]) tables[tableName] = []
    let mode = 'select'
    let headOnly = false
    let exactCount = false
    let payload = null
    let upsertOpts = null
    const filters = []
    const orders = []
    let rowLimit = null

    const matches = (row) => filters.every((fn) => fn(row))

    const run = () => {
      const store = tables[tableName]
      if (mode === 'insert') {
        const items = (Array.isArray(payload) ? payload : [payload]).map((item) => ({
          id: item.id ?? randomUUID(),
          created_at: item.created_at ?? new Date().toISOString(),
          ...item,
        }))
        store.push(...items)
        return { data: Array.isArray(payload) ? items : items[0], error: null }
      }
      if (mode === 'upsert') {
        const keyCols = (upsertOpts?.onConflict || 'id').split(',').map((s) => s.trim())
        const items = Array.isArray(payload) ? payload : [payload]
        const out = []
        for (const item of items) {
          const idx = store.findIndex((row) => keyCols.every((k) => row[k] === item[k]))
          if (idx >= 0) {
            if (!upsertOpts?.ignoreDuplicates) {
              store[idx] = { ...store[idx], ...item }
            }
            out.push(store[idx])
          } else {
            const created = { id: item.id ?? randomUUID(), created_at: item.created_at ?? new Date().toISOString(), ...item }
            store.push(created)
            out.push(created)
          }
        }
        return { data: Array.isArray(payload) ? out : out[0], error: null }
      }
      if (mode === 'update') {
        const updated = []
        for (let i = 0; i < store.length; i++) {
          if (matches(store[i])) {
            store[i] = { ...store[i], ...payload }
            updated.push(store[i])
          }
        }
        return { data: updated, error: null }
      }

      let rows = store.filter(matches)
      for (const { col, asc } of orders) {
        rows = [...rows].sort((a, b) => {
          const av = a[col] ?? ''
          const bv = b[col] ?? ''
          return asc ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av))
        })
      }
      const total = rows.length
      if (typeof rowLimit === 'number') rows = rows.slice(0, rowLimit)
      return {
        data: headOnly ? null : rows,
        count: exactCount ? total : undefined,
        error: null,
      }
    }

    const api = {
      select(_cols, opts) {
        if (mode === 'select') {
          headOnly = Boolean(opts?.head)
          exactCount = opts?.count === 'exact'
        }
        return api
      },
      insert(val) {
        mode = 'insert'
        payload = val
        return api
      },
      upsert(val, opts) {
        mode = 'upsert'
        payload = val
        upsertOpts = opts
        return api
      },
      update(val) {
        mode = 'update'
        payload = val
        return api
      },
      eq(col, val) {
        filters.push((r) => r[col] === val)
        return api
      },
      neq(col, val) {
        filters.push((r) => r[col] !== val)
        return api
      },
      in(col, vals) {
        filters.push((r) => vals.includes(r[col]))
        return api
      },
      is(col, val) {
        filters.push((r) => (val === null ? r[col] == null : r[col] === val))
        return api
      },
      gte(col, val) {
        filters.push((r) => String(r[col] ?? '') >= String(val))
        return api
      },
      lte(col, val) {
        filters.push((r) => String(r[col] ?? '') <= String(val))
        return api
      },
      gt(col, val) {
        filters.push((r) => String(r[col] ?? '') > String(val))
        return api
      },
      like(col, pattern) {
        const prefix = String(pattern).replace(/%$/, '')
        filters.push((r) => typeof r[col] === 'string' && r[col].startsWith(prefix))
        return api
      },
      or() {
        return api
      },
      order(col, opts) {
        orders.push({ col, asc: opts?.ascending !== false })
        return api
      },
      limit(n) {
        rowLimit = n
        return api
      },
      async single() {
        const res = run()
        const first = Array.isArray(res.data) ? res.data[0] : res.data
        return first ? { data: first, error: null } : { data: null, error: { message: 'Not found' } }
      },
      async maybeSingle() {
        const res = run()
        const first = Array.isArray(res.data) ? res.data[0] : res.data
        return { data: first ?? null, error: null }
      },
      then(onFulfilled, onRejected) {
        return Promise.resolve(run()).then(onFulfilled, onRejected)
      },
    }
    return api
  }

  return {
    tables,
    rpc: async () => ({ data: 0, error: null }),
    from: (name) => queryBuilder(name),
  }
}

const NOW = new Date('2026-12-13T06:00:00.000Z') // Sunday weekly brain run

// The 4 v1 test brands from Contract Section 7
const FOUR_TEST_BRANDS = [
  {
    id: 'brand_1796906293273',
    name: 'Audit Bakery',
    industry: 'Artisan Bakery',
    website: 'https://auditbakery.example.com',
    goal: 'more_orders',
    pushProducts: ['Sourdough loaf', 'Cardamom bun'],
    platforms: [
      { platform: 'instagram', postsPerWeek: 4, split: { static: 2, carousel: 1, reel: 1, text: 0 } },
    ],
    competitorName: 'Crumb Bakehouse',
    competitorHandle: 'https://www.instagram.com/crumbbakehouse/',
    competitorFormat: 'Reel',
    competitorHook: "How we laminate croissant dough at 5am before the ovens warm up",
  },
  {
    id: 'brand_1795958365253',
    name: 'Gist',
    industry: 'Mac productivity app',
    website: 'https://readthegist.app',
    goal: 'more_followers',
    pushProducts: ['Gist for Mac'],
    platforms: [
      { platform: 'linkedin', postsPerWeek: 3, split: { static: 1, carousel: 1, reel: 0, text: 1 } },
      { platform: 'x', postsPerWeek: 2, split: { static: 2, carousel: 0, reel: 0, text: 0 } },
    ],
    competitorName: 'Raycast',
    competitorHandle: 'https://www.linkedin.com/company/raycast/',
    competitorFormat: 'Carousel',
    competitorHook: 'Why do most menu bar tools interrupt deep work?',
  },
  {
    id: 'brand_kitchens_highbrook',
    name: 'Kitchens on Highbrook',
    industry: 'Bespoke Kitchen Showroom',
    website: 'https://kitchensonhighbrook.co.nz',
    goal: 'look_premium',
    pushProducts: ['Custom island joinery', 'Scullery cabinetry'],
    platforms: [
      { platform: 'instagram', postsPerWeek: 3, split: { static: 1, carousel: 2, reel: 0, text: 0 } },
    ],
    competitorName: 'oakandstonekitchens',
    competitorHandle: 'https://www.instagram.com/oakandstonekitchens/',
    competitorFormat: 'Carousel',
    competitorHook: 'Before and after: a narrow galley kitchen opened into a warm scullery',
  },
  {
    id: 'brand_zurich_shoes',
    name: 'Alpen Schuhhaus',
    industry: 'Shopify Shoe Shop',
    website: 'https://alpenschuhhaus.ch',
    goal: 'more_orders',
    pushProducts: ['Winter Chelsea Boot', 'Merino Runner'],
    platforms: [
      { platform: 'instagram', postsPerWeek: 4, split: { static: 2, carousel: 1, reel: 1, text: 0 } },
    ],
    competitorName: 'velvetstepzurich',
    competitorHandle: 'https://www.instagram.com/velvetstepzurich/',
    competitorFormat: 'Static',
    competitorHook: '3 waterproof leather checks before Zurich slush season hits',
  },
]

function makeCompetitorPosts(spec) {
  const isLi = spec.competitorHandle.includes('linkedin.com')
  const baseUrl = isLi
    ? 'https://www.linkedin.com/posts/raycast_activity-'
    : 'https://www.instagram.com/p/'
  return [
    { link: `${baseUrl}old1`, date: '2026-11-02', format: 'Static', likes: 20, comments: 2, firstLine: 'Regular update 1' },
    { link: `${baseUrl}old2`, date: '2026-11-08', format: 'Static', likes: 22, comments: 2, firstLine: 'Regular update 2' },
    { link: `${baseUrl}old3`, date: '2026-11-14', format: 'Static', likes: 18, comments: 2, firstLine: 'Regular update 3' },
    { link: `${baseUrl}win1`, date: '2026-12-08', format: spec.competitorFormat, likes: 85, comments: 15, firstLine: spec.competitorHook },
  ]
}

test('A. Competitor watch explains top 1-3 posts in plain words or explains "nothing new" and why', () => {
  assert.match(
    explainTopCompetitorPosts([], NOW).nothingNewReason,
    /Nothing new from competitors this week: no competitors are approved/,
  )

  const emptyAccount = [
    { id: 'c1', name: 'Quiet Cafe', approvedAt: '2026-12-01', handles: { instagram: 'https://www.instagram.com/quietcafe/' }, posts: [] },
  ]
  assert.match(
    explainTopCompetitorPosts(emptyAccount, NOW).nothingNewReason,
    /Nothing new from competitors this week: I couldn't read any public posts/,
  )

  const flatAccount = [
    {
      id: 'c2',
      name: 'Steady Shop',
      approvedAt: '2026-12-01',
      handles: { instagram: 'https://www.instagram.com/steadyshop/' },
      posts: [
        { link: 'https://www.instagram.com/p/a1', date: '2026-11-01', format: 'Static', likes: 30, comments: 5 },
        { link: 'https://www.instagram.com/p/a2', date: '2026-11-05', format: 'Static', likes: 32, comments: 3 },
        { link: 'https://www.instagram.com/p/a3', date: '2026-11-10', format: 'Static', likes: 29, comments: 4 },
        { link: 'https://www.instagram.com/p/a4', date: '2026-12-09', format: 'Static', likes: 25, comments: 3 },
      ],
    },
  ]
  assert.match(
    explainTopCompetitorPosts(flatAccount, NOW).nothingNewReason,
    /Nothing new from competitors this week: none of their recent posts beat their usual engagement/,
  )

  const bakerySpec = FOUR_TEST_BRANDS[0]
  const winnerAccount = [
    {
      id: 'crumb',
      name: bakerySpec.competitorName,
      approvedAt: '2026-12-01',
      handles: { instagram: bakerySpec.competitorHandle },
      posts: makeCompetitorPosts(bakerySpec),
    },
  ]
  const explained = explainTopCompetitorPosts(winnerAccount, NOW)
  assert.equal(explained.top.length, 1)
  assert.equal(explained.top[0].format, 'reel')
  assert.match(explained.top[0].whyItWorked, /Format: reel/)
  assert.match(explained.top[0].whyItWorked, /Hook:/)
  assert.match(explained.top[0].whyItWorked, /Topic:/)
  assert.deepEqual(findVoiceViolations(explained.top[0].ideaCandidate.prompt), [])
})

test('B & C. Trend finder keeps only verified brand signals, caps ideas at 3/week, Make it reaches ready, and Skip never returns', async () => {
  const rawSignals = [
    {
      id: 's1',
      category: 'trend',
      headline: 'Sourdough scoring close-ups driving local bakery saves',
      whyUseful: 'High save rates on short process clips',
      howRelevantToBrand: 'Audit Bakery bakes fresh sourdough loaves every morning',
      urgency: 'immediate',
      relevanceScore: 9,
      verifiedUrl: 'https://www.bakeryjournal.example.org/sourdough-reels',
      suggestedAction: 'Film a 10-second scoring reel',
    },
    {
      id: 's_unverified',
      category: 'trend',
      headline: 'Unverified rumour without a URL',
      whyUseful: 'Noise',
      howRelevantToBrand: 'Audit Bakery',
      urgency: 'immediate',
      relevanceScore: 10,
      verifiedUrl: '',
      suggestedAction: 'Post something',
    },
    {
      id: 's_irrelevant',
      category: 'trend',
      headline: 'Enterprise mainframe COBOL migration tips',
      whyUseful: 'Niche',
      howRelevantToBrand: 'Low relevance',
      urgency: 'next_month',
      relevanceScore: 3,
      verifiedUrl: 'https://www.tech.example.org/cobol',
      suggestedAction: 'Ignore',
    },
    {
      id: 's2',
      category: 'trend',
      headline: 'Cardamom buns replacing cinnamon rolls in winter menus',
      whyUseful: 'Seasonal bakery demand spike',
      howRelevantToBrand: 'Cardamom bun is one of Audit Bakery’s signature items',
      urgency: 'this_week',
      relevanceScore: 8,
      verifiedUrl: 'https://www.foodtrends.example.org/cardamom-winter',
      suggestedAction: 'Share a carousel on cardamom spice prep',
    },
    {
      id: 's3',
      category: 'trend',
      headline: 'Weekend pre-order reminders lifting Friday bakery pickups',
      whyUseful: 'Direct order conversion',
      howRelevantToBrand: 'Fits Audit Bakery’s more_orders goal',
      urgency: 'this_week',
      relevanceScore: 8,
      verifiedUrl: 'https://www.retailbake.example.org/friday-preorders',
      suggestedAction: 'Post a Thursday static pre-order reminder',
    },
    {
      id: 's4_overflow',
      category: 'trend',
      headline: 'Fourth signal that exceeds weekly cap of 3',
      whyUseful: 'Extra',
      howRelevantToBrand: 'Relevant to bakery',
      urgency: 'next_month',
      relevanceScore: 7,
      verifiedUrl: 'https://www.retailbake.example.org/fourth-signal',
      suggestedAction: 'Static post',
    },
  ]

  const verified = filterVerifiedBrandSignals(rawSignals)
  assert.equal(verified.length, 4, 'Drops unverified URL and low-relevance signals')
  assert.ok(verified.every((s) => s.verifiedUrl.startsWith('https://')))

  let clockMs = NOW.getTime()
  const adapter = createFakePostAdapter({
    now: () => clockMs,
    delayMsByFormat: { static: 1000, carousel: 1500, reel: 2000, text: 1000 },
  })
  const brandId = FOUR_TEST_BRANDS[0].id
  const db = createMemoryDb({
    brands: [{ id: brandId, workspace_id: 'ws_1', created_by: null }],
    brand_plans: [
      {
        brand_id: brandId,
        plan: {
          brandId,
          goal: 'more_orders',
          pushProducts: ['Sourdough loaf', 'Cardamom bun'],
          platforms: FOUR_TEST_BRANDS[0].platforms,
          topicMix: [
            { topic: 'Products', share: 60 },
            { topic: 'Behind the scenes', share: 40 },
          ],
          reelSource: 'photos',
          clipsPerWeek: 0,
          involvement: 'weekly',
          updatedAt: NOW.toISOString(),
        },
      },
    ],
  })

  const brandDoc = {
    id: brandId,
    brandInfo: { name: 'Audit Bakery', industry: 'Bakery', platforms: ['Instagram'] },
  }

  const candidates = signalsToIdeaCandidates(rawSignals)
  assert.equal(candidates.length, 3, 'At most 3 trend ideas proposed from a scan')

  const saved = await saveWeeklyIdeas(db, brandDoc, [
    ...candidates,
    {
      source: 'competitor',
      prompt: "Crumb Bakehouse's 'morning bake' reel did well this week. Want one like it, in your style?",
      why: '2.9x their usual likes.',
      sourceUrl: 'https://www.instagram.com/reel/extra99',
      topic: 'morning bake',
    },
  ], NOW)
  assert.equal(saved.length, 3, 'Hard cap: no more than 3 ideas a week for each brand')

  // Act 1: "Make it" calls RequestPost with lane 'now' and steps being_made -> ready
  const firstIdea = saved[0]
  const makeRes = await executeOwnerItemAction(
    { admin: db, userId: 'user_1', adapter },
    { brandId, questionId: firstIdea.id, values: ['make_it'] },
  )
  assert.equal(makeRes.ok, true)
  assert.ok(makeRes.postId)
  assert.equal(makeRes.postView.state, 'being_made')
  assert.equal(adapter.listRequested(brandId)[0].request.lane, 'now')
  assert.equal(adapter.listRequested(brandId)[0].request.ideaId, firstIdea.id)

  // Advance clock past delay -> post reaches 'ready'
  clockMs += 2500
  const readyView = await adapter.getPostView(makeRes.postId, db)
  assert.equal(readyView.state, 'ready')

  // Act 2: "Skip" marks idea skipped and NEVER brings it back, even in next week's window!
  const secondIdea = saved[1]
  const skipRes = await executeOwnerItemAction(
    { admin: db, userId: 'user_1', adapter },
    { brandId, questionId: secondIdea.id, values: ['skip'] },
  )
  assert.equal(skipRes.ok, true)
  assert.equal(skipRes.status, 'skipped')

  const nextWeekNow = new Date(NOW.getTime() + 8 * 86_400_000)
  const rerunSaved = await saveWeeklyIdeas(db, brandDoc, [candidates[1]], nextWeekNow)
  assert.equal(rerunSaved.length, 0, 'Skipped idea must never come back in future runs')
})

test('D. Learning note is created when owner edits happened and Undo reverts/ends the belief', async () => {
  const brandId = FOUR_TEST_BRANDS[0].id
  const db = createMemoryDb({
    brands: [{ id: brandId, workspace_id: 'ws_1', created_by: null }],
  })

  // No edits -> zero learning note
  const noEditNote = await saveWeeklyLearningNote(
    db,
    { id: brandId, brandInfo: { name: 'Audit Bakery', industry: 'Bakery', platforms: ['Instagram'] } },
    [],
    NOW,
  )
  assert.equal(noEditNote, null)

  // Emoji edits this week -> produces ONE weekly learning note
  const editedBrand = {
    id: brandId,
    brandInfo: { name: 'Audit Bakery', industry: 'Bakery', platforms: ['Instagram'] },
    ownerDraftEdits: [
      {
        id: 'e1',
        postId: 'p1',
        before: 'Fresh sourdough out of the oven 🥖✨',
        after: 'Fresh sourdough out of the oven.',
        at: '2026-12-11T10:00:00.000Z',
        format: 'Static',
        assessed: true,
        pattern: { kind: 'emoji', operation: 'remove' },
      },
      {
        id: 'e2',
        postId: 'p2',
        before: 'Cardamom buns warm at 8am ☕️',
        after: 'Cardamom buns warm at 8am.',
        at: '2026-12-12T10:00:00.000Z',
        format: 'Carousel',
        assessed: true,
        pattern: { kind: 'emoji', operation: 'remove' },
      },
    ],
  }

  const note = await saveWeeklyLearningNote(db, editedBrand, [], NOW)
  assert.ok(note)
  assert.equal(note.kind, 'note')
  assert.equal(note.source, 'learning')
  assert.equal(note.prompt, 'You cut every emoji this week, so I stopped using them. Undo?')
  assert.equal(db.tables.beliefs.length, 1)
  assert.equal(db.tables.beliefs[0].statement, 'Use no emojis in post copy.')

  // Re-running within the same week does not create a second note
  const duplicateNote = await saveWeeklyLearningNote(db, editedBrand, [], NOW)
  assert.equal(duplicateNote, null)

  // Clicking Undo invokes endBelief / revertBelief
  const endedBeliefs = []
  const revertedBeliefs = []
  const undoRes = await executeOwnerItemAction(
    {
      admin: db,
      userId: 'user_1',
      beliefOps: {
        createBelief: async () => ({ ok: true, data: null }),
        updateBelief: async () => ({ ok: true, data: { belief: null, flagged: 0 } }),
        revertBelief: async (id, ver) => {
          revertedBeliefs.push({ id, ver })
          return { ok: true, data: { belief: null, flagged: 0 } }
        },
        endBelief: async (id, reason) => {
          endedBeliefs.push({ id, reason })
          return { ok: true, data: { belief: null, flagged: 0 } }
        },
      },
    },
    { brandId, questionId: note.id, values: ['undo'] },
  )
  assert.equal(undoRes.ok, true)
  assert.equal(undoRes.undone, true)
  assert.equal(endedBeliefs.length + revertedBeliefs.length, 1)
})

test('E. Questions over time enforce max 1 question/day, always include answer buttons, and cover Week 1, skipped onboarding, and monthly 3', async () => {
  const brandId = FOUR_TEST_BRANDS[3].id
  const skippedOnboardingId = randomUUID()
  const proposedFactId = randomUUID()

  const db = createMemoryDb({
    brands: [{ id: brandId, workspace_id: 'ws_1', created_by: null }],
    posts: [
      {
        id: 'post_upcoming_1',
        brand_id: brandId,
        platform: 'instagram',
        format: 'static',
        scheduled_for: '2026-12-15T09:00:00.000Z',
        content: { topic: 'Winter Chelsea Boot' },
        published_at: null,
      },
    ],
    beliefs: [
      {
        id: proposedFactId,
        brand_id: brandId,
        kind: 'fact',
        polarity: 'neutral',
        statement: 'Winter Chelsea Boot price is CHF 249',
        status: 'proposed',
        origin: 'research',
      },
    ],
    owner_questions: [
      {
        id: skippedOnboardingId,
        brand_id: brandId,
        post_id: null,
        kind: 'question',
        source: 'onboarding',
        prompt: "Tell me about your place like you'd tell a friend. 30 seconds.",
        answers: [],
        multi: false,
        allow_text: true,
        allow_voice: true,
        status: 'skipped',
        created_at: '2026-12-10T09:00:00.000Z',
      },
    ],
  })

  // Question without buttons must be rejected
  const buttonless = await saveDailyQuestion(
    db,
    {
      brandId,
      source: 'weekly',
      prompt: 'What do you think?',
      answers: [],
    },
    NOW,
  )
  assert.equal(buttonless.saved, false)
  assert.equal(buttonless.reason, 'missing_buttons')

  const brandDoc = {
    id: brandId,
    brandInfo: {
      name: 'Alpen Schuhhaus',
      industry: 'Shoe shop',
      platforms: ['Instagram'],
      onboarding: { startedAt: '2026-12-10T08:00:00.000Z', finishedAt: '2026-12-10T08:05:00.000Z', step: 6, done: [] },
    },
  }

  // Day 1 (Week 1): asks proposed price fact tied to real post `post_upcoming_1`
  const day1 = await runQuestionsOverTime(brandDoc, new Date('2026-12-13T08:00:00.000Z'), db)
  assert.ok(day1.question)
  assert.equal(day1.question.postId, 'post_upcoming_1')
  assert.ok(day1.question.answers.length >= 2)
  assert.match(day1.question.prompt, /CHF 249/)

  // Calling again on the same UTC day creates ZERO new questions (1/day limit)
  const day1Again = await runQuestionsOverTime(brandDoc, new Date('2026-12-13T18:00:00.000Z'), db)
  assert.equal(day1Again.question, undefined)

  // Day 2: re-asks the skipped onboarding question on `post_upcoming_1`, adding answer buttons even though original had 0 chips
  const day2 = await runQuestionsOverTime(brandDoc, new Date('2026-12-14T08:00:00.000Z'), db)
  assert.ok(day2.question)
  assert.equal(day2.question.postId, 'post_upcoming_1')
  assert.ok(day2.question.answers.length >= 2)

  // Days 10, 11, 12 (past Week 1): asks the 3 monthly questions, 1 per day
  const m1 = await runQuestionsOverTime(brandDoc, new Date('2026-12-21T08:00:00.000Z'), db)
  const m2 = await runQuestionsOverTime(brandDoc, new Date('2026-12-22T08:00:00.000Z'), db)
  const m3 = await runQuestionsOverTime(brandDoc, new Date('2026-12-23T08:00:00.000Z'), db)
  const m4 = await runQuestionsOverTime(brandDoc, new Date('2026-12-24T08:00:00.000Z'), db)
  assert.equal(m1.question?.source, 'monthly')
  assert.equal(m2.question?.source, 'monthly')
  assert.equal(m3.question?.source, 'monthly')
  assert.equal(m4.question, undefined, 'Only 3 monthly questions per month')
})

test('F. Next week planner uses RequestPost with lane tonight, matches plan split, and respects reelsPerMonth', () => {
  const plan = {
    brandId: FOUR_TEST_BRANDS[0].id,
    goal: 'more_orders',
    pushProducts: ['Sourdough loaf', 'Cardamom bun'],
    platforms: [
      { platform: 'instagram', postsPerWeek: 4, split: { static: 1, carousel: 1, reel: 2, text: 0 } },
    ],
    topicMix: [
      { topic: 'Products', share: 50 },
      { topic: 'Teach', share: 50 },
    ],
    reelSource: 'photos',
    clipsPerWeek: 0,
    involvement: 'weekly',
    updatedAt: NOW.toISOString(),
  }

  // With plenty of monthly reel room (e.g. 6 remaining), exact split 1 static + 1 carousel + 2 reels is produced
  const fullRoom = buildNextWeekPostRequests({
    plan,
    limits: { name: 'Starter', channels: 3, reelsPerMonth: 8, email: false },
    remainingReelsThisMonth: 6,
    now: NOW,
    lessons: ['Short questions boosted replies'],
  })
  assert.equal(fullRoom.length, 4)
  assert.ok(fullRoom.every((r) => r.lane === 'tonight' && r.source === 'plan'))
  assert.equal(fullRoom.filter((r) => r.format === 'static').length, 1)
  assert.equal(fullRoom.filter((r) => r.format === 'carousel').length, 1)
  assert.equal(fullRoom.filter((r) => r.format === 'reel').length, 2)

  // With only 1 reel remaining in Starter's 8 reels/month cap, reels are capped to 1!
  const capped = buildNextWeekPostRequests({
    plan,
    limits: { name: 'Starter', channels: 3, reelsPerMonth: 8, email: false },
    remainingReelsThisMonth: 1,
    now: NOW,
  })
  assert.equal(capped.length, 4)
  assert.equal(capped.filter((r) => r.format === 'reel').length, 1, 'Must never exceed remaining reelsPerMonth')
})

test('H & Done-when #1/#4: Full weekly brain run works across all 4 test brands, feeds all 3 agents, and never runs Deep Research at signup', async () => {
  // 1. Signup guard check: incomplete onboarding brand never runs Deep Research
  let signupResearchCalls = 0
  const signupDb = createMemoryDb({
    brands: [{ id: 'brand_signup_incomplete', workspace_id: 'ws_1', created_by: null }],
  })
  const signupBrand = {
    id: 'brand_signup_incomplete',
    brandInfo: {
      name: 'Fresh Signup',
      industry: 'Cafe',
      platforms: ['Instagram'],
      onboarding: { step: 1, done: [], startedAt: NOW.toISOString() },
    },
  }
  assert.equal(hasStayedPastOnboarding(signupBrand, false), false)
  const signupBridge = await runWeeklyAgentBridges(signupBrand, NOW, signupDb, {
    runResearch: async () => {
      signupResearchCalls++
      return { success: true, data: null }
    },
  })
  assert.equal(signupBridge.skippedAtSignup, true)
  assert.equal(signupResearchCalls, 0, 'Deep Research must NEVER run at signup')

  // 2. Full weekly brain run across all 4 Contract Section 7 test brands
  for (const spec of FOUR_TEST_BRANDS) {
    const adapter = createFakePostAdapter({
      delayMsByFormat: { static: 0, carousel: 0, reel: 0, text: 0 },
    })

    const db = createMemoryDb({
      brands: [{ id: spec.id, workspace_id: 'ws_test', created_by: null }],
      brand_plans: [
        {
          brand_id: spec.id,
          plan: {
            brandId: spec.id,
            goal: spec.goal,
            pushProducts: spec.pushProducts,
            platforms: spec.platforms,
            topicMix: [
              { topic: 'Teach', share: 40 },
              { topic: 'Products', share: 40 },
              { topic: 'Behind the scenes', share: 20 },
            ],
            reelSource: 'photos',
            clipsPerWeek: 0,
            involvement: 'weekly',
            updatedAt: NOW.toISOString(),
          },
        },
      ],
      // Ask BLANC proposed rule/lesson already written from owner chat
      beliefs: [
        {
          id: randomUUID(),
          brand_id: spec.id,
          kind: 'lesson',
          polarity: 'do',
          statement: `Lead with ${spec.pushProducts[0]} details from founder chat.`,
          status: 'proposed',
          origin: 'blanc',
          origin_key: `ask-blanc:${spec.id}`,
        },
      ],
    })

    const isLi = spec.competitorHandle.includes('linkedin.com')
    const brandDoc = {
      id: spec.id,
      onboardingCompleted: true,
      onboardingStage: 'live',
      brandInfo: {
        name: spec.name,
        website: spec.website,
        industry: spec.industry,
        platforms: spec.platforms.map((p) => p.platform),
        coreProducts: spec.pushProducts,
        onboarding: {
          startedAt: '2026-12-10T08:00:00.000Z',
          finishedAt: '2026-12-10T08:05:00.000Z',
          step: 6,
          done: ['read', 'posts', 'tune', 'review', 'plan'],
        },
        competitorHandles: [
          {
            id: `comp_${spec.id}`,
            name: spec.competitorName,
            approvedAt: '2026-12-10T08:04:00.000Z',
            handles: isLi ? { linkedin: spec.competitorHandle } : { instagram: spec.competitorHandle },
            posts: makeCompetitorPosts(spec),
          },
        ],
      },
      // Growth Intelligence digest on the brand
      growthIntelDigest: {
        generatedAt: NOW.toISOString(),
        modelUsed: 'qwen3-235b',
        retrospective: {
          whatWorked: [`Specific ${spec.pushProducts[0]} close-ups earned steady saves`],
          whatFlopped: [],
          nextMonthAdjustments: [`Share one clear how-to each week for ${spec.name}`],
          platformNotes: [],
        },
        signals: [
          {
            id: `sig_${spec.id}_1`,
            category: 'trend',
            headline: `Buyers asking for transparent ${spec.industry.toLowerCase()} sourcing`,
            whyUseful: 'Direct buyer trust driver',
            howRelevantToBrand: `Connects directly to ${spec.name}'s ${spec.pushProducts[0]}`,
            urgency: 'this_week',
            relevanceScore: 9,
            verifiedUrl: `https://trends.example.org/${spec.id}/sourcing`,
            suggestedAction: 'Share a behind-the-scenes post',
          },
        ],
        verifiedReelLinks: [],
        immediateEscalations: [],
        traces: [],
      },
      ownerDraftEdits: [
        {
          id: `edit_${spec.id}`,
          postId: 'p_prev',
          before: 'Check out our latest update ✨',
          after: 'Check out our latest update.',
          at: '2026-12-12T11:00:00.000Z',
          format: 'Static',
          assessed: true,
          pattern: { kind: 'emoji', operation: 'remove' },
        },
      ],
    }

    let deepResearchRan = false
    const outcome = await runWeeklyBrainForBrand(brandDoc, NOW, db, {
      requestPost: adapter.requestPost,
      runResearch: async (name, industry) => {
        deepResearchRan = true
        return {
          success: true,
          data: {
            brandName: name,
            industry,
            summary: `${name} wins repeat buyers through craft and clear product details.`,
            discoveredAudiences: ['Local repeat buyers'],
            audienceInsight: `Customers pick ${name} when they can see the real product clearly.`,
            discoveredGoals: [spec.goal],
            suggestedTone: ['Direct'],
            suggestedPlatforms: ['Instagram'],
            competitorAnalysis: `${spec.competitorName} posts frequent process stories.`,
            uspHypothesis: `${spec.pushProducts[0]} made with clear standards.`,
            psychographicTriggers: 'Trust and clarity',
            industryContext: `${industry} buyers respond best to plain proof.`,
            toneSamples: [],
            coreProducts: spec.pushProducts,
          },
        }
      },
    })

    // Verify all 4 Done-When #1 & #4 pillars on every test brand:
    assert.equal(deepResearchRan, true, `Deep Research ran for stayed brand ${spec.name}`)
    assert.match(outcome.competitors.summary, /Explained 1 standout competitor post/, `${spec.name}: competitor watch explained top post`)

    const feed = await listOpenIdeasAndNotesForAdmin(db, spec.id, { adapter })
    assert.equal(feed.ok, true)
    const openIdeas = feed.items.filter((i) => i.kind === 'idea')
    const openNotes = feed.items.filter((i) => i.kind === 'note')
    assert.ok(openIdeas.length >= 2 && openIdeas.length <= 3, `${spec.name}: produced 2-3 sourced ideas (competitor + trend)`)
    assert.equal(openNotes.length, 1, `${spec.name}: produced 1 learning note from edits`)

    const expectedWeeklyTotal = spec.platforms.reduce((sum, p) => sum + p.postsPerWeek, 0)
    const requestedPosts = adapter.listRequested(spec.id)
    assert.equal(requestedPosts.length, expectedWeeklyTotal, `${spec.name}: queued exact weekly post count from brand_plans`)
    assert.ok(requestedPosts.every((p) => p.request.lane === 'tonight'), `${spec.name}: all weekly plan posts used lane 'tonight'`)

    // Verify exact format split per platform
    for (const p of spec.platforms) {
      const forPlat = requestedPosts.filter((r) => r.request.platform === p.platform)
      for (const fmt of ['static', 'carousel', 'reel', 'text']) {
        assert.equal(
          forPlat.filter((r) => r.request.format === fmt).length,
          p.split[fmt],
          `${spec.name} (${p.platform} ${fmt}) matches plan split`,
        )
      }
    }

    // Verify Deep Research rationale + Ask BLANC/competitor/Growth Intel lessons reached the week's post briefs!
    const combinedAngles = requestedPosts.map((r) => r.request.brief.angle || '').join(' ')
    assert.match(combinedAngles, new RegExp(spec.name), `${spec.name}: Deep Research plan rationale reached weekly post briefs`)

    // Verify at most 1 question asked today, with answer buttons
    const questionsToday = db.tables.owner_questions.filter((q) => q.kind === 'question')
    assert.equal(questionsToday.length, 1, `${spec.name}: asked exactly 1 daily question`)
    assert.ok(questionsToday[0].answers.length >= 2, `${spec.name}: question has answer buttons`)
  }
})
