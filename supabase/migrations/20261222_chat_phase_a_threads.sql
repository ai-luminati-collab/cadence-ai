-- Phase A, conversation foundation. No brand or calendar backfill.
begin;

alter table public.brands add column chat_enabled boolean not null default false;

-- The flag can be set only on INSERT. Keep existing brands in their current experience.
create function public.keep_brand_chat_mode() returns trigger
language plpgsql set search_path = pg_catalog, public as $$
begin
  if tg_op = 'INSERT' then
    if new.chat_enabled and current_user in ('anon', 'authenticated') then
      raise exception 'Chat enablement requires a server-side brand creation' using errcode = '42501';
    end if;
  elsif old.chat_enabled is distinct from new.chat_enabled then
    raise exception 'Chat mode is assigned at brand creation' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger brand_chat_mode_immutable before insert or update on public.brands
  for each row execute function public.keep_brand_chat_mode();
revoke all on function public.keep_brand_chat_mode() from public, anon, authenticated;
revoke insert (chat_enabled), update (chat_enabled) on public.brands from authenticated, anon;

create table public.chat_threads (
  id uuid primary key default gen_random_uuid(),
  brand_id text not null unique references public.brands(id) on delete cascade,
  next_seq bigint not null default 1 check (next_seq >= 1),
  created_at timestamptz not null default now()
);

create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.chat_threads(id) on delete cascade,
  seq bigint not null check (seq >= 1),
  actor text not null check (actor in ('owner', 'blanc', 'system')),
  actor_user_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('text', 'action', 'job_update', 'digest')),
  body text not null check (length(btrim(body)) between 1 and 4000),
  payload jsonb not null default '{"version":1}' check (
    jsonb_typeof(payload) = 'object' and payload ? 'version'
    and jsonb_typeof(payload->'version') = 'number' and octet_length(payload::text) <= 65536
  ),
  event_key text not null check (length(event_key) between 1 and 200),
  created_at timestamptz not null default now(),
  unique (thread_id, seq),
  unique (thread_id, event_key),
  unique (thread_id, id),
  check (actor = 'owner' or actor_user_id is null)
);

create table public.chat_runs (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.chat_threads(id) on delete cascade,
  source_message_id uuid,
  job_kind text not null check (length(job_kind) between 1 and 64),
  request_key text not null check (length(request_key) between 1 and 200),
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (thread_id, request_key),
  foreign key (thread_id, source_message_id)
    references public.chat_messages(thread_id, id) on delete cascade
);
create index chat_runs_ready_idx on public.chat_runs (status, created_at)
  where status in ('queued', 'running');

alter table public.chat_threads enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_runs enable row level security;
revoke all on public.chat_threads, public.chat_messages, public.chat_runs from public, anon, authenticated;
grant select on public.chat_threads, public.chat_messages to authenticated;
grant select, update on public.chat_runs to service_role;

create policy chat_threads_read on public.chat_threads for select to authenticated
  using (exists (
    select 1 from public.brands b where b.id = brand_id and b.chat_enabled and b.archived_at is null
      and public.ws_can(b.workspace_id, 'read')
  ));
create policy chat_messages_read on public.chat_messages for select to authenticated
  using (exists (select 1 from public.chat_threads t where t.id = thread_id));

-- Internal append primitive. Lock one thread until the message and any run commit.
create function public.append_chat_message(
  p_brand_id text, p_event_key text, p_actor text, p_actor_user_id uuid,
  p_kind text, p_body text, p_payload jsonb
) returns public.chat_messages
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_thread public.chat_threads;
  v_message public.chat_messages;
begin
  perform 1 from public.brands b
    where b.id = p_brand_id and b.chat_enabled and b.archived_at is null for share;
  if not found then
    raise exception 'Chat unavailable' using errcode = '42501';
  end if;

  insert into public.chat_threads (brand_id) values (p_brand_id)
    on conflict (brand_id) do nothing;
  select * into strict v_thread from public.chat_threads t where t.brand_id = p_brand_id for update;
  select * into v_message from public.chat_messages
    where thread_id = v_thread.id and event_key = p_event_key;
  if found then
    if v_message.body is distinct from p_body or v_message.kind is distinct from p_kind
      or v_message.actor is distinct from p_actor or v_message.actor_user_id is distinct from p_actor_user_id
      or v_message.payload is distinct from p_payload then
      raise exception 'Request key already used for a different message' using errcode = '23505';
    end if;
    return v_message;
  end if;

  insert into public.chat_messages (thread_id, seq, event_key, actor, actor_user_id, kind, body, payload)
    values (v_thread.id, v_thread.next_seq, p_event_key, p_actor, p_actor_user_id, p_kind, p_body, p_payload)
    returning * into v_message;
  update public.chat_threads set next_seq = next_seq + 1 where id = v_thread.id;
  return v_message;
end;
$$;
revoke all on function public.append_chat_message(text, text, text, uuid, text, text, jsonb)
  from public, anon, authenticated, service_role;

create function public.send_chat_owner_message(p_brand_id text, p_request_id uuid, p_body text)
returns public.chat_messages
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_user uuid := auth.uid();
  v_message public.chat_messages;
  v_event_key text;
begin
  if v_user is null or not public.ws_can(public.brand_ws(p_brand_id), 'edit') then
    raise exception 'Chat unavailable' using errcode = '42501';
  end if;
  if p_request_id is null then
    raise exception 'Request ID is required' using errcode = '22023';
  end if;
  v_event_key := 'owner:' || v_user::text || ':' || p_request_id::text;
  v_message := public.append_chat_message(
    p_brand_id, v_event_key, 'owner', v_user, 'text', btrim(p_body), '{"version":1}'::jsonb
  );

  insert into public.chat_runs (thread_id, source_message_id, job_kind, request_key)
    values (v_message.thread_id, v_message.id, 'owner_turn', v_event_key)
    on conflict (thread_id, request_key) do nothing;
  return v_message;
end;
$$;
revoke all on function public.send_chat_owner_message(text, uuid, text) from public, anon, service_role;
grant execute on function public.send_chat_owner_message(text, uuid, text) to authenticated;

create function public.send_chat_blanc_message(
  p_brand_id text, p_event_key text, p_kind text, p_body text, p_payload jsonb
) returns public.chat_messages
language sql security definer set search_path = pg_catalog, public as $$
  select public.append_chat_message(p_brand_id, 'blanc:' || p_event_key, 'blanc', null, p_kind, p_body, p_payload);
$$;
revoke all on function public.send_chat_blanc_message(text, text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.send_chat_blanc_message(text, text, text, text, jsonb) to service_role;

commit;
