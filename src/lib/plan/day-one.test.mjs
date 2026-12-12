// node --import ./tests/helpers/ts-hooks.mjs --test src/lib/plan/day-one.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { findPlan } from '../billing/plans.ts'
import { pageFacts, styleFacts } from './reader.ts'
import { publicProducts } from '../offers/shopify.ts'
import { question, conflict, makeBrief } from './questions.ts'
import { issue, networks, totals, suggest, goals, schema } from './model.ts'
import { previewAdapter } from '../../components/onboarding/post-preview.ts'
import { PGlite } from '@electric-sql/pglite'

const read = (p) => readFileSync(p, 'utf8')
const banned =
  /\b(?:i['’]d be happy to help|great question|certainly|delve|seamless|elevate|unlock|game-changing|ultra|leverage|empower|journey|robust|cutting-edge|ai-powered)\b|insight:|pro tip:|\[hypothesis - verify\]|\p{Extended_Pictographic}/iu
test('Day one screens, notes and errors use plain language and a light palette', () => {
  const dirs = [
    'src/components/plan',
    'src/app/(dashboard)/plan',
    'src/app/(dashboard)/onboarding',
    'src/app/api/onboarding',
    'src/lib/plan',
  ]
  const files = dirs.flatMap((d) =>
    readdirSync(d, { recursive: true })
      .filter((f) => /\.(ts|tsx|css)$/.test(f))
      .map((f) => d + '/' + f),
  )
  files.push(
    ...['FirstPosts.tsx', 'Read.tsx', 'Review.tsx', 'Voice.tsx', 'owner.ts', 'post-preview.ts'].map(
      (f) => 'src/components/onboarding/' + f,
    ),
  )
  for (const f of files) {
    const body = read(f)
    assert.doesNotMatch(body, banned, f)
    assert.doesNotMatch(body, /#000(?:000)?\b|\bblack\b|dark:|bg-black|text-black|cadence-theme/i, f)
    assert.doesNotMatch(body, /role="alert"[^>]*>[^<]*!/, f)
  }
  const route = read('src/app/(dashboard)/onboarding/v2/page.tsx')
  assert.doesNotMatch(
    route,
    /Step(Welcome|Website|Platforms|Competitors|BrandKit|Taste|Research|Playback)|\/offers|Visual Kit/,
  )
  assert.doesNotMatch(read('src/lib/transcription.ts'), /language\s*:/)
})
const starter = { ...findPlan('starter').limits, name: 'Starter' }
const seed = {
  brandId: 'test',
  linked: networks,
  goal: 'more_orders',
  industry: 'bakery',
  direction: 'teach people',
  pushProducts: ['Buns'],
  peers: [],
  involvement: 'weekly',
}
test('All Starter defaults fit even with four links. Reject manipulated totals, duplicate channels and unsupported text', () => {
  for (const goal of Object.keys(goals)) {
    const p = suggest({ ...seed, goal }, starter)
    assert.equal(issue(p, starter), '')
    assert.equal(p.platforms.length, 3)
    assert.ok(totals(p.platforms).reel <= 8)
    assert.equal(p.topicMix[0].share, 50)
  }
  const p = suggest(seed, starter)
  assert.ok(issue({ ...p, platforms: [...p.platforms, p.platforms[0]] }, starter))
  assert.ok(issue({ ...p, platforms: [p.platforms[0], p.platforms[0]] }, starter))
  assert.ok(issue({ ...p, topicMix: [{ topic: 'Hello', share: 99 }] }, starter))
  const first = p.platforms[0]
  first.postsPerWeek++
  assert.ok(issue(p, starter))
  first.split.reel++
  assert.ok(issue(p, starter))
  first.split.reel--
  first.split.text++
  assert.ok(issue(p, starter))
  first.split.static = -1
  assert.equal(schema.safeParse(p).success, false)
})
test('A recurring cross-source split asks once. A single sale, mixed sources or matching material do not', () => {
  const bakery = [{ type: 'Voice', value: 'Handmade since 1998' }]
  const captions = Array.from({ length: 10 }, (_, i) => ({ type: 'Caption', value: '20% off day ' + i }))
  assert.deepEqual(conflict([...bakery, ...captions]).options, ['Craft', 'Discounts'])
  assert.equal(conflict([...bakery, ...captions.slice(0, 1)]), undefined)
  assert.equal(
    conflict([...bakery, ...captions.map((f) => ({ ...f, value: 'Handmade with care' }))]),
    undefined,
  )
  assert.equal(
    conflict([
      ...bakery,
      ...captions.slice(0, 4),
      ...captions.slice(4).map((f) => ({ ...f, value: 'At the shop' })),
    ]),
    undefined,
  )
  assert.equal(conflict([{ type: 'Voice', value: 'Handmade and 20% off today' }, ...captions]), undefined)
  assert.equal(conflict(captions), undefined)
})
test('Use the website name before a generic service title, ignoring malformed and product data', () => {
  const url = new URL('https://example.org/')
  const title = '<title>Kitchen Design | Auckland Specialists</title>'
  const script = (s) => '<script type="application/ld+json">' + s + '</script>'
  const prefix = title + script('{') + script('{"@type":"Product","name":"Sink"}')
  assert.equal(pageFacts(prefix, url)[0].value, 'Kitchen Design')
  const site = script('{"@type":"WebSite","name":"Kitchens On Highbrook"}')
  assert.equal(pageFacts(prefix + site, url)[0].value, 'Kitchens On Highbrook')
})
test('Site and public Shopify readings retain their sources and product photos without inventing currencies', () => {
  const url = new URL('https://example.org/')
  const facts = pageFacts(
    '<meta property="og:site_name" content="Bakery"><img class="logo" src="/word.svg"><p>Our cakes are made by hand.</p><a href="https://instagram.com/bakery/">Follow</a>',
    url,
  )
  assert.deepEqual(
    facts.map((f) => f.type),
    ['Name', 'Logo', 'Voice', 'Account'],
  )
  assert.ok(facts.every((f) => f.source === url.href))
  assert.deepEqual(
    styleFacts('p{color:#123456;font-family:Georgia, serif}', url.href).map((f) => f.value),
    ['#123456', 'Georgia'],
  )
  const products = publicProducts(
    JSON.stringify({
      products: [
        {
          title: 'Runner',
          handle: 'runner',
          id: 1,
          images: [{ src: 'https://example.org/shoe.jpg', id: 7 }],
          variants: [{ id: 2, title: '7', price: '24.50', available: true }],
        },
      ],
    }),
    url,
  )
  assert.equal(products[0].price, '24.50')
  assert.equal(products[0].priceConfirmedAt, undefined)
  assert.equal(products[0].photos[0].url, 'https://example.org/shoe.jpg')
})
test('Questions keep their destinations and the first drafts use the selected products, voice and rules', async (t) => {
  const facts = [{ type: 'Product', value: 'Bun · 30', image: 'https://example.org/bun', productId: 'a' }]
  const q = question('a', 'push', facts)
  assert.equal(q.answers[0].imageUrl, facts[0].image)
  assert.equal(q.savesTo.plan, 'pushProducts')
  assert.equal(question('a', 'never', facts).savesTo.belief.polarity, 'avoid')
  assert.equal(question('a', 'story', facts).allowVoice, true)
  t.mock.timers.enable({ apis: ['Date'], now: 100 })
  const adapter = previewAdapter()
  for (const format of ['static', 'carousel', 'reel']) {
    const req = makeBrief('a', 'instagram', format, facts, {
      push: ['Bun'],
      story: ['Just baked'],
      never: ['Show prices'],
    })
    assert.equal(req.lane, 'now')
    assert.equal(req.source, 'onboarding')
    assert.deepEqual(req.brief.productIds, ['a'])
    assert.match(req.brief.angle, /Just baked/)
    assert.deepEqual(req.brief.avoid, ['Show prices'])
    const { postId } = await adapter.request(req)
    assert.equal((await adapter.read(postId)).view.state, 'being_made')
    t.mock.timers.tick(3500)
    assert.equal((await adapter.read(postId)).view.state, 'ready')
  }
})
test('The additive migration isolates workspace reads, allows only server writes and leaves approved content alone', async () => {
  const db = new PGlite()
  try {
    await db.exec(
      "create role authenticated; create role anon; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); create table brands(id text primary key); insert into brands values ('test'),('other'); create function public.brand_ws(text) returns text language sql as $$ select $1 $$; create function public.ws_can(text,text) returns boolean language sql as $$ select $1='test' and $2='read' $$; create table approved(id text primary key, content text); insert into approved values ('1','unchanged');",
    )
    await db.exec(read('supabase/migrations/20261221_brand_plans.sql'))
    await db.exec('set role service_role')
    for (const id of ['test', 'other'])
      await db.query('insert into brand_plans(brand_id,plan) values ($1,$2)', [
        id,
        JSON.stringify(suggest({ ...seed, brandId: id }, starter)),
      ])
    await db.exec(
      "update brand_plans set plan=jsonb_set(plan,'{goal}',to_jsonb('launch'::text)) where brand_id='test';reset role;set role authenticated",
    )
    assert.deepEqual((await db.query("select brand_id,plan->>'goal' as goal from brand_plans")).rows, [
      { brand_id: 'test', goal: 'launch' },
    ])
    await assert.rejects(db.query("update brand_plans set plan='{}'"), /permission denied/)
    await db.exec('reset role;set role anon')
    await assert.rejects(db.query('select * from brand_plans'), /permission denied/)
    await db.exec('reset role')
    assert.equal((await db.query('select content from approved')).rows[0].content, 'unchanged')
    assert.doesNotMatch(
      read('src/app/api/onboarding/plan/route.ts'),
      /from\(['"](?:posts|scheduled_posts|post_jobs)['"]\)/,
    )
  } finally {
    await db.close()
  }
})
