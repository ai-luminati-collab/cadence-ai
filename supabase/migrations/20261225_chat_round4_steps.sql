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
