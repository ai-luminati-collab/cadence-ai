-- ═══════════════════════════════════════════════════════════════════
-- BLANC v1 — Core loop tables (Phase 1)
--   1. posts            one row per post, version-checked on every save
--   2. post_jobs        durable background jobs with dedupe + retry deadline
--   3. owner_questions  questions, ideas and notes for the owner
--
-- Additive only. Safe to re-run: every object uses IF NOT EXISTS,
-- policies are dropped first, and Realtime publication additions check
-- pg_publication_tables before altering.
-- Depends on: 20261123_slice1_foundation.sql
-- DO NOT APPLY until Yash gives his OK.
-- ═══════════════════════════════════════════════════════════════════

-- ─── 1. posts ──────────────────────────────────────────────────────

create table if not exists public.posts (
  id             text primary key,
  brand_id       text not null references public.brands(id) on delete cascade,
  platform       text not null check (platform in ('instagram', 'facebook', 'linkedin', 'x')),
  format         text not null check (format in ('static', 'carousel', 'reel', 'text')),
  scheduled_for  timestamptz,
  source         text not null default 'manual' check (source in ('plan', 'onboarding', 'idea', 'manual')),
  plan_slot      text,
  idea_id        uuid,
  content        jsonb not null default '{}'::jsonb,
  approved_at    timestamptz,
  approved_by    uuid references auth.users(id) on delete set null,
  published_at   timestamptz,
  published_url  text,
  version        integer not null default 1,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists posts_brand_scheduled_idx
  on public.posts (brand_id, scheduled_for);

create index if not exists posts_brand_plan_slot_idx
  on public.posts (brand_id, plan_slot)
  where plan_slot is not null;

-- ─── 2. post_jobs ──────────────────────────────────────────────────

create table if not exists public.post_jobs (
  id            uuid primary key default gen_random_uuid(),
  post_id       text not null references public.posts(id) on delete cascade,
  brand_id      text not null references public.brands(id) on delete cascade,
  kind          text not null check (kind in ('copy', 'picture', 'slides', 'reel', 'publish')),
  status        text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'cancelled')),
  lane          text not null default 'now' check (lane in ('now', 'tonight', 'background')),
  attempt       integer not null default 0,
  max_attempts  integer not null default 3,
  input_hash    text not null,
  deadline_at   timestamptz,
  error         text,
  error_detail  text,
  result        jsonb,
  started_at    timestamptz,
  finished_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create unique index if not exists post_jobs_active_dedupe_idx
  on public.post_jobs (post_id, kind, input_hash)
  where status in ('queued', 'running');

create index if not exists post_jobs_post_idx
  on public.post_jobs (post_id, created_at desc);

create index if not exists post_jobs_brand_active_idx
  on public.post_jobs (brand_id, status)
  where status in ('queued', 'running');

create index if not exists post_jobs_sweeper_idx
  on public.post_jobs (deadline_at)
  where status in ('queued', 'running');

-- ─── 3. owner_questions ────────────────────────────────────────────

create table if not exists public.owner_questions (
  id           uuid primary key default gen_random_uuid(),
  brand_id     text not null references public.brands(id) on delete cascade,
  post_id      text references public.posts(id) on delete cascade,
  kind         text not null check (kind in ('question', 'idea', 'note')),
  source       text not null check (source in (
                 'onboarding', 'post', 'weekly', 'monthly',
                 'conflict', 'trend', 'competitor', 'learning'
               )),
  prompt       text not null,
  why          text,
  answers      jsonb not null default '[]'::jsonb,
  multi        boolean not null default false,
  allow_text   boolean not null default true,
  allow_voice  boolean not null default false,
  action       jsonb,
  saves_to     jsonb,
  status       text not null default 'open' check (status in ('open', 'answered', 'skipped', 'expired')),
  answer       jsonb,
  answered_at  timestamptz,
  answered_by  uuid references auth.users(id) on delete set null,
  expires_at   timestamptz,
  created_at   timestamptz not null default now()
);

create index if not exists owner_questions_brand_status_idx
  on public.owner_questions (brand_id, status, created_at desc);

create index if not exists owner_questions_post_open_idx
  on public.owner_questions (post_id)
  where post_id is not null and status = 'open';

-- ─── 4. Row-level security & grants ────────────────────────────────
-- Workspace members can read; server writes with the admin (service_role) client.

alter table public.posts           enable row level security;
alter table public.post_jobs       enable row level security;
alter table public.owner_questions enable row level security;

revoke all on public.posts, public.post_jobs, public.owner_questions from anon, authenticated;
grant select on public.posts, public.post_jobs, public.owner_questions to authenticated;
grant select, insert, update, delete on public.posts, public.post_jobs, public.owner_questions to service_role;

drop policy if exists posts_select on public.posts;
create policy posts_select on public.posts for select to authenticated
  using (public.ws_can(public.brand_ws(brand_id), 'read'));

drop policy if exists post_jobs_select on public.post_jobs;
create policy post_jobs_select on public.post_jobs for select to authenticated
  using (public.ws_can(public.brand_ws(brand_id), 'read'));

drop policy if exists owner_questions_select on public.owner_questions;
create policy owner_questions_select on public.owner_questions for select to authenticated
  using (public.ws_can(public.brand_ws(brand_id), 'read'));

-- ─── 5. Realtime ───────────────────────────────────────────────────

alter table public.posts           replica identity full;
alter table public.post_jobs       replica identity full;
alter table public.owner_questions replica identity full;

do $$
declare
  tbl text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array array['posts', 'post_jobs', 'owner_questions'] loop
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = tbl
      ) then
        execute format('alter publication supabase_realtime add table public.%I', tbl);
      end if;
    end loop;
  end if;
end $$;
