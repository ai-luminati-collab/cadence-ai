-- ═══════════════════════════════════════════════════════════════════
-- V2 — NIKS Agency Suite Foundation
--   1. agency_tasks & agency_task_versions: versioned deliverables
--      (research, strategy, calendar, copy, visual) with QC reports
--   2. niks_messages: single-point-of-contact NIKS thread + Blanc Mode
--   3. sector_pulse_cache: shared weekly vertical intelligence
--   4. Reasons Graph → Task blast-radius cascade (mark_tasks_for_belief)
--
-- Depends on: 20261123_slice1_foundation.sql
-- Safe to re-run: IF NOT EXISTS / OR REPLACE + drop policies first.
-- ═══════════════════════════════════════════════════════════════════

-- ─── 1. Agency Tasks & Versions ────────────────────────────────────

create table if not exists public.agency_tasks (
  id              uuid primary key default gen_random_uuid(),
  brand_id        text not null references public.brands(id) on delete cascade,
  stage           text not null check (stage in ('research', 'strategy', 'calendar', 'copy', 'visual')),
  assigned_role   text not null check (assigned_role in ('niks', 'planner', 'copywriter', 'art_director', 'qc_gate')),
  title           text not null,
  subtitle        text,
  status          text not null default 'queued' check (status in (
                    'queued', 'in_progress', 'qc_checking', 'needs_review', 'revising', 'approved')),
  current_version integer not null default 1 check (current_version >= 1),
  payload         jsonb not null default '{}'::jsonb,
  qc_report       jsonb,
  needs_recheck   boolean not null default false,
  recheck_reason  text,
  linked_post_id  text,
  sort_order      integer not null default 0,
  created_by      uuid references auth.users(id) on delete set null,
  updated_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists agency_tasks_brand_stage_idx on public.agency_tasks (brand_id, stage, sort_order);
create index if not exists agency_tasks_brand_status_idx on public.agency_tasks (brand_id, status);
create index if not exists agency_tasks_recheck_idx on public.agency_tasks (brand_id) where needs_recheck;

create table if not exists public.agency_task_versions (
  task_id         uuid not null references public.agency_tasks(id) on delete cascade,
  version         integer not null check (version >= 1),
  payload         jsonb not null default '{}'::jsonb,
  qc_report       jsonb,
  change_summary  text,
  author_role     text not null default 'niks' check (author_role in (
                    'user', 'niks', 'planner', 'copywriter', 'art_director', 'qc_gate')),
  feedback_prompt text,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  primary key (task_id, version)
);

-- Link tasks directly to Reasons Graph beliefs so changing a belief flags
-- downstream tasks cleanly (closing Loop 3).
create table if not exists public.task_belief_links (
  task_id     uuid not null references public.agency_tasks(id) on delete cascade,
  belief_id   uuid not null references public.beliefs(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (task_id, belief_id)
);
create index if not exists task_belief_links_belief_idx on public.task_belief_links (belief_id);

-- ─── 2. Single-Thread NIKS Messages (+ Blanc Mode) ─────────────────

create table if not exists public.niks_messages (
  id                  uuid primary key default gen_random_uuid(),
  brand_id            text not null references public.brands(id) on delete cascade,
  mode                text not null default 'normal' check (mode in ('normal', 'blanc')),
  role                text not null check (role in ('user', 'niks', 'system')),
  desk_label          text,
  content             text not null,
  linked_task_id      uuid references public.agency_tasks(id) on delete set null,
  attachments         jsonb not null default '[]'::jsonb,
  is_voice            boolean not null default false,
  proposed_belief_id  uuid references public.beliefs(id) on delete set null,
  created_by          uuid references auth.users(id) on delete set null,
  created_at          timestamptz not null default now()
);
create index if not exists niks_messages_brand_idx on public.niks_messages (brand_id, created_at asc);

-- ─── 3. Shared Weekly Sector Pulse Cache ───────────────────────────

create table if not exists public.sector_pulse_cache (
  sector_key    text primary key,
  pulse         jsonb not null default '{}'::jsonb,
  updated_at    timestamptz not null default now()
);

-- ─── 4. Helpers & Reasons Graph → Task Cascade ─────────────────────

create or replace function public.task_ws(tid uuid)
returns uuid
language sql stable security definer set search_path = public
as $$
  select br.workspace_id from public.agency_tasks t
  join public.brands br on br.id = t.brand_id
  where t.id = tid
$$;

-- When a root belief changes (e.g. via Blanc Mode or Brand Brain edit),
-- flag every task resting on that belief or any of its dependent beliefs.
-- SECURITY INVOKER so RLS ensures only authorized editors can trigger flags.
create or replace function public.mark_tasks_for_belief(root uuid, reason text)
returns integer
language plpgsql security invoker set search_path = public
as $$
declare n integer;
begin
  with recursive chain(id) as (
      select root
    union
      select d.belief_id from public.belief_dependencies d join chain c on d.depends_on = c.id
  )
  update public.agency_tasks t
     set needs_recheck = true,
         recheck_reason = reason,
         updated_at = now()
   where t.id in (
     select tbl.task_id from public.task_belief_links tbl where tbl.belief_id in (select id from chain)
   );
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.task_ws(uuid) from public, anon;
revoke all on function public.mark_tasks_for_belief(uuid, text) from public, anon;
grant execute on function public.task_ws(uuid) to authenticated;
grant execute on function public.mark_tasks_for_belief(uuid, text) to authenticated;

-- ─── 5. Row-Level Security ─────────────────────────────────────────

alter table public.agency_tasks         enable row level security;
alter table public.agency_task_versions enable row level security;
alter table public.task_belief_links    enable row level security;
alter table public.niks_messages        enable row level security;
alter table public.sector_pulse_cache   enable row level security;

-- agency_tasks: members read; admins & marketers write.
drop policy if exists at_select on public.agency_tasks;
create policy at_select on public.agency_tasks for select to authenticated
  using (public.ws_can(public.brand_ws(brand_id), 'read'));
drop policy if exists at_write on public.agency_tasks;
create policy at_write on public.agency_tasks for all to authenticated
  using (public.ws_can(public.brand_ws(brand_id), 'edit'))
  with check (public.ws_can(public.brand_ws(brand_id), 'edit'));

-- agency_task_versions: members read; admins & marketers insert.
drop policy if exists atv_select on public.agency_task_versions;
create policy atv_select on public.agency_task_versions for select to authenticated
  using (public.ws_can(public.task_ws(task_id), 'read'));
drop policy if exists atv_write on public.agency_task_versions;
create policy atv_write on public.agency_task_versions for all to authenticated
  using (public.ws_can(public.task_ws(task_id), 'edit'))
  with check (public.ws_can(public.task_ws(task_id), 'edit'));

-- task_belief_links: must belong to same workspace; editors write.
drop policy if exists tbl_select on public.task_belief_links;
create policy tbl_select on public.task_belief_links for select to authenticated
  using (public.ws_can(public.task_ws(task_id), 'read'));
drop policy if exists tbl_write on public.task_belief_links;
create policy tbl_write on public.task_belief_links for all to authenticated
  using (public.ws_can(public.task_ws(task_id), 'edit'))
  with check (
    public.ws_can(public.task_ws(task_id), 'edit')
    and public.task_ws(task_id) = public.belief_ws(belief_id)
  );

-- niks_messages: members read; admins & marketers write.
drop policy if exists nm_select on public.niks_messages;
create policy nm_select on public.niks_messages for select to authenticated
  using (public.ws_can(public.brand_ws(brand_id), 'read'));
drop policy if exists nm_write on public.niks_messages;
create policy nm_write on public.niks_messages for all to authenticated
  using (public.ws_can(public.brand_ws(brand_id), 'edit'))
  with check (public.ws_can(public.brand_ws(brand_id), 'edit'));

-- sector_pulse_cache: authenticated users read; service role updates via cron.
drop policy if exists spc_select on public.sector_pulse_cache;
create policy spc_select on public.sector_pulse_cache for select to authenticated using (true);

grant select, insert, update, delete on
  public.agency_tasks, public.agency_task_versions, public.task_belief_links, public.niks_messages
to authenticated;
grant select on public.sector_pulse_cache to authenticated;
revoke all on
  public.agency_tasks, public.agency_task_versions, public.task_belief_links,
  public.niks_messages, public.sector_pulse_cache
from anon;
