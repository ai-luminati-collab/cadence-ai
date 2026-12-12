-- Bombay Island Preview test. Release four old Claude reservations with no provider receipt.
-- The zero closes the budget hold. The audit receipt marks the provider cost as unverified.
-- This is a data-only operation. Run only after approval for this file.
begin;

do $release$
declare
  target constant text := 'brand_chat_584c942b0bdc4db08c0f0f193030cad3';
  expected constant uuid[] := array[
    'cfa50db2-00f0-469b-9e31-7d832b522d54',
    'b608689f-cfa1-4fd3-9e10-72dc27382952',
    '141fd7e3-3303-47e8-bafb-c138e1a19995',
    'a8deca77-2fa1-46bf-a3b5-a05bf5fc31f0'
  ]::uuid[];
  id_to_release uuid;
  held_count integer;
  held_total bigint;
begin
  perform id from public.chat_provider_usage
    where brand_id = target and id = any(expected)
    for update;

  select count(*), coalesce(sum(reserved), 0) into held_count, held_total
    from public.chat_provider_usage
    where brand_id = target and id = any(expected)
      and provider = 'claude' and currency = 'USD' and model = 'claude-opus-5-5'
      and actual is null and settled_at is null and receipt is null;
  if held_count <> 4 or held_total <> 477110 then
    raise exception 'Expected exactly four unchanged Claude holds totalling $0.477110.';
  end if;

  foreach id_to_release in array expected loop
    if not public.settle_chat_spend(id_to_release, 0, jsonb_build_object(
      'source', 'reservation_release',
      'providerCostVerified', false,
      'reason', 'original_request_receipt_unavailable'
    )) then
      raise exception 'An inspected hold changed during release.';
    end if;
  end loop;
end;
$release$;

commit;
