-- Same service-role-only access as slack_links. Existing links work for inbound
-- messages and need to be linked again to supply a destination for the FYI.
alter table public.slack_links add column if not exists channel_id text;
