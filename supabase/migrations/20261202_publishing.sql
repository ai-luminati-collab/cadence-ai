-- ═══════════════════════════════════════════════════════════════════
-- Publishing foundation
--   1. brand_connections   encrypted account tokens, per brand, on any device
--   2. publish_ledger      one row per publish: the same post can never go out twice
--   3. scheduled_posts     posts BLANC publishes later
--   4. workspace_tokens    MCP access, limited to one workspace
--   5. slack links, data deletion requests
--
-- Run once in Supabase > SQL Editor. Safe to run again.
-- Depends on: 20261123_slice1_foundation.sql
-- ═══════════════════════════════════════════════════════════════════

create table if not exists public.brand_connections (
  id            uuid primary key default gen_random_uuid(),
  brand_id      text not null references public.brands(id) on delete cascade,
  provider      text not null check (provider in ('meta', 'linkedin')),
  token_enc     text not null,                         -- AES-256-GCM, key never stored here
  account       jsonb not null default '{}'::jsonb,    -- names and ids, no secrets
  provider_user_id text,
  expires_at    timestamptz,
  connected_by  uuid references auth.users(id) on delete set null,
  updated_at    timestamptz not null default now(),
  unique (brand_id, provider)
);
create index if not exists brand_connections_user_idx on public.brand_connections (provider, provider_user_id);

create table if not exists public.publish_ledger (
  id           uuid primary key default gen_random_uuid(),
  brand_id     text not null references public.brands(id) on delete cascade,
  post_id      text not null,
  platform     text not null,
  status       text not null check (status in ('publishing', 'published', 'unknown', 'failed')),
  external_id  text,
  url          text,
  requested_by uuid references auth.users(id) on delete set null,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz
);
-- The database itself refuses a second publish of the same post on the same platform
create unique index if not exists publish_ledger_once
  on public.publish_ledger (brand_id, post_id, platform)
  where status in ('publishing', 'published', 'unknown');
create index if not exists publish_ledger_recent_idx on public.publish_ledger (status, finished_at desc);

create table if not exists public.scheduled_posts (
  id           uuid primary key default gen_random_uuid(),
  brand_id     text not null references public.brands(id) on delete cascade,
  post_id      text not null,
  platform     text not null,
  run_at       timestamptz not null,
  text_hash    text not null,                          -- what was verified when it was scheduled
  image_urls   text[] not null default '{}',
  status       text not null default 'scheduled' check (status in
                 ('scheduled', 'running', 'published', 'failed', 'unknown', 'needs_attention', 'cancelled')),
  note         text,
  url          text,
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index if not exists scheduled_posts_once
  on public.scheduled_posts (brand_id, post_id, platform) where status in ('scheduled', 'running');
create index if not exists scheduled_posts_due_idx on public.scheduled_posts (run_at) where status = 'scheduled';

create table if not exists public.workspace_tokens (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  name          text not null,
  token_hash    text not null unique,
  created_by    uuid references auth.users(id) on delete cascade,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);

create table if not exists public.slack_links (
  team_id     text primary key,
  brand_id    text not null references public.brands(id) on delete cascade,
  linked_at   timestamptz not null default now()
);
create table if not exists public.slack_link_codes (
  code        text primary key,
  brand_id    text not null references public.brands(id) on delete cascade,
  expires_at  timestamptz not null
);
create table if not exists public.slack_events (
  event_id    text primary key,
  created_at  timestamptz not null default now()
);

create table if not exists public.data_deletion_requests (
  code        text primary key,
  provider    text not null,
  deleted     integer not null default 0,
  created_at  timestamptz not null default now()
);

-- ─── Access ────────────────────────────────────────────────────────
-- Tokens, codes and hashes are for the server only: no policy, no grant.
-- Members may read what was or will be published for their own brands.

alter table public.brand_connections      enable row level security;
alter table public.publish_ledger         enable row level security;
alter table public.scheduled_posts        enable row level security;
alter table public.workspace_tokens       enable row level security;
alter table public.slack_links            enable row level security;
alter table public.slack_link_codes       enable row level security;
alter table public.slack_events           enable row level security;
alter table public.data_deletion_requests enable row level security;

revoke all on
  public.brand_connections, public.publish_ledger, public.scheduled_posts, public.workspace_tokens,
  public.slack_links, public.slack_link_codes, public.slack_events, public.data_deletion_requests
from anon, authenticated;

grant select on public.publish_ledger, public.scheduled_posts to authenticated;
drop policy if exists pl_select on public.publish_ledger;
create policy pl_select on public.publish_ledger for select to authenticated
  using (public.ws_can(public.brand_ws(brand_id), 'read'));
drop policy if exists sp_select on public.scheduled_posts;
create policy sp_select on public.scheduled_posts for select to authenticated
  using (public.ws_can(public.brand_ws(brand_id), 'read'));
