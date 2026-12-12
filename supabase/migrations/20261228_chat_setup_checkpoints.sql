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
