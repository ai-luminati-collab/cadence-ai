-- Stale Claude and Scaleway holds stop counting against the owner's monthly caps.
-- A hold is written before each paid request and settled after it. When a request is cut off before
-- settlement (a timeout or a stopped function), the hold used to count at its full ceiling for the rest
-- of the month, so a few cut-off calls could exhaust the budget while nothing was being spent.
-- No Claude request runs longer than 150 seconds, so a Claude or Scaleway hold that is still unsettled
-- after 15 minutes belongs to a request that ended. Trade-off: a request cut off after the provider
-- billed it (a client timeout or a stopped function) also stops counting, so real spend can be slightly
-- under-counted. Fal and Apify holds keep counting until their receipts are reconciled, because those
-- jobs settle later by design.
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
    select coalesce(sum(coalesce(actual, case when provider in ('claude','scaleway')
        and created_at < now() - interval '15 minutes' then 0 else reserved end)),0) into v_used
      from public.chat_provider_usage
      where owner_id = v_owner and month = v_month and provider = p_provider;
    if v_used + p_reserved > v_cap then return false; end if;
  end if;
  -- Reserve every supported provider against one cap. The EUR multiplier is a conservative envelope.
  select coalesce(sum(case when currency = 'EUR' then ceil(coalesce(actual, case when provider in ('claude','scaleway')
        and created_at < now() - interval '15 minutes' then 0 else reserved end) * 1.5)
      else coalesce(actual, case when provider in ('claude','scaleway')
        and created_at < now() - interval '15 minutes' then 0 else reserved end) end),0) into v_reserved_usd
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

commit;
