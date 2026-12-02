-- Round 9 billing. Written only; apply with the owner's approval.
-- One subscription per workspace. Provider webhooks write through the service role only.
create table if not exists public.workspace_subscriptions (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  provider text not null check (provider in ('razorpay', 'paddle')),
  subscription_id text not null,
  plan_id text,
  status text not null check (status in ('trialing', 'active', 'past_due', 'canceled')),
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  grace_until timestamptz,
  gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  last_event_at timestamptz not null,
  unique (provider, subscription_id)
);

create table if not exists public.billing_events (
  provider text not null check (provider in ('razorpay', 'paddle')),
  event_id text not null,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  received_at timestamptz not null default now(),
  primary key (provider, event_id)
);

alter table public.workspace_subscriptions enable row level security;
alter table public.billing_events enable row level security;
revoke all on public.workspace_subscriptions, public.billing_events from anon, authenticated;
grant select on public.workspace_subscriptions to authenticated;
grant select, insert, update, delete on public.workspace_subscriptions, public.billing_events to service_role;

drop policy if exists workspace_subscription_read on public.workspace_subscriptions;
create policy workspace_subscription_read on public.workspace_subscriptions for select to authenticated
  using (public.ws_can(workspace_id, 'read'));

-- Event ids are kept for idempotency. A retention job is not part of Round 9.
create index if not exists billing_events_received on public.billing_events (received_at);
