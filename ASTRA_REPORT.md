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

## Round 3

The Round 2 report was committed first as `6ce1953`. All changes are local to `feat/checked-knowledge`.

### Parts 1 to 3

| Part | Commit | What changed |
| --- | --- | --- |
| 1 · Moments | `ae25c0e` | Replaced the daily suggestions with January and July shortlists and one monthly menu of up to five future cards. Dates can be confirmed, and Add, Campaign, Skip and Next time are stored in the brand document. Only Add or Campaign creates posts. |
| 2 · Questions | `abf3e8d` | New program and batch briefs distinguish a session time from the start date. BLANC checks the price, start date and how to join, uses earlier answers and the operational alert, and asks at most three questions. Automatic drafts with missing facts stay on hold and name those facts in the FYI. |
| 3 · Fact checks | `1a1d5ee` | Removes unsupported generated contact instructions before checking the remaining copy. A safety finding can put the original request on hold even when the rewrite passes. The draft's verification status stays blocked if the rewrite is still unsafe or has an unresolved blocker. |

The 11 supplied research files, including 129 calendar records, 266 cases and 60 benchmark questions, are byte-identical. Accepted moments use the reference library and approved competitor evidence to prepare a brief and draft. Campaigns create two slots. Pictures use the existing Studio workflow.

The daily news job uses GDELT. It checks still-matching scheduled copy, protects approved informational updates, and requires an explicit owner action to resume. A scheduled time that has passed needs to be set again. The live GDELT request timed out in this environment. The outage test verified that schedules are left untouched. [GDELT DOC API](https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/)

### Local and live checks other than Moments scoring

| Check | Result |
| --- | --- |
| `npm run -s test:v2` | 161 passed, 0 failed, 0 skipped |
| `npm run -s test:db` | 65 passed, 0 failed using local PGlite fixtures |
| `npx tsc --noEmit -p .` | Passed |
| ESLint | Passed for changed TypeScript, TSX and MJS files |
| Browser suite | 32/32 passed in two themes with local fixtures |
| Live question check | Thin HIIT brief asked price, start date and how to join. Complete brief asked zero. Automatic run asked zero and named the missing facts. The late-order alert prevented a repeat question about who was affected. |
| Contact and safety regressions | Tests covered unsupported contact channels and numbers and verified a draft after its unsupported contact copy was removed. A synthetic investment-returns test preserved the safety hold through a checked rewrite. The reviewer's exact N8 text was unavailable. |

### Activation

No new database migrations were needed. The previous migrations remain unapplied in this work. No live provider accounts were changed. Meta and LinkedIn ad libraries still have interfaces only. Breaking-trend and meme monitoring remain outside this workflow. The rework was never pushed or deployed.

### Live Moments acceptance

**Part 4 is incomplete.** The final DeepSeek run matched **39 of 60** answers and **15 of 17** required skips. The target is 54 of 60 and all required skips. T15 was marked Join with care. T41 returned no verdict after retry. The seven unanswered cases count as misses. Even if all seven had come back correct, this run would have matched only 46 of 60.

The benchmark used the production hard skips, scorer and score thresholds. Only each case’s brand text and moment went to the model. The expected decisions stayed in the harness. Earlier runs also fell short, including 26 of 60 on the first run and 40 of 60 on the preceding DeepSeek configuration.

The final run is recorded in `trial-output/round3-moments-acceptance.json` with its console output in `trial-output/round3-moments-acceptance.log`. Every mismatch in that final run is listed below.

| Case | Moment | Expected | Actual |
| --- | --- | --- | --- |
| T07 | Monsoon season | Join | Join with care |
| T09 | Valentine's Day | Join | Join with care |
| T13 | Meta (Instagram/FB) outage | Join | Join with care |
| T14 | Holi | Join with care | Join |
| T15 | Pride Month | Skip | Join with care |
| T19 | Spotify Wrapped week | Join with care | Skip |
| T23 | Apple keynote night | Join | Join with care |
| T27 | Pride Month | Join with care | Skip |
| T34 | Exam Season (CBSE/JEE/NEET) | Join with care | Join |
| T36 | Southwest Monsoon | Join | Join with care |
| T38 | Valentine's Day | Join | Join with care |
| T41 | International Coffee / Emoji Day | Skip | No verdict |
| T42 | Diwali & Festive Handloom | Join | No verdict |
| T45 | Union Budget / Billboard Banter | Join | Join with care |
| T48 | Local Ingredient Regulation Quirk | Join | Join with care |
| T50 | Christmas / Holiday Gifting | Join with care | Join |
| T51 | Jan 1 New Year Resolution Rush | Join with care | No verdict |
| T53 | Ramadan & Eid al-Fitr | Join | No verdict |
| T55 | Euro / World Cup Refereeing Call | Join with care | No verdict |
| T58 | Viral Industry Scandal / Outage | Join with care | No verdict |
| T60 | World Environment Day Meme | Join with care | No verdict |

### Round 3 master prompt recheck

The audit used the Round 3 master prompt and the checked-in research pack. All 11 supplied files still match byte for byte. The shortlist, menu, saved choices, case reference step, question flow, and contact cleanup are present. Representative fixtures cover solemn and hard skips, future dates, the five-card limit, Skip and Next time across years, and the GDELT outage path.

Three follow-up fixes came out of the audit. A rejected or superseded Moments choice now returns a conflict and leaves the card visible. A saved choice opens the scoped post thread without starting a second draft from the browser. A delivery update can mention that an order came from a sale without being treated as an offer.

Work still open against the prompt:

- The 60-case live acceptance gate remains unmet at 39/60, with two required skips missed. All 21 misses are listed above. This audit kept the scoring implementation unchanged and used that same recorded live benchmark.
- The monthly card appears in the main BLANC FYI. A separate chat transcript entry is still missing. A card can appear without a matching proof case, and some supplied sources are text references without clickable links.
- Referencing can use checked cases and connected, approved competitor evidence. A choice creates slots and hands the brief into automatic drafting and verification. A separate Studio action is still needed to produce or upload the final picture where the format needs one.
- Moving dates currently use owner confirmation. A live connected Meta discovery and a successful end-to-end GDELT run through an actual scheduled pause and resume were not verified. Tests cover matching and protecting informational copy plus the outage path with fixtures. The public GDELT smoke check timed out.
- The contact cleanup and investment hold were verified with regression fixtures. The exact reviewer N8 text was not supplied. An unsafe final rewrite deliberately keeps a blocked verification status, while the hold reason explains the safety decision to the user.

Meta and LinkedIn ad libraries remain interface-only. Breaking-trend and meme feeds were excluded as requested. No migration files were added and none were applied to a deployment. All changes stayed local.

| Recheck validation | Result |
| --- | --- |
| `npm run -s test:v2` | 162 passed, 0 failed, 0 skipped |
| `npm run -s test:db` | 65 passed, 0 failed using local PGlite fixtures |
| `npx tsc --noEmit -p .` and changed-file ESLint | Passed |
| Full browser suite | 34/34 passed in both themes, including the two new Moments-choice checks. The suite used local fixtures. |
| Live Moments score used for sign-off | 39/60, 15/17 required skips, 7 no verdicts. The scoring path was unchanged in this audit. |
