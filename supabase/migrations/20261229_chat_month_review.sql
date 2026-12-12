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
