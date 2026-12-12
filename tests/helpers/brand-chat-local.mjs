import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { deliverBrandChat } from '../../src/lib/brand-chat/delivery.ts'
import { runChatWork, summarizeAccount } from '../../src/lib/brand-chat/workflow.ts'

export const owner = '11111111-1111-4111-8111-111111111111'
export const stranger = '22222222-2222-4222-8222-222222222222'
export const workspace = '33333333-3333-4333-8333-333333333333'
export const date = '2026-12-11T23:30:00Z'

const args = {
  send_chat_blanc_message: 'p_brand_id p_event_key p_kind p_body p_payload',
  start_chat_brand: 'p_workspace p_actor p_domain p_site p_instagram p_zone',
  save_chat_setup_checkpoint: 'p_brand p_actor p_version p_request p_setup p_info p_body p_job',
  commit_chat_month_plan: 'p_brand p_lease p_session p_posts',
  open_chat_month_review: 'p_brand p_session p_ready p_measured',
  approve_chat_month_posts: 'p_brand p_actor p_session p_posts',
  deliver_chat_owner_loop: 'p_brand p_date p_category p_key p_body p_payload',
  undo_chat_pause_recovery: 'p_brand p_actor p_undo',
  expire_chat_shares: 'p_brand p_now',
  note_chat_fal_run: 'p_id p_provider_run',
  finish_chat_pause_turn: 'p_run p_attempt p_paused p_until p_actions p_body',
  read_chat_home: 'p_brand_id p_before',
  read_chat_recommendation_tasks: 'p_brand_id',
  resolve_chat_recommendation_task: 'p_brand_id p_task_id p_choice',
  send_chat_owner_message: 'p_brand_id p_request_id p_body',
  claim_chat_run: 'p_brand_id',
  advance_chat_run: 'p_run p_attempt p_next p_setup p_body',
  finish_chat_run: 'p_run p_attempt p_kind p_body p_payload p_setup p_name p_failed',
  finish_chat_recommendation: 'p_run p_attempt p_body p_setup p_brief p_booking_link',
  deliver_chat_note: 'p_brand_id p_week p_key p_category p_body p_payload',
  reserve_chat_spend: 'p_brand p_id p_run p_provider p_model p_currency p_reserved',
  settle_chat_spend: 'p_id p_actual p_receipt',
  note_chat_apify_run: 'p_id p_provider_run',
}

const readers = new Set(['read_chat_home', 'send_chat_owner_message', 'read_chat_recommendation_tasks', 'resolve_chat_recommendation_task'])

export async function localChat({ live = false, overrideWork = {} } = {}) {
  const db = new PGlite()
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
  `)
  for (const name of ['20261123_slice1_foundation.sql','20261202_publishing.sql','20261220_v1_posts_jobs_questions.sql','20261222_chat_phase_a_threads.sql','20261223_chat_onboarding_delivery.sql',
    '20261224_chat_owner_spend.sql','20261225_chat_round4_steps.sql','20261226_chat_apify_receipts.sql','20261227_chat_recommendation_actions.sql','20261228_chat_setup_checkpoints.sql','20261229_chat_month_review.sql','20261230_chat_owner_loops.sql','20261231_chat_round4_spend_gate.sql','20270101_chat_timely_swap.sql']) {
    await db.exec(await readFile(new URL('../../supabase/migrations/' + name, import.meta.url), 'utf8'))
  }
  await db.query('insert into auth.users (id) values ($1),($2)', [owner, stranger])
  await db.query("insert into workspaces (id, name, created_by) values ($1,'Local acceptance workspace',$2)", [workspace, owner])
  await db.query("insert into workspace_members (workspace_id,user_id,role) values ($1,$2,'admin')", [workspace, owner])
  await db.query("insert into brands (id, workspace_id, name) values ('legacy',$1,'Legacy business')", [workspace])
  await db.query(`insert into brand_documents (brand_id, data) values
    ('legacy','{"brandInfo":{"website":"https://www.legacy.example/?existing=true"}}')`)

  const rpc = (name, parameters, user = owner) => db.transaction(async tx => {
    if (!Object.hasOwn(args, name)) throw Error('Unknown local RPC')
    const role = readers.has(name) ? 'authenticated' : 'service_role'
    await tx.exec(`set local role ${role}`)
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [user])
    const values = args[name].split(' ').map(key => parameters[key] ?? null)
    const positional = values.map((_, index) => '$' + (index + 1)).join(',')
    const found = await tx.query(`select to_jsonb(public.${name}(${positional})) as value`, values)
    return found.rows[0].value
  })
  const start = ({ website, instagram, timeZone = 'Asia/Kolkata' }) => {
    const url = new URL(website.includes('://') ? website : 'https://' + website)
    const domain = url.hostname.replace(/^www\./, '')
    return rpc('start_chat_brand', {
      p_workspace: workspace, p_actor: owner, p_domain: domain, p_site: url.origin,
      p_instagram: instagram.replace(/^@/, '').toLowerCase(), p_zone: timeZone,
    })
  }
  const read = async (brandId, before = null, user = owner) => {
    const home = await rpc('read_chat_home', { p_brand_id: brandId, p_before: before }, user)
    if (before === null) home.recommendationTasks = await rpc('read_chat_recommendation_tasks', { p_brand_id: brandId }, user)
    return home
  }
  const say = ({ brandId, requestId, body }) => rpc('send_chat_owner_message', {
    p_brand_id: brandId, p_request_id: requestId, p_body: body,
  })
  const fixtures = {
    async read(run) {
      const url = run.setup.website
      const profile = 'https://www.instagram.com/' + run.setup.instagram + '/'
      return {
        facts: [
          { type: 'Name', value: 'Northline Bike Repair', source: url },
          { type: 'Product', value: 'Same-day puncture repair', source: url + '/repairs' },
          { type: 'Voice', value: 'Bring your bike in and we’ll tell you what it needs.', source: url },
          { type: 'BookingLink', value: url + '/book', source: url },
          { type: 'Account', value: 'https://www.facebook.com/northline', source: url, platform: 'facebook' },
        ],
        baseline: {
          ...summarizeAccount(profile, 'public', new Date(date), [
            { link: 'https://www.instagram.com/p/localfixture1/', date: '2026-12-07', format: 'Reel', likes: 12, views: 280, comments: 4 },
            { link: 'https://www.instagram.com/p/localfixture2/', date: '2026-12-08', format: 'image', likes: 8, comments: 2 },
          ], 240),
          bioLink: null,
        },
        reelsAvailable: true,
        channelBaselines: {
          facebook: summarizeAccount('https://www.facebook.com/northline', 'public', new Date(date), [
            { link: 'https://www.facebook.com/northline/posts/123', date: '2026-12-08', format: 'Static', comments: 12 },
          ], 150),
        },
      }
    },
    async understand(run) {
      if (run.body === 'Get more repair bookings. Track Instagram followers for now.') {
        return { action: 'set_goal', goal: 'Get more repair bookings', metric: 'followers', proxyFor: 'bookings' }
      }
      if (run.body === 'Keep followers.' && run.setup.pendingGoalSignal) return { action: 'choose_goal_signal', metric: 'followers' }
      if (run.body === 'Let’s use comments.' && run.setup.pendingGoalSignal) return { action: 'choose_goal_signal', metric: 'comments' }
      if (run.body === 'Get more repair bookings. Track comments.') {
        return { action: 'set_goal', goal: 'Get more repair bookings', metric: 'comments', proxyFor: 'bookings' }
      }
      if (run.body === 'Yes.' && run.setup.scopeProposal) return { action: 'accept_scope' }
      if (run.body === 'Drop Facebook, and do two posts a week on Instagram.') return {
        action: 'change_scope',
        changes: {
          channels: [
            { action: 'remove', channel: 'facebook' },
            { action: 'set', channel: 'instagram', postsPerWeek: 2, split: null },
          ],
          competitors: null, promote: null, avoid: null, autopilot: null, evergreenContinuity: null,
        },
      }
      if (run.body === 'Try the recommendation again.') return { action: 'retry', step: 'recommendation' }
      if (run.body === 'My Instagram has 12k followers actually') return { action: 'correct_followers', count: 12_000 }
      return {
        action: 'answer',
        reply: `I can see ${run.setup.baseline.followers} Instagram followers in your saved baseline.`,
      }
    },
    async recommend(_run, setup) {
      const selected = setup.pendingPostingScope ?? setup.postingScope
      const base = [
        {
          channel: 'instagram', action: 'prepare_posts', focus: 'show_the_work', evidence: 'views',
          cadence: { postsPerWeek: 3, split: { static: 0, carousel: 1, reel: 2, text: 0 } },
          job: 'On Instagram, I’ll show what happens during a puncture repair so people know what to expect before they book.',
          reason: 'Your recent reels averaged {number}, so short workshop clips give us a starting point for getting found.',
        },
        {
          channel: 'facebook', action: 'prepare_posts', focus: 'answer_questions', evidence: 'comments',
          cadence: { postsPerWeek: 2, split: { static: 2, carousel: 0, reel: 0, text: 0 } },
          job: 'On Facebook, I’ll answer the questions people have before bringing their bike in.',
          reason: 'Your recent Facebook posts averaged {number}, so I’d give people something they can ask about.',
        },
      ]
      const plans = selected ? selected.channels.map(({ channel, postsPerWeek, split }) => {
        const plan = base.find(row => row.channel === channel)
        return {
          ...plan, cadence: { postsPerWeek, split },
          ...(channel === 'instagram' && postsPerWeek === 2 ? {
            job: 'On Instagram, I’ll use a workshop reel to show the repair and a carousel to walk through what to bring.',
          } : {}),
        }
      }) : base
      return { stage: 'new', plans, ownerTask: plans.some(plan => plan.channel === 'instagram') ? 'add_instagram_booking_link' : null }
    },
  }

  let work = fixtures
  if (live) {
    const { providerChatWork } = await import('../../src/lib/brand-chat/production.ts')
    let held = 0
    work = providerChatWork(rpc, async (_brand, amount) => {
      held += amount
      if (held > 1) throw Error('The live acceptance budget has been reached.')
    }, async () => null)
  }
  const step = (brandId) => runChatWork(rpc, { ...work, ...overrideWork }, brandId)
  const tick = (brandId, options = {}) => deliverBrandChat(rpc, {
    brandId, timeZone: 'Asia/Kolkata', now: new Date(date), posts: [], items: [], ...options,
  })
  return { db, rpc, start, read, say, step, tick }
}

if (process.argv.includes('--serve')) {
  const live = process.argv.includes('--live')
  const local = await localChat({ live })
  const ready = new Set()
  const queue = (brandId) => {
    setTimeout(async () => {
      try {
        while (await local.step(brandId)) { /* Process queued turns in sequence. */ }
        if ((await local.read(brandId)).setup.stage === 'ready') ready.add(brandId)
      } catch { /* Failed jobs remain visible through the persisted conversation. */ }
    }, 650).unref()
  }
  setInterval(() => { for (const id of ready) local.tick(id, { now: live ? new Date() : new Date(date) }).catch(() => undefined) }, 3000).unref()
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    const json = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(data))
    if (url.pathname !== '/api/brand-chat') return json(404, {})
    try {
      if (req.method === 'GET' && url.searchParams.get('action') === 'receipts') {
        const rows = await local.db.query('select provider, model, currency, reserved, actual, receipt from chat_provider_usage order by created_at')
        return json(200, rows.rows)
      }
      if (req.method === 'GET' && url.searchParams.get('action') === 'workspaces') {
        return json(200, { workspaces: [{ id: workspace, name: 'Local acceptance workspace' }] })
      }
      if (req.method === 'GET') {
        return json(200, await local.read(url.searchParams.get('brandId'), url.searchParams.get('before')))
      }
      if (req.method !== 'POST') return json(405, {})
      let payload = ''
      for await (const chunk of req) {
        payload += chunk
        if (payload.length > 12000) return json(413, { error: 'This message is too long.' })
      }
      const data = JSON.parse(payload)
      if (url.searchParams.get('action') === 'recommendation-task') {
        const task = await local.rpc('resolve_chat_recommendation_task', {
          p_brand_id: data.brandId, p_task_id: data.taskId, p_choice: data.choice,
        })
        return json(200, { task })
      }
      if (url.searchParams.get('action') === 'start') {
        const result = await local.start(data)
        if (result.chat) queue(result.brandId)
        return json(200, result)
      }
      const message = await local.say(data)
      queue(data.brandId)
      return json(200, { message })
    } catch {
      return json(400, { error: 'Check your details or try again.' })
    }
  })
  server.listen(Number(process.env.BLANC_CHAT_LOCAL_PORT || 3220), '127.0.0.1', () => console.log('Disposable Proof Map database is ready.'))
}
