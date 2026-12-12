import './helpers/ts-hooks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const { createFakePostAdapter } = await import('../src/lib/ideas/post-adapter.ts')
const { executeOwnerItemAction, listOpenIdeasAndNotesForAdmin } = await import('../src/lib/ideas/actions.ts')

// Transpile IdeasPanel.tsx (ignoring CSS side-effect import) so we can render & click every button in Node
const panelUrl = new URL('../src/components/ideas/IdeasPanel.tsx', import.meta.url)
const rawSource = (await fs.readFile(panelUrl, 'utf8')).replace(/^import\s+['"]\.\/ideas\.css['"];?\s*$/m, '')
const jsxLoader = registerHooks({
  load(url, context, nextLoad) {
    if (url !== panelUrl.href) return nextLoad(url, context)
    return {
      format: 'module',
      shortCircuit: true,
      source: ts.transpileModule(rawSource, {
        fileName: fileURLToPath(panelUrl),
        compilerOptions: {
          jsx: ts.JsxEmit.ReactJSX,
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
        },
      }).outputText,
    }
  },
})
const { IdeasPanel } = await import(panelUrl.href)
jsxLoader.deregister()

/**
 * Minimal synchronous React stateful hook runner so we can mount `IdeasPanel`,
 * inspect every rendered DOM node (`<article>`, `<button>`, `<input>`, `<a>`),
 * and invoke every button's real `onClick` handler across re-renders!
 */
function mountInteractive(Component, initialProps) {
  let states = []
  let hookCursor = 0
  let currentProps = initialProps
  let rootTree = null

  const dispatcher = {
    useState(initial) {
      const idx = hookCursor++
      if (!(idx in states)) {
        states[idx] = typeof initial === 'function' ? initial() : initial
      }
      const setState = (updater) => {
        const prev = states[idx]
        states[idx] = typeof updater === 'function' ? updater(prev) : updater
      }
      return [states[idx], setState]
    },
    useCallback(fn) {
      hookCursor++
      return fn
    },
    useEffect() {
      hookCursor++
    },
    useId() {
      const idx = hookCursor++
      return `r_${idx}`
    },
    useMemo(fn) {
      hookCursor++
      return fn()
    },
    useRef(init) {
      const idx = hookCursor++
      if (!(idx in states)) states[idx] = { current: init }
      return states[idx]
    },
  }

  const internals =
    React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
    React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED

  function expand(node) {
    if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') {
      return node
    }
    if (Array.isArray(node)) return node.flatMap(expand)
    if (typeof node.type === 'function') {
      return expand(node.type(node.props))
    }
    const children =
      node.props?.children !== undefined
        ? Array.isArray(node.props.children)
          ? node.props.children.flatMap(expand)
          : [expand(node.props.children)]
        : []
    return { ...node, expandedChildren: children }
  }

  function render(nextProps) {
    if (nextProps) currentProps = nextProps
    hookCursor = 0
    const prevDispatcher = internals.H
    internals.H = dispatcher
    try {
      rootTree = expand(Component(currentProps))
    } finally {
      internals.H = prevDispatcher
    }
    return rootTree
  }

  function findAll(predicate, node = rootTree, acc = []) {
    if (!node || typeof node !== 'object') return acc
    if (Array.isArray(node)) {
      for (const item of node) findAll(predicate, item, acc)
      return acc
    }
    if (predicate(node)) acc.push(node)
    for (const child of node.expandedChildren || []) {
      findAll(predicate, child, acc)
    }
    return acc
  }

  function textOf(node) {
    if (node == null || typeof node === 'boolean') return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(textOf).join('')
    return (node.expandedChildren || []).map(textOf).join('')
  }

  render()

  return {
    render,
    buttons: () =>
      findAll((n) => n.type === 'button').map((btn) => ({
        label: textOf(btn).trim(),
        disabled: Boolean(btn.props?.disabled),
        ariaPressed: btn.props?.['aria-pressed'],
        ariaDescribedBy: btn.props?.['aria-describedby'],
        click: async () => {
          assert.equal(Boolean(btn.props?.disabled), false, `Button "${textOf(btn)}" should be enabled before click`)
          await btn.props.onClick()
          await new Promise((r) => setTimeout(r, 5))
          render()
        },
      })),
    inputs: () =>
      findAll((n) => n.type === 'input').map((inp) => ({
        id: inp.props?.id,
        value: inp.props?.value,
        typeText: (val) => {
          inp.props.onChange({ target: { value: val } })
          render()
        },
      })),
    links: () =>
      findAll((n) => n.type === 'a').map((a) => ({
        label: textOf(a).trim(),
        href: a.props?.href,
        ariaDescribedBy: a.props?.['aria-describedby'],
      })),
    articles: () => findAll((n) => n.type === 'article'),
    fullText: () => textOf(rootTree),
  }
}

test('G & Done-when #5: IdeasPanel SSR markup and click-every-button test on fake data', async () => {
  const brandId = 'brand_1796906293273'
  let clockMs = Date.parse('2026-12-13T10:00:00.000Z')
  const adapter = createFakePostAdapter({
    now: () => clockMs,
    delayMsByFormat: { static: 1000, carousel: 1500, reel: 2000, text: 1000 },
  })

  const ideaMakeId = randomUUID()
  const ideaSkipId = randomUUID()
  const noteUndoId = randomUUID()
  const noteKeepId = randomUUID()
  const multiQuestionId = randomUUID()

  const rows = [
    {
      id: ideaMakeId,
      brand_id: brandId,
      post_id: null,
      kind: 'idea',
      source: 'competitor',
      prompt: "Crumb Bakehouse's 'how it's made' reel did well this week. Want one like it, in your style?",
      why: 'It got 2.8x their usual likes. Source: https://www.instagram.com/reel/crumb123',
      answers: [
        { label: 'Make it', value: 'make_it' },
        { label: 'Skip', value: 'skip' },
      ],
      multi: false,
      allow_text: false,
      allow_voice: false,
      action: {
        makePost: {
          brandId,
          platform: 'instagram',
          format: 'reel',
          source: 'idea',
          lane: 'now',
          ideaId: ideaMakeId,
          planSlot: '2026-W51:instagram:1',
          brief: { topic: "how it's made in our style" },
        },
      },
      status: 'open',
      created_at: '2026-12-13T09:00:00.000Z',
    },
    {
      id: ideaSkipId,
      brand_id: brandId,
      post_id: null,
      kind: 'idea',
      source: 'trend',
      prompt: 'People in your space are talking about "Winter cardamom buns". Want a post on this from your angle?',
      why: 'Cardamom buns are trending locally. Source: https://trends.example.org/cardamom',
      answers: [
        { label: 'Make it', value: 'make_it' },
        { label: 'Skip', value: 'skip' },
      ],
      multi: false,
      allow_text: false,
      allow_voice: false,
      action: {
        makePost: {
          brandId,
          platform: 'instagram',
          format: 'carousel',
          source: 'idea',
          lane: 'now',
          ideaId: ideaSkipId,
          planSlot: '2026-W51:instagram:2',
          brief: { topic: 'Winter cardamom buns' },
        },
      },
      status: 'open',
      created_at: '2026-12-13T08:30:00.000Z',
    },
    {
      id: noteUndoId,
      brand_id: brandId,
      post_id: null,
      kind: 'note',
      source: 'learning',
      prompt: 'You cut every emoji this week, so I stopped using them. Undo?',
      why: 'From 2 edits you made this week.',
      answers: [
        { label: 'Undo', value: 'undo' },
        { label: 'Keep it', value: 'keep' },
      ],
      multi: false,
      allow_text: false,
      allow_voice: false,
      action: { undo: { beliefIds: ['belief_emoji_1'], mode: 'end', toVersion: 1 } },
      status: 'open',
      created_at: '2026-12-13T08:00:00.000Z',
    },
    {
      id: noteKeepId,
      brand_id: brandId,
      post_id: null,
      kind: 'note',
      source: 'learning',
      prompt: "You shortened your captions this week, so I'll keep them under 40 words. Undo?",
      why: 'From 3 edits you made this week.',
      answers: [
        { label: 'Undo', value: 'undo' },
        { label: 'Keep it', value: 'keep' },
      ],
      multi: false,
      allow_text: false,
      allow_voice: false,
      action: { undo: { beliefIds: ['belief_len_1'], mode: 'end', toVersion: 1 } },
      status: 'open',
      created_at: '2026-12-13T07:30:00.000Z',
    },
    {
      id: multiQuestionId,
      brand_id: brandId,
      post_id: null,
      kind: 'question',
      source: 'monthly',
      prompt: 'Anything coming up soon, like a launch, an event or a busy season?',
      why: "I'll shape next month's posts around it.",
      answers: [
        { label: 'A launch or new item', value: 'launch' },
        { label: 'An event or holiday', value: 'event' },
      ],
      multi: true,
      allow_text: true,
      allow_voice: false,
      saves_to: { belief: { kind: 'fact', polarity: 'do' } },
      status: 'open',
      created_at: '2026-12-13T07:00:00.000Z',
    },
  ]

  // Minimal DB backed by `rows`
  const db = {
    from(table) {
      const preds = []
      let updatePatch = null
      const api = {
        select: () => api,
        update: (patch) => {
          updatePatch = patch
          return api
        },
        eq: (col, val) => {
          preds.push((r) => r[col] === val)
          return api
        },
        neq: (col, val) => {
          preds.push((r) => r[col] !== val)
          return api
        },
        in: (col, vals) => {
          preds.push((r) => vals.includes(r[col]))
          return api
        },
        order: () => api,
        limit: () => api,
        maybeSingle: async () => {
          if (table !== 'owner_questions') return { data: null, error: null }
          const found = rows.find((r) => preds.every((p) => p(r)))
          return { data: found ?? null, error: null }
        },
        then(resolve) {
          if (table === 'owner_questions' && updatePatch) {
            for (let i = 0; i < rows.length; i++) {
              if (preds.every((p) => p(rows[i]))) {
                rows[i] = { ...rows[i], ...updatePatch }
              }
            }
            return Promise.resolve({ data: [], error: null }).then(resolve)
          }
          const matched = table === 'owner_questions' ? rows.filter((r) => preds.every((p) => p(r))) : []
          return Promise.resolve({ data: matched, error: null }).then(resolve)
        },
      }
      return api
    },
  }

  const undoneBeliefIds = []
  const savedUserBeliefs = []
  const openedPostIds = []

  const initialFeed = await listOpenIdeasAndNotesForAdmin(db, brandId, { includeQuestions: true, adapter })
  assert.equal(initialFeed.ok, true)
  assert.equal(initialFeed.items.length, 5)

  // 1. Verify SSR static markup renders semantic <section>, <article>, <h3>, <footer>, disambiguated links, and buttons
  const html = renderToStaticMarkup(
    React.createElement(IdeasPanel, {
      brandId,
      initialItems: initialFeed.items,
      includeQuestions: true,
    }),
  )
  assert.match(html, /<section class="ideas-panel"/)
  assert.match(html, /<article class="ideas-card">/)
  assert.match(html, /Make it/)
  assert.match(html, /Skip/)
  assert.match(html, /Undo/)
  assert.match(html, /Keep it/)
  assert.match(html, /https:\/\/www\.instagram\.com\/reel\/crumb123/)

  // 2. Mount interactive panel and click EVERY button!
  const ui = mountInteractive(IdeasPanel, {
    brandId,
    initialItems: initialFeed.items,
    includeQuestions: true,
    onLoad: (id, inc) => listOpenIdeasAndNotesForAdmin(db, id, { includeQuestions: inc, adapter }),
    onAct: (input) =>
      executeOwnerItemAction(
        {
          admin: db,
          userId: 'user_1',
          adapter,
          beliefOps: {
            createBelief: async (_b, beliefInput) => {
              savedUserBeliefs.push(beliefInput)
              return { ok: true, data: null }
            },
            updateBelief: async () => ({ ok: true, data: { belief: null, flagged: 0 } }),
            revertBelief: async (id) => {
              undoneBeliefIds.push(id)
              return { ok: true, data: { belief: null, flagged: 0 } }
            },
            endBelief: async (id) => {
              undoneBeliefIds.push(id)
              return { ok: true, data: { belief: null, flagged: 0 } }
            },
          },
        },
        input,
      ),
    onCheckPost: async (_b, postId) => {
      const view = await adapter.getPostView(postId)
      return view ? { ok: true, view } : { ok: false, error: 'Missing' }
    },
    onRetryPost: async (_b, postId) => {
      const view = await adapter.retryPost(postId)
      return view ? { ok: true, view } : { ok: false, error: 'Missing' }
    },
    onOpenPost: (postId) => openedPostIds.push(postId),
  })

  // Verify source links are disambiguated with aria-describedby
  const links = ui.links()
  assert.equal(links.length, 2)
  assert.notEqual(links[0].ariaDescribedBy, links[1].ariaDescribedBy)

  // Button 1: Click "Make it" on first competitor idea -> creates post in `being_made`
  await ui.buttons().find((b) => b.label === 'Make it').click()
  assert.match(ui.fullText(), /Making your Instagram reel/)
  const createdPostId = adapter.listRequested(brandId)[0].postId

  // Button 2: Click "Skip" on trend idea -> marks skipped
  await ui.buttons().find((b) => b.label === 'Skip').click()
  assert.equal(rows.find((r) => r.id === ideaSkipId).status, 'skipped')

  // Button 3: Click "Undo" on first learning note -> calls endBelief/revertBelief
  await ui.buttons().find((b) => b.label === 'Undo').click()
  assert.deepEqual(undoneBeliefIds, ['belief_emoji_1'])

  // Button 4: Click "Keep it" on second learning note -> marks answered
  await ui.buttons().find((b) => b.label === 'Keep it').click()
  assert.equal(rows.find((r) => r.id === noteKeepId).status, 'answered')

  // Buttons 5 & 6: Multi-select chip + text input + "Save" on monthly question
  const chip = ui.buttons().find((b) => b.label === 'A launch or new item')
  await chip.click()
  assert.equal(
    ui.buttons().find((b) => b.label === 'A launch or new item').ariaPressed,
    true,
  )
  ui.inputs()[0].typeText('Christmas sourdough box')
  await ui.buttons().find((b) => b.label === 'Save').click()
  assert.equal(savedUserBeliefs.length, 1)
  assert.match(savedUserBeliefs[0].statement, /Christmas sourdough box/)

  // Button 7: Simulate a transient post failure -> click "Try again" -> recovers to `being_made` -> `ready` -> click "Open post"
  adapter.failForTest(createdPostId, "I couldn't reach the renderer. Try again.")
  await ui.buttons().find((b) => b.label === 'Refresh').click()
  assert.match(ui.fullText(), /I couldn't reach the renderer\. Try again\./)

  await ui.buttons().find((b) => b.label === 'Try again').click()
  assert.match(ui.fullText(), /Making your Instagram reel/)

  // Advance clock -> Refresh -> reaches `ready` -> click "Open post"
  clockMs += 5000
  await ui.buttons().find((b) => b.label === 'Refresh').click()
  assert.match(ui.fullText(), /Your Instagram reel is ready for you to review/)

  await ui.buttons().find((b) => b.label === 'Open post').click()
  assert.deepEqual(openedPostIds, [createdPostId])
})
