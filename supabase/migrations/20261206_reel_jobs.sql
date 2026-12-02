create table if not exists public.reel_jobs (
  id uuid primary key default gen_random_uuid(),
  brand_id text not null references public.brands(id) on delete cascade,
  post_id text not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'ready', 'held', 'failed')),
  request jsonb not null,
  artifact jsonb,
  verification jsonb,
  motion_attempts jsonb not null default '[]'::jsonb,
  approved_at timestamptz,
  note text,
  created_at timestamptz not null default now(),
  started_at timestamptz
);

create unique index if not exists reel_jobs_one_active_per_post on public.reel_jobs (brand_id, post_id)
  where status in ('queued', 'running');
create index if not exists reel_jobs_queue on public.reel_jobs (created_at) where status = 'queued';
create index if not exists reel_jobs_brand on public.reel_jobs (brand_id, created_at desc);
alter table public.reel_jobs enable row level security;
revoke all on public.reel_jobs from anon, authenticated;
grant select, insert, update on public.reel_jobs to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reel-inputs', 'reel-inputs', false, 35000000, array['video/mp4', 'video/quicktime']),
       ('reel-renders', 'reel-renders', true, 24000000, array['video/mp4', 'image/jpeg'])
on conflict (id) do nothing;
