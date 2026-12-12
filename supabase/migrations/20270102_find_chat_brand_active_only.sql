-- Match only active chat brands, so an old or archived brand with the same
-- website no longer blocks the chat setup. Already applied by hand on
-- production on 13 Dec 2026; this file keeps the repo in step.
begin;
create or replace function public.find_chat_brand(p_workspace uuid, p_actor uuid, p_domain text)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare
  v_brand public.brands;
begin
  if not exists (select 1 from public.workspace_members
    where workspace_id = p_workspace and user_id = p_actor and role in ('admin', 'marketer')) then
    raise exception 'Brand edit permission required' using errcode = '42501';
  end if;
  select b.* into v_brand from public.brands b
    join public.brand_documents d on d.brand_id = b.id
    where b.workspace_id = p_workspace and b.chat_enabled and b.archived_at is null and (
      d.data#>>'{chatOnboarding,domain}' = p_domain or
      regexp_replace((regexp_match(regexp_replace(lower(btrim(d.data#>>'{brandInfo,website}')),
        '^https?://', ''), '^[a-z0-9.-]+'))[1], '^www[.]', '') = p_domain
    )
    order by b.created_at limit 1;
  if not found then return null; end if;
  return jsonb_build_object('brandId', v_brand.id, 'chat', true, 'created', false);
end;
$$;
commit;
