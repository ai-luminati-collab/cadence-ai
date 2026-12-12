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
