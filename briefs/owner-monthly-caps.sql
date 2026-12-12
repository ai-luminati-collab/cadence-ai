-- Pending approval. USD figures are in millionths. Does not reset any spend.
-- One observed 8-post month cost $5.767148 ($3.833048 Claude, $1.869 Fal,
-- $0.0651 Apify). Allow $12 per owner for a month plus retries and holds.
-- Claude <= $9 and Fal <= $6, both within $12. December exception below.
begin;

-- Resolve the founder from the four verified ledger rows, not a mutable brand name.
-- Abort unless those releases still identify exactly one owner.
do $guard$
begin
  if not exists (
    select 1 from public.chat_provider_usage
    where id in ('cfa50db2-00f0-469b-9e31-7d832b522d54','b608689f-cfa1-4fd3-9e10-72dc27382952',
                 '141fd7e3-3303-47e8-bafb-c138e1a19995','a8deca77-2fa1-46bf-a3b5-a05bf5fc31f0')
      and brand_id = 'brand_chat_584c942b0bdc4db08c0f0f193030cad3'
      and month = date '2026-12-01' and provider = 'claude' and currency = 'USD'
      and actual = 0 and settled_at is not null and receipt->>'source' = 'reservation_release'
    group by owner_id having count(*) = 4 and sum(reserved) = 477110
  ) then
    raise exception 'Cannot verify the December owner. No limits changed.';
  end if;
end;
$guard$;

create or replace function public.reserve_chat_spend(p_brand text, p_id uuid, p_run uuid, p_provider text,
  p_model text, p_currency text, p_reserved integer)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_owner uuid;
  v_month date := date_trunc('month', now() at time zone 'UTC')::date;
  v_cap bigint;
  v_total bigint := 12000000;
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
  if p_reserved is null or p_reserved not between 1 and 5000000 then return false; end if;
  v_cap := case p_provider when 'claude' then 9000000 when 'fal' then 6000000 end;
  if v_month = date '2026-12-01' and exists (
    select 1 from public.chat_provider_usage
    where id = 'cfa50db2-00f0-469b-9e31-7d832b522d54'
      and owner_id = v_owner and month = v_month and receipt->>'source' = 'reservation_release'
  ) then
    v_total := 60000000;
    if p_provider in ('claude','fal') then v_cap := v_total; end if;
  end if;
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
  if v_reserved_usd + (case when p_currency = 'EUR' then ceil(p_reserved * 1.5) else p_reserved end) > v_total then
    return false;
  end if;
  insert into public.chat_provider_usage
    (id,owner_id,brand_id,run_id,month,provider,model,currency,reserved)
    values (p_id,v_owner,p_brand,p_run,v_month,p_provider,p_model,p_currency,p_reserved);
  return true;
end;
$$;

revoke all on function public.reserve_chat_spend(text,uuid,uuid,text,text,text,integer)
  from public, anon, authenticated;
grant execute on function public.reserve_chat_spend(text,uuid,uuid,text,text,text,integer)
  to service_role;
commit;
