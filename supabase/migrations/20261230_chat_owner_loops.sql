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
