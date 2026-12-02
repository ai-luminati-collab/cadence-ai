alter table public.inbox_threads drop constraint if exists inbox_threads_platform_check;
alter table public.inbox_threads add constraint inbox_threads_platform_check
  check (platform in ('instagram','facebook','whatsapp','google_business_profile'));

alter table public.inbox_reply_trust drop constraint if exists inbox_reply_trust_type_check;
alter table public.inbox_reply_trust add constraint inbox_reply_trust_type_check
  check (type in ('price','availability','hours or location','booking','sizing','compliment','google review'));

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
  if p_status = 'sent' and not p_auto and p_approval and ((m.type = 'google review') = (t.platform = 'google_business_profile'))
    and m.type in ('price','availability','hours or location','booking','sizing','compliment','google review') then
    insert into public.inbox_reply_trust(brand_id, type, approvals) values (p_brand, m.type, 1)
      on conflict (brand_id, type) do update set approvals = inbox_reply_trust.approvals + 1;
  end if;
  return true;
end;
$$;

create or replace function public.inbox_expire_content()
returns void language plpgsql set search_path = '' as $$
begin
  delete from public.inbox_threads where platform = 'google_business_profile' and last_inbound_at < now() - interval '30 days';
  delete from public.inbox_messages m using public.inbox_threads t
    where m.thread_id = t.id and t.platform = 'google_business_profile' and m.received_at < now() - interval '30 days';
  delete from public.inbox_messages where received_at < now() - interval '90 days';
  delete from public.inbox_threads t where t.last_inbound_at < now() - interval '90 days'
    and not exists (select 1 from public.inbox_messages m where m.thread_id = t.id);
  delete from public.inbox_deleted_customers where deleted_at < now() - interval '90 days';
end;
$$;
