alter table public.inbox_messages add column if not exists delivery_mode text;
alter table public.inbox_messages add column if not exists learning_pending boolean not null default false;

create table if not exists public.inbox_reply_trust (
  brand_id text not null references public.brands(id) on delete cascade,
  type text not null check (type in ('price','availability','hours or location','booking','sizing','compliment')),
  approvals integer not null default 0 check (approvals >= 0),
  enabled_by uuid references auth.users(id) on delete set null,
  primary key (brand_id, type)
);

alter table public.inbox_reply_trust enable row level security;
revoke all on public.inbox_reply_trust from anon, authenticated;
grant select, insert, update on public.inbox_reply_trust to service_role;

create or replace function public.inbox_set_auto(p_brand text, p_type text, p_actor uuid, p_enabled boolean)
returns boolean language plpgsql set search_path = '' as $$
begin
  if not exists (
    select 1 from public.brands b join public.workspace_members w on w.workspace_id = b.workspace_id
    where b.id = p_brand and b.archived_at is null and w.user_id = p_actor and w.role = 'admin'
  ) then return false; end if;
  update public.inbox_reply_trust set enabled_by = case when p_enabled then p_actor else null end
    where brand_id = p_brand and type = p_type and (not p_enabled or approvals >= 10);
  return found or not p_enabled;
end;
$$;

create or replace function public.inbox_claim_send(
  p_brand text, p_id uuid, p_mode text, p_auto boolean, p_actor uuid, p_draft text, p_version integer
) returns boolean language plpgsql set search_path = '' as $$
declare m public.inbox_messages; t public.inbox_threads; age interval;
begin
  select * into m from public.inbox_messages where id = p_id and brand_id = p_brand;
  if m.id is null then return false; end if;
  select * into t from public.inbox_threads where id = m.thread_id and brand_id = p_brand for update;
  select * into m from public.inbox_messages where id = p_id and brand_id = p_brand for update;
  if t.id is null or m.status is distinct from 'review' or m.draft_enc is distinct from p_draft or
    m.received_at < now() - interval '90 days' or exists (
      select 1 from public.inbox_messages where thread_id = t.id and status = 'sending'
    ) then return false; end if;

  age := now() - (case when t.surface = 'comment' then m.received_at else t.last_inbound_at end);
  if age < interval '0 seconds' or p_mode not in ('comment','private','message','human','template','hide','delete') then return false; end if;
  if p_mode not in ('hide','delete') and not exists (
    select 1 from public.brand_documents where brand_id = p_brand and version = p_version
  ) then return false; end if;
  if (p_mode in ('comment','private','hide','delete')) <> (t.surface = 'comment') then return false; end if;
  if p_mode = 'private' and (t.platform <> 'instagram' or age >= interval '7 days') or
     p_mode = 'message' and age >= interval '24 hours' or
     p_mode = 'human' and (t.platform = 'whatsapp' or age < interval '24 hours' or age >= interval '7 days') or
     p_mode = 'template' and t.platform <> 'whatsapp' then return false; end if;

  if p_auto then
    if p_mode not in ('message','comment') or age >= interval '24 hours' or m.personal or m.complaint or
      m.draft_enc is null or t.human_requested_at is not null or t.consecutive_auto >= 2 or t.last_inbound_id is distinct from m.id or
      not exists (
        select 1 from public.inbox_reply_trust r
        join public.brands b on b.id = r.brand_id and b.archived_at is null
        join public.workspace_members w on w.workspace_id = b.workspace_id and w.user_id = r.enabled_by and w.role = 'admin'
        where r.brand_id = p_brand and r.type = m.type and r.approvals >= 10
      ) then return false; end if;
    update public.inbox_threads set consecutive_auto = consecutive_auto + 1 where id = t.id;
  elsif not exists (
    select 1 from public.brands b join public.workspace_members w on w.workspace_id = b.workspace_id
    where b.id = p_brand and b.archived_at is null and w.user_id = p_actor
      and (w.role = 'admin' or (w.role = 'marketer' and w.can_publish))
  ) then return false; end if;

  update public.inbox_messages set status = 'sending', processing_at = now(), delivery_mode = p_mode
    where id = p_id;
  return true;
end;
$$;

create or replace function public.inbox_finish_send(
  p_brand text, p_id uuid, p_status text, p_content text, p_note text,
  p_auto boolean, p_approval boolean, p_learn boolean
) returns boolean language plpgsql set search_path = '' as $$
declare m public.inbox_messages; t public.inbox_threads;
begin
  if p_status not in ('review','sent','moderated','uncertain') then return false; end if;
  select * into m from public.inbox_messages where id = p_id and brand_id = p_brand;
  if m.id is null then return false; end if;
  select * into t from public.inbox_threads where id = m.thread_id and brand_id = p_brand for update;
  select * into m from public.inbox_messages where id = p_id and brand_id = p_brand for update;
  if t.id is null or m.status is distinct from 'sending' then return false; end if;
  update public.inbox_messages set status = p_status, sent_enc = p_content, owner_note = p_note,
    learning_pending = (p_status = 'sent' and p_learn), processing_at = null where id = p_id;
  if p_auto and p_status = 'review' and t.last_inbound_id = p_id then
    update public.inbox_threads set consecutive_auto = greatest(0, consecutive_auto - 1) where id = t.id;
  end if;
  if p_status = 'sent' and not p_auto and p_approval and m.type in ('price','availability','hours or location','booking','sizing','compliment') then
    insert into public.inbox_reply_trust(brand_id, type, approvals) values (p_brand, m.type, 1)
      on conflict (brand_id, type) do update set approvals = inbox_reply_trust.approvals + 1;
  end if;
  return true;
end;
$$;

revoke all on function public.inbox_set_auto(text,text,uuid,boolean),
  public.inbox_claim_send(text,uuid,text,boolean,uuid,text,integer),
  public.inbox_finish_send(text,uuid,text,text,text,boolean,boolean,boolean) from public, anon, authenticated;
grant execute on function public.inbox_set_auto(text,text,uuid,boolean),
  public.inbox_claim_send(text,uuid,text,boolean,uuid,text,integer),
  public.inbox_finish_send(text,uuid,text,text,text,boolean,boolean,boolean) to service_role;
