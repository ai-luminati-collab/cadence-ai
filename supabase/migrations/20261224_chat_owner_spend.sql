-- Review separately before shared use. Amounts are integer millionths of currency.
begin;

create table public.chat_provider_usage (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  brand_id text references public.brands(id) on delete set null,
  run_id uuid references public.chat_runs(id) on delete set null,
  month date not null,
  provider text not null check (provider in ('claude','fal','apify','scaleway')),
  model text not null check (length(model) between 1 and 120),
  currency text not null check (currency in ('USD','EUR')),
  reserved integer not null check (reserved between 1 and 5000000),
  actual integer check (actual >= 0),
  receipt jsonb,
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create index chat_provider_usage_owner_month on public.chat_provider_usage (owner_id, month, provider);
alter table public.chat_provider_usage enable row level security;
revoke all on public.chat_provider_usage from public, anon, authenticated, service_role;
grant select on public.chat_provider_usage to service_role;

create function public.reserve_chat_spend(p_brand text, p_id uuid, p_run uuid, p_provider text,
  p_model text, p_currency text, p_reserved integer)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_owner uuid;
  v_month date := date_trunc('month', now() at time zone 'UTC')::date;
  v_cap bigint;
  v_used bigint;
begin
  select w.created_by into v_owner from public.brands b join public.workspaces w on w.id = b.workspace_id
    where b.id = p_brand and b.chat_enabled and b.archived_at is null;
  if v_owner is null then return false; end if;
  if p_run is not null and not exists (select 1 from public.chat_runs r
    join public.chat_threads t on t.id = r.thread_id where r.id = p_run and t.brand_id = p_brand) then
    return false;
  end if;
  if p_provider in ('claude','fal') and p_currency is distinct from 'USD' then return false; end if;
  v_cap := case p_provider when 'claude' then 5000000 when 'fal' then 4000000 end;
  perform pg_advisory_xact_lock(hashtextextended(v_owner::text || ':' || v_month::text || ':' || p_provider, 1));
  if exists (select 1 from public.chat_provider_usage where id = p_id) then return false; end if;
  if v_cap is not null then
    select coalesce(sum(coalesce(actual,reserved)),0) into v_used from public.chat_provider_usage
      where owner_id = v_owner and month = v_month and provider = p_provider;
    if v_used + p_reserved > v_cap then return false; end if;
  end if;
  insert into public.chat_provider_usage
    (id,owner_id,brand_id,run_id,month,provider,model,currency,reserved)
    values (p_id,v_owner,p_brand,p_run,v_month,p_provider,p_model,p_currency,p_reserved);
  return true;
end;
$$;

create function public.settle_chat_spend(p_id uuid, p_actual integer, p_receipt jsonb)
returns boolean language sql security definer set search_path = pg_catalog, public as $$
  with settled as (
    update public.chat_provider_usage set actual = p_actual, receipt = p_receipt, settled_at = now()
    where id = p_id and settled_at is null and p_actual >= 0
      and jsonb_typeof(p_receipt) = 'object' and octet_length(p_receipt::text) <= 4096
    returning id
  )
  select exists (select from settled);
$$;
revoke all on function public.reserve_chat_spend(text,uuid,uuid,text,text,text,integer),
  public.settle_chat_spend(uuid,integer,jsonb) from public, anon, authenticated;
grant execute on function public.reserve_chat_spend(text,uuid,uuid,text,text,text,integer),
  public.settle_chat_spend(uuid,integer,jsonb) to service_role;

commit;
