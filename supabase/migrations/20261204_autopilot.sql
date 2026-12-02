-- The existing scheduled_posts RLS policy and read permissions also cover these
-- columns. Only the service-role scheduler can create an automatic publication.
alter table public.scheduled_posts add column if not exists autopilot_type text
  check (autopilot_type in ('education','behind the scenes','announcement'));
alter table public.scheduled_posts add column if not exists autopilot_verified_hash text;

-- Audit and require the explicit publish-capable user's opt-in. Brand document
-- editors cannot use a client-side state change to create an authorization.
create table if not exists public.agent_autopilot_settings (
  brand_id text not null references public.brands(id) on delete cascade,
  post_type text not null check (post_type in ('education','behind the scenes','announcement')),
  authorized_by uuid not null references auth.users(id) on delete cascade,
  authorized_at timestamptz not null default now(),
  primary key (brand_id, post_type)
);
alter table public.agent_autopilot_settings enable row level security;
revoke all on public.agent_autopilot_settings from anon, authenticated;
grant select on public.agent_autopilot_settings to authenticated;
grant select, insert, update, delete on public.agent_autopilot_settings to service_role;
drop policy if exists agent_autopilot_read on public.agent_autopilot_settings;
create policy agent_autopilot_read on public.agent_autopilot_settings for select to authenticated
  using (public.ws_can(public.brand_ws(brand_id), 'read'));
