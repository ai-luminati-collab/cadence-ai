alter table public.channel_post_settings add column if not exists approved_by uuid references auth.users(id) on delete set null;
alter table public.channel_post_settings add column if not exists approved_at timestamptz;
alter table public.scheduled_posts add column if not exists channel_approval text;
alter table public.channel_deliveries add column if not exists schedule_id uuid references public.scheduled_posts(id) on delete set null;

create or replace function public.finish_channel_delivery(p_id uuid, p_status text, p_external text, p_url text, p_note text)
returns boolean language plpgsql set search_path = '' as $$
declare
  delivery public.channel_deliveries;
begin
  if p_status not in ('published', 'failed') then return false; end if;
  select * into delivery from public.channel_deliveries where ledger_id = p_id for update;
  if delivery.ledger_id is null or delivery.completed_at is not null or delivery.provider_id is null then return false; end if;
  update public.publish_ledger set status = p_status, external_id = p_external, url = p_url, finished_at = now()
    where id = p_id and status in ('publishing','unknown');
  if not found then return false; end if;
  update public.channel_deliveries set completed_at = now(), note = p_note, expected = '{}'::jsonb where ledger_id = p_id;
  if delivery.schedule_id is not null then
    update public.scheduled_posts set status = p_status, note = p_note, url = p_url, updated_at = now()
      where id = delivery.schedule_id and status in ('running', 'unknown');
  end if;
  return true;
end;
$$;
revoke execute on function public.finish_channel_delivery(uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.finish_channel_delivery(uuid,text,text,text,text) to service_role;
