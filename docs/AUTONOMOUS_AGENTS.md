# BLANC autonomous agents

Studio’s BLANC chat and Today & Queue show the brand’s FYI. A post has a stable thread for its brief, owner replies, draft, checks and approval. Open the post thread from the FYI or the post editor. Suggestions and automatic changes include the evidence or reason. Undo is available while the target is still unchanged and eligible to edit.

## Runs

The cron-authenticated `/api/cron/agents` route checks which jobs are due each hour. The database claims one run per brand, agent and window. Times are UTC. Learning and planning run weekly. Calendar shortlists run in January and July. Moments menus run monthly. Service complaints, news safety, the FYI and Autopilot review run daily. Competitors run weekly. The existing publishing timer handles due sends. Old trend, competitor, planning and memory routines no longer run automatically.

- **Weekly review** compares the same platform and format for the same brand. It keeps rolling medians from the last ten published posts and records differences of at least 2.5× or at most 0.4×. It also records owner edits. Fewer than five published posts gives a short FYI with no conclusions. Learnings never update voice rules or claims.
- **Plan** proposes changes to the next 14 days. Approved, scheduled and already produced posts stay in place. New drafts go through the normal writing and verification steps. Missing details are marked for the owner.
- **Moments** uses the checked research pack to shortlist the six upcoming menu months. The first-day menu shows up to five cards for next month. Owners can confirm dates, add a slot, start a campaign, skip, or defer to next year. Only an owner choice creates a post. The daily safety check reads GDELT and pauses matching promotions or festive posts until the owner resumes them. [GDELT](https://gdeltproject.org/)
- **Competitors** uses approved links, eligible Instagram businesses through the brand’s Meta connection, and owner-imported CSVs. It records measurable changes, provides source links and suggests an original application. The ad-library interface is available for a future provider. LinkedIn results come from CSV.
- **FYI** is silent on empty days. Slack can receive it when the brand is linked to a channel, `SLACK_BOT_TOKEN` can post to that channel, and the token belongs to the linked Slack workspace. Link again to add a channel to an older inbound-only link.
- **Safety** uses recent text from Meta comments on the brand’s own published posts. The existing metrics refresh supplies counts only. New complaints create an alert and pause promotions. The owner can clear the alert in the FYI. BLANC drafts a service update using only the reports and confirmed facts.
- **Autopilot** requires ten explicit unedited approvals for the same type and a publish-capable user’s opt-in. Product, health, finance, claims, sales and offers require human approval. Autopilot schedules checked drafts at 09:00 UTC on their calendar date. Autopilot supports checked single-image posts and, where the platform supports them, text posts. Carousels and Reels need manual scheduling.
- **Experiments** are optional and off by default. One new weekly draft can open with a question. The review compares its likes with the earlier median as one observation.

## Database setup

The agent and timer SQL files add the run log, daily budget reservation and an hourly timer. The timer reads `blanc_cron_url` and `blanc_cron_secret` from Supabase Vault. The Slack migration adds a channel to the existing protected Slack link. The Autopilot migration adds its authorization table and scheduling fields. Missing setup keeps the corresponding feature inactive.

`BLANC_DAILY_AI_BUDGET_EUR` defaults to €0.50. The run log records conservative reservations made before each paid model call. It is not a provider invoice. Paid calls use the existing open Scaleway models. Post-send confirmation reads the caption and available media count. Read permissions vary by account. If a provider cannot confirm it, BLANC asks the owner to check the live post.
