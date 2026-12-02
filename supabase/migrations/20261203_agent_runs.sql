create table if not exists public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  brand_id text not null references public.brands(id) on delete cascade,
  agent text not null,
  window_key text not null,
  status text not null check (status in ('running','completed','blocked','failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  summary text not null default '',
  cost_eur numeric(12,8) not null default 0 check (cost_eur >= 0),
  error text,
  unique (brand_id, agent, window_key)
);

create index if not exists agent_runs_budget on public.agent_runs (brand_id, started_at);
alter table public.agent_runs enable row level security;
revoke all on public.agent_runs from anon, authenticated;
grant select on public.agent_runs to authenticated;
grant select, insert, update on public.agent_runs to service_role;
drop policy if exists agent_runs_read on public.agent_runs;
create policy agent_runs_read on public.agent_runs for select to authenticated
  using (public.ws_can(public.brand_ws(brand_id), 'read'));

-- Atomic reservation across all jobs for the brand, including overlapping cron invocations.
create or replace function public.reserve_agent_cost(run_id uuid, expected_cost numeric, daily_cap numeric)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  brand text;
  spent numeric;
begin
  select brand_id into brand from agent_runs where id = run_id and status = 'running'
    and started_at >= (date_trunc('day', now() at time zone 'UTC') at time zone 'UTC');
  if brand is null or expected_cost <= 0 or daily_cap < expected_cost then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(brand::text, 0));
  select coalesce(sum(cost_eur), 0) into spent
    from agent_runs where brand_id = brand
      and started_at >= (date_trunc('day', now() at time zone 'UTC') at time zone 'UTC');
  if spent + expected_cost > daily_cap then return false; end if;
  update agent_runs set cost_eur = cost_eur + expected_cost where id = run_id and status = 'running';
  return found;
end;
$$;
revoke all on function public.reserve_agent_cost(uuid, numeric, numeric) from public, anon, authenticated;
grant execute on function public.reserve_agent_cost(uuid, numeric, numeric) to service_role;
