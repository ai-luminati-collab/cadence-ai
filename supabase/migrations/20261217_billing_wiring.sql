-- A workspace can save invoice details before it has a provider subscription.
alter table public.workspace_subscriptions
  alter column provider drop not null,
  alter column subscription_id drop not null,
  alter column status set default 'trialing',
  alter column last_event_at set default '-infinity'::timestamptz,
  add constraint billing_provider_pair check ((provider is null) = (subscription_id is null));
revoke select on public.workspace_subscriptions from authenticated;
grant select (workspace_id, provider, subscription_id, plan_id, status, current_period_end,
  cancel_at_period_end, grace_until, last_event_at) on public.workspace_subscriptions to authenticated;

create table public.workspace_ai_usage (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  month date not null,
  spent_eur numeric(16,8) not null default 0,
  capped_at timestamptz,
  primary key (workspace_id, month)
);
alter table public.workspace_ai_usage enable row level security;
revoke all on public.workspace_ai_usage from anon, authenticated;
grant select on public.workspace_ai_usage to service_role;

create function public.reserve_workspace_ai(p_workspace uuid, p_cost numeric, p_cap numeric,
  p_run uuid default null, p_daily_cap numeric default null)
returns table (result text, spent numeric) language plpgsql security definer set search_path = public as $$
declare
  month_utc date := date_trunc('month', now() at time zone 'UTC')::date;
  total numeric;
begin
  if p_cost <= 0 or p_cap < 0 then raise exception 'Invalid AI budget reservation'; end if;
  insert into workspace_ai_usage (workspace_id, month) values (p_workspace, month_utc) on conflict do nothing;
  select spent_eur into total from workspace_ai_usage
    where workspace_id = p_workspace and month = month_utc for update;
  if total + p_cost > p_cap then
    update workspace_ai_usage set capped_at = coalesce(capped_at, now())
      where workspace_id = p_workspace and month = month_utc;
    return query select 'monthly'::text, total;
  elsif p_run is not null and not reserve_agent_cost(p_run, p_cost, p_daily_cap) then
    return query select 'daily'::text, total;
  else
    update workspace_ai_usage set spent_eur = spent_eur + p_cost,
      capped_at = case when spent_eur + p_cost >= p_cap then coalesce(capped_at, now()) else capped_at end
      where workspace_id = p_workspace and month = month_utc returning spent_eur into total;
    return query select 'allowed'::text, total;
  end if;
end;
$$;
revoke all on function public.reserve_workspace_ai(uuid,numeric,numeric,uuid,numeric) from public, anon, authenticated;
grant execute on function public.reserve_workspace_ai(uuid,numeric,numeric,uuid,numeric) to service_role;

-- Apply the event and its receipt together. Retry a stale read without consuming the receipt.
create function public.commit_billing_event(p_provider text, p_event text, p_workspace uuid,
  p_previous timestamptz, p_next jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare
  current_event timestamptz;
  next_row workspace_subscriptions;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text, 9));
  if exists (select 1 from billing_events where provider = p_provider and event_id = p_event) then
    return 'duplicate';
  end if;
  select last_event_at into current_event from workspace_subscriptions
    where workspace_id = p_workspace and subscription_id is not null for update;
  if current_event is distinct from p_previous then return 'retry'; end if;
  insert into billing_events (provider, event_id, workspace_id) values (p_provider, p_event, p_workspace)
    on conflict do nothing;
  if not found then return 'duplicate'; end if;
  if p_next is null then return 'stale'; end if;
  next_row := jsonb_populate_record(null::workspace_subscriptions, p_next);
  insert into workspace_subscriptions (workspace_id, provider, subscription_id, plan_id, status,
    current_period_end, cancel_at_period_end, grace_until, last_event_at)
  values (p_workspace, p_provider, next_row.subscription_id, next_row.plan_id, next_row.status,
    next_row.current_period_end, next_row.cancel_at_period_end, next_row.grace_until, next_row.last_event_at)
  on conflict (workspace_id) do update set provider = excluded.provider, subscription_id = excluded.subscription_id,
    plan_id = excluded.plan_id, status = excluded.status, current_period_end = excluded.current_period_end,
    cancel_at_period_end = excluded.cancel_at_period_end, grace_until = excluded.grace_until,
    last_event_at = excluded.last_event_at;
  return 'applied';
end;
$$;
revoke all on function public.commit_billing_event(text,text,uuid,timestamptz,jsonb) from public, anon, authenticated;
grant execute on function public.commit_billing_event(text,text,uuid,timestamptz,jsonb) to service_role;

create function public.create_billed_brand(p_brand text, p_workspace uuid, p_name text, p_actor uuid, p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from workspace_members where workspace_id = p_workspace and user_id = p_actor
    and role in ('admin', 'marketer')) then raise exception 'Brand edit permission required'; end if;
  insert into brands (id, workspace_id, name, created_by) values (p_brand, p_workspace, p_name, p_actor);
  insert into brand_documents (brand_id, data, version, updated_by) values (p_brand, p_data, 1, p_actor);
end;
$$;
revoke all on function public.create_billed_brand(text,uuid,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.create_billed_brand(text,uuid,text,uuid,jsonb) to service_role;
