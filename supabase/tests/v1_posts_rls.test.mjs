const _die = (e) => { console.log('ERR', e.message, e.where || ''); process.exit(1) }
process.on('uncaughtException', _die); process.on('unhandledRejection', _die)
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'

const sql = (f) => readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8')
const db = new PGlite()
let pass = 0, fail = 0
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`) }

await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin;
  grant usage on schema public to anon, authenticated, service_role;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on all functions in schema auth to anon, authenticated, service_role;
`)

const U = { a: '11111111-1111-1111-1111-111111111111', b: '22222222-2222-2222-2222-222222222222' }
for (const id of Object.values(U)) await db.query('insert into auth.users values ($1, $2)', [id, `${id[0]}@t.dev`])

await db.exec(sql('20261123_slice1_foundation.sql'))
await db.exec(sql('20261220_v1_posts_jobs_questions.sql'))
await db.exec(sql('20261220_v1_posts_jobs_questions.sql'))
ok(true, 'v1 posts/post_jobs/owner_questions migration applies cleanly twice')

const as = async (u, fn) => {
  await db.exec('set role authenticated')
  await db.query(
    `select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)`,
    [U[u], JSON.stringify({ sub: U[u], email: `${U[u][0]}@t.dev` })],
  )
  try { return await fn() } finally { await db.exec('reset role') }
}
const fails = async (fn) => { try { await fn(); return false } catch { return true } }

for (const u of ['a', 'b']) {
  const ws = await as(u, async () => (await db.query(`select public.create_workspace('W') as id`)).rows[0].id)
  await as(u, () => db.query(`insert into brands (id, workspace_id, name) values ($1, $2, 'B')`, [`brand_${u}`, ws]))
}

await db.query(`
  insert into posts (id, brand_id, platform, format, source, content)
  values ('post_1', 'brand_a', 'instagram', 'static', 'plan', '{"topic":"Sourdough"}'::jsonb)
`)
await db.query(`
  insert into post_jobs (post_id, brand_id, kind, status, lane, input_hash)
  values ('post_1', 'brand_a', 'copy', 'running', 'now', 'hash_1')
`)
await db.query(`
  insert into owner_questions (brand_id, post_id, kind, source, prompt)
  values ('brand_a', 'post_1', 'question', 'post', 'Is the sourdough ₹250?')
`)

for (const t of ['posts', 'post_jobs', 'owner_questions']) {
  ok((await as('a', () => db.query(`select * from ${t}`))).rows.length === 1, `${t}: workspace member can read`)
  ok((await as('b', () => db.query(`select * from ${t}`))).rows.length === 0, `${t}: other workspace sees nothing`)
  ok(await as('a', () => fails(() => db.query(`delete from ${t}`))), `${t}: client cannot write directly`)
  await db.exec('set role anon')
  ok(await fails(() => db.query(`select * from ${t}`)), `${t}: anon sees nothing`)
  await db.exec('reset role')
}

// Unique active job dedupe on (post_id, kind, input_hash) while queued or running
ok(
  await fails(() => db.query(`insert into post_jobs (post_id, brand_id, kind, status, lane, input_hash) values ('post_1', 'brand_a', 'copy', 'queued', 'now', 'hash_1')`)),
  'post_jobs refuses duplicate active job with same (post_id, kind, input_hash)',
)
await db.query(`update post_jobs set status = 'failed' where post_id = 'post_1'`)
ok(
  !(await fails(() => db.query(`insert into post_jobs (post_id, brand_id, kind, status, lane, input_hash) values ('post_1', 'brand_a', 'copy', 'queued', 'now', 'hash_1')`))),
  'post_jobs allows a new job with same input_hash after previous attempt finished/failed',
)

// Cascade delete when a post is deleted
await db.query(`delete from posts where id = 'post_1'`)
ok((await db.query('select count(*)::int as n from post_jobs')).rows[0].n === 0, 'deleting a post cascades to post_jobs')
ok((await db.query('select count(*)::int as n from owner_questions')).rows[0].n === 0, 'deleting a post cascades to owner_questions')

console.log(`\nv1 Posts/Jobs/Questions DB Tests: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
