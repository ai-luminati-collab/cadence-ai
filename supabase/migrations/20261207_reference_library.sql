-- Private curated visual reference library (Task L / Slice 2).
-- Raw third-party reference images live strictly in a private bucket and are NEVER shown to users
-- or sent to the image generation model. Only extracted written craft patterns guide BLANC's Art Director.

create table if not exists public.reference_library (
  id text primary key,
  source text not null default 'curated',
  storage_path text,
  kind text not null check (kind in ('photo', 'graphic', 'carousel_cover', 'quote', 'product', 'editorial', 'reel_cover')),
  industry text not null default '',
  layout text not null check (layout in ('top-left', 'bottom-band', 'split', 'big-number', 'quote')),
  layout_notes text not null default '',
  background text not null default '',
  colours text not null default '',
  energy text not null default '',
  setting text not null default '',
  light text not null default '',
  framing text not null default '',
  people text not null default '',
  avoid text not null default '',
  mood text not null default '',
  scroll_stop text not null default '',
  vibe_cluster text not null default '',
  tags text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists reference_library_kind_idx on public.reference_library (kind);
create index if not exists reference_library_industry_idx on public.reference_library (industry);
create index if not exists reference_library_vibe_cluster_idx on public.reference_library (vibe_cluster);

alter table public.reference_library enable row level security;

-- Lock down strictly: zero direct access for anon or authenticated users; server reads via service_role only.
revoke all on table public.reference_library from anon, authenticated;

-- Private storage bucket for raw reference files (never public).
insert into storage.buckets (id, name, public)
values ('reference-library', 'reference-library', false)
on conflict (id) do update set public = false;
