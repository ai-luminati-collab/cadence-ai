create table if not exists public.inbox_threads (
  id uuid primary key default gen_random_uuid(),
  brand_id text not null references public.brands(id) on delete cascade,
  platform text not null check (platform in ('instagram','facebook','whatsapp')),
  account_id text not null,
  customer_key text not null,
  surface text not null check (surface in ('comment','message')),
  last_inbound_at timestamptz not null,
  last_inbound_id uuid,
  human_requested_at timestamptz,
  consecutive_auto integer not null default 0,
  unique (brand_id, platform, account_id, customer_key, surface),
  unique (id, brand_id)
);

create table if not exists public.inbox_messages (
  id uuid primary key default gen_random_uuid(),
  brand_id text not null references public.brands(id) on delete cascade,
  thread_id uuid not null,
  event_key text not null,
  received_at timestamptz not null,
  content_enc text not null,
  draft_enc text,
  sent_enc text,
  type text,
  language text,
  urgency text,
  offer_id text,
  lead boolean not null default false,
  complaint boolean not null default false,
  high_reach boolean not null default false,
  personal boolean not null default true,
  status text not null default 'queued' check (status in ('queued','processing','review','sending','sent','skipped','moderated','uncertain')),
  processing_at timestamptz,
  foreign key (thread_id, brand_id) references public.inbox_threads(id, brand_id) on delete cascade,
  unique (brand_id, event_key)
);

create table if not exists public.inbox_deleted_customers (
  brand_id text not null references public.brands(id) on delete cascade,
  customer_key text not null,
  deleted_at timestamptz not null,
  primary key (brand_id, customer_key)
);

create table if not exists public.inbox_whatsapp_accounts (
  brand_id text primary key references public.brands(id) on delete cascade,
  phone_id text unique not null,
  waba_id text not null,
  token_enc text not null,
  templates jsonb not null default '[]'::jsonb
);

create index if not exists inbox_pending on public.inbox_messages(received_at) where status in ('queued','processing');
create index if not exists inbox_brand_received on public.inbox_messages(brand_id, received_at desc);
create index if not exists inbox_retention on public.inbox_messages(received_at);
create index if not exists inbox_thread_messages on public.inbox_messages(thread_id, received_at);

alter table public.inbox_threads enable row level security;
alter table public.inbox_messages enable row level security;
alter table public.inbox_deleted_customers enable row level security;
alter table public.inbox_whatsapp_accounts enable row level security;
revoke all on public.inbox_threads, public.inbox_messages, public.inbox_deleted_customers, public.inbox_whatsapp_accounts from anon, authenticated;
grant select (id, brand_id, platform, surface, last_inbound_at) on public.inbox_threads to authenticated;
grant select (id, brand_id, thread_id, received_at, type, language, urgency, offer_id, lead, status) on public.inbox_messages to authenticated;
grant select, insert, update, delete on public.inbox_threads, public.inbox_messages, public.inbox_deleted_customers, public.inbox_whatsapp_accounts to service_role;

drop policy if exists inbox_thread_read on public.inbox_threads;
create policy inbox_thread_read on public.inbox_threads for select to authenticated using (public.ws_can(public.brand_ws(brand_id),'read'));
drop policy if exists inbox_message_read on public.inbox_messages;
create policy inbox_message_read on public.inbox_messages for select to authenticated using (public.ws_can(public.brand_ws(brand_id),'read'));

-- Lock by customer across public and private surfaces to serialize intake with erasure.
create or replace function public.inbox_ingest(
  p_brand text, p_platform text, p_account text, p_customer text, p_surface text,
  p_event text, p_received timestamptz, p_content text, p_human boolean
) returns uuid language plpgsql set search_path = '' as $$
declare thread uuid; message uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_brand || ':' || p_customer, 0));
  if p_received < now() - interval '90 days' or exists (
    select 1 from public.inbox_deleted_customers where brand_id = p_brand and customer_key = p_customer and deleted_at >= p_received
  ) then return null; end if;
  if exists (select 1 from public.inbox_messages where brand_id = p_brand and event_key = p_event) then return null; end if;
  insert into public.inbox_threads(brand_id, platform, account_id, customer_key, surface, last_inbound_at)
  values (p_brand, p_platform, p_account, p_customer, p_surface, p_received)
  on conflict (brand_id, platform, account_id, customer_key, surface)
  do update set last_inbound_at = inbox_threads.last_inbound_at returning id into thread;
  insert into public.inbox_messages(brand_id, thread_id, event_key, received_at, content_enc)
  values (p_brand, thread, p_event, p_received, p_content)
  on conflict (brand_id, event_key) do nothing returning id into message;
  if message is null then return null; end if;
  update public.inbox_threads set
    last_inbound_id = case when p_received >= last_inbound_at then message else last_inbound_id end,
    consecutive_auto = case when last_inbound_id is not null and p_received >= last_inbound_at then 0 else consecutive_auto end,
    last_inbound_at = greatest(last_inbound_at, p_received),
    human_requested_at = case when p_human then greatest(human_requested_at, p_received) else human_requested_at end
  where id = thread;
  return message;
end;
$$;

create or replace function public.inbox_delete_customer(p_brand text, p_thread uuid)
returns boolean language plpgsql set search_path = '' as $$
declare target text;
begin
  select customer_key into target from public.inbox_threads where brand_id = p_brand and id = p_thread;
  if target is null then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_brand || ':' || target, 0));
  insert into public.inbox_deleted_customers(brand_id, customer_key, deleted_at) values (p_brand, target, now())
    on conflict (brand_id, customer_key) do update set deleted_at = excluded.deleted_at;
  delete from public.inbox_threads where brand_id = p_brand and customer_key = target;
  return true;
end;
$$;

create or replace function public.inbox_expire_content()
returns void language plpgsql set search_path = '' as $$
begin
  delete from public.inbox_messages where received_at < now() - interval '90 days';
  delete from public.inbox_threads t where t.last_inbound_at < now() - interval '90 days'
    and not exists (select 1 from public.inbox_messages m where m.thread_id = t.id);
  delete from public.inbox_deleted_customers where deleted_at < now() - interval '90 days';
end;
$$;

revoke all on function public.inbox_ingest(text,text,text,text,text,text,timestamptz,text,boolean),
  public.inbox_delete_customer(text,uuid), public.inbox_expire_content() from public, anon, authenticated;
grant execute on function public.inbox_ingest(text,text,text,text,text,text,timestamptz,text,boolean),
  public.inbox_delete_customer(text,uuid), public.inbox_expire_content() to service_role;
