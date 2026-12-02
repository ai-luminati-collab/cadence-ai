create table public.sales_links (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  source_key text not null unique,
  brand_id text not null references public.brands(id) on delete cascade,
  offer_id text not null,
  post_id text,
  platform text not null,
  kind text not null check (kind in ('listing','booking')),
  medium text not null check (medium in ('social','paid')),
  destination_hash text not null
);
create index sales_links_brand_idx on public.sales_links (brand_id, post_id);
create table public.sales_clicks (
  id uuid primary key default gen_random_uuid(),
  link_id text not null references public.sales_links(id) on delete cascade,
  clicked_at timestamptz not null default now()
);
create index sales_clicks_link_idx on public.sales_clicks (link_id, clicked_at);
create index sales_clicks_expiry_idx on public.sales_clicks (clicked_at);

alter table public.offer_shopify_connections
  add column orders_authorized boolean not null default false,
  add column orders_next_at timestamptz,
  add column orders_cursor text,
  add column orders_anchor timestamptz,
  add column orders_claim uuid;
alter table public.inbox_messages add column sales_post_id text;

create table public.sales_orders (
  brand_id text not null references public.brands(id) on delete cascade,
  order_hash text not null,
  created_at timestamptz not null,
  total numeric(22,6) not null check (total >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  utm jsonb,
  landing text,
  referrer text,
  primary key (brand_id, order_hash)
);
create index sales_orders_brand_date_idx on public.sales_orders (brand_id, created_at);
create index sales_orders_expiry_idx on public.sales_orders (created_at);

create table public.sales_order_erasures (
  brand_id text not null references public.brands(id) on delete cascade,
  order_hash text not null,
  expires_at timestamptz not null default (now() + interval '90 days'),
  primary key (brand_id, order_hash)
);
create index sales_order_erasures_expiry_idx on public.sales_order_erasures (expires_at);

alter table public.sales_links enable row level security;
alter table public.sales_clicks enable row level security;
alter table public.sales_orders enable row level security;
alter table public.sales_order_erasures enable row level security;
revoke all on public.sales_links, public.sales_clicks, public.sales_orders, public.sales_order_erasures from public, anon, authenticated;
grant select, insert, update, delete on public.sales_links, public.sales_clicks, public.sales_orders, public.sales_order_erasures to service_role;

create function public.record_sales_order(p_brand text, p_shop text, p_hash text, p_data jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.brands where id = p_brand and archived_at is null for update;
  if not found or not exists (select 1 from public.offer_shopify_connections where brand_id = p_brand and shop = p_shop and orders_authorized)
    or exists (select 1 from public.sales_order_erasures where brand_id = p_brand and order_hash = p_hash)
    or (p_data->>'created_at')::timestamptz <= now() - interval '90 days' then return;
  end if;
  insert into public.sales_orders as old (brand_id, order_hash, created_at, total, currency, items, utm, landing, referrer)
  values (p_brand, p_hash, (p_data->>'created_at')::timestamptz, (p_data->>'total')::numeric, p_data->>'currency',
    p_data->'items', nullif(p_data->'utm', 'null'), p_data->>'landing', p_data->>'referrer')
  on conflict (brand_id, order_hash) do update set items = excluded.items,
    utm = coalesce(excluded.utm, old.utm), landing = coalesce(excluded.landing, old.landing), referrer = coalesce(excluded.referrer, old.referrer);
end;
$$;

create function public.erase_sales_orders(p_brand text, p_hashes text[])
returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.brands where id = p_brand for update;
  if not found then return; end if;
  insert into public.sales_order_erasures(brand_id, order_hash) select p_brand, unnest(p_hashes)
    on conflict (brand_id, order_hash) do update set expires_at = excluded.expires_at;
  delete from public.sales_orders where brand_id = p_brand and order_hash = any(p_hashes);
end;
$$;

create function public.erase_inbox_customer_and_orders(p_brand text, p_thread uuid, p_hashes text[])
returns boolean language plpgsql set search_path = '' as $$
begin
  if not public.inbox_delete_customer(p_brand, p_thread) then return false; end if;
  perform public.erase_sales_orders(p_brand, p_hashes);
  return true;
end;
$$;

create function public.erase_sales_shop(p_shop text)
returns void language plpgsql set search_path = '' as $$
declare target text;
begin
  select brand_id into target from public.offer_shopify_connections where shop = p_shop;
  if not found then return; end if;
  perform 1 from public.brands where id = target for update;
  delete from public.offer_shopify_connections where brand_id = target and shop = p_shop;
  if not found then return; end if;
  delete from public.sales_orders where brand_id = target;
  delete from public.sales_order_erasures where brand_id = target;
end;
$$;

create function public.expire_sales_data()
returns void language plpgsql set search_path = '' as $$
begin
  delete from public.sales_clicks where clicked_at <= now() - interval '90 days';
  delete from public.sales_orders where created_at <= now() - interval '90 days';
  delete from public.sales_order_erasures where expires_at <= now();
end;
$$;

-- Post and offer lead counts are separate daily distinct-person sets, even
-- if one person asks about the same offer across multiple posts on that day.
create function public.sales_activity(p_brand text, p_from timestamptz, p_to timestamptz)
returns jsonb language sql stable set search_path = '' as $$
  with recent_clicks as (
    select l.offer_id, l.post_id, l.kind, (c.clicked_at at time zone 'UTC')::date as day
    from public.sales_clicks c join public.sales_links l on l.id = c.link_id
    where l.brand_id = p_brand and c.clicked_at >= p_from and c.clicked_at < p_to
  ), click_totals as (
    select offer_id, post_id, day, count(*)::integer as clicks,
      count(*) filter (where kind = 'booking')::integer as bookings
    from recent_clicks group by grouping sets ((offer_id, post_id, day), (offer_id, day))
    having grouping(post_id) = 1 or post_id is not null
  ), recent_leads as (
    select m.offer_id, m.sales_post_id as post_id, t.customer_key, (m.received_at at time zone 'UTC')::date as day
    from public.inbox_messages m join public.inbox_threads t on t.id = m.thread_id and t.brand_id = m.brand_id
    where m.brand_id = p_brand and m.lead and m.offer_id is not null and m.received_at >= p_from and m.received_at < p_to
  ), lead_totals as (
    select offer_id, post_id, day, count(distinct customer_key)::integer as leads
    from recent_leads group by grouping sets ((offer_id, post_id, day), (offer_id, day))
    having grouping(post_id) = 1 or post_id is not null
  ), tracked_orders as (
    select o.utm->>'content' as post_id, o.currency,
      (o.created_at at time zone 'UTC')::date as day, item.offer_id,
      count(distinct o.order_hash)::integer as orders,
      count(distinct o.order_hash) filter (where same.only_offer)::integer as revenue_orders,
      sum(o.total) filter (where same.only_offer)::text as revenue
    from public.sales_orders o
    cross join lateral (select distinct value->>'offer_id' as offer_id from jsonb_array_elements(o.items)) item
    cross join lateral (
      select bool_and(coalesce(x->>'offer_id' = item.offer_id, false)) as only_offer from jsonb_array_elements(o.items) x
    ) same
    where o.brand_id = p_brand and o.created_at >= p_from and o.created_at < p_to and item.offer_id is not null
    group by 1, 2, 3, 4
  )
  select jsonb_build_object('clicks', coalesce((select jsonb_agg(to_jsonb(click_totals)) from click_totals), '[]'::jsonb),
    'leads', coalesce((select jsonb_agg(to_jsonb(lead_totals)) from lead_totals), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(to_jsonb(tracked_orders)) from tracked_orders), '[]'::jsonb));
$$;

revoke execute on function public.record_sales_order(text,text,text,jsonb), public.erase_sales_orders(text,text[]),
  public.erase_inbox_customer_and_orders(text,uuid,text[]), public.erase_sales_shop(text), public.expire_sales_data(), public.sales_activity(text,timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function public.record_sales_order(text,text,text,jsonb), public.erase_sales_orders(text,text[]),
  public.erase_inbox_customer_and_orders(text,uuid,text[]), public.erase_sales_shop(text), public.expire_sales_data(), public.sales_activity(text,timestamptz,timestamptz) to service_role;
