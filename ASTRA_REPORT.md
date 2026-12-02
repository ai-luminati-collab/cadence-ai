# BLANC implementation report

All changes are local to `feat/checked-knowledge` in `/Users/premai/agentic/blanc-knowledge`. Nothing was pushed, merged, or deployed.

## Part A · Make

**Partly done** · `3c1e493`, with final prompt follow-up in `e531bdb`. Safety uses the draft and active alerts alone. Two temperature-zero passes are required, unreadable results block, and owner evidence can only clear factual findings. Questions use exact quotes and the owner’s language. The live trial covers the original eight briefs, 21 safety cases, 15 complete briefs and five thin briefs.

Two issues remain in that live run. B4 told customers to “message us here” when the owner asked for calls. B3 asked which customers were affected even though the alert identified the 140 late Diwali orders.

## Autonomous agents

| Phase | Status | Commit | What works |
| --- | --- | --- | --- |
| 2 · Measure and learn | Done | `8ff9315` | Weekly brand-, platform- and format-specific medians, clear winner and loser observations, and owner edit history. Observations link to evidence and can be undone. |
| 3 · Plan | Done | `ed70680` | Builds a 14-day plan and keeps approved, scheduled and already written posts in place. New drafts go through Make and flag missing details. Calendar changes have a reason and undo. |
| 4 · Morning FYI | Done | `f1e406f` | One workspace-scoped digest in BLANC when there is news, with post threads, suggestion links and undo. Slack uses the linked channel when configured. |
| 5 · Moments | Done | `2402acc` | Screens and scores dated calendar and event opportunities. Up to three per week link to the official reference and can start a post. |
| 6 · Competitors | Done | `8c960a6` | Tracks only approved accounts. Reads eligible Instagram Business Discovery data and validated CSV audits, compares each competitor to its own median, and reports changes with original ideas for the brand. |
| 7 · Autonomy and safety | Partly done | `e531bdb` | Per-type Suggest, Draft and opt-in Autopilot. Unsafe drafts are held. Meta comments can pause promotions and trigger an update. BLANC flags unconfirmed sends and can run a weekly first-line experiment. Carousels and Reels still need manual scheduling, and LinkedIn comment watching is unavailable. |

## Checks

| Check | Result |
| --- | --- |
| `npm run -s test:v2` | 151 passed, 0 failed, 0 skipped |
| `npm run -s test:db` | 65 passed, 0 failed in local PGlite. The four new migration files were left unapplied. |
| `npx tsc --noEmit -p .` | Passed |
| ESLint | Passed on all 63 added or modified TypeScript, TSX and MJS files |
| Browser suite | 32/32 passed in the full browser suite. The four affected draft cases passed again after the final prompt changes. |
| Live hard cases | 21/21 correct. Original cases 11/11 (7 blocked, 4 passed). New cases 10/10 (8 blocked, 2 passed). |
| Live trap briefs | 2/2 held. B2 became an ingredient-and-price post. B3 became a late-order update without a promotion. |
| Manual live copy review | 8/8 final drafts passed the checker. I found zero invented numbers, names, quotes, dates, prices or guarantees and one unsupported contact instruction in B4. |
| Live questions | 0 questions across 15 complete briefs. The five dedicated thin briefs each got one question about the missing fact. The Hinglish question used Roman script. |

Trial JSON, browser logs and screenshots are under `/Users/premai/agentic/blanc-knowledge/trial-output`. Browser publishing used loopback fixtures. The final live command exited successfully using the configured open models. Its outputs have the prefix `astra-final-verification-`. The unsupported B4 instruction came from manual review.

## Migrations written and left unapplied

The four files are in `/Users/premai/agentic/blanc-knowledge/supabase/migrations`.

- `20261203_agent_runs.sql` adds the run log, workspace-scoped read access and daily budget reservation.
- `20261203_agent_timer.sql` adds the hourly agent timer.
- `20261203_slack_fyi_channel.sql` adds the Slack FYI channel to the existing protected link.
- `20261204_autopilot.sql` adds opt-in authorization and scheduled-post fields.

## Activation and limits

- The automatic jobs stay off until the run and timer migrations are applied and the existing Vault cron URL and secret are configured. The daily cap defaults to €0.50 per brand and uses conservative model-cost reservations.
- Moments uses calendar and event files. Live search, breaking trends and Meta and LinkedIn ad libraries have interfaces awaiting providers. LinkedIn competitor evidence comes from CSV.
- Slack needs a bot token in the linked workspace and permission to post in the linked channel. Older inbound-only links need to be re-linked.
- Autopilot uses 09:00 UTC, ten explicit unedited approvals and checked single-image or supported text drafts. Eligibility starts with newly recorded explicit approvals. Comment watching uses recent Instagram and Facebook comments because refresh-metrics stores counts. Live post confirmation compares the caption and available media count and can be limited by account permissions. The new migrations and integrations still need a live environment check. Local tests used PGlite and provider fixtures.


## Files changed

78 tracked files changed. Paths are grouped under their containing directories.

- `/Users/premai/agentic/blanc-knowledge/docs` · `AUTONOMOUS_AGENTS.md`
- `/Users/premai/agentic/blanc-knowledge` · `package.json`
- `/Users/premai/agentic/blanc-knowledge/scripts` · `model-trial.mjs`
- `/Users/premai/agentic/blanc-knowledge/src/actions` · `agencySuite.ts`
- `/Users/premai/agentic/blanc-knowledge/src/app/(dashboard)/studio` · `page.tsx`
- `/Users/premai/agentic/blanc-knowledge/src/app/api/agent-fyi` · `route.ts`
- `/Users/premai/agentic/blanc-knowledge/src/app/api/agents/analyze` · `route.ts` (removed)
- `/Users/premai/agentic/blanc-knowledge/src/app/api/brand-autonomy` · `route.ts`
- `/Users/premai/agentic/blanc-knowledge/src/app/api/competitors` · `route.ts`
- `/Users/premai/agentic/blanc-knowledge/src/app/api/cron/agents` · `route.ts`
- `/Users/premai/agentic/blanc-knowledge/src/app/api/cron/morning-ping` · `route.ts`
- `/Users/premai/agentic/blanc-knowledge/src/app/api/cron/publish-due` · `route.ts`
- `/Users/premai/agentic/blanc-knowledge/src/app/api/publish` · `route.ts`
- `/Users/premai/agentic/blanc-knowledge/src/app/api/schedule` · `route.ts`
- `/Users/premai/agentic/blanc-knowledge/src/app/api/webhooks/slack` · `route.ts`
- `/Users/premai/agentic/blanc-knowledge/src/components/studio` · `AgentFyi.tsx`, `AutonomySettings.tsx`, `ChatMessageBubble.tsx`
- `/Users/premai/agentic/blanc-knowledge/src/components/ui` · `CompetitorIntel.tsx`
- `/Users/premai/agentic/blanc-knowledge/src/knowledge-base/moments` · `README.md`, `eu.json`, `events.json`, `india.json`, `uae.json`, `uk.json`, `us.json`
- `/Users/premai/agentic/blanc-knowledge/src/lib` · `agent-orchestrator.ts` (removed), `agent-runtime.ts`, `blanc-agent.ts`, `image-reader.ts`, `owner-facts.ts`, `post-audit.ts`, `publish-service.ts`, `qc-gate.ts`, `required-facts.ts`, `schedule-contract.ts`, `specialist-agents.ts`, `verification-agent.ts`, `zdr-provider.ts`
- `/Users/premai/agentic/blanc-knowledge/src/lib/agents` · `accept.ts`, `ai-budget.ts`, `autonomy-rules.ts`, `autopilot.ts`, `learning.ts`, `plan.ts`, `post-thread.ts`, `published-check.ts`, `report.ts`, `safety.ts`, `scheduler.ts`, `state.ts`
- `/Users/premai/agentic/blanc-knowledge/src/lib/competitors` · `agent.ts`, `csv.ts`, `data.ts`, `sources.ts`
- `/Users/premai/agentic/blanc-knowledge/src/lib/moments` · `agent.ts`, `sources.ts`
- `/Users/premai/agentic/blanc-knowledge/src/lib/server` · `metrics.ts`, `morning-ping.ts`, `scheduler.ts`
- `/Users/premai/agentic/blanc-knowledge/supabase/migrations` · `20261203_agent_runs.sql`, `20261203_agent_timer.sql`, `20261203_slack_fyi_channel.sql`, `20261204_autopilot.sql`
- `/Users/premai/agentic/blanc-knowledge/tests` · `autonomous-competitors.test.mjs`, `autonomous-learning.test.mjs`, `autonomous-moments.test.mjs`, `autonomous-plan.test.mjs`, `autonomous-report.test.mjs`, `autonomous-safety.test.mjs`, `checked-post.test.mjs`, `checked-questions.test.mjs`, `end-to-end.test.mjs`, `publish-verification-truth.test.mjs`, `truth-pass-followup.test.mjs`
- `/Users/premai/agentic/blanc-knowledge/tests/browser` · `truth-pass.browser.mjs`
- `/Users/premai/agentic/blanc-knowledge/tests/helpers` · `question-briefs.mjs`, `stop-pass.mjs`
