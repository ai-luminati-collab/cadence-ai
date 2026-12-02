import { readFileSync } from 'node:fs'

const boosts = readFileSync(new URL('../../supabase/migrations/20261210_boosts.sql', import.meta.url), 'utf8')
const sales = readFileSync(new URL('../../supabase/migrations/20261211_sales_attribution.sql', import.meta.url), 'utf8')

function procedure(sql, name) {
  const start = sql.indexOf('create function public.' + name + '(')
  if (start < 0) throw new Error('Missing procedure ' + name)
  return sql.slice(start, sql.indexOf('\n$$;', start) + 4)
}

// These tables are the local test fixture. Load the specific production routines
// under test into the fixture, with no deployment or migration runner.
export const boostFixture = `
  create table public.brands(id text primary key, workspace_id text, archived_at timestamptz);
  create table public.workspace_members(workspace_id text, user_id uuid, role text);
  create table public.brand_documents(brand_id text primary key, version integer);
  create table public.boost_settings(brand_id text primary key, account_id text, currency text, market text, monthly_cap integer, target_cost integer);
  create table public.boosts(id uuid primary key, brand_id text, post_id text, quoted_by uuid,
    quote jsonb, expires_at timestamptz, starts_at timestamptz, ends_at timestamptz, lifetime_budget integer,
    status text default 'quote', approved_by uuid, approved_at timestamptz);
  create table public.boost_reservations(boost_id uuid, brand_id text, month date, amount integer, primary key (boost_id, month));
  ${procedure(boosts, 'save_boost_settings')}
  ${procedure(boosts, 'approve_boost')}
`

export const salesFixture = `
  create table public.brands(id text primary key, archived_at timestamptz);
  create table public.offer_shopify_connections(brand_id text, shop text, orders_authorized boolean);
  create table public.inbox_threads(id text primary key, brand_id text, customer_key text);
  create table public.inbox_messages(brand_id text, thread_id text, offer_id text, sales_post_id text, received_at timestamptz, lead boolean);
  create table public.sales_links(id text primary key, brand_id text, offer_id text, post_id text, kind text);
  create table public.sales_clicks(link_id text, clicked_at timestamptz);
  create table public.sales_orders(brand_id text, order_hash text, created_at timestamptz, total numeric(22,6),
    currency text, items jsonb, utm jsonb, landing text, referrer text, primary key (brand_id, order_hash));
  create table public.sales_order_erasures(brand_id text, order_hash text,
    expires_at timestamptz default (now() + interval '90 days'), primary key (brand_id, order_hash));
  ${procedure(sales, 'sales_activity')}
  ${procedure(sales, 'record_sales_order')}
  ${procedure(sales, 'erase_sales_orders')}
  ${procedure(sales, 'expire_sales_data')}
`

export const owner = '00000000-0000-4000-8000-000000000001'
export const boost1 = '00000000-0000-4000-8000-000000000101'
export const boost2 = '00000000-0000-4000-8000-000000000102'
export const boost3 = '00000000-0000-4000-8000-000000000103'
export const setupBoosts = `
  insert into public.brands values ('brand-a', 'workspace-a', null);
  insert into public.workspace_members values ('workspace-a', '${owner}', 'admin');
  insert into public.brand_documents values ('brand-a', 1);
  insert into public.boost_settings values ('brand-a', 'act_301', 'INR', 'IN', 100000, 3000);
  with period as (
    select (date_trunc('month', now() at time zone 'UTC') + interval '2 months' - interval '2 days') at time zone 'UTC' starts
  )
  insert into public.boosts(id, brand_id, post_id, quoted_by, quote, expires_at, starts_at, ends_at, lifetime_budget)
    select id::uuid, 'brand-a', id, '${owner}'::uuid,
      jsonb_build_object('platform','facebook', 'accountId','act_301', 'currency','INR','market','IN',
        'targetCost',3000,'monthlyCap',100000,'dailyBudget', budget / 3, 'days', 3,'startsAt',starts,
        'endsAt',starts + interval '3 days'),
      now() + interval '10 minutes', starts, starts + interval '3 days', budget
    from period cross join (values ('${boost1}', 60000), ('${boost2}', 60000), ('${boost3}', 39999)) slots(id,budget);
`
