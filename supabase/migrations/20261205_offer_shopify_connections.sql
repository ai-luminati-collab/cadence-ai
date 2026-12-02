-- Access tokens are encrypted by the server. This table is accessible through service role only.
create table public.offer_shopify_connections (
  brand_id text primary key references public.brands(id) on delete cascade,
  shop text not null unique,
  token_ciphertext text not null,
  synced_at timestamptz
);

alter table public.offer_shopify_connections enable row level security;
revoke all on public.offer_shopify_connections from public, anon, authenticated;
grant select, insert, update, delete on public.offer_shopify_connections to service_role;
