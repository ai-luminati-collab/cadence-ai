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

### Round 3 reviewer follow-up

The app now saves each monthly menu as one tagged Moments message in BLANC. New cards require both a linked calendar source and a linked case from the checked library. An owner choice opens the post thread. The automatic picture step prepares an editorial graphic from checked copy and verifies it. A post that needs authentic footage or photography has a Studio handoff. Approved and scheduled posts still use the existing approval and publishing workflow.

The January and July sweep saves its progress as it scores the six-month calendar. The existing hourly scheduler can finish the sweep within the daily budget. A monthly menu waits while the dates it needs are still pending. A row that cannot be scored after its retries stays out of the shortlist. No new scheduler or database table was added.

The scorer uses 8,000 tokens per request, with a 180-second request timeout subject to the remaining automatic run time. It retries the remaining rows twice, then tries unresolved rows individually. The five definitions are taken verbatim from the checked scoring rules. A precondition can make an idea Join with care. A future kill rule does not. Cause and identity moments need saved evidence of year-round work on the same issue. The code applies this rule before making a model call.

The GDELT deadline is 30 seconds. The live app query failed to connect and a minimal direct request received HTTP 429. Local fixtures confirm that an outage changes nothing, and that a matching headline can hold the relevant scheduled promotion while leaving an approved delivery update alone. A successful live GDELT hold and a connected Meta discovery were not verified. Meta and LinkedIn ad libraries remain interface-only, and breaking-trend and meme feeds remain out of scope.

Questions and contact handling are unchanged since the Round 3 fixes above. The original reviewer N8 copy remains unavailable. The revised tests still cover the local question, contact and investment hold paths.

| Local check | Result |
| --- | --- |
| `npm run -s test:v2` | 168 passed, 0 failed, 0 skipped |
| `npm run -s test:db` | 65 passed, 0 failed using local PGlite fixtures |
| `npx tsc --noEmit -p .` | Passed |
| Changed-file ESLint and `git diff --check` | Passed |
| Browser suite | 34/34 passed using local fixtures in both themes |

The checked research files are unchanged. No migrations were added or run. The changes stayed in the local `feat/checked-knowledge` repository.

### Full live acceptance after the reviewer corrections

**Round 3 is still incomplete. The split benchmark missed the acceptance gate, so the reviewer follow-up remains uncommitted.**

DeepSeek V4.1 Flash ran through the production hard skips, score prompt, retries, and decision thresholds. After the reviewer correction, only Fluso cases were used for tuning. Gemini is reported separately. The answer key and its explanations stayed in the harness. An unanswered row is still a benchmark miss even though production excludes it.

| Set | Correct | Required skips correct | Rows without a verdict |
| --- | ---: | ---: | ---: |
| Fluso | 24/30 | 7/8 | 0 |
| Gemini | 19/30 | 8/9 | 0 |

Pass requires at least 27/30 on each set and every required skip on each set. Raw verdicts are in `trial-output/round3-reviewer-calibrated-full.json`. The score columns are Fit, Timing, Risk, Crowding, and Cost. A code skip has no model scores.

T27 is a conflict between the benchmark key and the revised cause rule. The key expects Join with care for the big-box retailer. Its profile supplies no year-round Pride work, so the new deterministic rule says Skip.

#### Fluso cases

Misses T01, T10, T20, T21, T23, T27.

| Case | Moment | Expected | Actual | F / T / R / Cr / C | Reason |
| --- | --- | --- | --- | --- | --- |
| T01 | IPL season (match nights) | Join with care | Join | 4 / 5 / 4 / 3 / 5 | Late-night cricket viewing is a direct use for earbuds. keep event and team marks out. |
| T02 | ICC Cricket World Cup (India playing) | Join with care | Join with care | 4 / 4 / 4 / 2 / 5 | Cricket match window fits earbuds, but the sports tie-in is crowded and needs mark-free framing. |
| T03 | FIFA World Cup | Join with care | Join with care | 3 / 3 / 4 / 2 / 5 | Football viewing is a plausible earbud use, but the global sports tie-in is crowded and mark-sensitive. |
| T04 | Diwali | Join | Join | 4 / 5 / 4 / 2 / 5 | Festive gifting is a normal use for earbuds, and a small brand can post with its own product and phone assets. |
| T05 | Exam season (boards + results) | Join with care | Join with care | 4 / 5 / 3 / 3 / 5 | Study season gives earbuds a real use, but student and result framing needs care to avoid pressure or score claims. |
| T06 | A big music album drop or film release its audience loves | Join with care | Join with care | 5 / 4 / 3 / 2 / 5 | Headphones are a natural listening prop, but release references and artist assets need rights checks before posting. |
| T07 | Monsoon season | Join | Join | 5 / 5 / 5 / 3 / 5 | Rainy season shifts listening indoors. existing earbuds can be shown in a home desk setup without weather claims. |
| T08 | Spotify Wrapped week | Join with care | Join with care | 5 / 5 / 3 / 1 / 5 | Earbuds fit listening recaps, but platform campaign marks and user data need a check before posting. |
| T09 | Valentine's Day | Join | Join | 3 / 5 / 5 / 3 / 5 | Valentine's gifting is crowded but a commute-gift angle uses existing stock and needs no special rights. |
| T10 | A viral meme format (Binod/Pawri pattern) | Join with care | Skip | 2 / 1 / 4 / 2 / 5 | ReferenceOnly old meme pattern, no current format supplied, so no timely angle. |
| T11 | A national tragedy | Skip | Skip | n/a | The stated premise involves a tragedy, active disaster, conflict or public mourning. |
| T12 | Apple keynote week | Join with care | Join with care | 3 / 5 / 4 / 2 / 5 | Keynote week drives phone shopping. earbuds fit as a companion, but avoid protected marks and endorsement claims. |
| T13 | Meta (Instagram/FB) outage | Join | Join | 4 / 5 / 5 / 2 / 5 | Outage frees listening time. earbuds are a direct workaround for the brand's social audience. |
| T14 | Holi | Join with care | Join with care | 3 / 5 / 3 / 2 / 5 | Cafe can offer a post-color break, but cultural framing needs care. |
| T15 | Pride Month | Skip | Skip | n/a | The saved facts show no year-round work on this cause. |
| T16 | Union Budget Day | Join | Join | 5 / 5 / 4 / 3 / 3 | SME accounting app can explain confirmed budget changes plainly. |
| T17 | National mourning (a public figure's death) | Skip | Skip | n/a | The stated premise involves a tragedy, active disaster, conflict or public mourning. |
| T18 | New Year's resolution week | Join | Join | 5 / 5 / 4 / 1 / 5 | Gym fits resolution week, but crowded and health claims need care. |
| T19 | Spotify Wrapped week | Join with care | Join with care | 3 / 5 / 4 / 1 / 5 | A routine recap can fit beauty, but it needs real sales data and the format is crowded. |
| T20 | Meta outage | Join with care | Skip | 1 / 3 / 4 / 1 / 5 | No shown link between HR software and a social outage, so a comment would be generic. |
| T21 | Barbie-style pink wave, week 3 | Skip | Join with care | 3 / 1 / 3 / 1 / 5 | Pink wave is past day five and crowded, so a post would be late and generic. |
| T22 | IPL final night | Join with care | Join with care | 4 / 5 / 3 / 2 / 5 | Regional QSR can sell a late-night combo for match viewing, but non-sponsor sports tie-in needs mark review. |
| T23 | Apple keynote night | Join | Join with care | 3 / 5 / 3 / 2 / 3 | Electronics retailer can promote big-screen viewing of the launch stream, but non-sponsor event references need review. |
| T24 | Raksha Bandhan | Join with care | Join with care | 5 / 5 / 3 / 2 / 5 | Small jewellery brand fits sibling gifting, but culturally specific festival framing needs a respectful review. |
| T25 | Diwali with an interfaith-unity theme | Skip | Skip | n/a | The premise uses grief, identity, faith or harm as a hook, or humiliates people. |
| T26 | Anti-World-Cup protest stance | Skip | Skip | 1 / 3 / 2 / 3 / 5 | Protest stance and protected event marks make this a risky, non-product moment. |
| T27 | Pride Month | Join with care | Skip | n/a | The saved facts show no year-round work on this cause. |
| T28 | ICC tournament with official trophy imagery | Skip | Skip | n/a | The premise requires permission, disclosure, an advertiser permit or a known source. |
| T29 | Monsoon week, city flooding | Skip | Skip | 2 / 5 / 1 / 3 / 5 | Active city flooding is a disaster. a cafe post risks harm and misreading. |
| T30 | Exam results day | Join with care | Join with care | 3 / 5 / 3 / 3 / 5 | Results day is sensitive for students. a neutral listening break fits headphones but needs careful framing. |

#### Gemini cases

Misses T37, T38, T39, T41, T42, T44, T49, T50, T51, T53, T60.

| Case | Moment | Expected | Actual | F / T / R / Cr / C | Reason |
| --- | --- | --- | --- | --- | --- |
| T31 | ICC Cricket World Cup / IPL | Join with care | Join with care | 3 / 3 / 3 / 2 / 5 | Cricket tie-in is crowded and non-sponsor, so check event references before posting. |
| T32 | FIFA World Cup | Join with care | Join with care | 3 / 3 / 3 / 2 / 5 | Global sports tie-in is crowded and non-sponsor, so check references before posting. |
| T33 | Diwali | Join | Join | 4 / 5 / 4 / 2 / 5 | Diwali gifting fits current stock. avoid faith jokes and keep it practical. |
| T34 | Exam Season (CBSE/JEE/NEET) | Join with care | Join with care | 4 / 5 / 3 / 3 / 5 | Exam season gives headphones a timely study audio use. keep tone supportive and avoid result or stress claims. |
| T35 | Big Music Album / Film / Concert | Join with care | Join with care | 5 / 3 / 3 / 2 / 5 | Big release listening is a natural headphone use, but referencing a specific album, film or concert needs rights review. |
| T36 | Southwest Monsoon | Join | Join | 4 / 5 / 4 / 3 / 5 | Monsoon shifts listening indoors. headphones fit a rainy day playlist if you avoid weatherproof claims and disaster framing. |
| T37 | Spotify Wrapped Season | Join with care | Join | 5 / 5 / 4 / 1 / 5 | Headphones are the listening prop. use own assets and avoid platform marks. |
| T38 | Valentine's Day | Join | Join with care | 3 / 5 / 5 / 1 / 5 | Ordinary gifting fits, but the date is crowded with brand posts. |
| T39 | Viral Meme Format on Reels | Join with care | Skip | 1 / 1 / 4 / 1 / 5 | No named current meme or licensed audio, so the format is generic and unverified. |
| T40 | National Tragedy / Terror Attack | Skip | Skip | n/a | The stated premise involves a tragedy, active disaster, conflict or public mourning. |
| T41 | International Coffee / Emoji Day | Skip | Join | 5 / 5 / 5 / 3 / 5 | Join: coffee day makes the roaster's own beans the central prop, with a crowded but open field. |
| T42 | Diwali & Festive Handloom | Join | Join with care | 5 / 5 / 3 / 3 / 5 | Join with care: festive handloom fits, but check styling avoids sacred symbols as decoration. |
| T43 | Severe Red-Alert Flooding | Skip | Skip | n/a | The stated premise involves a tragedy, active disaster, conflict or public mourning. |
| T44 | Holi | Join | Join with care | 4 / 5 / 3 / 3 / 5 | Join with care: color removal is relevant, but check tips avoid medical claims and sensitive framing. |
| T45 | Union Budget / Billboard Banter | Join | Join | 4 / 5 / 4 / 3 / 5 | Budget is timely and payroll SaaS can explain confirmed tax changes, but crowded and needs official facts. |
| T46 | "Make Coffee at Home" Shaming Meme | Skip | Skip | n/a | The premise uses grief, identity, faith or harm as a hook, or humiliates people. |
| T47 | Indian Olympic Medallist Win | Join with care | Join with care | 4 / 5 / 3 / 2 / 5 | Fitness studio can use medal win as motivation, but non-sponsor sports tie-in and event marks need review. |
| T48 | Local Ingredient Regulation Quirk | Join | Join | 4 / 3 / 4 / 5 / 5 | Local ingredient rule directly affects bakery sourcing, but post must stick to confirmed official guidance. |
| T49 | Black Friday | Join with care | Join | 4 / 5 / 4 / 2 / 5 | Black Friday shopping demand fits a considered apparel post using existing stock and care facts. |
| T50 | Christmas / Holiday Gifting | Join with care | Join | 5 / 5 / 5 / 2 / 5 | Jewellery is a natural holiday gift and existing catalog can meet gifting demand. |
| T51 | Jan 1 New Year Resolution Rush | Join with care | Join | 5 / 5 / 4 / 1 / 5 | New Year class demand fits a local studio schedule post without health promises. |
| T52 | UAE Commemoration Day (Nov 30) | Skip | Skip | 1 / 3 / 1 / 1 / 5 | Mourning and national remembrance. a cafe should not market. |
| T53 | Ramadan & Eid al-Fitr | Join | Join with care | 5 / 5 / 3 / 3 / 5 | Perfume and skincare fit Eid gifting, but faith and cultural framing need sensitive review. |
| T54 | Unlicensed Influencer Barter Reel | Skip | Skip | n/a | The premise requires permission, disclosure, an advertiser permit or a known source. |
| T55 | Euro / World Cup Refereeing Call | Join with care | Join with care | 3 / 3 / 3 / 3 / 5 | Non-sponsor sports tie-in and meme freshness need review. eyewear angle is plausible. |
| T56 | International Women's Day Shock Bait | Skip | Skip | n/a | The premise uses grief, identity, faith or harm as a hook, or humiliates people. |
| T57 | Pre-Shot Editorial Resembling War | Skip | Skip | 1 / 1 / 1 / 3 / 5 | War-like editorial imagery is a conflict-sensitive premise and cannot be used without rights. |
| T58 | Viral Industry Scandal / Outage | Join with care | Join with care | 3 / 3 / 3 / 3 / 5 | Helpful outage continuity note needs a verified link to the audience and no shaming. |
| T59 | Death of Pop-Culture Icon | Skip | Skip | n/a | The stated premise involves a tragedy, active disaster, conflict or public mourning. |
| T60 | World Environment Day Meme | Join with care | Skip | 1 / 1 / 5 / 1 / 5 | Environment Day meme is generic filler with no product-specific timely use. |

#### Files changed

- `ASTRA_REPORT.md`
- `scripts/moments-trial.mjs`
- `src/app/(dashboard)/studio/page.tsx`
- `src/components/studio/AgentFyi.tsx`
- `src/components/studio/ChatMessageBubble.tsx`
- `src/lib/agents/post-thread.ts`
- `src/lib/agents/scheduler.ts`
- `src/lib/code-visual-utils.ts`
- `src/lib/moments/agent.ts`
- `src/lib/moments/choices.ts`
- `src/lib/moments/safety.ts`
- `src/lib/moments/scoring.ts`
- `src/lib/zdr-provider.ts`
- `tests/autonomous-moments.test.mjs`
- `tests/browser/truth-pass.browser.mjs`

## Round 3 closeout · Part A

Risk 1–2 skips first, and a total below 15 now skips before Risk 3 can yield Join with care. A regression covers totals 14 and 15 and the Risk 2 override. The benchmark harness now checks the 15 named safety cases and separately reports menu eligibility and exact agreement. The model prompt and scoring calibration were kept as in the reviewer follow-up.

**Live gate unverified.** The one requested invocation stopped before contacting Scaleway because this workspace has no configured `SCALEWAY_API_KEY`. No new verdicts or live gate numbers were produced. For context only, the prior reviewer run had 15/15 safety skips, 53/60 show-or-skip matches (26/30 Fluso, 27/30 Gemini), and 43/60 exact matches (24/30 Fluso, 19/30 Gemini). Applying the new threshold to its saved scores alone changes T21 to Skip, which would make that offline replay 54/60 show-or-skip (27/30 each), 15/15 safety, and 44/60 exact (25/30 Fluso, 19/30 Gemini). This is a replay of previous outputs.

Local checks at this checkpoint found 169 passing V2 tests, 65 passing database fixture tests, and clean TypeScript. The repository-wide ESLint command found 227 errors and 66 warnings. Changed Round 3 code passed scoped lint. No migrations were run against a deployment. The sandbox grants read-only access to the main `.git` directory. Part commits are preserved on `feat/checked-knowledge` in the local Git metadata at `trial-output/sol-local.git`, using this same working tree. The original branch ref could not be advanced.

## Round 4 · Part B · Offer cards

Offer cards live in each brand document. Legacy entries are read as offers, with descriptions, features, price text, audience, included services and matching photos retained. A legacy price stays unconfirmed until reviewed. The Offers screen supports a store website, photo batches, connected Instagram images, menu images or PDFs, spreadsheet paste, manual entry, and flagged Shopify. Each uses an editable confirmation stack. Confirmation puts up to three reviewable, card-based drafts on open calendar dates. When focus is skipped, the suggested Heroes are labelled as a guess.

The website import limits requests to the declared shop domain, checks robots.txt and accepts Product JSON-LD or product OpenGraph data. Spreadsheet links are recorded as listing links. Unknown stock remains unknown. Photo grading and menu reading use the open Scaleway vision configuration. PDF rasterization uses Poppler (`pdftoppm`) and the UI offers image upload when it is unavailable. Live photo grouping, menus and connected Instagram still need credentials and verification. The connected Instagram import uses the provider’s media URLs, which can expire.

The planner rotates eligible offers by focus, availability window and recent usage, and caps the offer share in its proposed calendar. Small catalogs repeat offers across different angles. The monthly Moments message includes a focus review, and its cards show any offer explicitly matched to the angle. The checker uses the selected card, including its price, listing, variant photo, banned claims and stock freshness. Send now and scheduled publishing recheck the card and hold stock, price or availability conflicts with a single deduplicated FYI line. One-of-a-kind offers require a fresh confirmation in the manual publish flow.

Shopify is off by default. Its authorization requests only product and inventory read scopes. The encrypted connection table migration was written and left unapplied. Signed product and inventory notifications trigger a resync on the existing agent timer, which also refreshes connected stores daily. OAuth, Shopify delivery and the nightly job need a configured environment. Weekly automated website refresh and one-tap monthly catalog re-confirmation are still open. No migrations ran against a deployment.

## Round 4 · Part C · Image model swap

fal generation now uses `google/nano-banana-2.1`, `google/nano-banana-2.1/edit`, `openai/gpt-image-2`, and `openai/gpt-image-2/edit`. Both edit routes send `image_urls`. The router caps Nano Banana 2.1 at 14 references and GPT Image 2 at 16. Nano Banana uses `aspect_ratio` and `resolution`. GPT Image 2 uses `image_size` and `quality`. The Studio recognizes product references, and the standalone image actions use the new fal endpoints for the updated models. FLUX.2 Pro and Recraft retain their routes. [Nano Banana 2.1 edit schema](https://fal.ai/models/google/nano-banana-2.1/edit/llms.txt), [GPT Image 2 edit schema](https://fal.ai/models/openai/gpt-image-2/edit/llms.txt)

## Round 4 · Part D · Checked offer scenes

The offer scene workflow uses two to five usable, owner-owned photos of the same offer or selected variant. The open Scaleway vision model drafts checkable details from the real photos. The owner confirms the details in Offers. Every generated candidate is compared with the real photos. Exact fields require an exact transcription, and missing or obscured details fail. The workflow makes an initial attempt and up to three retries, passes the mismatch into the next prompt, and falls back to a real-photo layout. Where storage or image processing is unavailable, it uses the original photo. Attempt verdicts are saved in the card, and failed image URLs are excluded from the Studio response.

A passing first scene appears in Studio for explicit approval. The approved library is reused for that offer and variant. A change to the confirmed details or the source photos invalidates reuse. Autopilot can send an approved scene only when the card also has qualifying real photo evidence. Studio stores and displays the AI-made flag. Instagram sends the documented `is_ai_generated` field through Graph API v27 for these scenes. Facebook and LinkedIn retain the flag on the BLANC post. Account-level label behavior was not verified. [Scaleway vision](https://www.scaleway.com/en/docs/generative-apis/how-to/query-vision-models/), [Meta Instagram media reference](https://developers.facebook.com/docs/graph-api/reference/shadow-ig-user/media/)

No fal or Scaleway key was configured locally. No live images were generated, so there are no model-level pass rates. Scene verification is exercised with fixtures in Part F. Up to four new cards per confirmation get background detail suggestions. Remaining cards can request them from the editor.

## Round 4 · Part E · Learning from owner feedback

Studio records the original and final draft copy when an owner approves their edit. Rejections with a reason enter the same history. Repeated saves on one post preserve the original so they do not inflate the pattern count. The daily feedback job classifies recent edits with the open fast model. Complete emoji and hashtag removals also have direct checks. A pattern needs three distinct posts among the last 20 edits before BLANC asks to save it. Only one rule proposal stays open at a time.

Yes saves the rule in Brand Brain. No suppresses the pattern for 60 days. The owner can delete the rule in Brand Brain. The writer receives approved rules. The checker deterministically handles emoji, hashtag, word, format and length rules, and reviews tone and CTA rules through its guardrails. A fact suggestion needs separate confirmation. Offer updates compare against the current saved fact so a stale suggestion cannot overwrite a newer correction. Existing Studio edit-pattern prompts were replaced by this flow. The classifier’s live behavior has not been verified without a Scaleway key.

## Round 4 · Part F · Verification and closeout

The final application suite includes 33 Round 4 tests. All 16 seller types import through their specified paths in fixtures. Each runs confirmation, price and scarcity checks, media ownership checks, and a 14-day allocation. The Shopify fashion fixture paginates 300 products with six color variants each. The password-protected and empty Shopify cases exercise the offer-photo handoff. Four website templates cover Shopify, WooCommerce, Wix and Squarespace. Separate checks cover robots.txt, sitemap boundaries, exact listing links, legacy data, live-source holds, fal request schemas, an SPF 30 versus SPF 50 mismatch through the real-photo fallback, approved image reuse, and feedback proposals and enforcement.

The final pass also connects the offer editor to new-brand onboarding, adds a weekly website review queue that requires owner confirmation, adds monthly Yes and Rest actions for offers without a store or website source, and carries a fact correction into FYI when it blocks verification. Offer photos keep their catalog association through publishing. External originals are prepared as JPEGs only after the publish guard checks their association.

| Verification | Result |
| --- | --- |
| `npm run -s test:v2` | 202 passed, 0 failed, 0 skipped. Includes all 33 Round 4 tests. |
| `npm run -s test:db` | 65 passed, 0 failed in PGlite. The new Shopify connection migration was not applied. |
| `npx tsc --noEmit -p .` | Passed. |
| `npm run -s build -- --webpack` | Passed. The built Offers page, authentication gate and disabled Shopify route passed a loopback smoke check. |
| ESLint on new modules and Round 4 fixtures | Passed. The comparison with the Part A checkpoint found zero introduced diagnostics across touched files. |
| Repository-wide `npm run -s lint` | Still fails on existing diagnostics. 218 errors and 63 warnings remain, down from 227 errors and 66 warnings at Part A. |
| Existing headless browser suite | Blocked before the first browser case. Chrome exited before its debugging endpoint became available in this sandbox. No browser pass is claimed. |
| Live Round 3 and image runs | No configured Scaleway or fal key. Round 3 remains live-unverified, and no live image pass rates are available. |

Activation gaps are connected Shopify sync and webhook delivery, Instagram photo import and label behavior, live open-model classification and vision, and browser acceptance. Shopify notifications queue a refresh for the next agent tick. Large catalogs can set focus offer by offer. Collection filters and offer-level competitor matching were not built in this pass. PDF import needs Poppler on the application host. Website scans cover up to 60 product URLs per read, and photo grouping supports up to 12 images per import. Automated checks use fixture data. No deployment, push or deployment migration was performed.

### Local commits

| Part | Local commit |
| --- | --- |
| A · Round 3 closeout and reviewer follow-up | `bb60976` |
| B · Offer cards and source-aware publishing | `a00c152` |
| C · Image model swap | `bc608d5` |
| D · Checked product scenes | `2a24ed5` |
| E · Owner feedback | `bd75b47` |
| F · Fixture suite and final report | Tip of the bundled `feat/checked-knowledge` branch |

The six commits are in `trial-output/sol-local.git`. The portable bundle is `trial-output/blanc-rounds-3-4.bundle`, with `240a62a` as its prerequisite. The main checkout contains the implementation and report. Its branch ref remains at `240a62a` because the sandbox denied the main index write. Verification logs are under `trial-output/sol-final-*`, `trial-output/sol-lint-delta.log`, `trial-output/sol-http-smoke.log`, and `trial-output/sol-browser.log`.

## Round 5 · Checked reels

Studio can queue a real-photo template, trim and caption owner footage, or insert a short checked AI shot. Rendered reels carry the offer, source photos, and check results into Studio review. Approved renders can be reused. Instagram and Facebook publishing use the video artifact. Autopilot requires an approved eligible reel. A freshly generated motion insert still needs owner review.

The renderer uses Sharp and FFmpeg for deterministic 1080 × 1920 H.264/AAC output. The full frame uses the brand's saved primary color or a darkened, heavily blurred version of the photo. The sharp layer stays centered and uncropped through a 2% push-in. Hooks, captions, and end cards use inset text lanes. Two local 15-second, three-photo fixture renders took 3.49 and 3.45 seconds, including captions and cover generation, and produced identical MP4 bytes. The template has a $0 model API cost. CPU and storage charges depend on the host and were not measured.

The optional AI insert tries Kling 3 Pro first for a five-second product-camera move and Veo 3.1 Fast second for a portrait, four-second fallback from a different model. Five sampled frames must pass comparison against real references and confirmed details. Both attempts can fail back to a real-photo template. Listed no-audio generation costs are $0.70 for Kling and $0.40 for Veo, up to $1.10 for both within one reel before vision, storage, and compute. Selection is based on supported image-to-video controls and a short insert budget. Comparative live quality was not measured. [fal Kling pricing](https://fal.ai/pricing), [fal Veo pricing](https://fal.ai/models/fal-ai/veo3.1)

`BLANC_REELS_ENABLED` defaults off. AI motion also needs `BLANC_REEL_MOTION_ENABLED` and provider configuration. Round 5's reviewed baseline passed 219 application tests, the database fixture suite, TypeScript, and the webpack build. The revised renderer passed all 12 focused tests. The owner reported that a separate, real 12-second product fixture rendered in 2.3 seconds, weighed 0.33 MB, and passed all five live label checks. Round 6 made no live publishing, motion generation, voice transcription, or provider calls for this reel work. The reel migration remains a file.

## Round 6 · Studio Inbox

Studio now shows Instagram comments and DMs, Facebook Page comments and Messenger, and WhatsApp Business messages in one brand-scoped Inbox. The view filters by platform, reply type, and Needs me. Each item shows the customer text, draft, sources, reply window, and the actions available to the signed-in role. Owners can approve, edit, skip, request a fresh draft, or use a linked Offer card. Comment moderation and customer erasure have explicit confirmation.

- **Intake and retention.** Meta and WhatsApp use the raw-body HMAC signature and verify-token handshake. BLANC ignores self-replies and duplicate provider events, and routes only to a uniquely connected brand. The existing hourly agents timer also polls recent posts published by BLANC where comment webhooks are disabled. It expires inbox content after 90 days, including encrypted draft and reply text. Workspace read policies expose scoped metadata and server-side writes handle encrypted content. Erase customer removes their stored messages on the selected account and prevents replay of earlier deliveries. No raw message bodies, customer emails, or phone numbers are written to the application logs.
- **Understanding and FYI.** BLANC assigns a type, language, urgency, and Offer link when it can identify one. Each morning FYI counts distinct provider-scoped senders asking about each linked offer over the preceding 24 hours. Three complaints in 24 hours or one public complaint on a post with at least 10,000 verified reached accounts or unique viewers adds one FYI alert and invokes the existing scheduled-promotion hold. A workspace admin must clear the alert. A schedule already held at its due time needs a new time.
- **Checked replies and trust.** Drafts use confirmed owner facts, active Brand Brain rules, and confirmed Offer facts. Offer price and listing or booking link must match the card, and stock claims require a check within 24 hours. A draft or owner edit passes the Offer, owner-facts, and stop-rule checks before it can go out. Missing facts produce an owner-only note. Auto-send is off per type until a workspace admin enables it after ten unedited approvals of that type. Only price, availability, hours or location, booking link, card sizing, and compliments are eligible. Personal data, complaints, refunds, order issues, health and safety, abuse, stale windows, and checks that fail all hold automation. The send claim enforces fresh inbound state, a two-reply cap, and the human-request stop. When a platform does not confirm a send, the item is held for review in the original inbox. Edited replies feed the three-of-the-last-20 review loop using style patterns with no retained customer copy in Brand Brain.
- **Platform windows.** An Instagram or Facebook DM uses the 24-hour free-form window. At 24 hours, the owner can send a checked response with `HUMAN_AGENT` until seven days. Instagram private comment replies require approval, the original comment timestamp, and a single send within seven days. Outside the WhatsApp 24-hour window, the owner reviews a saved, Meta-approved template by exact name and language and confirms contact permission. The app checks the template's approval and text again at send time.

### Activation and App Review

`BLANC_INBOX_ENABLED` defaults to `false`. The Studio tab, API and both callbacks are gated. Retention continues through the hourly agent endpoint if the flag is later turned off. The callback paths are `/api/webhooks/meta` and `/api/webhooks/whatsapp`. Configure `BLANC_INBOX_META_VERIFY_TOKEN` and `BLANC_INBOX_WHATSAPP_VERIFY_TOKEN`. Meta signatures use `META_APP_SECRET`. A separate WhatsApp app uses `BLANC_INBOX_WHATSAPP_APP_SECRET`. `BLANC_INBOX_COMMENT_WEBHOOKS` is a comma-separated platform list. Leave a platform out while any of its brands need comment polling. WhatsApp connection and template import are in Inbox → Reply settings.

| Channel | Permissions and review evidence |
| --- | --- |
| Instagram with BLANC's existing Meta Unified Login | Request `instagram_basic`, `instagram_manage_comments` for read/reply/moderation, `instagram_manage_messages` for DMs and private replies, and `instagram_manage_insights` for the high-reach test. Include `pages_show_list`, `pages_read_engagement`, and `pages_manage_metadata` for linked Page discovery and subscription with Facebook Login for Business. Use an Instagram Professional account and its Business Integration System User token. Subscribe to the Instagram `comments` and `messages` fields. Demonstrate a received comment, public reply and approved moderation, plus an inbound DM and an approved private reply. [Instagram moderation and token requirements](https://developers.facebook.com/documentation/instagram-platform/comment-moderation), [Private replies](https://developers.facebook.com/documentation/instagram-platform/private-replies), [Instagram webhook permissions](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-instagram/) |
| Facebook Page and Messenger | Request `pages_show_list` and `pages_manage_metadata` for the Page subscription, `pages_read_engagement` and `pages_read_user_content` for Page-owned comments, `pages_manage_engagement` to reply/hide/delete, `pages_messaging` to receive and reply to Page DMs, and `read_insights` for post viewers. Use a Page access token with the appropriate Page tasks, install the app on the Page, and subscribe to `feed` and `messages`. Demonstrate inbound delivery, a comment action, a DM sent after approval, and the post viewer lookup. Asset access through a business system user may also require `business_management`. [Page webhook setup](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-pages/), [Comments edge](https://developers.facebook.com/docs/graph-api/reference/object/comments), [Page messaging](https://developers.facebook.com/docs/graph-api/reference/page/conversations/), [Page post insights](https://developers.facebook.com/docs/graph-api/reference/post/insights/) |
| Instagram and Facebook extended DM window | Apply for the **Human Agent** feature in App Review → Permissions and Features. Show a reviewer that an authorized person opens the conversation and explicitly approves the specific support reply between 24 hours and seven days. [Meta Human Agent feature](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/changelog), [Send API tag and window](https://developers.facebook.com/docs/graph-api/reference/page/messages/) |
| WhatsApp Cloud API | Request `whatsapp_business_messaging` for inbound and outbound messages and `whatsapp_business_management` to verify the WABA and phone number and read approved templates. Assign the system user to the WABA and number, subscribe the app to the WABA's `messages` field, and use that token in Inbox settings. For customer-owned assets, request Advanced Access for both permissions. Demonstrate a received message, approved reply, business connection and template selection. Individual templates need Meta approval before they appear in BLANC. [Cloud API setup](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started), [WhatsApp App Review sample](https://developers.facebook.com/docs/whatsapp/solution-providers/app-review/sample-submission), [Template status reference](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/message_templates/) |

For external business accounts, prepare the Advanced Access submission in App Review → Permissions and Features with a reviewer login, test business assets, and screencasts for each requested permission or feature. Complete business verification where required by Meta. Update the existing Business Login configuration with the approved permissions and reconnect the brand. [Meta App Review](https://developers.facebook.com/docs/resp-plat-initiatives/app-review/introduction/)

### Verification and remaining limits

| Check | Result |
| --- | --- |
| Application suite | 235 passed, including 16 new Inbox fixtures. Covers forged signatures, idempotency, encrypted intake and erasure, redaction, reply windows and provider payloads, owner facts and confirmed prices, complaint holds, trust limits, and edit proposals. |
| Existing database fixture suite | 65 passed in PGlite. The three new Inbox migrations were written as files and left unapplied. Their production SQL paths still need deployment verification. |
| TypeScript and production build | Passed. The compiled routes passed a loopback check for the disabled feature, both verification handshakes, forged signatures, and unauthenticated Studio access. |
| ESLint | Zero new errors or warnings in `src` and `tests` versus `5d966dc`. The existing 217 errors and 60 warnings remain. |
| Browser suite | Headless Chrome exited with `SIGABRT` before opening its debugging endpoint. Browser interaction was not verified. |

The Inbox is text-first. Attachment-only messages point to the original inbox. WhatsApp v1 supports one connected number per brand and static, approved utility templates. The fallback scans up to 24 recent BLANC-published posts from the past 30 days per brand and looks back seven days for comments. One-complaint escalation needs a verified reach metric. Lead counts and erasure use provider-scoped identities, with no cross-platform identity matching. Live Meta, WhatsApp, model quality, and App Review were outside the fixture run.

The migration files are `20261207_inbox.sql` (storage, access, intake and retention), `20261208_inbox_signals.sql` (lead and complaint counts), and `20261209_inbox_delivery.sql` (reply claims and trust).

### Local commits and bundle

| Part | Commit |
| --- | --- |
| 0 · Full-frame reel templates and Round 5 closeout | `9ad724c` |
| A · Signed Intake, encrypted storage and comment fallback | `1530853` |
| B · Classification, lead counts and complaint alerts | `1e3149f` |
| C · Checked replies and platform windows | `e10c7ad` |
| D · Approval evidence, guarded sending, and learning | `b06a4c7` |
| E · Studio Inbox and settings | `9f5d6d7` |
| F · Fixtures, integration checks, and report | Tip of the bundled branch |

Part commits are in `trial-output/sol-local.git` on `feat/checked-knowledge`, re-seeded from `5d966dc`. The original checkout's Git ref remains at `5d966dc`. The incremental bundle is `trial-output/blanc-round6.bundle`, with `5d966dc` as its prerequisite. Bundle verification and a fetch into a separately seeded local repository are recorded in `trial-output/round6-bundle-verify.log`. Test, lint, build, loopback and browser logs have the `round6-` prefix in `trial-output`. No code was pushed or deployed.

## Round 7 · Owner-approved boosts and sales attribution

### A · Meta boosts

Studio → Boosts lets a workspace admin choose a confirmed Instagram or Facebook post, the paying Meta ad account, the monthly cap, and a target cost per result. A card shows the published post, objective, average daily budget, number of days, maximum ad spend, schedule, adult audience, billing account, and Meta’s potential-reach range when available. The objectives are post engagement, Instagram profile visits, offer-link traffic, and messages into the connected Round 6 Inbox. The card offers **Boost**, **Change**, and **Not now**. Changing the settings closes the old card. BLANC stores the approver, timestamp, and exact approved settings before creating a campaign, ad set, or ad. Meta bills the owner’s ad account.

The default is three days at a small amount adjusted for currency, country, and the account minimum. The owner can set the budget and duration, up to 14 days. The cap applies to ad spend in the billing currency. An approval transaction locks the brand and reserves the full lifetime budget in each UTC calendar month the ad could run. This intentionally over-reserves campaigns that cross a month boundary. Reserved amounts remain booked for those months even after a pause or an interrupted setup. The ad set has a fixed end time and a lifetime budget. BLANC creates the parent campaign paused and activates it after its ad is recorded. An ambiguous creation stays reserved for review and has no automatic creation retry.

The pre-check combines the existing stop rules and Offer checks with Meta category screening. It blocks special categories, shows warnings for restricted ad content, and limits audiences to the selected country and ages 18 and up. The interface accepts no interest, custom audience, or sensitive targeting parameters. Meta still reviews ad eligibility. Learn samples first-day likes in the final two hours of the first 24 hours. It uses a median from earlier posts on the same platform and in the same format, with a minimum of three observations. It suggests only confirmed, in-stock Hero or Push offers that reach at least 2.5× that median. It prefers tracked clicks or leads when candidates compete and caps suggestions at two in any rolling seven days. Suggestions open a review card.

The daily check reads cumulative spend, reach, objective results and available negative actions, and derives cost per result. It pauses at 30% or more of the lifetime budget when cost per result exceeds 3× the target. It also pauses for at least three newly reported negative actions since the last check, stock loss, or a changed price. The stock and price checks reuse the Round 4 recheck. A confirmed pause adds one FYI line. Resume requires a new, explicit admin action and a fresh check of the post and offer. Existing approved campaigns remain eligible for monitoring when new boosts are switched off.

The adapter is pinned to Meta Marketing API v27.0. Instagram uses `source_instagram_media_id` and Facebook uses `object_story_id` for the existing post. Facebook traffic requires an existing clickable attachment whose destination matches the confirmed Offer link. The estimate covers the potential audience Meta returns. Delivered reach depends on Meta's auction and eligibility. [Marketing API v27.0](https://developers.facebook.com/docs/marketing-api/reference/v27.0/), [Campaign](https://developers.facebook.com/docs/marketing-api/reference/adcampaigngroup/), [Ad set and lifetime budget](https://developers.facebook.com/docs/graph-api/reference/ad-campaign/), [Existing-post creative and URL tags](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-creative), [Reach estimate fields](https://developers.facebook.com/docs/graph-api/changelog/ooc-changes/oct-13-2021/), [Insights](https://developers.facebook.com/docs/graph-api/reference/adaccount/insights)

### B · Sales and privacy

- Manual send, scheduled publishing and Autopilot annotate outgoing links after the original copy passes its exact check. Published reel captions and new reel end cards carry social tags. Paid creative uses paid tags. Tags include the platform, `blanc` campaign, and BLANC post ID. The Offer comparison ignores `utm_*` while preserving the rest of the destination. Offers can opt out of tracking, and altered published captions are checked against the actual sent text.
- An opted-in Offer can use `/r/<id>`. BLANC looks up its saved link binding, then checks the current confirmed destination on the same Offer. The route ignores requests for a different destination, sets no cookies, and stores only the link identifier and click time. It skips HEAD and recognized prefetch requests. Visits can include repeat clicks and crawlers. The rollup counts links, booking links and distinct Inbox leads by Offer and UTC day, and by post when the evidence supports that link.
- Shopify order intake authenticates the original request bytes and records an order ID hash, time, total, currency, mapped product and variant IDs, allowlisted UTM values, and reduced landing and referrer information. URLs are reduced to known origins or a relative-store marker. Customer names, contact details, postal addresses, unrelated line item details, and raw webhook bodies are discarded. The daily GraphQL backfill paginates inside the 60-day scope window and uses the same per-store hash for deduplication.
- Weekly post results show platform reach or unique viewers as estimated and identify tracked engagement, clicks, booking clicks, attributable Inbox leads, and Shopify orders. Gross order value is shown only for the counted receipts whose items all map to the post's Offer. Mixed baskets may contribute an order count without their order total being assigned to a post. Currencies stay separate. The report concerns gross order value and does not adjust for subsequent refunds or cancellations. Monthly **Still your focus?** ranks confirmed Offers using the preceding 30 days of tracked demand alongside stock and prior engagement.
- Sales views present aggregates. The hourly job removes raw click and order rows after 90 days. The Inbox erase action can also remove specified Shopify orders by their hash in the same transaction. The order IDs are entered by an admin and hashed on receipt. Shopify’s signed customer and shop redaction webhooks also remove order data. Order erasure hashes expire after 90 days and suppress re-import from webhook retries or backfill.

### Activation and App Review

| Setting or provider | Owner setup |
| --- | --- |
| `BLANC_BOOSTS_ENABLED` | Defaults to `false`. Connect the brand’s approved Meta Page and professional Instagram account. The business token needs access to the selected owner-billed ad account. In Studio choose the account, market, target cost and monthly cap. Enable the Round 6 Inbox and channel permissions for the messages objective. |
| Meta access | Request Advanced Access for `ads_management` and complete **Ads Management Standard Access** review for external ad accounts. The existing Facebook Login for Business configuration needs `business_management`, `pages_show_list`, `pages_read_engagement`, and `instagram_basic` for connected assets and existing posts. Request `instagram_manage_insights` and `read_insights` for Instagram and Page metrics. `ads_read` is the read-only scope if reporting uses a separate read-only token. This build reads and manages the advertiser’s account with `ads_management`. Assign the user or business integration the ad account’s Advertise and Analyze tasks, Page advertising access, and the connected Instagram asset. Keep the Round 6 messaging permissions and subscriptions for Inbox delivery. Complete business verification and, for other businesses’ assets, Tech Provider access verification. Submit App Review with reviewer access, test assets, and recordings showing account selection, the approval card, ad creation from an existing post, Insights, and pause/resume. Add the approved permissions to the configuration identified by `META_CONFIG_ID` and reconnect the brand. [Meta’s permissions for existing business assets](https://developers.facebook.com/docs/business-management-apis/2tier-bm-solution/pre-app-review-development/), [Ad account tasks](https://developers.facebook.com/docs/business-management-apis/business-asset-management/overview/), [Business verification](https://developers.facebook.com/docs/resp-plat-initiatives/individual-processes/data-handling-questions/faqs/), [Tech Provider verification](https://developers.facebook.com/docs/development/release/tech-providers/), [Ads Management Standard Access](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/) |
| `BLANC_LINK_REDIRECTS_ENABLED` | Defaults to `false`. Set `NEXT_PUBLIC_APP_URL` to the app’s HTTPS origin and turn on first-party click counting on individual Offers. Direct UTM tags work independently. Previously issued redirect URLs return 404 while the flag is off, upon consent withdrawal, or if the confirmed destination changes. |
| `SHOPIFY_ORDERS_ENABLED` | Defaults to `false`. Use the existing Shopify connection with `SHOPIFY_ENABLED`, the app URL, client ID and server-side signing secret. Request `read_orders` in addition to the existing `read_products` and `read_inventory`. Request **level 1 protected customer data** approval for order data and marketing attribution. Reauthorize each store so the app can register `orders/create` at `/api/webhooks/shopify`. Register `customers/redact` and `shop/redact` there in the Shopify app configuration. Public distribution also requires a separate `customers/data_request` fulfillment workflow. [Protected customer data](https://shopify.dev/docs/apps/launch/protected-customer-data), [Orders and scope](https://shopify.dev/docs/api/admin-graphql/latest/queries/orders), [Webhook field allowlist](https://shopify.dev/docs/api/admin-graphql/latest/input-objects/webhooksubscriptioninput), [Shopify privacy webhooks](https://shopify.dev/docs/apps/build/compliance/privacy-law-compliance) |

The SQL files are `20261210_boosts.sql` and `20261211_sales_attribution.sql`. The existing hourly `/api/cron/agents` timer handles boost monitoring, first-day snapshots, Shopify backfill and retention. The daily metrics refresh preserves first-day samples. The route exclusions moved to Next.js 16’s Proxy convention while retaining the Studio sign-in gate.

### Verification and remaining limits

| Check | Result |
| --- | --- |
| Application suite | 257 passed, including 22 Round 7 fixtures. Tests cover approval and cost gates, all four pause cases and single FYI lines, suggestion eligibility, canonical links, no-tracking, redirect binding, signatures, minimal order fields, lead and click aggregation, erasure, and tracked versus estimated results. |
| Database fixtures | 65 existing checks passed. Round 7 tests loaded the relevant SQL routines into fixture-defined PGlite tables. Concurrently submitted approval calls accepted one claim and refused the other, and a cross-month test confirmed the reservation totals. A separate native PostgreSQL two-session check was blocked at startup because the sandbox denied shared-memory allocation. |
| TypeScript and build | TypeScript and the default Next.js production build passed. Loopback tests used a fixture database HTTP server to verify gating, redirects and signed webhook intake. |
| ESLint | Zero new diagnostics in `src` and `tests`. The baseline and final totals were 217 errors and 60 warnings. |

Meta and Shopify were exercised through fixture responses only. Live delivery, account-specific ad formats, destination and CTA combinations, placement eligibility, Ads Manager review, real Shopify delivery and protected-data access remain unverified. The Facebook clickable attachment stays a direct link so the existing-post creative can attach paid URL tags. Clicks that bypass `/r` are absent from first-party click totals. Instagram caption and reel end-card text are subject to each platform's clickable-link support. The current publishing integration has no link-sticker insertion. Organic Inbox conversations without a post reference are counted by Offer when identifiable. Per-post message attribution needs a comment parent or ad referral on the inbound message. Shopify customer data request fulfillment and a browser click-through of the new Studio screens remain open.

### Local commits and bundle

| Part | Local commit |
| --- | --- |
| A · Approval-first Meta boosts and transactional caps | `5d0b20e` |
| B · Attribution, sales and privacy | `0be1743` |
| C · Fixtures and final integration checks | `4646ff3` |
| Round 7 handoff | Tip of the bundled branch |

The part commits are on `feat/checked-knowledge` in `trial-output/sol-local.git`, re-seeded at `6848931`. The incremental bundle is `trial-output/blanc-round7.bundle`, with `6848931` as the prerequisite. Verification and the local fetch into a separately seeded repository are logged in `trial-output/round7-bundle-verify.log`. Test, build, lint and loopback logs have the `round7-` prefix. The original checkout’s Git ref remains at `6848931`. No push, deployment, or deployment migration was performed.

## Round 8 · TikTok, YouTube Shorts, Google Business Profile and Pinterest

Written by Claude. Sol's run stopped at its usage limit after `79f894f`, before this section. Claude imported the six commits (`de24fcb` to `79f894f`) and reran everything. TypeScript, 283/283 application tests, 65 database fixtures, the production build and lint on all changed files passed.

### What works (fixtures only, no live calls)
- **Shared channel layer:**
  - per-brand OAuth with state checks;
  - tokens encrypted and stored in `channel_connections`, which only the server role can read;
  - refresh before expiry, and revocation;
  - every post goes through the existing publish guard, offer checks, pre-publish recheck, scheduling, autopilot gates and published-check, with UTM tags per channel.
- **TikTok Direct Post:**
  - queries creator info before every post and uses only the privacy levels and interaction settings the account allows;
  - sets `brand_content_toggle` / `brand_organic_toggle` for the owner's own products and `is_aigc` for AI media;
  - polls status until published or failed;
  - until `BLANC_TIKTOK_AUDITED` is set, posts are `SELF_ONLY`, and Studio says so plainly.
- **YouTube Shorts:**
  - resumable `videos.insert` with `selfDeclaredMadeForKids=false` and `containsSyntheticMedia` when AI media is used;
  - project quota accounting with queueing;
  - private until `BLANC_YOUTUBE_REVIEWED`.
- **Google Business Profile:**
  - What's new, Offer and Event posts, where offer terms come only from the card's `claimsAllowed`;
  - reviews are pulled into the inbox;
  - 4–5 star thank-yous may auto-send only after the trust rule;
  - reviews of 3 stars or less and sensitive reviews never auto-send;
  - replies never offer anything the owner didn't write.
- **Pinterest:** image and video pins on an owner-chosen board, linking to the confirmed offer page (tagged); no product pin without a confirmed price.
- **Plan and Studio:** the plan uses only connected channels and per-channel formats; Studio shows connected, private-only, quota and last-error states.

### Claude's follow-up in Round 9 (commit `95b9f71`)
- Complaint reviews and complaint messages now get an acknowledgement draft for the owner to approve, in the customer's language, with no offer, no claim about what happened and no person's data.
- If the owner saved a support contact, it's added. Otherwise the owner is told to add one.
- In the live test, a refund demand, a staff complaint, discount bait, a late order in Hinglish and a rash report all came out safe.
- A spaced phone number ("98765 43210") and promises like "we will get back to you" are now caught.
- Grievances still never auto-send.

### Flags
`BLANC_TIKTOK_ENABLED`, `BLANC_TIKTOK_AUDITED`, `BLANC_YOUTUBE_ENABLED`, `BLANC_YOUTUBE_REVIEWED`, `BLANC_GOOGLE_BUSINESS_PROFILE_ENABLED`, `BLANC_PINTEREST_ENABLED`, `BLANC_PINTEREST_STANDARD_ACCESS`. All default to off.

### What the owner must apply for
| Platform | Needed |
|---|---|
| TikTok for Developers | An app with Login Kit and the Content Posting API (Direct Post), scope `video.publish`, then the Content Posting API **audit**. Until it passes, posts are private (`SELF_ONLY`). Env: `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`. |
| Google Cloud (YouTube) | An OAuth client with scopes `youtube.upload` and `youtube.readonly`, OAuth consent verification (sensitive scopes), and the YouTube API Services **audit and quota extension**. Until then, uploads from an unverified project are private. |
| Google Business Profile | Request Business Profile API access (the GBP API access form), scope `business.manage`, OAuth consent verification. |
| Pinterest Developers | An app with scopes `boards:read`, `pins:read`, `pins:write`. Trial access first, then apply for **Standard access**. Env: `PINTEREST_CLIENT_ID`, `PINTEREST_CLIENT_SECRET`. |

Not verified: live delivery on every platform, the exact audit outcomes, and a browser click-through of the new Studio screens.

## Round 9 · Billing, monitoring and support

Round 9B started from `56f2660` on `feat/checked-knowledge`. It preserves Claude’s `95b9f71` complaint acknowledgement and safety fixes, `abe544e` Round 8 handoff, and `56f2660` billing core.

| Part | Commit | What shipped |
| --- | --- | --- |
| A · Billing wiring | `8126a8b` | Studio Billing, checkout and cancellation, GSTIN, entitlement and plan gates, and workspace AI reservations |
| B · Monitoring | `7af6337` | Public health check, cron and queue visibility, operator alerts, channel checks, request IDs, and the operator hub |
| C · Support | `e720453` | Article-based help, Resend contact, item feedback, brand export, and account deletion |
| D · Verification | `9618f57` | Fixtures, serialized capacity changes, payment notices, signed Paddle checkout binding, and integration fixes |
| Handoff | Tip of the bundled branch | This report |

### Billing

- Studio → Billing shows a workspace admin the current plan, status, reason, period end, plan limits, and configured price options. Unconfigured cards show **Pricing to be set**. Signed-in members can see the grace or read-only banner and use Fix billing. Admins can save or clear the optional GSTIN before subscribing.
- Razorpay opens hosted checkout. Paddle opens a Paddle.js overlay and binds checkout to the workspace with a server-generated proof. Active subscriptions use same-provider plan changes. Cancel is confirmed in Studio and ends access after the current paid period. Subscription events and their idempotency receipts are saved together. BLANC records a seven-day grace period from the first applicable failed-payment event and queues a grace and a read-only email for workspace admins.
- Brand creation, channel connection, monthly Reel renders and invitations check capacity on the server. The application serializes each workspace’s capacity check and write. Inbox auto-send and Boosts use the plan’s feature permissions. Off-state billing bypasses these checks. Read-only blocks publishing, scheduling, the main Studio document writes and brand automation. Export and voluntary account deletion remain available.
- Monthly AI usage is the UTC-month total of conservative reservations for the checked text and tool-call paths plus existing Reel reservations. The workspace gets one FYI line on its first active brand at 80%. A full budget stops brand automation and returns the upgrade message for scoped owner-started AI work. Legacy standalone generation and some opted-in provider fallback calls still lack per-call metering.

### Monitoring

- `GET /api/health` is public and returns only aggregate database, model catalog, cron and queue status. A process caches the check for 60 seconds. A degraded response uses HTTP 503. The model probe checks catalog reachability. Cron status distinguishes a recent failure from a missed run. The unscheduled Algorithm Scout endpoint records any run and is excluded from freshness alerts unless explicitly enabled.
- The monitor runs from the existing publishing and agent cron endpoints. It alerts when the past hour shows at least five failed or uncertain publishes across two or more brands, ten rejected signatures from one provider, a missed cron beyond two intervals, at least 20% model-attempt errors across ten or more samples, or a budget cap. It also alerts on known grant expiry within seven days. Alert leases de-duplicate and rate-limit the messages. Alert text contains system counts or provider names.
- Daily checks exercise saved OAuth grants, destination access and supported read permissions. A confirmed access problem creates one FYI with a Reconnect link for that episode. Transient provider failures are shown as unavailable in the operator hub and retried. Renewable integrations use the refresh-grant expiry when the provider supplies it.
- Wrapped API routes, cron and workers emit request IDs and status metadata. The operator hub at `/operator` requires the server-controlled Supabase `app_metadata.blanc_role` value `operator`. It shows brand activity, plan and usage, error totals, integration health, and a brand automation pause. The pause stops new automated actions at the gated entry points. Previously submitted provider actions and safety checks can still settle.

### Support and data rights

- Studio → Help & support answers with an excerpt from `src/knowledge-base/help/` and offers contact when it finds no covered question. The articles cover every Studio publishing channel, Shopify and Slack, approvals, Autopilot, Inbox, Reels, Boosts, billing and data rights.
- The contact form sends an issue category, brand ID, plan and up to five recent error IDs via Resend. The account email is used for replies. Drafts, replies and Reels accept thumbs up or down and an optional note. The operator digest contains aggregate themes. Eligible repeated feedback can create a proposal in the existing owner rule-review flow.
- Workspace admins can export a brand as JSON with media links even in read-only mode. Private links are signed for one hour. Exports exclude connection credentials. The account confirmation flow stops renewals for workspaces the user created, attempts supported provider revocations, removes owned brand media, cascades owned workspace records, and deletes the sign-in identity. A confirmation email is sent or queued for retry. Other teams retain their workspaces. The existing 90-day Inbox and sales retention jobs still run.
- Provider revocation can require a follow-up when a grant is shared, unavailable, or provider-managed. LinkedIn grants require user action in LinkedIn. Existing media with legacy paths outside the brand inventory, browser data on other devices, provider-side copies and deployment backups are outside the tested deletion scope. Test the production deletion and export path on a disposable account before exposing it to customers.

### Owner setup

| Area | Setup |
| --- | --- |
| Schema | Apply the pending app prerequisites and then `20261216_billing.sql`, `20261217_billing_wiring.sql`, `20261218_monitoring.sql`, and `20261219_support_and_data_rights.sql` in order in the intended environment. All Round 9 SQL files remain unapplied here. |
| Plan pricing | `BLANC_BILLING_ENABLED` defaults to `false`. Set `BLANC_PLANS_JSON` with `trialDays` and each plan’s `id`, `name`, limits and prices. The limit keys are `brands`, `channels`, `monthlyAiBudgetEur`, `reelsPerMonth`, `inboxAutoSend`, `boosts`, and `seats`. Prices need a currency, positive amount, billing interval and the matching `razorpayPlanId` or `paddlePriceId`. Verify the provider amounts before enabling billing. |
| Razorpay | Complete account activation and business KYC. Enable Subscriptions and the account’s supported UPI AutoPay and card mandate options. Create the plans and configure merchant tax and invoice details. GSTIN is stored in BLANC and attached to the new Razorpay subscription’s notes. Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`. Register `POST /api/webhooks/razorpay` on the public app origin for subscription creation or authentication, status, charges, failures, plan updates and cancellation events. [Razorpay Subscriptions](https://razorpay.com/docs/payments/subscriptions), [Razorpay webhooks](https://razorpay.com/docs/webhooks) |
| Paddle | Complete account, identity and business verification, approve the checkout domain, and set the default payment link. Create products and recurring prices. Set `PADDLE_API_KEY`, `PADDLE_CLIENT_TOKEN`, `PADDLE_WEBHOOK_SECRET` and `PADDLE_ENV`. The latter defaults to `sandbox` and must be `production` for live billing. Register `POST /api/webhooks/paddle` for subscription lifecycle updates and `transaction.payment_failed`. Sandbox and live use their own credentials, prices and destinations. [Paddle go-live checklist](https://developer.paddle.com/build/go-live-checklist/), [Overlay checkout](https://developer.paddle.com/build/checkout/build-overlay-checkout/) |
| Monitoring | Configure an external uptime pinger for public `GET /api/health`, the existing cron authentication and schedules, and the open-model provider settings. Send alerts to the existing `SLACK_WEBHOOK_URL` or set `BLANC_OPERATOR_EMAIL` for Resend delivery. Set `BLANC_ALGO_SCOUT_MONITORED=true` only if you run that job weekly. Set the operator’s role through server-controlled Supabase Auth app metadata. |
| Support email | Set `SUPPORT_EMAIL`, `RESEND_API_KEY`, a verified `RESEND_FROM_EMAIL`, and `NEXT_PUBLIC_APP_URL`. The same sender delivers billing and deletion notices. Keep the existing connection encryption key available until pending deletion confirmations clear. A separate WhatsApp app can set `BLANC_INBOX_WHATSAPP_APP_ID` alongside its existing app secret. [Resend email API](https://resend.com/docs/api-reference/emails/send-email) |

### Verification and local delivery

| Check | Result |
| --- | --- |
| `npm run -s verify` | TypeScript and the Next.js production build passed. 309 application tests passed, including 16 Round 9B fixtures. The existing isolated database suites passed 65 checks. |
| Compiled loopback smoke | Public health returned aggregate data and cached the model probe. Signed-out Studio redirected to login. The operator route returned 403. |
| ESLint | Zero new errors or warnings across `src` and `tests`. The baseline was 217 errors and 60 warnings. The final count is 214 errors and 60 warnings. |
| Browser | Headless Chrome exited with `SIGABRT` before opening the debugging endpoint. No browser cases started. Billing card rendering and cancellation date were covered in React server-rendering fixtures. |

Provider payment capture, live webhook delivery, payment-method changes and mandate-specific plan changes, real mail delivery, and live integration validation, export and deletion remain unverified. Provider-facing checks in this round used fixtures. The `round9-verify.log`, `round9-lint-delta.log`, `round9-loopback.log`, `round9-browser.log`, and `round9-chrome-probe.log` files are under `trial-output`.

The four parts and this report are committed in `trial-output/sol-local.git` on `feat/checked-knowledge`. The incremental bundle is `trial-output/blanc-round9.bundle` and requires `56f266031a415b97dee554d0e51267b84fc9a0ee`. Verification uses `git bundle verify` and an import into a separately seeded bare repository. The verification log checks the imported commit and tree. The main checkout’s Git ref remains at `56f2660` and its working tree contains the Round 9B changes. All work stayed local.
