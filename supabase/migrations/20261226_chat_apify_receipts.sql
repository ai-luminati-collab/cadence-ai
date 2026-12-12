-- Preserve the actor run ID pending a measured charge, for existing chat spend reservations.
begin;

create function public.note_chat_apify_run(p_id uuid, p_provider_run text)
returns boolean language sql security definer set search_path = pg_catalog, public as $$
  with saved as (
    update public.chat_provider_usage u
       set receipt = jsonb_build_object('requestId', p_provider_run, 'status', 'pending')
     where u.id = p_id and u.provider = 'apify' and u.settled_at is null
       and p_provider_run ~ '^[a-zA-Z0-9]{1,80}$'
       and (u.receipt->>'requestId' is null or u.receipt->>'requestId' = p_provider_run)
    returning id
  )
  select exists (select from saved);
$$;

revoke all on function public.note_chat_apify_run(uuid,text) from public, anon, authenticated;
grant execute on function public.note_chat_apify_run(uuid,text) to service_role;

commit;
