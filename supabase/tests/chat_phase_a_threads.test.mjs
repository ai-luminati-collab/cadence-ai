import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const migration = (file) => readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8')
const editor = '11111111-1111-1111-1111-111111111111'
const viewer = '22222222-2222-2222-2222-222222222222'
const outsider = '33333333-3333-3333-3333-333333333333'
const workspace = '44444444-4444-4444-4444-444444444444'
const requestId = '55555555-5555-5555-5555-555555555555'
const secondId = '66666666-6666-6666-6666-666666666666'

test('Phase A migration keeps legacy brands closed and stores one ordered conversation', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      create schema auth;
      create table auth.users (id uuid primary key, email text);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
      grant usage on schema auth, public to anon, authenticated, service_role;
    `)
    await db.exec(migration('20261123_slice1_foundation.sql'))
    await db.query('insert into auth.users (id) values ($1), ($2), ($3)', [editor, viewer, outsider])
    await db.query("insert into workspaces (id, name, created_by) values ($1, 'A workspace', $2)", [workspace, editor])
    await db.query(
      "insert into workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'read_only')",
      [workspace, editor, viewer],
    )
    await db.query("insert into brands (id, workspace_id) values ('legacy', $1)", [workspace])
    // Match the brand grants already established by 20261218_monitoring.sql.
    await db.exec(`
      grant select, insert (id, workspace_id, name, created_by, created_at, archived_at),
        update (name, archived_at) on public.brands to authenticated;
    `)
    await db.exec(migration('20261222_chat_phase_a_threads.sql'))
    assert.equal((await db.query("select chat_enabled from brands where id = 'legacy'")).rows[0].chat_enabled, false)
    await assert.rejects(db.query("update brands set chat_enabled = true where id = 'legacy'"), { code: '23514' })
    await db.query("insert into brands (id, workspace_id, chat_enabled) values ('new', $1, true)", [workspace])

    const asRole = async (role, user, action) => {
      await db.exec(`set role ${role}`)
      try {
        await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user ?? ''])
        return await action()
      } finally {
        await db.exec('reset role')
      }
    }
    const send = (brand, key, body) => db.query(
      'select id, seq, body from public.send_chat_owner_message($1, $2, $3)',
      [brand, key, body],
    )
    const fromBlanc = () => db.query(`select id, seq from public.send_chat_blanc_message(
      'new', 'short-note', 'digest', 'I drafted this week’s note.', '{"version":1}'::jsonb
    )`)
    await asRole('authenticated', editor, async () => {
      await assert.rejects(db.query("insert into brands (id, workspace_id, chat_enabled) values ('self-enabled', $1, true)", [workspace]), { code: '42501' })
      await assert.rejects(send('legacy', requestId, 'Is chat on?'), { code: '42501' })
      await assert.rejects(fromBlanc(), { code: '42501' })
      await assert.rejects(db.query("delete from chat_threads where brand_id = 'new'"), { code: '42501' })

      const first = (await send('new', requestId, '  What’s going out?  ')).rows[0]
      assert.deepEqual((await send('new', requestId, 'What’s going out?')).rows[0], first)
      assert.equal(first.body, 'What’s going out?')
      assert.equal(Number(first.seq), 1)
      await assert.rejects(send('new', requestId, 'Something different'), { code: '23505' })
      assert.equal(Number((await send('new', secondId, 'Thanks.')).rows[0].seq), 2)
    })
    await asRole('service_role', null, async () => {
      const sent = (await fromBlanc()).rows[0]
      assert.equal(Number(sent.seq), 3)
      assert.deepEqual((await fromBlanc()).rows[0], sent)
      const runs = (await db.query('select status, job_kind from chat_runs')).rows
      assert.deepEqual(runs, Array(2).fill({ status: 'queued', job_kind: 'owner_turn' }))
    })
    await asRole('authenticated', viewer, async () => {
      assert.deepEqual((await db.query('select actor from chat_messages order by seq')).rows.map((row) => row.actor),
        ['owner', 'owner', 'blanc'])
      await assert.rejects(send('new', requestId, 'Can I respond?'), { code: '42501' })
    })
    await asRole('authenticated', outsider, async () => {
      assert.equal((await db.query('select id from chat_threads')).rows.length, 0)
      assert.equal((await db.query('select id from chat_messages')).rows.length, 0)
      await assert.rejects(send('new', requestId, 'Hello'), { code: '42501' })
    })
    await asRole('anon', null, async () => {
      await assert.rejects(db.query('select id from chat_messages'), { code: '42501' })
      await assert.rejects(send('new', requestId, 'Hello'), { code: '42501' })
    })
    await db.query("update brands set archived_at = now() where id = 'new'")
    await asRole('authenticated', editor, async () => {
      assert.equal((await db.query('select id from chat_messages')).rows.length, 0)
      await assert.rejects(send('new', requestId, 'Are you there?'), { code: '42501' })
    })
  } finally {
    await db.close()
  }
})
