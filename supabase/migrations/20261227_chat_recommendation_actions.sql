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
