create table if not exists public.youtube_upload_quota (
  day date primary key,
  attempts integer not null check (attempts > 0)
);
alter table public.youtube_upload_quota enable row level security;
revoke all on public.youtube_upload_quota from anon, authenticated;
grant select, insert, update on public.youtube_upload_quota to service_role;

create or replace function public.reserve_youtube_upload(p_limit integer)
returns boolean language plpgsql set search_path = public as $$
declare
  reserved integer;
begin
  if p_limit is null or p_limit < 1 then return false; end if;
  insert into youtube_upload_quota(day, attempts)
    values ((now() at time zone 'America/Los_Angeles')::date, 1)
    on conflict (day) do update set attempts = youtube_upload_quota.attempts + 1
      where youtube_upload_quota.attempts < p_limit
    returning attempts into reserved;
  return reserved is not null;
end;
$$;

revoke execute on function public.reserve_youtube_upload(integer) from public, anon, authenticated;
grant execute on function public.reserve_youtube_upload(integer) to service_role;
