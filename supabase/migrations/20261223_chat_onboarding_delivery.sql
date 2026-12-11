-- Local review. Apply separately from 20261222.
begin;

create function public.find_chat_brand(p_workspace uuid, p_actor uuid, p_domain text)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare
  v_brand public.brands;
begin
  if not exists (select 1 from public.workspace_members
    where workspace_id = p_workspace and user_id = p_actor and role in ('admin', 'marketer')) then
    raise exception 'Brand edit permission required' using errcode = '42501';
  end if;
  select b.* into v_brand from public.brands b
    join public.brand_documents d on d.brand_id = b.id
    where b.workspace_id = p_workspace and (
      d.data#>>'{chatOnboarding,domain}' = p_domain or
      regexp_replace((regexp_match(regexp_replace(lower(btrim(d.data#>>'{brandInfo,website}')),
        '^https?://', ''), '^[a-z0-9.-]+'))[1], '^www[.]', '') = p_domain
    )
    order by b.chat_enabled, b.created_at limit 1;
  if not found then return null; end if;
  return jsonb_build_object('brandId',v_brand.id,'chat',v_brand.chat_enabled and v_brand.archived_at is null,'created',false);
end;
$$;

create function public.start_chat_brand(p_workspace uuid, p_actor uuid, p_domain text, p_site text,
  p_instagram text, p_zone text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_existing jsonb;
  v_id text;
  v_message public.chat_messages;
begin
  if coalesce(p_domain,'') !~ '^[a-z0-9.-]{1,253}$' or coalesce(p_instagram,'') !~ '^[a-z0-9._]{1,30}$'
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
    'I’m reading your website and checking your Instagram baseline.',
    '{"version":1,"role":"Strategist","job":"autonomous_plan"}');
  insert into public.chat_runs (thread_id, source_message_id, job_kind, request_key)
    values (v_message.thread_id, v_message.id, 'onboarding_read', 'onboarding-read');
  return jsonb_build_object('brandId',v_id,'chat',true,'created',true);
end;
$$;

create function public.read_chat_home(p_brand_id text, p_before bigint default null)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare
  v_brand public.brands;
  v_thread uuid;
  v_setup jsonb;
  v_messages jsonb;
  v_page_end bigint;
begin
  select * into v_brand from public.brands b where b.id = p_brand_id
    and b.chat_enabled and b.archived_at is null and public.ws_can(b.workspace_id,'read');
  if not found or auth.uid() is null then
    raise exception 'Chat unavailable' using errcode = '42501';
  end if;
  select id into v_thread from public.chat_threads where brand_id = p_brand_id;
  select data->'chatOnboarding' into v_setup from public.brand_documents where brand_id = p_brand_id;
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
    'setup',v_setup,'editable',public.ws_can(v_brand.workspace_id,'edit'),
    'pending',exists(select 1 from public.chat_runs where thread_id = v_thread and status in ('queued','running'))
  );
end;
$$;

create function public.claim_chat_run(p_brand_id text default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_run public.chat_runs;
  v_claim jsonb;
begin
  select r.* into v_run from public.chat_runs r
    join public.chat_threads t on t.id = r.thread_id
    join public.brands b on b.id = t.brand_id
    join public.chat_messages m on m.id = r.source_message_id
    where b.chat_enabled and b.archived_at is null and (p_brand_id is null or b.id = p_brand_id)
      and (r.status = 'queued' or (r.status = 'running' and r.lease_until <= now()))
      and not exists (
        select 1 from public.chat_runs earlier join public.chat_messages older on older.id = earlier.source_message_id
        where earlier.thread_id = t.id and earlier.status in ('queued','running') and older.seq < m.seq
      )
    order by r.created_at, r.id for update of r skip locked limit 1;
  if not found then return null; end if;
  update public.chat_runs set status = 'running', attempts = attempts + 1,
    lease_until = now() + interval '2 minutes', updated_at = now()
    where id = v_run.id returning * into v_run;
  select jsonb_build_object('id',v_run.id,'attempt',v_run.attempts,'kind',v_run.job_kind,
    'brandId',b.id,'name',b.name,'setup',d.data->'chatOnboarding','body',m.body,
    'afterOnboardingQuestion',exists(
      select 1 from public.chat_messages older
      where older.thread_id = v_run.thread_id and older.actor = 'blanc' and older.kind = 'action' and older.seq < m.seq
    ),
    'history',coalesce((
      select jsonb_agg(to_jsonb(recent) order by recent.seq) from (
        select seq, actor, kind, body from public.chat_messages
        where thread_id = v_run.thread_id and seq <= m.seq and kind <> 'job_update'
        order by seq desc limit 10
      ) recent
    ), '[]'::jsonb))
    into v_claim from public.chat_threads t join public.brands b on b.id = t.brand_id
    left join public.brand_documents d on d.brand_id = b.id
    join public.chat_messages m on m.id = v_run.source_message_id
    where t.id = v_run.thread_id;
  return v_claim;
end;
$$;

create function public.finish_chat_run(p_run uuid, p_attempt integer, p_kind text, p_body text,
  p_payload jsonb, p_setup jsonb, p_name text, p_failed boolean)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_brand text;
begin
  select t.brand_id into v_brand from public.chat_runs r join public.chat_threads t on t.id = r.thread_id
    where r.id = p_run and r.status = 'running' and r.attempts = p_attempt
    for update of r;
  if not found then return false; end if;

  if p_name is not null then
    perform 1 from public.brands where id = v_brand for no key update;
  end if;
  perform public.append_chat_message(v_brand, 'blanc:run:' || p_run::text, 'blanc', null,
    p_kind, p_body, p_payload);
  if p_setup is not null then
    update public.brand_documents set
      data = jsonb_set(data,'{chatOnboarding}',p_setup), version = version + 1, updated_at = now()
      where brand_id = v_brand;
  end if;
  if p_name is not null then
    update public.brands set name = p_name where id = v_brand;
    update public.brand_documents set
      data = jsonb_set(jsonb_set(data,'{name}',to_jsonb(p_name)), '{brandInfo,name}',to_jsonb(p_name)),
      version = version + 1, updated_at = now()
      where brand_id = v_brand;
  end if;
  update public.chat_runs set status = case when p_failed then 'failed' else 'succeeded' end,
    lease_until = null, updated_at = now() where id = p_run;
  return true;
end;
$$;

create unique index chat_messages_weekly_slot_idx on public.chat_messages
  (thread_id, (payload->>'week'), (payload->>'slot'))
  where payload ? 'week' and payload ? 'slot' and actor = 'blanc';

create function public.deliver_chat_note(p_brand_id text, p_week date, p_key text,
  p_category text, p_body text, p_payload jsonb)
returns text language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_thread uuid;
  v_key text;
  v_slot text;
begin
  if coalesce(p_category,'') not in ('weekly','ordinary','urgent') or p_week is null
    or extract(isodow from p_week) <> 1 or p_key is null or length(p_key) not between 1 and 130
    or p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Invalid delivery' using errcode = '22023';
  end if;
  perform 1 from public.brands where id = p_brand_id and chat_enabled and archived_at is null for share;
  if not found then return 'unavailable'; end if;
  select id into v_thread from public.chat_threads where brand_id = p_brand_id for update;
  if not found then return 'unavailable'; end if;

  v_key := case when p_category = 'weekly' then 'blanc:weekly:' || p_week::text
    else 'blanc:alert:' || p_key end;
  if exists (select 1 from public.chat_messages where thread_id = v_thread and event_key = v_key)
    then return 'already_sent'; end if;
  if p_category = 'weekly' then
    v_slot := 'weekly';
  elsif p_category = 'ordinary' then
    select slot into v_slot from (values ('extra-1'), ('extra-2')) slots(slot)
      where not exists (select 1 from public.chat_messages m where m.thread_id = v_thread
        and m.payload->>'week' = p_week::text and m.payload->>'slot' = slots.slot)
      order by slot limit 1;
    if not found then return 'budget_reached'; end if;
  end if;

  perform public.append_chat_message(p_brand_id, v_key, 'blanc', null, 'digest', p_body,
    (p_payload - 'slot' - 'week') || jsonb_build_object('version',1,'week',p_week::text)
      || case when v_slot is null then '{}'::jsonb else jsonb_build_object('slot',v_slot) end);
  return 'sent';
end;
$$;

revoke all on function public.find_chat_brand(uuid,uuid,text), public.start_chat_brand(uuid,uuid,text,text,text,text),
  public.claim_chat_run(text), public.finish_chat_run(uuid,integer,text,text,jsonb,jsonb,text,boolean),
  public.deliver_chat_note(text,date,text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.find_chat_brand(uuid,uuid,text), public.start_chat_brand(uuid,uuid,text,text,text,text),
  public.claim_chat_run(text), public.finish_chat_run(uuid,integer,text,text,jsonb,jsonb,text,boolean),
  public.deliver_chat_note(text,date,text,text,text,jsonb) to service_role;
revoke all on function public.read_chat_home(text,bigint) from public, anon;
grant execute on function public.read_chat_home(text,bigint) to authenticated;

commit;
