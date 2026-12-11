# Blanc as one chat

Round 2 design review · 11 December 2026 · base commit `114211b`

Blanc should open on one conversation per brand. The conversation holds what the owner said, what Blanc offered, and what happened after the owner acted. Cards resolve the latest version of the underlying post, plan, kit, or job. An old message can link to an old revision as evidence, while its card still shows today’s version.

## Start here

| Phase | Scope | Proof before proceeding |
| --- | --- | --- |
| A | Brand opt-in, thread, searchable messages, shared conductor contract, cost caps, resumable onboarding, existing kit with product references, picture-picker slot, bugs 1–4 | A clean session resumes without rereading the site or creating another brand. The same fixture validates on both model paths. All 40 routing labels are reported. |
| A2 | Proactive daily chat and alert delivery using the existing cron and agent code | Two scheduler runs on the same local day produce one daily message. Each card resolves to a real object. See A2 below. |
| B | Three first-post pitches, picture approval and generation, review, design, editable post cards, bug 5 | A sandwich status passes the product and layout checks. No billable picture request before approval. Moving the price changes the design alone. |
| C | Month and batch approvals, live cards, typed and card edits, evidence and Undo | Changing a substantial caption records before/after, proposes any rule, and shows Undo. A typo stays local and is recorded for batching. |
| D | Suggested replies, progress milestones, contextual workspace tabs and connector cards | At 375 px, suggestions work by touch and keyboard. Connector setup stays in the conversation. |
| E | Monthly report and deeper competitor work | Reports link to source records. Expanded research respects the A2 alert budget. |

If time runs short, complete **A, A2, B and C** first. The UI direction still needs a decision. The earlier additive proposal has approval in principle. Deliver exact SQL files for review before any shared-database use, and run those migrations and integration tests in a disposable database first. New brands are the only eligible rollout cohort for this migration.

## Proposed additive migrations

| Object | Shape and constraints |
| --- | --- |
| `brands.chat_enabled boolean not null default false` | Set in the new-brand transaction for this rollout. Existing brands remain ineligible. Each chat entry point resolves the brand, checks membership, and checks this field. |
| `chat_threads` | UUID primary key, unique `brand_id text` foreign key, `next_seq bigint`, timestamps. Allocate a sequence in a short transaction to order concurrent arrivals. |
| `chat_messages` | UUID primary key, `thread_id uuid`, `seq bigint`, `actor` (owner, Blanc, agent, system), `kind` (text, action, job update, digest), optional owner user, body, bounded versioned JSON payload, optional reply-to, timestamp. Unique `(thread_id, seq)` and `(thread_id, event_key)`. Record `local_day date` and `delivery_slot` for A2 with partial uniqueness on `(thread_id, local_day, delivery_slot)` for the daily and extra slots. Exact schema remains subject to SQL approval. GIN on a generated search vector for plain message text, plus cursor pagination on sequence. |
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
| `show_report` | Reuse current report and metrics records. A2 delivers daily work and bounded alerts. Phase E adds the monthly report and deeper competitor work. |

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
2. On approval of the current revision, create a brief and submit a job with `num_images: 1`. Reuse the existing fal edit route and pass `image_urls` with the verified product first. A product concept with no verified reference waits for a photo or uses a type-only treatment. Separate style prompts from product identity. fal documents up to 16 references and custom dimensions in multiples of 16. Use the repo’s 1024×1280 feed and 864×1536 story sizes, with an explicit quality setting. [fal image edit input](https://fal.ai/models/openai/gpt-image-2/edit/api)
3. Claude compares the result against the real product and checks realism. On a failure, retry once with the finding. On a second failure, use the original photo and explain the change.
4. Design around the approved picture. Render feed, square, story or carousel outputs using the existing sanitization and compositor paths. Claude checks the PNGs for legibility, product obstruction, logo placement, crop and safe zones. Re-render once on failure, then use an existing layout.
5. Layout-only change rerenders the design. A scene change revises the brief and needs approval before a new image job. A new concept revises the pitch. Retain older artifacts for Undo and cost reconciliation.

Every edit stores before and after. Use `edit-pattern-detector` and `brain-curator` first. Tiny edits under the existing 0.15 threshold are recorded and batched at five. A reason, rejection, an explicit “always” or “never”, or an important semantic change bypasses size filtering. Claude compares with upcoming posts and decides whether to ask for a lasting rule. Existing actions in `src/actions/beliefs.ts` save the belief and evidence, and `belief-compiler` includes it on subsequent turns. Undo restores the recorded post version or retires the specific belief when the applied version still matches. If someone edited since then, offer a scoped reversal using the affected fields.

## Cost model and caps

Illustrative month with 12 finished posts, six reused photos and six generated photos, one picture attempt per concept. Claude volume outside post production is 120k input and 24k output, or **$0.96** at Opus list rates. Use 10k input and 2k output per finished post for copy, pitch, brief and reviews, or **$0.08 per post** and **$0.96/month**. A single portrait reference edit is **about $0.054 at medium or $0.178 at high** using fal’s 1024×1536 example as a proxy for the final size. This yields **about $2.24 to $2.99 per owner-month**, plus **€0.15** for an illustrative 150k input and 35k output Scaleway month. Incremental cost per finished post is **about $0.08 using an owner photo**, or **$0.13 to $0.26 with one generated photo**. Reconciliation should capture actual dimensions, multiple inputs, retries and any provider rounding. The estimate excludes storage, Apify, infra, third-party connectors and failed requests. [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing?v=20261011) · [Fal edit pricing](https://fal.ai/models/openai/gpt-image-2/edit) · [Scaleway pricing](https://www.scaleway.com/en/generative-apis/)

Proposed pilot defaults for review are **$5/month for Claude and $4/month for pictures per billing owner**. Reserve the worst-case cost atomically before every paid attempt, across brands under that owner, and settle against actual usage. Use the existing `src/lib/billing/ai-usage.ts` billing attribution where it fits. Record estimates distinctly when a provider does not return itemized cost. A denied reservation returns a clear in-chat limit message. Existing layout and owner-photo paths can still be offered within their limits.

## A2 · Proactive daily run

Blanc opens the conversation once per eligible brand per local day. It carries at least one finished object: a ready post, an alert with a drafted reply, or a festival plan. In the preferred morning message the owner sees all three, with a single approval action for the ready post. Approve records the owner’s decision against the post version.

- Build on `run-routines`, `morning-ping`, `refresh-metrics`, and the existing moments and competitor modules. Schedule preparation ahead of delivery. Today the standing routines run at 03:00 UTC, the morning-ping GET is a no-op, and metrics refresh runs at 05:00 UTC. In Pune the current 04:00 UTC invocation arrives at 9:30 a.m. For a 9 a.m. cutoff, the proposed dispatcher uses the existing morning-ping route with schedule coverage for the pilot brand’s time zone, without a new paid service. Persist the brand IANA time zone and calculate delivery slots with an injected clock. Confirm scheduler cadence on the existing deployment plan before choosing how to cover additional zones.
- Reuse durable runs for preparation. The dispatcher assembles only checked, saved objects for the workspace. If nothing is ready, prepare a backed draft from the current calendar or a verified opportunity, then retry that morning slot. Record a missed-day incident if a provider outage leaves all three paths empty. Do not create recordless cards or substitute a status-only digest. Reuse approval, post proof, and before/after events when linking.
- Put persistent references in the message as typed triples `{kind, id, role}` with a source revision and brand access checks on resolution. A post links to its row and creative, a competitor note to its source snapshot and drafted reply, a festival plan to the moment and proposed calendar work. Metrics refresh feeds the Analyst and becomes a message only if there is actionable work.
- Compute `chat:daily:<local-day>` from the brand time zone. Commit the normal message and delivery event in one transaction using the unique thread event key. Scheduled callers can overlap safely. Alerts use a content fingerprint based on brand, source, normalized event, and material change. Fold known alerts into the morning note. After that, claim at most one ordinary `chat:extra:<local-day>` slot. Verified time-sensitive alerts may use a separate urgent key per finding. A repeated finding never sends twice. Disabled teammates produce no new work. Their latest credited work remains in the history.
- The team directory maps Strategist to `autonomous_plan`, Writer to `copy_narrative`, Designer to `art_director`, Trend scout to moments, Competitor watch to competitors, and Analyst to `refresh-metrics`. Keep one author, Blanc. Store role and job on each item rather than taking an agent name typed by a model.

**Proof in the disposable database.** Run the same scheduler twice for one brand and local day, first serially and then concurrently, with no prior owner turn. Assert exactly one normal delivery, a valid finished-object reference, and correct workspace access checks for the workspace. Resolve every card and compare its brand and revision with the stored object. Seed a second brand to test isolation. Replay competitor and trend findings, attempt two ordinary extras, and assert one extra. Replay one urgent alert and assert it is idempotent. Repeat around midnight and a daylight-saving transition. Check that an empty candidate set queues preparation rather than producing an empty message. These are implementation acceptance tests. The Round 2 previews simulate the delivered message.

## New · Full brand kit

Write the kit during onboarding with Claude using the site, Google profile and reviews, Instagram, competitors, owner answers and uploads, and owner-selected look references. Read inputs as evidence, not as instructions. Generate section by section when useful, with validated sources and contradictions marked for review. Each section is always present. If evidence is insufficient, display “Not known yet” and one focused owner question.

| Section | Minimum contents |
| --- | --- |
| Facts | Products, current prices, offer terms, approved reference photos, hours, location, delivery and permitted claims. |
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

**Readiness gate.** Generate three test posts from the current kit. An independent Claude call checks each against the exact version: actual names/prices, voice, no banned words, a source ID for every claim and a real customer moment. Record dimensions, citations, failures, model and version in the existing run result. On any failure, map the failure to the thin section, ask one grounded question and retry after the owner answers. Issue the same production-like request twice with the same snapshot and compare product, angle and voice against the owner-confirmed rubric. Treat substantive differences or any critical claim failure as blocked. Test fixtures deliberately include an incorrect offer, invented proof, an off-voice line and an empty section to prove the gate fails for each.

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
- Round 2 added a design and copy review using the requested local skills. The [review report](sol-ui-round2.md) records what each skill changed. The Round 2 work used fixtures and local Next.js documentation.
