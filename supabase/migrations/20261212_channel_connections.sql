create table if not exists public.channel_connections (
  brand_id text not null references public.brands(id) on delete cascade,
  channel text not null check (channel in ('tiktok','youtube','google_business_profile','pinterest')),
  grant_id uuid not null,
  vault text,
  expires_at timestamptz,
  refresh_until timestamptz,
  targets jsonb not null default '[]',
  chosen text[] not null default '{}',
  last_error text,
  primary key (brand_id, channel)
);

create table if not exists public.channel_post_settings (
  brand_id text not null references public.brands(id) on delete cascade,
  post_id text not null,
  channel text not null,
  grant_id uuid not null,
  fingerprint text not null,
  settings jsonb not null,
  primary key (brand_id, post_id, channel)
);

create table if not exists public.channel_deliveries (
  ledger_id uuid primary key references public.publish_ledger(id) on delete cascade,
  brand_id text not null references public.brands(id) on delete cascade,
  post_id text not null,
  channel text not null,
  grant_id uuid not null,
  provider_id text,
  expected jsonb not null,
  ai_made boolean not null,
  next_check timestamptz not null default now(),
  completed_at timestamptz,
  note text
);
create index if not exists channel_deliveries_due on public.channel_deliveries(next_check)
  where completed_at is null and provider_id is not null;

alter table public.channel_connections enable row level security;
alter table public.channel_post_settings enable row level security;
alter table public.channel_deliveries enable row level security;
revoke all on public.channel_connections, public.channel_post_settings, public.channel_deliveries from anon, authenticated;
grant select, insert, update, delete on public.channel_connections, public.channel_post_settings, public.channel_deliveries to service_role;
