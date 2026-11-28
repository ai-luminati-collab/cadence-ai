const _die = e => { console.log('ERR', e.message, e.detail || '', 'pos', e.position || '', e.where || ''); process.exit(1) }
process.on('uncaughtException', _die); process.on('unhandledRejection', _die)

// Validates Slice 1 + V2 Agency Suite migrations on real Postgres (PGlite)
// including tenant isolation, role enforcement, task versioning, NIKS messages,
// and Reasons Graph → agency_tasks blast-radius flagging.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'

const slice1 = readFileSync(new URL('../migrations/20261123_slice1_foundation.sql', import.meta.url), 'utf8')
const v2 = readFileSync(new URL('../migrations/20261128_v2_agency_suite.sql', import.meta.url), 'utf8')
const db = new PGlite()
let pass = 0, fail = 0
const ok = (cond, msg) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`) }

await db.exec(`
  create role anon nologin; create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on all functions in schema auth to anon, authenticated;
`)

const U = {
  admin:    ['11111111-1111-1111-1111-111111111111', 'admin@test.dev'],
  marketer: ['22222222-2222-2222-2222-222222222222', 'marketer@test.dev'],
  reader:   ['33333333-3333-3333-3333-333333333333', 'reader@test.dev'],
  stranger: ['44444444-4444-4444-4444-444444444444', 'stranger@test.dev'],
}
for (const [id, email] of Object.values(U)) await db.query('insert into auth.users values ($1, $2)', [id, email])

await db.exec(slice1)
await db.exec(v2)
await db.exec(v2) // idempotent check
ok(true, 'v2 migration applies cleanly twice on top of slice 1')

async function as(who, fn) {
  const [id, email] = U[who]
  await db.exec(`set role authenticated`)
  await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)`,
    [id, JSON.stringify({ sub: id, email })])
  try { return await fn() } finally { await db.exec('reset role') }
}
async function fails(fn) { try { await fn(); return false } catch { return true } }

// Bootstrap workspace + brand + roles
const ws = await as('admin', async () => (await db.query(`select public.create_workspace('Koji Agency') as id`)).rows[0].id)
await as('admin', () => db.query(`insert into brands (id, workspace_id, name, created_by) values ('brand_koji', $1, 'Koji', $2)`, [ws, U.admin[0]]))
await as('admin', () => db.query(
  `insert into workspace_invites (workspace_id, email, role, invited_by) values ($1, 'marketer@test.dev', 'marketer', $2), ($1, 'reader@test.dev', 'read_only', $2)`,
  [ws, U.admin[0]]
))
await as('marketer', () => db.query(`select public.accept_my_invites()`))
await as('reader', () => db.query(`select public.accept_my_invites()`))

// 1. Marketer creates task + version + NIKS message
const taskId = await as('marketer', async () => {
  const r = await db.query(
    `insert into agency_tasks (brand_id, stage, assigned_role, title, status, payload, created_by)
     values ('brand_koji', 'copy', 'copywriter', 'Day 2 IG Carousel', 'needs_review', '{"hook":"test"}', $1) returning id`,
    [U.marketer[0]]
  )
  return r.rows[0].id
})
ok(!!taskId, 'marketer creates agency task')

await as('marketer', () => db.query(
  `insert into agency_task_versions (task_id, version, payload, author_role, change_summary, created_by)
   values ($1, 1, '{"hook":"test"}', 'copywriter', 'Initial draft', $2)`,
  [taskId, U.marketer[0]]
))
ok((await as('reader', () => db.query(`select * from agency_task_versions where task_id = $1`, [taskId]))).rows.length === 1, 'reader sees task versions')
ok(await fails(() => as('reader', () => db.query(
  `insert into agency_tasks (brand_id, stage, assigned_role, title) values ('brand_koji', 'copy', 'copywriter', 'No')`
))), 'reader cannot create agency tasks')

// 2. NIKS messages: marketer writes, reader reads, stranger sees nothing
await as('marketer', () => db.query(
  `insert into niks_messages (brand_id, mode, role, desk_label, content, linked_task_id, created_by)
   values ('brand_koji', 'normal', 'niks', 'NIKS · CD', 'Look at Day 2 hook', $1, $2)`,
  [taskId, U.marketer[0]]
))
ok((await as('reader', () => db.query(`select * from niks_messages where brand_id = 'brand_koji'`))).rows.length === 1, 'reader can read NIKS messages')
ok(await fails(() => as('reader', () => db.query(
  `insert into niks_messages (brand_id, role, content) values ('brand_koji', 'user', 'hi')`
))), 'reader cannot post NIKS messages')
ok((await as('stranger', () => db.query(`select * from agency_tasks`))).rows.length === 0, 'stranger cannot see agency tasks')
ok((await as('stranger', () => db.query(`select * from niks_messages`))).rows.length === 0, 'stranger cannot see NIKS messages')

// 3. Reasons Graph → Task blast radius cascade (Loop 3)
const { rootBelief, childBelief } = await as('admin', async () => {
  const b1 = (await db.query(`insert into beliefs (brand_id, kind, statement) values ('brand_koji','fact','Price is 480 INR') returning id`)).rows[0].id
  const b2 = (await db.query(`insert into beliefs (brand_id, kind, statement) values ('brand_koji','lesson','Lead hooks with 48 INR per cup math') returning id`)).rows[0].id
  await db.query(`insert into belief_dependencies values ($1, $2)`, [b2, b1])
  await db.query(`insert into task_belief_links values ($1, $2)`, [taskId, b2])
  return { rootBelief: b1, childBelief: b2 }
})

const flaggedCount = await as('admin', async () => {
  const r = await db.query(`select public.mark_tasks_for_belief($1, 'Price changed to 540 INR') as n`, [rootBelief])
  return r.rows[0].n
})
ok(flaggedCount === 1, 'changing root belief cascades through dependency chain to flag downstream agency task')
const taskRow = (await as('admin', () => db.query(`select needs_recheck, recheck_reason from agency_tasks where id = $1`, [taskId]))).rows[0]
ok(taskRow.needs_recheck === true && taskRow.recheck_reason.includes('540 INR'), 'flagged task stores exact recheck reason')

// Cross-workspace task↔belief link blocked
const ws2 = await as('stranger', async () => (await db.query(`select public.create_workspace('Rival') as id`)).rows[0].id)
await as('stranger', () => db.query(`insert into brands (id, workspace_id) values ('brand_rival', $1)`, [ws2]))
const rivalTask = await as('stranger', async () => (await db.query(
  `insert into agency_tasks (brand_id, stage, assigned_role, title) values ('brand_rival','copy','copywriter','Rival') returning id`
)).rows[0].id)
ok(await fails(() => as('stranger', () => db.query(`insert into task_belief_links values ($1, $2)`, [rivalTask, childBelief]))), 'cannot link foreign belief to rival workspace task')

// 4. Anon refused everywhere
await db.exec('set role anon')
ok(await fails(() => db.query(`select * from agency_tasks`)), 'anon refused on agency_tasks')
ok(await fails(() => db.query(`select * from niks_messages`)), 'anon refused on niks_messages')
ok(await fails(() => db.query(`select * from sector_pulse_cache`)), 'anon refused on sector_pulse_cache')
await db.exec('reset role')

console.log(`\nV2 DB Tests: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
