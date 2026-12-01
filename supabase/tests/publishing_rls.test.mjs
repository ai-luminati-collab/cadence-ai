const _die = (e) => { console.log('ERR', e.message, e.where || ''); process.exit(1) }
process.on('uncaughtException', _die); process.on('unhandledRejection', _die)
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'

const sql = (f) => readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8')
const db = new PGlite()
let pass = 0, fail = 0
const ok = (c, m) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`) }
await db.exec(`
  create role anon nologin; create role authenticated nologin; grant usage on schema public to anon, authenticated;
  create schema auth; create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant usage on schema auth to anon, authenticated; grant execute on all functions in schema auth to anon, authenticated;`)
const U = { a: '11111111-1111-1111-1111-111111111111', b: '22222222-2222-2222-2222-222222222222' }
for (const id of Object.values(U)) await db.query('insert into auth.users values ($1, $2)', [id, `${id[0]}@t.dev`])
await db.exec(sql('20261123_slice1_foundation.sql'))
await db.exec(sql('20261202_publishing.sql'))
await db.exec(sql('20261202_publishing.sql'))
ok(true, 'publishing migration applies cleanly, twice')
const as = async (u, fn) => {
  await db.exec('set role authenticated')
  await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)`, [U[u], JSON.stringify({ sub: U[u], email: `${U[u][0]}@t.dev` })])
  try { return await fn() } finally { await db.exec('reset role') }
}
const fails = async (fn) => { try { await fn(); return false } catch { return true } }
for (const u of ['a', 'b']) {
  const ws = await as(u, async () => (await db.query(`select public.create_workspace('W') as id`)).rows[0].id)
  await as(u, () => db.query(`insert into brands (id, workspace_id, name) values ($1, $2, 'B')`, [`brand_${u}`, ws]))
}
await db.query(`insert into brand_connections (brand_id, provider, token_enc) values ('brand_a', 'meta', 'sealed')`)
await db.query(`insert into publish_ledger (brand_id, post_id, platform, status) values ('brand_a', 'p', 'linkedin', 'published')`)
await db.query(`insert into scheduled_posts (brand_id, post_id, platform, run_at, text_hash) values ('brand_a', 'p', 'instagram', now(), 'h')`)

for (const t of ['brand_connections', 'workspace_tokens', 'slack_links', 'slack_link_codes', 'slack_events', 'data_deletion_requests']) {
  ok(await as('a', () => fails(() => db.query(`select * from ${t}`))), `${t}: not readable from a browser, even by the owner`)
}
for (const t of ['publish_ledger', 'scheduled_posts']) {
  ok((await as('a', () => db.query(`select * from ${t}`))).rows.length === 1, `${t}: owner can read`)
  ok((await as('b', () => db.query(`select * from ${t}`))).rows.length === 0, `${t}: other workspace sees nothing`)
  ok(await as('a', () => fails(() => db.query(`update ${t} set status = 'failed'`))), `${t}: browser cannot change it`)
  await db.exec('set role anon'); ok(await fails(() => db.query(`select * from ${t}`)), `${t}: signed out sees nothing`); await db.exec('reset role')
}
const claim = (platform, post = 'p') => db.query(`insert into publish_ledger (brand_id, post_id, platform, status) values ('brand_a', $1, $2, 'publishing')`, [post, platform])
ok(await fails(() => claim('linkedin')), 'a published post cannot be claimed again')
ok(!(await fails(() => claim('facebook'))), 'another platform can')
ok(await fails(() => claim('facebook')), 'two devices: the second claim is refused')
await db.query(`update publish_ledger set status = 'failed' where platform = 'facebook'`)
ok(!(await fails(() => claim('facebook'))), 'after a definite failure it can be retried')
ok(await fails(() => db.query(`insert into scheduled_posts (brand_id, post_id, platform, run_at, text_hash) values ('brand_a', 'p', 'instagram', now(), 'h')`)), 'a post is scheduled once per platform')
await db.query(`delete from brands where id = 'brand_a'`)
ok((await db.query('select count(*)::int as n from brand_connections')).rows[0].n === 0, 'deleting a brand deletes its tokens')
console.log(`\nPublishing DB Tests: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
