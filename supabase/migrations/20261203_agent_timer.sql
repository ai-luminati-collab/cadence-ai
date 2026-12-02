-- Uses Supabase Vault entries named blanc_cron_url (the app origin) and blanc_cron_secret.
-- Until both entries exist, the scheduler makes no requests.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid) from cron.job where jobname = 'blanc-agents';
select cron.schedule('blanc-agents', '17 * * * *', $job$
  select net.http_get(
    url := rtrim(url.decrypted_secret, '/') || '/api/cron/agents',
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret.decrypted_secret),
    timeout_milliseconds := 240000
  )
  from vault.decrypted_secrets url
  cross join vault.decrypted_secrets secret
  where url.name = 'blanc_cron_url' and secret.name = 'blanc_cron_secret'
$job$);
