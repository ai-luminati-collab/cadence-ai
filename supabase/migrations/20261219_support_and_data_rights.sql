create table public.brand_feedback (
  brand_id text not null references public.brands(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('draft', 'reply', 'reel')),
  subject_id text not null,
  rating text not null check (rating in ('up', 'down')),
  note text not null check (char_length(note) <= 600),
  theme text not null check (theme in ('accuracy','tone','length','format','media','other','no note')),
  updated_at timestamptz not null default now(),
  primary key (brand_id, actor_id, kind, subject_id)
);
create index brand_feedback_updated on public.brand_feedback (updated_at);
alter table public.brand_feedback enable row level security;
revoke all on public.brand_feedback from anon, authenticated;
grant select, insert, update, delete on public.brand_feedback to service_role;

create function public.feedback_theme_counts(p_begin timestamptz, p_end timestamptz)
returns table (kind text, rating text, theme text, total bigint)
language sql stable security definer set search_path = public as $$
  select kind, rating, theme, count(*) from brand_feedback
    where updated_at >= p_begin and updated_at < p_end
    group by kind, rating, theme order by count(*) desc, kind, rating, theme;
$$;
revoke all on function public.feedback_theme_counts(timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function public.feedback_theme_counts(timestamptz,timestamptz) to service_role;

-- Record the exact recipients before deleting their auth identities. The address
-- is encrypted by the application and removed when confirmation is accepted.
create table public.account_deletion_confirmations (
  user_id uuid primary key,
  recipient_enc text not null,
  created_at timestamptz not null default now()
);
alter table public.account_deletion_confirmations enable row level security;
revoke all on public.account_deletion_confirmations from anon, authenticated;
grant delete on public.account_deletion_confirmations to service_role;

alter table public.boosts alter column quoted_by drop not null;
alter table public.boosts drop constraint boosts_quoted_by_fkey,
  add constraint boosts_quoted_by_fkey foreign key (quoted_by) references auth.users(id) on delete set null;
alter table public.boosts drop constraint boosts_approved_by_fkey,
  add constraint boosts_approved_by_fkey foreign key (approved_by) references auth.users(id) on delete set null;
alter table public.boosts drop constraint boosts_resumed_by_fkey,
  add constraint boosts_resumed_by_fkey foreign key (resumed_by) references auth.users(id) on delete set null;

create function public.erase_owned_workspaces(p_user uuid, p_email text, p_recipient text)
returns void language plpgsql security definer set search_path = public as $$
declare
  owned_brands text[];
  legacy text;
begin
  select array_agg(b.id) into owned_brands from brands b
    join workspaces w on w.id = b.workspace_id where w.created_by = p_user;
  foreach legacy in array array['brand_os_events', 'brand_os_snapshots', 'convergence_metrics'] loop
    if to_regclass('public.' || legacy) is not null then
      execute format('delete from public.%I where brand_id = any($1)', legacy) using owned_brands;
    end if;
  end loop;
  delete from workspaces where created_by = p_user;
  -- Keep shared workspaces working and release their unapproved payment quotes.
  delete from boosts where quoted_by = p_user and status = 'quote';
  delete from workspace_invites where lower(email) = lower(p_email);
  update change_log set summary = case when entity_type = 'invite' then null else summary end
    where actor_user_id = p_user;
  if p_recipient is not null then
    insert into account_deletion_confirmations (user_id, recipient_enc) values (p_user, p_recipient)
      on conflict (user_id) do nothing;
  end if;
end;
$$;
revoke all on function public.erase_owned_workspaces(uuid,text,text) from public, anon, authenticated;
grant execute on function public.erase_owned_workspaces(uuid,text,text) to service_role;

create function public.pending_deletion_confirmations(p_user uuid default null)
returns table (user_id uuid, recipient_enc text) language sql stable security definer set search_path = public as $$
  select c.user_id, c.recipient_enc from account_deletion_confirmations c
    where (p_user is null or c.user_id = p_user) and not exists (select 1 from auth.users u where u.id = c.user_id)
    order by c.created_at limit 25
$$;
revoke all on function public.pending_deletion_confirmations(uuid) from public, anon, authenticated;
grant execute on function public.pending_deletion_confirmations(uuid) to service_role;

create function public.brand_media_inventory(p_brand text, p_legacy_inputs text[], p_after text default '')
returns table (bucket text, path text) language sql stable security definer set search_path = public as $$
  select o.bucket_id, o.name from storage.objects o
    where (o.bucket_id || '/' || o.name) > p_after and (
      (o.bucket_id = 'brand-media' and split_part(o.name, '/', 2) = p_brand
        and (p_brand <> 'shared' or split_part(o.name, '/', 1) in ('offer-scenes', 'offer-publish')))
      or (o.bucket_id = 'reel-renders' and starts_with(o.name, p_brand || '/'))
      or (o.bucket_id = 'reel-inputs' and (
        starts_with(o.name, 'clips/' || p_brand || '/') or starts_with(o.name, 'motion/' || p_brand || '/')
        or split_part(o.name, '/', 1) = any(p_legacy_inputs)))
    ) order by (o.bucket_id || '/' || o.name) limit 250
$$;
revoke all on function public.brand_media_inventory(text,text[],text) from public, anon, authenticated;
grant execute on function public.brand_media_inventory(text,text[],text) to service_role;
