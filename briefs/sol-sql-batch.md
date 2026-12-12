# BLANC Round 4 SQL batch

Yash approved these eight files with the Claude and Fal caps set to $30 each. Run the files in order and stop at the first error. The $30 combined owner cap remains in force. The disposable Postgres suite applies this order and covers setup, approval, deduplication, workspace access and the spend gate. All eight scripts ran successfully in order on the shared SMM App Supabase project after their disposable checks passed.

The batch adds functions, extends the accepted platform values for new post rows and uses existing tables. It requires no backfill and enables no legacy brands.

## File list

- [20261225_chat_round4_steps.sql](../supabase/migrations/20261225_chat_round4_steps.sql) — Checkpoint chat jobs so interrupted research and recommendations can resume.
  SHA-256 `b656a84c3eeb1ead2c6113a542abb5e82e01d5a62137ef0f108c1b9ce0364772`
- [20261226_chat_apify_receipts.sql](../supabase/migrations/20261226_chat_apify_receipts.sql) — Record Apify run IDs and settle against provider receipts.
  SHA-256 `cbf3666225fa94be0873c883c2bfd6b6e7e64d450ea6779fbb070b4894effdfe`
- [20261227_chat_recommendation_actions.sql](../supabase/migrations/20261227_chat_recommendation_actions.sql) — Save the agreed posting scope and track the owner’s recommendation task.
  SHA-256 `7cd1125aebf3707fbb3374a48932bdc8640c843aba1cf4c31844cc02f9d93ed2`
- [20261228_chat_setup_checkpoints.sql](../supabase/migrations/20261228_chat_setup_checkpoints.sql) — Start from one business link and save each reviewed setup step with a version check.
  SHA-256 `0d23e65419fcd0194aaabc8b9e3569697866ffc942fc80224465df83cb53b8f9`
- [20261229_chat_month_review.sql](../supabase/migrations/20261229_chat_month_review.sql) — Stage finished Month posts and approve reviewed revisions through existing tables.
  SHA-256 `99980b5cb5af9dbb896bb7c20e9574c5b8094ebbf4f334d4b62187be79418fae`
- [20261230_chat_owner_loops.sql](../supabase/migrations/20261230_chat_owner_loops.sql) — Deduplicate daily delivery and reminders and record recoverable pause and share changes.
  SHA-256 `43d313b157a8c147f071ba1f8a2c0115a75686ff38a677f255efa11fe6f66b15`
- [20261231_chat_round4_spend_gate.sql](../supabase/migrations/20261231_chat_round4_spend_gate.sql) — Cap tracked monthly usage across providers and attach each Fal request ID.
  SHA-256 `36066aee16de2c4d398e3e6fd5617f1e61674c007ecabc3f78fb82b70524cf2a`

- [20270101_chat_timely_swap.sql](../supabase/migrations/20270101_chat_timely_swap.sql) — Approve a timely post and move or shelve its evergreen replacement in one transaction.
  SHA-256 `8d4ed3667ba6c070068a239db087e507ee7a4d75380bd443f7e2c48e3fda8bc7`

## Exact SQL

### 20261225_chat_round4_steps.sql

```sql
-- Add a checkpoint for Round 4 chat jobs. Existing brands and messages require no backfill.
begin;

create function public.advance_chat_run(p_run uuid, p_attempt integer, p_next text, p_setup jsonb, p_body text)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_run public.chat_runs;
  v_brand text;
  v_transition boolean;
begin
  select r.* into v_run from public.chat_runs r
    join public.chat_threads t on t.id = r.thread_id
    join public.brands b on b.id = t.brand_id
    where r.id = p_run and r.status = 'running' and r.attempts = p_attempt
      and b.chat_enabled and b.archived_at is null
    for update of r;
  if not found then return false; end if;

  v_transition := v_run.job_kind = 'owner_turn' and p_next in ('onboarding_read', 'onboarding_recommend');
  if p_next is null or (not v_transition and p_next <> v_run.job_kind) then
    raise exception 'Invalid chat step' using errcode = '22023';
  end if;
  if not v_transition and (v_run.attempts >= 2 or p_setup is not null or p_body is not null) then
    return false;
  end if;
  select brand_id into strict v_brand from public.chat_threads where id = v_run.thread_id;
  if p_body is not null then
    perform public.append_chat_message(v_brand, 'blanc:step:' || p_run::text, 'blanc', null, 'job_update',
      p_body, '{"version":1,"role":"Strategist","job":"autonomous_plan"}'::jsonb);
  end if;
  if p_setup is not null then
    update public.brand_documents set
      data = jsonb_set(data, '{chatOnboarding}', p_setup),
      version = version + 1, updated_at = now()
      where brand_id = v_brand;
  end if;

  update public.chat_runs set job_kind = p_next, status = 'queued',
    attempts = case when v_transition then 0 else attempts end,
    lease_until = null, updated_at = now() where id = p_run;
  return true;
end;
$$;

revoke all on function public.advance_chat_run(uuid,integer,text,jsonb,text) from public, anon, authenticated;
grant execute on function public.advance_chat_run(uuid,integer,text,jsonb,text) to service_role;

commit;
```

### 20261226_chat_apify_receipts.sql

```sql
-- Preserve the actor run ID pending a measured charge, for existing chat spend reservations.
begin;

create function public.note_chat_apify_run(p_id uuid, p_provider_run text)
returns boolean language sql security definer set search_path = pg_catalog, public as $$
  with saved as (
    update public.chat_provider_usage u
       set receipt = jsonb_build_object('requestId', p_provider_run, 'status', 'pending')
     where u.id = p_id and u.provider = 'apify' and u.settled_at is null
       and p_provider_run ~ '^[a-zA-Z0-9]{1,80}$'
       and (u.receipt->>'requestId' is null or u.receipt->>'requestId' = p_provider_run)
    returning id
  )
  select exists (select from saved);
$$;

revoke all on function public.note_chat_apify_run(uuid,text) from public, anon, authenticated;
grant execute on function public.note_chat_apify_run(uuid,text) to service_role;

commit;
```

### 20261227_chat_recommendation_actions.sql

```sql
-- Give a chat recommendation a saved planning brief and an optional one-time action.
begin;

create unique index chat_recommendation_task_once_idx on public.owner_questions (brand_id)
  where source = 'onboarding' and action->>'type' = 'chat_instagram_booking_link';

create function public.finish_chat_recommendation(
  p_run uuid, p_attempt integer, p_body text, p_setup jsonb, p_brief text, p_booking_link text
)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_brand text;
  v_scope jsonb := p_setup->'postingScope';
  v_platforms jsonb;
  v_frequency jsonb;
begin
  select t.brand_id into v_brand
    from public.chat_runs r join public.chat_threads t on t.id = r.thread_id
    join public.brands b on b.id = t.brand_id
    where r.id = p_run and r.status = 'running' and r.attempts = p_attempt
      and r.job_kind in ('onboarding_recommend', 'owner_turn') and b.chat_enabled and b.archived_at is null
    for update of r;
  if not found then return false; end if;
  if jsonb_typeof(v_scope->'channels') is distinct from 'array'
    or coalesce(length(btrim(p_brief)), 0) not between 1 and 2200
    or coalesce(length(btrim(p_setup->>'goal')), 0) not between 1 and 500
    or (p_booking_link is not null and (p_booking_link !~ '^https://[^[:space:]]+$' or length(p_booking_link) > 2000))
  then
    raise exception 'Invalid recommendation action' using errcode = '22023';
  end if;

  select jsonb_agg(label order by position), jsonb_object_agg(label, (row->>'postsPerWeek') || ' per week')
    into v_platforms, v_frequency
    from (
      select row, position, case row->>'channel'
        when 'instagram' then 'Instagram'
        when 'facebook' then 'Facebook'
        when 'linkedin' then 'LinkedIn'
        when 'x' then 'X'
        when 'whatsapp_status' then 'WhatsApp Status'
        when 'google_business_profile' then 'Google Business Profile'
        when 'youtube' then 'YouTube Shorts'
        when 'tiktok' then 'TikTok'
        when 'pinterest' then 'Pinterest'
      end as label
      from jsonb_array_elements(v_scope->'channels') with ordinality as s(row, position)
    ) as channels where label is not null;
  if v_platforms is null or jsonb_array_length(v_platforms) <> jsonb_array_length(v_scope->'channels') then
    raise exception 'Invalid posting scope' using errcode = '22023';
  end if;

  if not public.finish_chat_run(p_run, p_attempt, 'text', p_body,
    jsonb_build_object('version', 1, 'role', 'Strategist', 'job', 'autonomous_plan',
      'recommendationTask', p_booking_link is not null), p_setup, null, false) then
    return false;
  end if;

  update public.brand_documents set
    data = jsonb_set(data, '{brandInfo}', (case when jsonb_typeof(data->'brandInfo') = 'object' then data->'brandInfo' else '{}'::jsonb end) ||
      jsonb_build_object('primaryGoals', jsonb_build_array(p_setup->>'goal'), 'onboardingPlanBrief', p_brief,
        'onboardingPostingScope', v_scope, 'platforms', v_platforms, 'contentFrequency', v_frequency)),
    version = version + 1, updated_at = now()
    where brand_id = v_brand;

  if not v_platforms ? 'Instagram' then
    update public.owner_questions set status = 'skipped', answered_at = now()
    where brand_id = v_brand and source = 'onboarding' and action->>'type' = 'chat_instagram_booking_link' and status = 'open';
  elsif p_booking_link is not null then
    insert into public.owner_questions
      (brand_id, kind, source, prompt, why, answers, allow_text, action, expires_at)
    values (
      v_brand, 'note', 'onboarding', 'Add your booking link to your Instagram bio.',
      'Give people who are ready to book a direct way to do it.',
      '[{"label":"Done","value":"done"},{"label":"Skip","value":"skip"}]'::jsonb, false,
      jsonb_build_object('type', 'chat_instagram_booking_link', 'href', p_booking_link),
      now() + interval '3 days'
    ) on conflict (brand_id) where source = 'onboarding' and action->>'type' = 'chat_instagram_booking_link' do nothing;
  end if;
  return true;
end;
$$;

create function public.read_chat_recommendation_tasks(p_brand_id text)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.brands b where b.id = p_brand_id and b.chat_enabled and b.archived_at is null
      and public.ws_can(b.workspace_id, 'read')
  ) then
    raise exception 'Chat unavailable' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', q.id, 'prompt', q.prompt, 'href', q.action->>'href',
      'status', case when q.status = 'open' and q.expires_at <= now() then 'expired' else q.status end
    ))
    from public.owner_questions q where q.brand_id = p_brand_id
      and q.source = 'onboarding' and q.action->>'type' = 'chat_instagram_booking_link'
  ), '[]'::jsonb);
end;
$$;

create function public.resolve_chat_recommendation_task(p_brand_id text, p_task_id uuid, p_choice text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_task public.owner_questions;
begin
  if auth.uid() is null or not exists (
    select 1 from public.brands b where b.id = p_brand_id and b.chat_enabled and b.archived_at is null
      and public.ws_can(b.workspace_id, 'edit')
  ) then
    raise exception 'Chat unavailable' using errcode = '42501';
  end if;
  if p_choice is null or p_choice not in ('done', 'skip') then
    raise exception 'Invalid task choice' using errcode = '22023';
  end if;

  select * into v_task from public.owner_questions q
    where q.id = p_task_id and q.brand_id = p_brand_id
      and q.source = 'onboarding' and q.action->>'type' = 'chat_instagram_booking_link'
    for update;
  if not found then
    raise exception 'Task unavailable' using errcode = '42501';
  end if;

  if v_task.status = 'open' then
    if v_task.expires_at <= now() then
      update public.owner_questions set status = 'expired' where id = p_task_id returning * into v_task;
    else
      update public.owner_questions set status = case when p_choice = 'done' then 'answered' else 'skipped' end,
        answer = jsonb_build_object('values', jsonb_build_array(p_choice)),
        answered_at = now(), answered_by = auth.uid()
        where id = p_task_id returning * into v_task;
    end if;
  end if;
  return jsonb_build_object('id', v_task.id, 'prompt', v_task.prompt,
    'href', v_task.action->>'href', 'status', v_task.status);
end;
$$;

revoke all on function public.finish_chat_recommendation(uuid,integer,text,jsonb,text,text)
  from public, anon, authenticated;
grant execute on function public.finish_chat_recommendation(uuid,integer,text,jsonb,text,text) to service_role;

revoke all on function public.read_chat_recommendation_tasks(text),
  public.resolve_chat_recommendation_task(text,uuid,text) from public, anon, service_role;
grant execute on function public.read_chat_recommendation_tasks(text),
  public.resolve_chat_recommendation_task(text,uuid,text) to authenticated;

commit;
```

### 20261228_chat_setup_checkpoints.sql

```sql
-- Keep the chat-only setup resumable and let the research worker discover Instagram.
begin;

create or replace function public.start_chat_brand(p_workspace uuid, p_actor uuid, p_domain text, p_site text,
  p_instagram text, p_zone text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_existing jsonb;
  v_id text;
  v_message public.chat_messages;
begin
  if coalesce(p_domain,'') !~ '^[a-z0-9.-]{1,253}$' or coalesce(p_instagram,'') !~ '^[a-z0-9._]{0,30}$'
    or length(coalesce(p_site,'')) not between 1 and 2000 or length(coalesce(p_zone,'')) not between 1 and 100 then
    raise exception 'Invalid onboarding details' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text || ':' || p_domain, 0));
  v_existing := public.find_chat_brand(p_workspace,p_actor,p_domain);
  if v_existing is not null then return v_existing; end if;

  v_id := 'brand_chat_' || replace(gen_random_uuid()::text, '-', '');
  insert into public.brands (id, workspace_id, name, created_by, chat_enabled)
    values (v_id, p_workspace, p_domain, p_actor, true);
  insert into public.brand_documents (brand_id, data, version, updated_by)
    values (v_id, jsonb_build_object(
      'id', v_id, 'name', p_domain, 'calendar', jsonb_build_array(),
      'brandInfo', jsonb_build_object('name',p_domain,'website',p_site,
        'platformHandles',jsonb_build_object('instagram',p_instagram)),
      'chatOnboarding', jsonb_build_object('domain',p_domain,'website',p_site,
        'instagram',p_instagram,'timeZone',p_zone,'stage','reading')
    ), 1, p_actor);
  v_message := public.append_chat_message(v_id, 'blanc:onboarding-start', 'blanc', null, 'job_update',
    'I’ll look up your business and bring back what I can verify.',
    '{"version":1,"role":"Strategist","job":"autonomous_plan"}');
  insert into public.chat_runs (thread_id, source_message_id, job_kind, request_key)
    values (v_message.thread_id, v_message.id, 'onboarding_read', 'onboarding-read');
  return jsonb_build_object('brandId',v_id,'chat',true,'created',true);
end;
$$;

create or replace function public.read_chat_home(p_brand_id text, p_before bigint default null)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare
  v_brand public.brands;
  v_thread uuid;
  v_setup jsonb;
  v_setup_version integer;
  v_messages jsonb;
  v_page_end bigint;
begin
  select * into v_brand from public.brands b where b.id = p_brand_id
    and b.chat_enabled and b.archived_at is null and public.ws_can(b.workspace_id,'read');
  if not found or auth.uid() is null then
    raise exception 'Chat unavailable' using errcode = '42501';
  end if;
  select id into v_thread from public.chat_threads where brand_id = p_brand_id;
  select data->'chatOnboarding', version into v_setup, v_setup_version from public.brand_documents where brand_id = p_brand_id;
  select coalesce(jsonb_agg(to_jsonb(m) - 'page_row' order by m.seq)
      filter (where m.page_row <= 30), '[]'::jsonb),
    case when count(*) > 30 then min(m.seq) filter (where m.page_row <= 30) end
    into v_messages, v_page_end from (
      select id, seq, actor, kind, body, payload, created_at,
        row_number() over (order by seq desc) as page_row
      from public.chat_messages where thread_id = v_thread and (p_before is null or seq < p_before)
      order by seq desc limit 31
    ) m;
  return jsonb_build_object(
    'name',v_brand.name,'brandId',v_brand.id,'messages',v_messages,'before',v_page_end,
    'setup',v_setup,'setupVersion',v_setup_version,'editable',public.ws_can(v_brand.workspace_id,'edit'),
    'pending',exists(select 1 from public.chat_runs where thread_id = v_thread and status in ('queued','running'))
  );
end;
$$;

create function public.save_chat_setup_checkpoint(
  p_brand text, p_actor uuid, p_version integer, p_request uuid, p_setup jsonb, p_info jsonb,
  p_body text, p_job text
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_live public.brand_documents;
  v_thread uuid;
  v_step text;
  v_next text;
  v_message public.chat_messages;
  v_key text := 'blanc:setup:' || p_request::text;
begin
  select d.* into v_live from public.brand_documents d join public.brands b on b.id = d.brand_id
    join public.workspace_members m on m.workspace_id = b.workspace_id and m.user_id = p_actor
    where b.id = p_brand and b.chat_enabled and b.archived_at is null and m.role in ('admin','marketer')
    for update of d;
  if not found then raise exception 'Chat unavailable' using errcode = '42501'; end if;
  select id into strict v_thread from public.chat_threads where brand_id = p_brand;
  if exists(select 1 from public.chat_messages where thread_id = v_thread and event_key = v_key) then
    return jsonb_build_object('version',v_live.version,'setup',v_live.data->'chatOnboarding');
  end if;
  if v_live.version <> p_version then raise exception 'Setup changed' using errcode = '40001'; end if;
  if exists(select 1 from public.chat_runs where thread_id = v_thread and status in ('queued','running')) then
    raise exception 'Setup is busy' using errcode = '40001';
  end if;
  v_step := v_live.data#>>'{chatOnboarding,onboardingStep}';
  v_next := p_setup->>'onboardingStep';
  if v_step is null or v_next is null or not (
    (v_step = v_next and (p_setup ? 'brandKit' or v_step = 'brand_kit' and p_job = 'onboarding_kit'))
    or (v_step,v_next) in (('findings','goal'),('photos','look'),('look','brand_kit'),('brand_kit','connect'),('connect','prepare_month'))
  ) or (p_job is not null and (p_job,v_next) not in (('onboarding_kit','brand_kit'),('verify_kit','prepare_month')))
    or p_info is not null and (v_step,v_next) <> ('photos','look') then
    raise exception 'Invalid setup checkpoint' using errcode = '22023';
  end if;
  update public.brand_documents
    set data = jsonb_set(case when p_info is null then data else jsonb_set(data,'{brandInfo}',p_info) end,
        '{chatOnboarding}', p_setup),
      version = version + 1, updated_by = p_actor, updated_at = now()
    where brand_id = p_brand returning * into v_live;
  v_message := public.append_chat_message(p_brand, v_key, 'blanc', null, 'job_update',
    coalesce(p_body, 'I saved your Brand Kit edit.'), '{"version":1,"role":"Strategist","job":"autonomous_plan"}');
  if p_job is not null then
    insert into public.chat_runs(thread_id,source_message_id,job_kind,request_key)
      values(v_thread,v_message.id,p_job,v_key);
  end if;
  return jsonb_build_object('version',v_live.version,'setup',v_live.data->'chatOnboarding');
end;
$$;

revoke all on function public.save_chat_setup_checkpoint(text,uuid,integer,uuid,jsonb,jsonb,text,text) from public, anon, authenticated;
grant execute on function public.save_chat_setup_checkpoint(text,uuid,integer,uuid,jsonb,jsonb,text,text) to service_role;
commit;
```

### 20261229_chat_month_review.sql

```sql
-- Add chat month planning and version-checked approval to the existing posts and documents.
begin;

alter table public.posts drop constraint if exists posts_platform_check;
alter table public.posts add constraint posts_platform_check check (platform in
  ('instagram','facebook','linkedin','x','whatsapp_status','google_business_profile','youtube','tiktok','pinterest')) not valid;

create function public.commit_chat_month_plan(p_brand text, p_lease uuid, p_session jsonb, p_posts jsonb)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_doc public.brand_documents;
begin
  select d.* into v_doc from public.brand_documents d join public.brands b on b.id = d.brand_id
    where b.id = p_brand and b.chat_enabled and b.archived_at is null and b.id like 'brand_chat_%' for update of d;
  if not found or (v_doc.data#>>'{chatOnboarding,monthPlanLease,id}') is distinct from p_lease::text
    or v_doc.data#>>'{chatOnboarding,monthSession,id}' is not null then return false; end if;
  if jsonb_typeof(p_posts) <> 'array' or jsonb_array_length(p_posts) not between 1 and 400
    or jsonb_array_length(p_posts) <> jsonb_array_length(p_session->'postIds') then
    raise exception 'Invalid monthly plan' using errcode = '22023';
  end if;
  insert into public.posts (id, brand_id, platform, format, scheduled_for, source, plan_slot, content)
    select item.id, p_brand, item.platform, item.format, item.scheduled_for, 'plan', item.plan_slot, item.content
    from jsonb_to_recordset(p_posts) as item(id text, platform text, format text, scheduled_for timestamptz, plan_slot text, content jsonb)
    where p_session->'postIds' ? item.id and item.content#>>'{chatMonth,sessionId}' = p_session->>'id';
  if not found then raise exception 'Empty monthly plan' using errcode = '22023'; end if;
  update public.brand_documents
    set data = jsonb_set(data #- '{chatOnboarding,monthPlanLease}', '{chatOnboarding,monthSession}', p_session),
      version = version + 1, updated_at = now() where brand_id = p_brand;
  return true;
end;
$$;

create function public.open_chat_month_review(p_brand text, p_session uuid, p_ready timestamptz, p_measured boolean)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_doc jsonb;
  v_session jsonb;
  v_setup jsonb;
begin
  select d.data into v_doc from public.brand_documents d join public.brands b on b.id = d.brand_id
    where b.id = p_brand and b.chat_enabled and b.archived_at is null for update of d;
  if not found then return false; end if;
  v_session := v_doc#>'{chatOnboarding,monthSession}';
  if v_session->>'id' is distinct from p_session::text or v_session->>'status' is distinct from 'building' then return false; end if;
  v_session := v_session || jsonb_build_object('status','review','readyAt',p_ready,'reviewDeadline',p_ready + interval '3 days');
  v_setup := v_doc->'chatOnboarding' || jsonb_build_object(
    'monthSession', v_session, 'onboardingStep','approve_month','firstMonthReadyAt', p_ready);
  if p_measured then
    v_setup := v_setup || jsonb_build_object('monthWait',jsonb_build_object(
      'source','live_preview','startedAt',v_session->>'startedAt','readyAt',p_ready));
  end if;
  update public.brand_documents set data = jsonb_set(data,'{chatOnboarding}',v_setup),
    version = version + 1, updated_at = now() where brand_id = p_brand;
  perform public.append_chat_message(p_brand, 'blanc:month-ready:' || p_session::text, 'blanc', null, 'action',
    'You can review your first month now. I’ve put finished posts together and marked anything that still needs a detail.',
    jsonb_build_object('version',1,'role','Designer','job','art_director','references',jsonb_build_array(
      jsonb_build_object('label','Review the month','href','/lab/chat-v3/proof-map?brandId=' || p_brand || '&tab=month','role','Designer'))));
  return true;
end;
$$;

create function public.approve_chat_month_posts(p_brand text, p_actor uuid, p_session uuid, p_posts jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_doc jsonb;
  v_session jsonb;
  v_setup jsonb;
  v_item record;
  v_post public.posts;
  v_count integer := 0;
  v_at timestamptz := now();
begin
  select d.data into v_doc from public.brand_documents d join public.brands b on b.id = d.brand_id
    join public.workspace_members m on m.workspace_id = b.workspace_id and m.user_id = p_actor
    where b.id = p_brand and b.chat_enabled and b.archived_at is null and m.role in ('admin','marketer') for update of d;
  if not found then raise exception 'Chat unavailable' using errcode = '42501'; end if;
  v_session := v_doc#>'{chatOnboarding,monthSession}';
  if v_session->>'id' is distinct from p_session::text or v_session->>'status' not in ('review','approved') then
    raise exception 'The month is not ready for review' using errcode = '40001';
  end if;
  for v_item in select * from jsonb_to_recordset(p_posts)
    as item(id text, version integer, schedule boolean, hash text, urls text[])
    order by id loop
    select * into v_post from public.posts where id = v_item.id and brand_id = p_brand for update;
    if not found or v_post.content#>>'{chatMonth,sessionId}' is distinct from p_session::text
      or v_post.content#>'{chatMonth,held}' is not null
      or coalesce(length(btrim(v_post.content->>'outerCaption')),0) < 1
      or (v_post.format not in ('text','reel') and v_post.content#>>'{finishedPictures,author}' is distinct from 'claude')
      or (v_post.format = 'reel' and coalesce(length(v_post.content#>>'{reel,url}'),0) < 1) then
      raise exception 'The post is not ready' using errcode = '40001';
    end if;
    if v_post.approved_at is not null then continue; end if;
    if v_post.version is distinct from v_item.version then raise exception 'The post has changed' using errcode = '40001'; end if;
    update public.posts set approved_at = v_at, approved_by = p_actor, version = version + 1, updated_at = v_at
      where id = v_post.id;
    if v_item.schedule and v_post.scheduled_for > v_at then
      insert into public.scheduled_posts(brand_id, post_id, platform, run_at, text_hash, image_urls, created_by)
        values(p_brand,v_post.id,v_post.platform,v_post.scheduled_for,v_item.hash,v_item.urls,p_actor) on conflict do nothing;
    end if;
    v_count := v_count + 1;
  end loop;
  if v_count > 0 and v_session->>'status' = 'review' then
    v_setup := v_doc->'chatOnboarding' || jsonb_build_object('stage','ready','firstMonthApprovedAt',v_at,
      'monthSession',v_session || jsonb_build_object('status','approved','approvedAt',v_at));
    update public.brand_documents set data = jsonb_set(data,'{chatOnboarding}',v_setup),
      version = version + 1, updated_at = v_at where brand_id = p_brand;
    perform public.append_chat_message(p_brand, 'blanc:month-approved:' || p_session::text, 'blanc', null, 'action',
      'I’ve saved your approvals. Anything still held stays out of the schedule.',
      '{"version":1,"role":"Strategist","job":"autonomous_plan"}');
  end if;
  return jsonb_build_object('approved',v_count);
end;
$$;

revoke all on function public.commit_chat_month_plan(text,uuid,jsonb,jsonb), public.open_chat_month_review(text,uuid,timestamptz,boolean),
  public.approve_chat_month_posts(text,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.commit_chat_month_plan(text,uuid,jsonb,jsonb), public.open_chat_month_review(text,uuid,timestamptz,boolean),
  public.approve_chat_month_posts(text,uuid,uuid,jsonb) to service_role;
commit;
```

### 20261230_chat_owner_loops.sql

```sql
-- Persist in-app daily notes, deadline reminders and pause/resume in existing chat and post tables.
begin;

create function public.deliver_chat_owner_loop(p_brand text, p_date date, p_category text,
  p_key text, p_body text, p_payload jsonb)
returns text language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_thread uuid;
  v_key text;
begin
  if p_category not in ('daily','extra','urgent','week','reminder') or p_date is null
    or coalesce(length(p_key),0) not between 1 and 100 or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Invalid owner note' using errcode = '22023';
  end if;
  select t.id into v_thread from public.chat_threads t join public.brands b on b.id = t.brand_id
    where b.id = p_brand and b.chat_enabled and b.archived_at is null for update of t;
  if not found then return 'unavailable'; end if;
  v_key := 'blanc:loop:' || p_category || ':' || case when p_category = 'daily' then p_date::text else p_key end;
  if exists(select 1 from public.chat_messages where thread_id = v_thread and event_key = v_key) then
    return 'already_sent';
  end if;
  if p_category = 'extra' and exists (
    select 1 from public.chat_messages where thread_id = v_thread and actor = 'blanc'
      and payload->>'loopDate' = p_date::text and payload->>'loopKind' = 'extra'
  ) then return 'budget_reached'; end if;

  perform public.append_chat_message(p_brand, v_key, 'blanc', null, 'digest', p_body,
    p_payload || jsonb_build_object('version',1,'loopDate',p_date,'loopKind',p_category));
  return 'sent';
end;
$$;

create function public.finish_chat_pause_turn(p_run uuid, p_attempt integer, p_paused boolean,
  p_until timestamptz, p_actions jsonb, p_body text)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_branch public.chat_runs;
  v_brand text;
  v_doc jsonb;
  v_setup jsonb;
  v_item record;
  v_post public.posts;
  v_undo jsonb := '[]';
  v_body text;
begin
  select r.* into v_branch from public.chat_runs r join public.chat_messages m on m.id = r.source_message_id
    where r.id = p_run and r.job_kind = 'owner_turn' and r.status = 'running' and r.attempts = p_attempt
      and m.actor = 'owner' for update of r;
  if not found then return false; end if;
  select t.brand_id, d.data into v_brand, v_doc from public.chat_threads t
    join public.brands b on b.id = t.brand_id join public.brand_documents d on d.brand_id = b.id
    where t.id = v_branch.thread_id and b.chat_enabled and b.archived_at is null for update of d;
  if not found then return false; end if;
  v_setup := v_doc->'chatOnboarding';
  if p_paused then
    if not v_setup ? 'pause' then
      v_setup := v_setup || jsonb_build_object('pause',jsonb_strip_nulls(jsonb_build_object('at',now(),'until',p_until)));
      update public.scheduled_posts set status = 'needs_attention',
        note = 'Paused in BLANC. This post is held.', updated_at = now()
        where brand_id = v_brand and status = 'scheduled';
    end if;
    v_body := 'I’ve paused your delivery. I’ll hold the posts that haven’t gone out yet.';
  else
    if v_setup ? 'pause' then
      for v_item in select * from jsonb_to_recordset(coalesce(p_actions,'[]'::jsonb))
        as item(id text, version integer, next timestamptz, state text) order by id loop
        select * into v_post from public.posts where id = v_item.id and brand_id = v_brand
          and approved_at is not null and published_at is null for update;
        if not found or v_post.version is distinct from v_item.version then
          raise exception 'The schedule changed' using errcode = '40001';
        end if;
        if v_item.state not in ('move','review','shelve') or v_item.state = 'move' and v_item.next <= now() then
          raise exception 'Invalid recovery change' using errcode = '22023';
        end if;
        v_undo := v_undo || jsonb_build_array(jsonb_build_object('id',v_post.id,'version',v_post.version,
          'slot',v_post.scheduled_for,'approval',v_post.approved_at,'approvedBy',v_post.approved_by,'month',v_post.content->'chatMonth'));
        update public.posts set version = version + 1, updated_at = now(),
          scheduled_for = case when v_item.state = 'move' then v_item.next else null end,
          approved_at = case when v_item.state = 'review' then null else approved_at end,
          approved_by = case when v_item.state = 'review' then null else approved_by end,
          content = case when v_item.state = 'shelve' then jsonb_set(content,'{chatMonth,shareState}','"shelved"') else content end
          where id = v_post.id;
        if v_item.state = 'move' then
          update public.scheduled_posts set run_at = v_item.next, updated_at = now()
            where brand_id = v_brand and post_id = v_post.id and status = 'needs_attention'
              and note = 'Paused in BLANC. This post is held.';
        end if;
      end loop;
      update public.scheduled_posts set status = 'scheduled', note = null, updated_at = now()
        where brand_id = v_brand and status = 'needs_attention' and run_at > now()
          and note = 'Paused in BLANC. This post is held.'
          and exists (select 1 from public.posts p where p.id = post_id and p.approved_at is not null and p.scheduled_for is not null);
      v_setup := v_setup - 'pause';
      if jsonb_array_length(v_undo) > 0 then
        v_setup := v_setup || jsonb_build_object('pauseUndo',jsonb_build_object('id',p_run,'changes',v_undo,'started',v_doc#>>'{chatOnboarding,pause,at}'));
      end if;
    end if;
    v_body := coalesce(p_body,'Your delivery is back on.');
  end if;
  return public.finish_chat_run(p_run,p_attempt,'action',v_body,
    jsonb_build_object('version',1,'role','Strategist','job','autonomous_plan') || case when jsonb_array_length(v_undo) > 0
      then jsonb_build_object('pauseUndo',p_run) else '{}'::jsonb end,v_setup,null,false);
end;
$$;

revoke all on function public.deliver_chat_owner_loop(text,date,text,text,text,jsonb),
  public.finish_chat_pause_turn(uuid,integer,boolean,timestamptz,jsonb,text) from public, anon, authenticated;
grant execute on function public.deliver_chat_owner_loop(text,date,text,text,text,jsonb),
  public.finish_chat_pause_turn(uuid,integer,boolean,timestamptz,jsonb,text) to service_role;

create function public.expire_chat_shares(p_brand text, p_now timestamptz)
returns integer language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_setup jsonb;
  v_today date;
  v_count integer;
begin
  select d.data->'chatOnboarding' into v_setup from public.brand_documents d join public.brands b on b.id = d.brand_id
    where b.id = p_brand and b.chat_enabled and b.archived_at is null;
  if not found or v_setup#>>'{monthSession,status}' is distinct from 'approved' then return 0; end if;
  v_today := (p_now at time zone (v_setup->>'timeZone'))::date;
  update public.posts p set content = jsonb_set(content,'{chatMonth,shareState}','"not_shared"'),
    version = version + 1, updated_at = now()
    where p.brand_id = p_brand and p.approved_at is not null and p.published_at is null and p.content ? 'chatMonth'
      and (p.scheduled_for at time zone (v_setup->>'timeZone'))::date < v_today
      and coalesce(p.content#>>'{chatMonth,shareState}','ready') = 'ready'
      and not exists(select 1 from public.scheduled_posts s where s.brand_id = p_brand and s.post_id = p.id
        and s.status in ('scheduled', 'running', 'published', 'unknown')
      );
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create function public.undo_chat_pause_recovery(p_brand text, p_actor uuid, p_undo uuid)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_doc jsonb;
  v_setup jsonb;
  v_item record;
  v_changed integer;
begin
  select d.data into v_doc from public.brand_documents d join public.brands b on b.id = d.brand_id
    join public.workspace_members m on m.workspace_id = b.workspace_id and m.user_id = p_actor
    where b.id = p_brand and b.chat_enabled and b.archived_at is null and m.role in ('admin','marketer') for update of d;
  if not found then raise exception 'Chat unavailable' using errcode = '42501'; end if;
  v_setup := v_doc->'chatOnboarding';
  if v_setup#>>'{pauseUndo,id}' is distinct from p_undo::text then return false; end if;
  for v_item in select * from jsonb_to_recordset(v_setup#>'{pauseUndo,changes}')
    as item(id text, version integer, slot timestamptz, approval timestamptz, "approvedBy" uuid, month jsonb)
    order by id loop
    update public.posts set version = version + 1, updated_at = now(),
      scheduled_for = v_item.slot, approved_at = v_item.approval, approved_by = v_item."approvedBy",
      content = jsonb_set(content,'{chatMonth}',v_item.month)
      where id = v_item.id and brand_id = p_brand and published_at is null and version = v_item.version + 1
        and not exists (select 1 from public.scheduled_posts where brand_id = p_brand and post_id = v_item.id
          and status in ('running','published','unknown'));
    get diagnostics v_changed = row_count;
    if v_changed <> 1 then raise exception 'A post changed after recovery' using errcode = '40001'; end if;
    update public.scheduled_posts set status = 'needs_attention', run_at = v_item.slot,
      note = 'Paused in BLANC. This post is held.', updated_at = now()
      where brand_id = p_brand and post_id = v_item.id and status in ('scheduled','needs_attention');
  end loop;
  v_setup := (v_setup - 'pauseUndo') || jsonb_build_object('pause',jsonb_build_object('at',coalesce(v_setup#>>'{pauseUndo,started}',now()::text)));
  update public.brand_documents set data = jsonb_set(data,'{chatOnboarding}',v_setup),
    updated_at = now(), version = version + 1 where brand_id = p_brand;
  perform public.append_chat_message(p_brand,'blanc:undo-pause:' || p_undo::text,'blanc',null,'action',
    'I put the posts back where they were and paused delivery again.','{"version":1,"role":"Strategist","job":"autonomous_plan"}');
  return true;
end;
$$;

revoke all on function public.expire_chat_shares(text,timestamptz), public.undo_chat_pause_recovery(text,uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.expire_chat_shares(text,timestamptz), public.undo_chat_pause_recovery(text,uuid,uuid) to service_role;
commit;
```

### 20261231_chat_round4_spend_gate.sql

```sql
-- Account for every paid request in the existing owner usage ledger.
begin;

create or replace function public.reserve_chat_spend(p_brand text, p_id uuid, p_run uuid, p_provider text,
  p_model text, p_currency text, p_reserved integer)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_owner uuid;
  v_month date := date_trunc('month', now() at time zone 'UTC')::date;
  v_cap bigint;
  v_used bigint;
  v_reserved_usd bigint;
begin
  select w.created_by into v_owner from public.brands b join public.workspaces w on w.id = b.workspace_id
    where b.id = p_brand and b.chat_enabled and b.archived_at is null;
  if v_owner is null then return false; end if;
  if p_run is not null and not exists (select 1 from public.chat_runs r
    join public.chat_threads t on t.id = r.thread_id where r.id = p_run and t.brand_id = p_brand) then
    return false;
  end if;
  if p_provider in ('claude','fal') and p_currency is distinct from 'USD' then return false; end if;
  v_cap := case p_provider when 'claude' then 30000000 when 'fal' then 30000000 end;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text || ':' || v_month::text, 1));
  if exists (select 1 from public.chat_provider_usage where id = p_id) then return false; end if;
  if v_cap is not null then
    select coalesce(sum(coalesce(actual,reserved)),0) into v_used from public.chat_provider_usage
      where owner_id = v_owner and month = v_month and provider = p_provider;
    if v_used + p_reserved > v_cap then return false; end if;
  end if;
  -- Reserve every supported provider against one cap. The EUR multiplier is a conservative envelope.
  select coalesce(sum(case when currency = 'EUR' then ceil(coalesce(actual,reserved) * 1.5)
      else coalesce(actual,reserved) end),0) into v_reserved_usd
    from public.chat_provider_usage where owner_id = v_owner and month = v_month;
  if v_reserved_usd + (case when p_currency = 'EUR' then ceil(p_reserved * 1.5) else p_reserved end) > 30000000 then
    return false;
  end if;
  insert into public.chat_provider_usage
    (id,owner_id,brand_id,run_id,month,provider,model,currency,reserved)
    values (p_id,v_owner,p_brand,p_run,v_month,p_provider,p_model,p_currency,p_reserved);
  return true;
end;
$$;

create function public.note_chat_fal_run(p_id uuid, p_provider_run text)
returns boolean language sql security definer set search_path = pg_catalog, public as $$
  with noted as (
    update public.chat_provider_usage set receipt = coalesce(receipt, '{}'::jsonb) || jsonb_build_object('requestId',p_provider_run)
    where id = p_id and provider = 'fal' and settled_at is null and coalesce(p_provider_run,'') ~ '^[A-Za-z0-9-]{8,96}$'
    returning id
  ) select exists(select from noted);
$$;

revoke all on function public.note_chat_fal_run(uuid,text) from public, anon, authenticated;
grant execute on function public.note_chat_fal_run(uuid,text) to service_role;
commit;
```

### 20270101_chat_timely_swap.sql

```sql
-- Move or shelve the replaced evergreen post in the same transaction as the timely approval.
begin;

create or replace function public.approve_chat_month_posts(p_brand text, p_actor uuid, p_session uuid, p_posts jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_doc jsonb;
  v_session jsonb;
  v_setup jsonb;
  v_item record;
  v_post public.posts;
  v_replaced public.posts;
  v_count integer := 0;
  v_at timestamptz := now();
begin
  select d.data into v_doc from public.brand_documents d join public.brands b on b.id = d.brand_id
    join public.workspace_members m on m.workspace_id = b.workspace_id and m.user_id = p_actor
    where b.id = p_brand and b.chat_enabled and b.archived_at is null and m.role in ('admin','marketer') for update of d;
  if not found then raise exception 'Chat unavailable' using errcode = '42501'; end if;
  v_session := v_doc#>'{chatOnboarding,monthSession}';
  if v_session->>'id' is distinct from p_session::text or v_session->>'status' not in ('review','approved') then
    raise exception 'The month is not ready for review' using errcode = '40001';
  end if;
  for v_item in select * from jsonb_to_recordset(p_posts)
    as item(id text, version integer, schedule boolean, hash text, urls text[], replace_id text, replace_version integer, replace_at timestamptz)
    order by id loop
    select * into v_post from public.posts where id = v_item.id and brand_id = p_brand for update;
    if not found or v_post.content#>>'{chatMonth,sessionId}' is distinct from p_session::text
      or v_post.content#>'{chatMonth,held}' is not null
      or coalesce(length(btrim(v_post.content->>'outerCaption')),0) < 1
      or (v_post.format not in ('text','reel') and v_post.content#>>'{finishedPictures,author}' is distinct from 'claude')
      or (v_post.format = 'reel' and coalesce(length(v_post.content#>>'{reel,url}'),0) < 1) then
      raise exception 'The post is not ready' using errcode = '40001';
    end if;
    if v_post.approved_at is not null then continue; end if;
    if v_post.version is distinct from v_item.version then raise exception 'The post has changed' using errcode = '40001'; end if;
    if v_post.content#>>'{chatMonth,replacedPostId}' is not null then
      if v_post.content#>>'{chatMonth,replacedPostId}' is distinct from v_item.replace_id then
        raise exception 'The swap was not confirmed' using errcode = '40001';
      end if;
      select * into v_replaced from public.posts where id = v_item.replace_id and brand_id = p_brand for update;
      if not found or v_replaced.version is distinct from v_item.replace_version or v_replaced.approved_at is null
        or v_replaced.published_at is not null or v_replaced.scheduled_for is null or v_replaced.scheduled_for <= v_at
        or v_replaced.platform is distinct from v_post.platform
        or v_replaced.content#>>'{chatMonth,sessionId}' is distinct from p_session::text
        or v_replaced.content#>>'{chatMonth,timelyUntil}' is not null
        or jsonb_array_length(coalesce(v_replaced.content#>'{chatMonth,reviewFlags}','[]'::jsonb)) > 0
        or (v_item.replace_at is not null and (v_item.replace_at <= v_at or v_item.replace_at <= v_post.scheduled_for)) then
        raise exception 'The evergreen post or slot has changed' using errcode = '40001';
      end if;
      perform 1 from public.scheduled_posts where brand_id = p_brand and post_id = v_item.replace_id for update;
      if exists (select 1 from public.scheduled_posts where brand_id = p_brand and post_id = v_item.replace_id
        and status in ('running','published','unknown')) then
        raise exception 'The evergreen post may already be out' using errcode = '40001';
      end if;
      update public.posts set scheduled_for = v_item.replace_at, version = version + 1, updated_at = v_at,
        content = case when v_item.replace_at is null then jsonb_set(content,'{chatMonth,shareState}','"shelved"') else content end
        where id = v_replaced.id;
      update public.scheduled_posts set run_at = coalesce(v_item.replace_at,run_at),
        status = case when v_item.replace_at is null then 'cancelled' else status end,
        note = case when v_item.replace_at is null then 'Shelved to make room for a timely post.' else note end,
        updated_at = v_at where brand_id = p_brand and post_id = v_replaced.id and status = 'scheduled';
    end if;
    update public.posts set approved_at = v_at, approved_by = p_actor, version = version + 1, updated_at = v_at
      where id = v_post.id;
    if v_item.schedule and v_post.scheduled_for > v_at then
      insert into public.scheduled_posts(brand_id, post_id, platform, run_at, text_hash, image_urls, created_by)
        values(p_brand,v_post.id,v_post.platform,v_post.scheduled_for,v_item.hash,v_item.urls,p_actor) on conflict do nothing;
    end if;
    v_count := v_count + 1;
  end loop;
  if v_count > 0 and v_session->>'status' = 'review' then
    v_setup := v_doc->'chatOnboarding' || jsonb_build_object('stage','ready','firstMonthApprovedAt',v_at,
      'monthSession',v_session || jsonb_build_object('status','approved','approvedAt',v_at));
    update public.brand_documents set data = jsonb_set(data,'{chatOnboarding}',v_setup),
      version = version + 1, updated_at = v_at where brand_id = p_brand;
    perform public.append_chat_message(p_brand, 'blanc:month-approved:' || p_session::text, 'blanc', null, 'action',
      'I’ve saved your approvals. Anything still held stays out of the schedule.',
      '{"version":1,"role":"Strategist","job":"autonomous_plan"}');
  end if;
  return jsonb_build_object('approved',v_count);
end;
$$;

commit;
```
