alter table public.inbox_messages add column if not exists variant_id text;
alter table public.inbox_messages add column if not exists owner_note text;
create index if not exists inbox_leads_recent on public.inbox_messages(brand_id, received_at) where lead;
create index if not exists inbox_complaints_recent on public.inbox_messages(brand_id, received_at) where complaint;

create or replace function public.inbox_lead_counts(p_brand text, p_from timestamptz, p_to timestamptz)
returns table (offer_id text, people integer) language sql stable set search_path = '' as $$
  select m.offer_id, count(distinct t.customer_key)::integer
  from public.inbox_messages m join public.inbox_threads t on t.id = m.thread_id and t.brand_id = m.brand_id
  where m.brand_id = p_brand and m.lead and m.offer_id is not null and m.received_at > p_from and m.received_at <= p_to
  group by m.offer_id order by 2 desc, 1 limit 20
$$;

create or replace function public.inbox_complaint_counts(p_brand text, p_from timestamptz, p_to timestamptz)
returns table (complaints integer, high_reach boolean, newest timestamptz)
language sql stable set search_path = '' as $$
  select count(*)::integer, coalesce(bool_or(m.high_reach), false), max(m.received_at)
  from public.inbox_messages m
  where m.brand_id = p_brand and m.complaint and m.received_at > p_from and m.received_at <= p_to
$$;

revoke all on function public.inbox_lead_counts(text,timestamptz,timestamptz),
  public.inbox_complaint_counts(text,timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function public.inbox_lead_counts(text,timestamptz,timestamptz),
  public.inbox_complaint_counts(text,timestamptz,timestamptz) to service_role;
