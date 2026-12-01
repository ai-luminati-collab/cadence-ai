-- ═══════════════════════════════════════════════════════════════════
-- The timer that publishes scheduled posts (every 5 minutes)
--
-- Run once in Supabase > SQL Editor AFTER 20261202_publishing.sql.
-- Replace YOUR_CRON_SECRET with the CRON_SECRET value from Vercel first.
-- It also keeps the free-tier database active.
-- ═══════════════════════════════════════════════════════════════════
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid) from cron.job where jobname = 'blanc-publish-due';
select cron.schedule(
  'blanc-publish-due',
  '*/5 * * * *',
  $$ select net.http_get(
       url := 'https://cadence-ai-one.vercel.app/api/cron/publish-due',
       headers := jsonb_build_object('Authorization', 'Bearer YOUR_CRON_SECRET'),
       timeout_milliseconds := 200000
     ) $$
);
