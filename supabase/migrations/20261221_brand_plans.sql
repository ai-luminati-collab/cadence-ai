-- Phase 2. Only the current plan lives here. Calendar rows are never rewritten.
create table public.brand_plans (
  brand_id text primary key references public.brands(id) on delete cascade,
  plan jsonb not null check (
    jsonb_typeof(plan) = 'object' and plan ? 'brandId' and
    jsonb_typeof(plan -> 'brandId') = 'string' and plan ->> 'brandId' = brand_id
  ),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.brand_plans enable row level security;
revoke all on public.brand_plans from public, anon, authenticated;
grant select on public.brand_plans to authenticated;
grant select, insert, update on public.brand_plans to service_role;

create policy brand_plans_member_read on public.brand_plans
  for select to authenticated
  using (public.ws_can(public.brand_ws(brand_id), 'read'));
