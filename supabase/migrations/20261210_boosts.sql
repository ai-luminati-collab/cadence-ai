create table public.boost_settings (
  brand_id text primary key references public.brands(id) on delete cascade,
  account_id text not null check (account_id ~ '^act_[0-9]+$'),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  market text not null check (market ~ '^[A-Z]{2}$'),
  monthly_cap integer not null check (monthly_cap > 0),
  target_cost integer not null check (target_cost > 0)
);

create table public.boosts (
  id uuid primary key default gen_random_uuid(),
  brand_id text not null references public.brands(id) on delete cascade,
  post_id text not null,
  quoted_by uuid not null references auth.users(id),
  quote jsonb not null,
  expires_at timestamptz not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  lifetime_budget integer not null check (lifetime_budget > 0),
  status text not null default 'quote' check (status in ('quote','declined','provisioning','active','attention','pausing','paused','resuming','ended')),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  resumed_by uuid references auth.users(id),
  resumed_at timestamptz,
  campaign_id text,
  ad_id text,
  last_check date,
  insights jsonb,
  pause_reason text,
  check ((approved_by is null) = (approved_at is null))
);
create index boosts_monitor_idx on public.boosts (status, last_check);
create unique index boosts_meta_ad_idx on public.boosts (ad_id) where ad_id is not null;
create unique index boosts_one_per_post on public.boosts (brand_id, post_id, (quote->>'platform'))
  where status in ('provisioning','active','attention','pausing','paused','resuming');

-- Reserve the full lifetime amount in every UTC month that could carry any spend.
create table public.boost_reservations (
  boost_id uuid not null references public.boosts(id) on delete cascade,
  brand_id text not null references public.brands(id) on delete cascade,
  month date not null,
  amount integer not null check (amount > 0),
  primary key (boost_id, month)
);
create index boost_reservations_month_idx on public.boost_reservations (brand_id, month);

alter table public.boost_settings enable row level security;
alter table public.boosts enable row level security;
alter table public.boost_reservations enable row level security;
revoke all on public.boost_settings, public.boosts, public.boost_reservations from public, anon, authenticated;
grant select, insert, update, delete on public.boost_settings, public.boosts, public.boost_reservations to service_role;

create function public.save_boost_settings(p_brand text, p_account text, p_currency text, p_market text, p_cap integer, p_target integer)
returns boolean language plpgsql set search_path = '' as $$
begin
  perform 1 from public.brands where id = p_brand and archived_at is null for update;
  if not found then return false; end if;
  if exists (
    select 1 from public.boost_reservations r join public.boost_settings s on s.brand_id = r.brand_id
    where r.brand_id = p_brand and r.month >= date_trunc('month', now() at time zone 'UTC')::date
    group by r.month, s.currency having sum(r.amount) > p_cap or s.currency <> p_currency
  ) then return false; end if;
  insert into public.boost_settings values (p_brand, p_account, p_currency, p_market, p_cap, p_target)
    on conflict (brand_id) do update set account_id = excluded.account_id, currency = excluded.currency,
      market = excluded.market, monthly_cap = excluded.monthly_cap, target_cost = excluded.target_cost;
  return true;
end;
$$;

create function public.approve_boost(p_brand text, p_id uuid, p_actor uuid, p_version integer)
returns text language plpgsql set search_path = '' as $$
declare
  b public.boosts;
  s public.boost_settings;
  first_month date;
  last_month date;
begin
  -- Every writer of the brand limit shares this lock with all approvals.
  perform 1 from public.brands where id = p_brand and archived_at is null for update;
  if not found then return 'stale'; end if;
  if not exists (
    select 1 from public.brands br join public.workspace_members m on m.workspace_id = br.workspace_id
      where br.id = p_brand and m.user_id = p_actor and m.role = 'admin'
  ) then return 'stale'; end if;
  perform 1 from public.brand_documents where brand_id = p_brand and version = p_version for share;
  if not found then return 'stale'; end if;
  select * into b from public.boosts where id = p_id and brand_id = p_brand for update;
  if not found or b.status <> 'quote' or b.quoted_by <> p_actor or b.expires_at <= now() or b.starts_at <= now() then
    return 'stale';
  end if;
  if (b.quote->>'dailyBudget')::bigint * (b.quote->>'days')::bigint is distinct from b.lifetime_budget::bigint
    or (b.quote->>'startsAt')::timestamptz is distinct from b.starts_at
    or (b.quote->>'endsAt')::timestamptz is distinct from b.ends_at then return 'stale'; end if;
  select * into s from public.boost_settings where brand_id = p_brand;
  if not found or (b.quote->>'accountId', b.quote->>'currency', b.quote->>'market', (b.quote->>'targetCost')::integer, (b.quote->>'monthlyCap')::integer)
        is distinct from (s.account_id, s.currency, s.market, s.target_cost, s.monthly_cap) then return 'stale'; end if;
  if exists (select 1 from public.boosts p where p.brand_id = p_brand and p.post_id = b.post_id
      and p.quote->>'platform' = b.quote->>'platform' and p.status in ('provisioning','active','attention','pausing','paused','resuming')) then
    return 'duplicate';
  end if;
  first_month := date_trunc('month', b.starts_at at time zone 'UTC')::date;
  last_month := date_trunc('month', (b.ends_at - interval '1 microsecond') at time zone 'UTC')::date;
  if b.lifetime_budget > s.monthly_cap or exists (
    select 1 from public.boost_reservations where brand_id = p_brand and month between first_month and last_month
    group by month having sum(amount) + b.lifetime_budget > s.monthly_cap
  ) then return 'cap'; end if;
  insert into public.boost_reservations
    select b.id, p_brand, d::date, b.lifetime_budget
    from generate_series(first_month::timestamp, last_month::timestamp, interval '1 month') d;
  update public.boosts set approved_by = p_actor, approved_at = now(), status = 'provisioning' where id = b.id;
  return 'approved';
end;
$$;

revoke execute on function public.save_boost_settings(text,text,text,text,integer,integer), public.approve_boost(text,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.save_boost_settings(text,text,text,text,integer,integer), public.approve_boost(text,uuid,uuid,integer) to service_role;
