# BLANC launch • 12 December 2026

**Hold production for CI and Claude review.** This branch keeps chat brands on manual sharing. Keep real accounts disconnected until the release is verified. The owner cap is already live and separate from the app deployment. Do not rerun the release or cap SQL.

The latest check found eight approved Bombay Island posts and no queued or published posts. Both Supabase jobs were active with HTTP 200 responses at their most recent checked run times. Vercel's four daily jobs and production variable names still need dashboard confirmation.

## Release checklist

1. In the existing blanc-chat clone, check status and preserve the local handoff commits. Verify origin points to ai-luminati-collab/cadence-ai, then run `git fetch origin main` and compare the fetched commit with HEAD. GitHub reported main at 6ce2827 and blanc-chat at e4d33bc, 77 ahead and 0 behind. Integrate any newer main work on blanc-chat only. Never run migrateBrandPostsToTable.
2. Run TypeScript, npm run test:db, npm run test:v2 and npm run build in a checkout with local dependencies and loopback enabled. Verify the cap guard on disposable data. Test the share-only lock with approved posts, connection failures, retries and previously queued rows. Confirm no scheduled_posts insert and no provider send.
3. On Vercel check Production scope by name only. Check BLANC_CHAT_ONBOARDING, CRON_SECRET, NEXT_PUBLIC_APP_URL, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, ANTHROPIC_API_KEY, APIFY_TOKEN or APIFY_API_TOKEN, SCALEWAY_API_KEY and the selected Scaleway configuration, FAL_KEY or FAL_API_KEY, FAL_BILLING_KEY for reconciliation, CONNECTION_ENC_KEY, META_APP_ID, META_CONFIG_ID, META_APP_SECRET, LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET. Check optional LINKEDIN_SCOPES and billing configuration. Never reveal values. Verify onboarding through the running app. Key presence alone cannot establish that the chat feature is enabled or that fal billing access works.
4. Inspect Supabase Integrations → Cron for active jobs and recent results. The 20261202 scheduler migration targets https://cadence-ai-one.vercel.app/api/cron/publish-due every five minutes. Verify the live job and corresponding production HTTP success without displaying authorization headers or triggering a manual run. Vercel also defines run-routines at 03:00 UTC, morning-ping at 04:00, refresh-metrics at 05:00 and reels at 06:00 daily. Check for missing or duplicate timers and stale preview URLs. The chat workers in publish-due and run-routines require the onboarding flag. Confirm the next requests hit the new deployment after cutover. See the progress log for the last verified runs.
5. Push blanc-chat only. Open the launch PR to main and wait for Claude review and explicit founder approval. The approved owner cap SQL ran on 13 December IST. Confirm the installed version if the database changes. Keep tonight’s actual spend below $30 including previous usage and pending reservations. No outgoing email, messages or social publishing.
6. After the approved merge, verify production serves the merged revision. Use one fresh dummy brand at /brand-chat, choose manual sharing, complete setup, inspect its first finished picture and check there was no publication. Fix any issue on blanc-chat with tests, build and another reviewed PR.

## Dummy Meta test • 13 December

- Use a separate professional Instagram account linked to a dummy Facebook Page. Sign in with the Meta app admin who controls both. Select a dummy BLANC brand on production and open Connectors. Choose only those dummy assets and verify the returned handle and Page ID.
- Keep ordinary posting off. This patch has no test-send button. Until a separate, account-specific test action is available, stop after connecting. A manual upload does not verify the BLANC publishing path.
- With that action available, preview a harmless test image and caption, confirm the dummy target, then send once. Verify the public permalink and account independently. Delete the test on the platform and confirm removal. Repeat separately for the second target. Never retry an ambiguous send until the provider history is checked.
- Keep failures, untested accounts and changed connections on manual sharing. A dummy success never unlocks a real brand. LinkedIn company Pages always require sharing by hand.

## One-step app rollback

Use Vercel Instant Rollback for cadence-ai to restore the immediately preceding verified production deployment. Record that deployment before merging. The [successful build for main at 6ce2827](https://vercel.com/ai-luminati-collabs-projects/cadence-ai/29T4MyhdH7tsnauXk4ZTFtBGZ3cH) is a candidate until its production alias is confirmed. Rollback switches app traffic and stable URL jobs. It does not undo shared data, cap SQL or external posts.
