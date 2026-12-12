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
