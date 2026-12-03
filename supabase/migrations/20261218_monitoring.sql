alter table public.brands add column automation_paused_at timestamptz;

create table public.monitor_crons (
  job text primary key,
  watch_since timestamptz not null default now(),
  last_run timestamptz,
  last_status integer
);
insert into public.monitor_crons (job) values ('agents'), ('publish-due'), ('reels'),
  ('run-routines'), ('morning-ping'), ('refresh-metrics'), ('algo-scout');

create table public.monitor_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  kind text not null check (kind in ('webhook_signature', 'model_ok', 'model_error', 'worker_error', 'api_error')),
  component text not null,
  brand_id text references public.brands(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index monitor_recent_events on public.monitor_events (kind, created_at);
create index monitor_brand_events on public.monitor_events (brand_id, created_at) where brand_id is not null;

create table public.monitor_leases (
  key text primary key,
  next_attempt_at timestamptz not null,
  lease_id uuid not null
);

create table public.integration_health (
  brand_id text not null references public.brands(id) on delete cascade,
  channel text not null,
  status text not null check (status in ('healthy', 'reconnect', 'unavailable')),
  checked_at timestamptz not null default now(),
  expires_at timestamptz,
  notified_at timestamptz,
  next_check_at timestamptz not null default now(),
  primary key (brand_id, channel)
);
create index integration_check_due on public.integration_health (next_check_at);

alter table public.monitor_crons enable row level security;
alter table public.monitor_events enable row level security;
alter table public.monitor_leases enable row level security;
alter table public.integration_health enable row level security;
revoke all on public.monitor_crons, public.monitor_events, public.monitor_leases, public.integration_health from anon, authenticated;
grant select, insert, update, delete on public.monitor_crons, public.monitor_events, public.monitor_leases, public.integration_health to service_role;

create function public.claim_monitor_lease(p_key text, p_lease uuid, p_seconds integer)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into monitor_leases (key, lease_id, next_attempt_at)
    values (p_key, p_lease, now() + make_interval(secs => p_seconds))
  on conflict (key) do update set lease_id = excluded.lease_id, next_attempt_at = excluded.next_attempt_at
    where monitor_leases.next_attempt_at <= now();
  return found;
end;
$$;
revoke all on function public.claim_monitor_lease(text,uuid,integer) from public, anon, authenticated;
grant execute on function public.claim_monitor_lease(text,uuid,integer) to service_role;

create function public.monitor_signals(p_since timestamptz, p_until timestamptz)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'publishFailures', (select count(*) from publish_ledger where status in ('failed','unknown') and finished_at >= p_since),
    'publishBrands', (select count(distinct brand_id) from publish_ledger where status in ('failed','unknown') and finished_at >= p_since),
    'signature', coalesce((select jsonb_object_agg(component, total) from (
      select component, count(*) total from monitor_events where kind = 'webhook_signature' and created_at >= p_since group by component
    ) counts), '{}'::jsonb),
    'modelErrors', (select count(*) from monitor_events where kind = 'model_error' and created_at >= p_since),
    'modelTotal', (select count(*) from monitor_events where kind in ('model_ok','model_error') and created_at >= p_since),
    'budgetCaps', (select count(*) from workspace_ai_usage where capped_at >= p_since)
      + (select count(distinct brand_id) from agent_runs where status = 'blocked'
         and finished_at >= p_since and summary like '%daily%budget%'),
    'expiringTokens', (select count(*) from integration_health where expires_at between now() and p_until)
  );
$$;
revoke all on function public.monitor_signals(timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function public.monitor_signals(timestamptz,timestamptz) to service_role;

create function public.due_integration_checks(p_limit integer)
returns table (brand_id text, channel text) language sql stable security definer set search_path = public as $$
  with connections as (
    select brand_id, channel from channel_connections
    union select brand_id, provider from brand_connections
    union select brand_id, 'whatsapp' from inbox_whatsapp_accounts
  )
  select c.brand_id, c.channel from connections c
    join brands b on b.id = c.brand_id
    left join integration_health h on h.brand_id = c.brand_id and h.channel = c.channel
    where b.archived_at is null and (h.next_check_at is null or h.next_check_at <= now())
    order by h.next_check_at nulls first, c.brand_id, c.channel limit least(greatest(p_limit, 1), 100)
$$;
revoke all on function public.due_integration_checks(integer) from public, anon, authenticated;
grant execute on function public.due_integration_checks(integer) to service_role;

-- Only service-role code can set or remove the operator's pause.
revoke insert, update on public.brands from authenticated;
grant insert (id, workspace_id, name, created_by, created_at, archived_at),
  update (name, archived_at) on public.brands to authenticated;
