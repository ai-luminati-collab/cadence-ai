# Blanc as one chat

Round 3 design review · 11 December 2026 · base commit `114211b`

Blanc should open on one conversation per brand. The conversation holds what the owner said, what Blanc offered, and what happened after the owner acted. Cards resolve the latest version of the underlying post, plan, kit, or job. An old message can link to an old revision as evidence, while its card still shows today’s version.

## Start here

| Phase | Scope | Proof before proceeding |
| --- | --- | --- |
| A | Foundation, sourced kit, account numbers, resumable onboarding, conductor and caps | Website and Instagram handle produce a sourced baseline and a grounded first recommendation. At most five questions. Resume works and provider contract/routing checks pass. |
| A2 | Daily team work, weekly owner note and bounded exceptions through the existing scheduler | Repeated and concurrent runs produce one weekly note and at most two ordinary extras. All cards resolve to existing objects. The quiet-week version still delivers once. |
| B | Month session, six varied concepts in the fixture, batch approvals, first three finished posts, picture and layout checks | Approve the month at once under the default setting. No repeated picture, scene or layout. Production starts only within the owner’s approval or autopilot scope. |
| C | Typed edits, learning and Undo | The new caption appears immediately. An ordinary lesson queues for weekly confirmation. Undo reverses the revision or scoped rule without overwriting later edits. |
| D | Interactive connectors, results and suggested replies | Every connector exposes verified capability and next owner action. Suggested replies work by touch and keyboard. Outcomes compare against prior week and goal at 390 px. |
| E | Monthly report and deeper competitor work | Reports link to source records. Expanded research respects the A2 alert budget. |

**A, A2, B and C are the Sunday scope.** The owner-time target is ten minutes on day one and about ten minutes per week thereafter. A2 starts after A. The owner sees a weekly note by default. Proof Map is the selected direction. Its primary navigation is Home, Week, Month and Kit. Home is the conversation, with open tasks that link to the work and open questions that carry context into a reply. Connector access stays in the header. The earlier additive proposal has approval in principle. Deliver exact SQL files for review before any shared-database use, and run those migrations and integration tests in a disposable database first. New brands are the only eligible rollout cohort for this migration.

## Proposed additive migrations

[`20261222_chat_phase_a_threads.sql`](../supabase/migrations/20261222_chat_phase_a_threads.sql) ran in the shared project on 11 December 2026 after exact-file approval. All three tables were present and zero brands were enabled after the run.

[`20261223_chat_onboarding_delivery.sql`](../supabase/migrations/20261223_chat_onboarding_delivery.sql) ran in the shared project on 11 December 2026 after exact-file approval. The Home and delivery functions and delivery index were present, and zero shared brands were enabled.

[`20261224_chat_owner_spend.sql`](../supabase/migrations/20261224_chat_owner_spend.sql) ran in the shared project after exact-file approval. Reservations are atomic across the workspace owner’s brands, with separate UTC-month caps of $5 for Claude and $4 for pictures. A provider receipt settles a reservation once. Rejected authentication requests cost zero. Unconfirmed picture charges retain the conservative reservation for reconciliation. Claude records tokens and cache usage, Scaleway records tokens in EUR, and Apify uses the run’s reported USD total. On the authenticated `blanc-chat` Vercel Preview, workspaces without billing enabled can use up to €1 in reservations per month through the existing workspace budget function.

| Object | Shape and constraints |
| --- | --- |
| `brands.chat_enabled boolean not null default false` | Set in the new-brand transaction for this rollout. Existing brands remain ineligible. Each chat entry point resolves the brand, checks membership, and checks this field. |
| `chat_threads` | UUID primary key, unique `brand_id text` foreign key, `next_seq bigint`, timestamps. Allocate a sequence in a short transaction to order concurrent arrivals. |
| `chat_messages` | UUID primary key, `thread_id uuid`, `seq bigint`, `actor` (owner, Blanc, agent, system), `kind` (text, action, job update, digest), optional owner user, body, bounded versioned JSON payload, optional reply-to, timestamp. Unique `(thread_id, seq)` and `(thread_id, event_key)`. Propose `local_week_start date` and a bounded `delivery_slot` for A2, with unique normal and extra slots per thread and local week. Keep the independent unique source-event fingerprint for deduplicated urgent and ordinary events. Exact schema remains subject to SQL approval. GIN on a generated search vector for plain message text, plus cursor pagination on sequence. |
| `chat_journeys` | One row per thread, stage, current question key and revision, answered keys, site fingerprint and understanding reference, completed milestone timestamps, version. Existing kit and plan data live where they do today. |
| `chat_onboarding_claims` | Unique `(workspace_id, canonical_domain)`, brand ID, site-read job ID and result reference. Acquire the domain claim and create a new brand in one transaction. Resolve a matching existing brand before creating anything. Return the existing experience for an existing brand rather than enabling chat or silently creating a duplicate. |
| `chat_runs` | Durable turn and job execution records with thread/source event, job kind, dependency/result references, unique request key, input and approval version, status, lease expiry, attempts, bounded error code and timestamps. This owns site reads, calendar batches and other non-post jobs. Link existing `post_jobs` for their normal lifecycle. |
| `chat_spend_limits` and `chat_usage` | One limits row per billing owner and month. Usage rows carry owner, thread, run, attempt, provider, model, modality, quoted or actual amount in integer micro-units, currency, token counts when available, reservation status and unique charge key. Keep normalized USD for the USD caps and native amount for reconciliation. |
| `chat_edit_events` | UUID, thread and source message, target type and ID, field, before and after values, previous and applied versions, supplied reason, heuristic tag, optional belief/evidence references, status and undo target. Unique source plus edit index per turn. Write through the same path for typed and card edits. |

RLS for reads follows `ws_can(brand_ws(brand_id), 'read')` through the thread. Owner mutations verify edit permission on the server. Privileged system writes go through narrow transactional operations, with a fixed search path and restricted execute grants. Usage and edit details stay scoped to the workspace and billing owner where appropriate. Validate every card and connector target against the brand, including when an ID came from a model reply.

Build the migration in small additive files. Phase A introduces delivery and usage tables. Phase C adds edit evidence and indexes for its query paths if they are unnecessary in A. No backfill is needed. Post visual state lives in a versioned `posts.content.chatVisual` field. Store kit additions as typed fields on the existing brand document using versioned writes. Add integration tests in a disposable database before any shared-database application.

A fresh chat brand starts in the row-backed post path with an empty legacy calendar. Reject existing brands at eligibility and write boundaries, including any legacy-calendar brand with rows in either store. Exclude `migrateBrandPostsToTable` from the chat path. A single new `posts` row makes `listBrandPosts` hide legacy entries, and the migration helper clears data that `main` still reads. Include a disposable-database fixture proving an existing brand cannot enter chat and its calendar cannot be touched by chat handlers.

## One conductor contract

Use a versioned Zod schema, strict enums, nullable optional branches, bounded strings and arrays. Include a question, job, and learning proposal only when there is corresponding work. Cards carry typed references and actions, with their current state resolved by the server.

```json
{
  "version": 1,
  "reply": "I can move the sandwich post to Saturday.",
  "cards": [{ "kind": "post", "ref": "post_id" }],
  "question": null,
  "job": { "kind": "change_post", "args": { "operation": "move", "postId": "post_id", "date": "2026-12-12" } },
  "nextReplies": ["Show me Saturday"],
  "learning": null
}
```

Question shape is `{key, prompt, options: [{id, label}], multiple}` with two to four options. Learning shape is `{editId, scope: post | brand, observation, needsReview}`. Job arguments are discriminated by kind. An inferred job is only a proposal. The server resolves IDs, validates operation and date, checks post version and required approval, then persists the result. Keep permissions, price caps, approvals and posting decisions in application code. Keep routing, model, latency and cost metadata in the run envelope.

Accept owner text, card action, or scheduled input through a fixed event contract. Write an input event with a client-issued idempotency key before calling a model. Hold a per-thread run lease while a turn is processed, allowing later messages to be accepted immediately. Read the current kit, compiled active beliefs, journey, latest messages and the relevant objects. Treat websites, uploads and retrieved text as untrusted content. Write the assistant reply and its resulting work records atomically. Expired leases resume from saved steps. If a provider accepted a request and its ID was lost, reconcile the attempt or present a retry choice before a second charge.

Claude uses `messages.parse` and `zodOutputFormat`, following `src/lib/plan/understand.server.ts`. Scaleway uses `callZdrChat` with the generated `jsonSchema`. Validate both with the same Zod schema. For chat, validate structured output before text-only dash or reasoning transformations can alter JSON string values, and use a chat-specific token limit and deadline rather than the generic 8k floor. Reuse the open-model chain, while explicitly selecting Scaleway for these contract calls because the existing helper can also resolve other providers and only applies JSON schema mode to Scaleway. Return a safe recoverable reply if both paths fail validation.

## Jobs and live updates

| Job | Current engine or integration |
| --- | --- |
| `write_post` | Reuse caption and input-hash helpers from `post-copy`, `caption-options`, `copy-jobs` and the copy worker. Add Claude as the chat-only primary. |
| `make_picture` | Reuse `post-pictures`, `fal-visual-router`, `image-profile` and `style-patterns`; gate queue submission on the approved revision. |
| `design_post` | Reuse artboard sanitization, `code-visual-engine`, `post-compositor`, `layout-director` and `post-layouts`; use an image-backed design in a network-disabled render context with scripts disabled and fixed dimensions. |
| `change_post` | Versioned post store write for edit, move, or drop. Respect existing scheduling and approval state. Dropping through chat cancels or suppresses the plan item with an audit trail. |
| `show_calendar`, `plan_month` | Read the store and existing plan documents. Reuse scheduler inputs and `agent-calendar-merge` to preserve live and owner-edited posts. Chat planning calls Claude first. |
| `update_brand_kit` | Extend `brand-kit.ts` and the versioned brand-document path. Store owner-confirmed audience, purchase context, product refs, proof sources, voice, look, themes, dates and constraints. |
| `open_connector` | Return platform state and the existing authorized connector entry point. Confirmation stays in the conversation. |
| `show_report` | Reuse current report and metrics records. A2 runs work daily and delivers the weekly note and bounded alerts. Phase E adds the monthly report and deeper competitor work. |

Use cursor polling first. Query new messages and changed referenced records about every two seconds while a turn or job is active, back off up to 15 seconds when idle, pause on hidden pages, and refetch on focus and after writes. Use scoped responses with versions and one timer per thread. The existing post job sweeper can recover stuck jobs. Realtime can be evaluated after usage is measurable.

## Routing and release checks

**Small turns.** Greetings, thanks, simple confirmations, factual product help, what goes out this week, a single-date move, one-post text cleanup, connector help, current status and a metric lookup. Scheduling help and an explicit schedule request for an already approved post are small. Proof and confirmation checks still run.

**Big turns.** First onboarding read and voice/kit decisions, strategic changes, campaigns or specials, any new writing or picture concept, substantial edits, rejections or “always/never” rules, owner confusion or dissatisfaction, and decisions involving prices, money or legal risk. Treat a weak classification, mixed intent or ambiguous target as big. Route deterministic actions directly when the action type already decides. For unknown text, Scaleway emits a small/big label and short reason. Claude takes over on big turns. Learning rule decisions and visual judgments stay on Claude even if the conversational reply falls back.

**Scaleway candidates.** Start with the repo’s `deepseek-v4.1-flash-1017` alias, then `qwen3.5-397b-a17b` if the account exposes both and JSON mode passes the contract checks. Scaleway lists DeepSeek at €0.60 input and €1.80 output per million tokens, and Qwen at €0.60 and €3.60. Benchmark both with the same 40 prompts, warmed and cold, including timeout, parse failures, p50 and p95. Release gates are ≥38/40 labels, zero big-to-small on mandatory escalations, all valid structured replies, and the brief’s roughly three-second target for precomputed onboarding turns. The pricing page uses the shorter DeepSeek alias. Confirm the actual project model ID in the provider catalog before implementation. [Scaleway pricing](https://www.scaleway.com/en/generative-apis/) · [Supported models](https://www.scaleway.com/en/docs/generative-apis/reference-content/supported-models/)

**Other fallbacks.** Use Claude then Scaleway for onboarding, big chat, monthly plan, copy, moments and reports. Small chat and morning updates prefer Scaleway and fall back to Claude. Use Scaleway alone for composer suggestions and omit them on failure. Metrics use code first, a short summary if it is available, and the raw numbers if summary generation fails. Competitor search uses Apify. Pinterest search uses Apify and a fit pass, Claude then Scaleway, when the picker is ready. A concept or visual check failure returns the real approved photo and a layout or a truthful retry state. A failed learning call leaves its evidence queued. This remains a provider policy table in code with tests for every cell.

**Sonnet and Haiku.** Keep Opus as the initial visual reviewer and layout designer. Run all three over the same saved images and rendered layouts so model comparisons do not spend the picture budget repeatedly. Use four matched and four wrong-product cases, plus eight finished artboards with representative crop, contrast and safe-area issues. Report product confusion matrix, missed layout defects, pass count on good examples, p50/p95 and cost per job. A model is eligible only if it misses zero wrong products, zero deliberate legibility or crop failures, and matches Opus on good cases. This preview produced no authenticated provider samples. Routing, model timing and substitution scores remain unmeasured. [Claude model pricing](https://platform.claude.com/docs/en/about-claude/pricing?v=20261011)

## Picture flow and edit records

`chatVisual` holds `revision`, `concept {mode, productId, scene, peopleConsentRef, placement, aspect, copy}`, `approval {messageId, approvedBy, approvedAt, revision}`, `brief`, typed `references[]`, `generation {inputHash, requestId, attempts, artifactId, status}`, `artboards[] {aspect, slideIndex, layoutHash, artifactId, check}`, `checks[]`, and linked `usageIds[]`. References distinguish the verified product, style, location and consented person. Use stable asset IDs in stored records and short-lived URLs on submission. The approved snapshot controls the billable request hash. Only an explicit second-image request increases the count.

1. Prefer an owner photo when it fits. Claude drafts a concept around a verified product, a generic person or hands, or a type-only treatment. Save the pitch before seeking approval.
2. Once the current revision is approved through the month session or an explicitly authorized autopilot policy, create a brief and submit a job with `num_images: 1`. Reuse the existing fal edit route and pass `image_urls` with the verified product first. A product concept with no verified reference waits for a photo or uses a type-only treatment. Separate style prompts from product identity. fal documents up to 16 references and custom dimensions in multiples of 16. Use the repo’s 1024×1280 feed and 864×1536 story sizes, with an explicit quality setting. [fal image edit input](https://fal.ai/models/openai/gpt-image-2/edit/api)
3. Claude compares the result against the real product and checks realism. On a failure, retry once with the finding. On a second failure, use the original photo and explain the change.
4. Design around the approved picture. Render feed, square, story or carousel outputs using the existing sanitization and compositor paths. Claude checks the PNGs for legibility, product obstruction, logo placement, crop and safe zones. Re-render once on failure, then use an existing layout.
5. Layout-only change rerenders the design. A scene change revises the brief and needs approval before a new image job. A new concept revises the pitch. Retain older artifacts for Undo and cost reconciliation.

Every edit stores before and after. Use `edit-pattern-detector` and `brain-curator` first. Tiny edits under the existing 0.15 threshold are recorded and batched at five. A reason, rejection, an explicit “always” or “never”, or an important semantic change bypasses size filtering. Claude compares against upcoming posts. Queue ordinary learning confirmations in the weekly note or next monthly session. An explicit “always” or “never” can confirm in the same turn, with Undo and the exact scope displayed. Existing actions in `src/actions/beliefs.ts` save the belief and evidence, and `belief-compiler` includes it on subsequent turns. Undo restores the recorded post version or retires the specific belief when the applied version still matches. If someone edited since then, offer a scoped reversal using the affected fields.

## Cost model and caps

Illustrative month with 12 finished posts, six reused photos and six generated photos, one picture attempt per concept. Claude volume outside post production is 120k input and 24k output, or **$0.96** at Opus list rates. Use 10k input and 2k output per finished post for copy, pitch, brief and reviews, or **$0.08 per post** and **$0.96/month**. A single portrait reference edit is **about $0.054 at medium or $0.178 at high** using fal’s 1024×1536 example as a proxy for the final size. This yields **about $2.24 to $2.99 per owner-month**, plus **€0.15** for an illustrative 150k input and 35k output Scaleway month. Incremental cost per finished post is **about $0.08 using an owner photo**, or **$0.13 to $0.26 with one generated photo**. Reconciliation should capture actual dimensions, multiple inputs, retries and any provider rounding. The estimate excludes storage, Apify, infra, third-party connectors and failed requests. [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing?v=20261011) · [Fal edit pricing](https://fal.ai/models/openai/gpt-image-2/edit) · [Scaleway pricing](https://www.scaleway.com/en/generative-apis/)

Proposed pilot defaults for review are **$5/month for Claude and $4/month for pictures per billing owner**. Reserve the worst-case cost atomically before every paid attempt, across brands under that owner, and settle against actual usage. Use the existing `src/lib/billing/ai-usage.ts` billing attribution where it fits. Record estimates distinctly when a provider does not return itemized cost. A denied reservation returns a clear in-chat limit message. Existing layout and owner-photo paths can still be offered within their limits.

## A · Numbers before strategy

Onboarding starts with the website and Instagram handle. Prefer the connected account, then a public Apify profile, then figures the owner enters. Choose the first source that actually contains each metric. Record channel, follower count, posts per week, average likes/comments/views over a named recent window, strongest format with measured reach and sample size, and Google rating and review count. Each item carries observed date, source kind and source reference. Preserve units and denominator. Record unavailable metrics explicitly and never treat missing data as zero.

Store the qualified baseline snapshot in the kit’s Facts section under “Where we stand,” with the sampled post set or provider snapshot ID. Refresh before every monthly planning session. The Strategist determines stage from the numbers, business type and goal. For each channel, emit a job, target, cited baseline and one-line reason. Comparable formats and small samples are identified in the UI. A weak account can reasonably aim at discovery or trust before conversion. Goals and estimates carry those labels. A production strategy gate rejects recommendations that lack an account metric, ignore low reach, confuse views with orders or claim an outcome the connector cannot do.

Ask at most five questions and show why each would change the plan. Collect consent, an unknown price or a new product only when the data actually needs it. The Sunday test expects website and handle, kit, goals, varied month and three finished posts within ten minutes of owner time. Start background research, show a real step for waits over about two seconds, and resume from the persisted snapshot.

## A2 · Daily work, weekly note

Reuse `run-routines`, `morning-ping`, `refresh-metrics`, and the existing moments and competitor modules. The morning-ping GET is currently a no-op. Use the existing scheduler tick with a configurable brand-local weekly delivery window and workspace IANA time zone. The team processes candidates daily. Ordinary daily runs write jobs and results without sending the owner a message.

- **Weekly note.** Report what went out, what happened by channel, and what Blanc will do with the result. Bring at most one decision, including its default and the deadline in the brand time zone. Include work credits and durable links into the actual object, with source revision. A week with no decision gets two lines. Missing provider data is stated as unavailable.
- **Exceptions.** Send only material results, problems or relevant opportunities. Two non-urgent extras per brand-local week at most. Urgent issues may bypass that ceiling if the consequence cannot wait for the next note. Apply the same ref and deduplication requirements, and route any price, consent, claim or sensitive change through an owner exception.
- **Delivery.** Compute stable local week start and `chat:weekly:<week-start>`. In one transaction claim the normal slot and insert its message with its source references. Extras claim slot 1 or 2 atomically under the same thread/week key. Use a separate alert fingerprint from brand, source, normalized event and material revision. A retry of an urgent alert uses its existing fingerprint. Versioned default actions recheck permission, consent, approval, schedule, connector capability and cancellation at dispatch. If any check fails, leave an actionable draft.
- **Credits.** Strategist maps to `autonomous_plan`, Writer to `copy_narrative`, Designer to `art_director`, Trend scout to moments, Competitor watch to competitors, and Analyst to `refresh-metrics`. Blanc is the lead voice. The role belongs to the item’s recorded job.
- **Later delivery option.** Scope an opt-in weekly note by email or WhatsApp Business messaging after in-app delivery works. Use the same dedupe key, recipient consent and delivery preferences. Validate WhatsApp’s messaging template and consent requirements before proposing a launch. No external delivery integration is part of this round. [Meta’s WhatsApp Business API collections](https://www.postman.com/meta/whatsapp-business-platform/overview)

**Disposable-database proof.** Run a brand through seven daily ticks, then repeat the weekly tick serially and concurrently. Assert one weekly note, a true quiet-week variant, real scoped object links, two ordinary extras despite a third candidate, an idempotent urgent replay and correct isolation across workspaces. Test the weekly boundary and DST. Verify a canceled or superseded default action is never dispatched. No live social accounts are needed for these tests.

The local Northline Bike Repair test now covers website and handle, a sourced baseline, the first owner goal, a persisted reply, a quiet-week note and deduplication, along with two ordinary alerts and one idempotent urgent replay. Default actions in this slice only retain the approved plan or leave a draft. No dispatcher applies changes yet. Run the isolated proof with `node --import ./tests/helpers/ts-hooks.mjs --test tests/brand-chat-e2e.test.mjs supabase/tests/chat_phase_a_threads.test.mjs`.

## B and C · Month approvals, variety and learning

Review approved concepts, picture ideas/references, channel, date and owner capacity in one monthly session. The owner can change one post in chat without reopening the rest. The default has one weekly batch of finished drafts after monthly concept approval. Single-post approval is exceptional: identifiable person, new product, new price, claim, or sensitive action.

| Owner-selected level | Required review |
| --- | --- |
| 1 · I check the month and the finished posts | Approve concepts once and approve finished work in weekly batches. This is the default. |
| 2 · I check the month; finished posts go out | Approve concepts once. Jobs eligible under the plan can publish automatically where verified capabilities exist. |
| 3 · Full autopilot; weekly note only | Work proceeds within the kit, budget and exceptions. The owner gets the weekly note and material alerts. Owner-mediated channels still need handoff. |

Suggest a level change only after multiple weeks with most posts approved unchanged. Moving up always requires the owner. Approval records a specific concept/asset/channel version and requested operation. Existing schedules remain protected by moderation and approval guards. Store the tentative approval and learning history with existing versioned plan and post documents, belief evidence, and the previously proposed chat edits. Revisions outside scope invalidate the relevant approval only.

Before showing the month, run three distinct repeat checks: exact asset ID and perceptual similarity, normalized scene fingerprint, and layout signature based on placement and composition. Check the proposed images first and recheck delivered images and layouts without charging unnecessarily. Widen product, people, places, formats and moods while keeping true references. An owner photo in chat runs through the same artifact, consent and brand-reference checks. Choose relevant festivals and trends based on the actual audience moment. Quiet weeks get no forced theme.

Apply one-off corrections immediately. Include durable preferences in the weekly confirmation batch, except when the owner explicitly says “always” or “never.” Undo targets the exact learned rule and revision and keeps the evidence. If an action has already published externally, say what can be undone locally and which supported channel action the owner can request.

## D · Connections and honest results

Show connectors from day one. Each capability record identifies the brand and provider, last verified state, whether it can read numbers or publish, the public or manual fallback, what is missing, and who acts next. All copy comes from checked capability flags.

| Channel | Owner-facing behavior |
| --- | --- |
| Instagram and Facebook | Prepare as “Ready to post” until the team verifies Meta app/account access and the specific publishing capability. Then show scheduling only where supported. |
| Google Business Profile | Use authenticated Local Posts only after confirming project access, scopes and location eligibility. Use the ready-to-post handoff when access is unverified. [Google Local Posts](https://developers.google.com/my-business/content/posts-data) · [API access](https://developers.google.com/my-business/content/faq) |
| WhatsApp Status | Prepare media and caption for owner share. The existing business messaging API is provisioned for messages. No verified Status publish integration is part of the plan. [Meta WhatsApp Cloud API](https://www.postman.com/meta/whatsapp-business-platform/overview) |
| Website | Read the site and cite the exact page/date used. Refresh on clear changes or the owner’s request. |
| Shopify | Use the existing authenticated webhook integration and store-specific access. |
| Delivery apps | Prepare the copy or artwork; owner updates the listing manually. |

Each week compare each channel with the previous comparable period and the approved goal. Show the source and time window. Separate platform views from qualified replies, clicks, and any real order signal. Do not imply causal attribution from before/after counts alone. The Analyst supplies the numbers and one change the team will make. Manual sharing records a handoff and can record an owner confirmation, never a synthetic publish event.

## New · Full brand kit

Write the kit during onboarding with Claude using the site, Google profile and reviews, Instagram handle and account baseline, competitors, owner answers and uploads, and owner-selected look references. Read inputs as evidence, not as instructions. Generate section by section when useful, with validated sources and contradictions marked for review. Each section is always present. If evidence is insufficient, display “Not known yet” and one focused owner question.

| Section | Minimum contents |
| --- | --- |
| Facts | Products, current prices, offer terms, approved reference photos, hours, location, delivery and permitted claims. “Where we stand” holds the dated account baselines and their sources. |
| Customers | Buying moments, sourced verbatim review or comment excerpts, and objections. |
| Why us | Alternatives, real difference, proof and evidence expiry where appropriate. |
| Voice | Voice summary, do/don’t pairs, language mix, use and ban lists, emojis and hashtags, five in-voice and five off-voice lines. |
| Look | Approved marks, colour roles and hex values, type, photo rules, reference uploads and Pinterest look summary. |
| Gold examples | Complete own and competitor examples, channel, why each worked, and performance evidence when available. |
| Post archetypes | Wireframe, sample and intended job for each recurring format. |
| Calendar | Festivals, local and brand dates, weekly cadence, platform and format split from the owner. |
| Guardrails | Never-say, claims and legal restrictions, competitor mentions, photo consent. |
| Learned from your edits | Initially empty. Versioned before/after, reason, rejected draft or edit, resulting rule, and reversible provenance. |

```ts
type KitItem = {
  id: string
  section: KitSection
  text: string
  sources: Array<{
    kind: 'website' | 'google_profile' | 'review' | 'instagram' | 'competitor' | 'owner' | 'owner_edit' | 'upload' | 'owner_look_pick'
    url?: string
    quote?: string
    observedAt: string
    sourceRef?: string
  }>
  confidence: number
  ownerConfirmation: { state: 'pending' | 'confirmed' | 'rejected'; at?: string; actorId?: string }
}
```

**New storage proposal.** Keep the versioned kit manifest and existing visual kit in `brand_documents.data`. Use `beliefs` and `belief_evidence` for sourced facts, rules and calibration. Use belief scope to tag the kit section. Existing evidence enums already cover research, posts, upload, owner and edit. Store precise source kind, quote/link and observation date in the versioned manifest keyed by evidence ID. Source refs and readable notes belong in existing evidence columns. The look keeps trusted asset IDs and consent references in the brand document. Store ordered item IDs, confirmation/unknown state and immutable canonical snapshot IDs in the existing brand document. Save each canonical version as a stable snapshot using existing private Storage, with access governed by the brand, so the exact prompts can be audited later. Write `kitVersion` and snapshot ID into `posts.content` and run output at creation. An edit goes through the existing belief and edit path. Undo retires or reverts the specific revision, creates a new kit version and keeps audit history. This kit proposal adds no table. Any new SQL needed for the snapshot policy or audit access requires review.

**Readiness gate.** Generate three test posts from the current kit. An independent Claude call checks each against the exact version: actual names/prices, voice, no banned words, a source ID for every claim a real customer moment, and whether the recommendation and channel goals fit the account evidence. Record dimensions, citations, failures, model and version in the existing run result. On any failure, map the failure to the thin section, ask one grounded question and retry after the owner answers. Issue the same production-like request twice with the same snapshot and compare product, angle and voice against the owner-confirmed rubric. Treat substantive differences or any critical claim failure as blocked. Test fixtures deliberately include an incorrect offer, invented proof, an off-voice line and an empty section to prove the gate fails for each.

The local Home flow stores the kit version, trial drafts, repeated output, scores and readiness decision. The public-account fallback accepts an explicitly supplied follower count and records the original quote. During the Grey Soul test, the public website read succeeded. The Production credentials returned HTTP 401 for Apify and Claude, and HTTP 403 for Scaleway. The kit remained blocked and no provider reported a billable completion.

**Prompt caching.** Give Claude the full canonical snapshot for post copy, picture briefs, design, calendar and reports. Remove the 4,000-character clipping from these Claude paths and keep the legacy formatter for old paths. Place the stable versioned kit block before per-request messages and provider-specific signed asset URLs. Set Claude’s ephemeral `cache_control` breakpoint on that block, batch the three tests and critic calls when practical, and measure cache reads/writes and version churn. Use an independently validated compact brief for small Scaleway turns. A kit change intentionally invalidates its old cache key. Signed links and incoming chat text must stay outside the stable prefix.

**Incremental estimate per brand.** A 12k-token canonical kit across 90 Claude calls with eight 5-minute writes and 82 cache hits adds about **$0.87/month**: eight × $0.060, plus 82 × $0.0024 gives $0.68 for the kit prefix and about $0.19 for a small readiness recheck. Budget **about $0.55 one-time** for 30k uncached input, 12k output and an eight-call readiness run with about 2k extra input and 600 output tokens per call. At $4/$20 per million Opus input/output, 5-minute cached writes are $5/million and hits $0.20/million. An all-cold month would cost $4.32 for the 12k prefix alone, or $5.40 if every call writes a new five-minute entry. Keep the proposed pilot cap in review until the real cache hit rate is available. These are planning assumptions, separate from the earlier production and picture estimate. [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing?v=20261011)

## Code mismatches to resolve

- `posts.platform` supports Instagram, Facebook, LinkedIn and X. The WhatsApp story preview is an export destination in typed post content. It must never go into the scheduling/publishing path as an Instagram status by accident.
- `callZdrChat` has open-model defaults and caps that need separate chat options. The calendar scheduler currently calls the open checker and the code artboard path needs an explicit Claude route. Keep the legacy defaults for old brands.
- Existing onboarding prompts ask for other brands in voice samples. `understandBrand` returns the generic form immediately on Claude failure or missing credentials. Use a shared read and schema with a Scaleway fallback first. Reuse the next-question reveal in `Read.tsx`; persist question ID and answer before clearing local UI state. Replace `FirstPosts`’s mount-and-clear behavior only in the chat path. Canonicalize by workspace and domain, including concurrent submits.
- Competitor search passes a $0.10 ceiling to Apify and posts pass $0.15. Confirm each actor’s published or API pricing metadata before updating the ceilings independently. The brief records the Google actor’s $0.50 minimum. Capture a mocked below-minimum response for every affected adapter. [Apify actor run API](https://docs.apify.com/api/v2/actor-run-sync-get-dataset-items-get)
- The current GPT Image path treats all reference images as real-product photos in one generated instruction. Separate photo roles for chat calls and keep actual product presence in the validation rules. The reference picker is a placeholder until its component arrives.
- The route prototypes, research, screenshot checks and provider docs serve the review stage. Production storage, caps, model routing, provider quality benchmarks, and regressions listed in the brief remain pending. No shared-database migration has run.

## Skills used

- **design-principles**, already present at `~/.codex/skills/design-principles/SKILL.md`. Used to vary reading order and the relationship between work and conversation while keeping the existing brand system.
- **imagegen**, bundled at `~/.codex/skills/.system/imagegen/SKILL.md`. Created one common fictional sandwich photo for the demos. The asset has no connection to Blanc’s production image flow.
- Round 3 reused the design and copy skills, checked the four routes against the final brief, and retained both screenshot rounds. The [review report](sol-ui-round3.md) records the design decisions and critique changes. The Round 2 work used fixtures and local Next.js documentation.

## Round 4 implementation notes

- Setup records a checkpoint after the website or public listing, findings, goal, scope, photos, look picks, Brand Kit review, connection choice and first Month review. The owner’s completion of the Brand Kit review sets Ready. Separate test drafts can hold a post that depends on an unanswered fact.
- The canonical Brand Kit lives in the existing brand document. Each item points to dated evidence with a source, quote or link, confidence and confirmation state. The Month session keeps the kit revision it used. Claude reads the full stable block with prompt caching. Short fallback turns receive compact context.
- Every still and carousel slide uses the same saved-post path. Claude briefs it. A photographic slide calls GPT Image 2 with text and logo additions disabled. Product scenes use the edit endpoint with the owner’s matching reference photos. Claude checks the result and supplies the drawing code. A graphic uses the drawing path alone. A provider outage leaves the post waiting for retry.
- Month review checks the exact saved revision. A timely post approval moves or shelves a replaced evergreen post in the same transaction. The one-rethink path prepares two finished alternatives before reworking the remaining drafts. Approved posts are excluded from that rework.
- Notes and reminders use existing chat messages and post rows. The local-day key deduplicates daily delivery. Existing scheduled delivery and verification checks still apply to evergreen continuity. Proof Map records a manual share separately from a confirmed platform delivery.
- Shared Supabase changes are in the exact [Round 4 SQL batch](sol-sql-batch.md). The disposable tests exercise tenant access, setup, budget, duplicate notes, approval and an atomic swap.

## Before launch

- Confirm the production chat flag and workspace and owner spend caps with a real new brand. Reconcile Fal usage by request ID and record the first full Month cost before starting the other two brands.
- Verify brand-local delivery against the deployed cron. Enable a real owner reminder channel for Month approval, share reminders and the weekly note. The current build includes an in-app email preview for review.
- Keep Instagram share-only until Meta verifies the required posting access. Verify the supported connectors and their reconnect, disconnect and share paths on Preview.
- Plan a separate opt-in and data migration for existing brands.
