# Cadence (BLANC Studio) Pre-Deploy QA Audit & Button-by-Button Route Map

**Mandatory Release Rule:** Before EVERY deployment to production (`main` / Vercel), every route, button, state transition, and automated gate listed below MUST be verified. No broken links, no legacy blue UI leaks, no infinite re-approval loops, no em-dashes or en-dashes, and no silent API failures.

---

## 1. Automated Pre-Deploy Gate (Run Before Every Push)

Run:

```bash
npm run qa:check
```

This enforces:
1. `npx tsc --noEmit` (zero TypeScript errors)
2. `npm run test:db` (44/44 Supabase RLS & persistence tests passing)
3. `npm run test:v2` (Belief compiler, Sector cartridges, QC gate, Task lifecycle, Scaleway/ZDR routing, Zero-Long-Dash engine, and Repo Hygiene Gate banning em-dashes, en-dashes, "NIKS", and "Blanc Mode")
4. `npx next build --webpack` (clean production bundle across all routes)

---

## 2. Root Cause Log (What Was Broken & How It Was Closed)

| Bug Found in Live App | Root Cause | Permanent Fix |
|---|---|---|
| Clicking Calendar, Performance, or Settings jumped back to old blue UI ("Social Strategy Required", hardcoded "Yash" settings) | Left rail linked directly to legacy `/calendar`, `/performance`, `/settings` pages, and `socialStrategyGenerated` was never set by V2 strategy | All tabs (`BLANC`, `Strategy Deck`, `2-Week Calendar`, `Brand Brain`, `Performance`, `Team & Settings`) now render natively inside `/studio`. Legacy routes (`/calendar`, `/strategy`, `/performance`, `/settings`, `/workspace`, `/analytics`, `/trends`, `/onboarding`) permanently redirect into `/studio?tab=...` or `/onboarding/v2`. |
| Brand disappeared after completing Research & returning from home screen | `withServerState()` in `src/stores/brand.ts` replaced all brands with `serverBrands` and dropped unsynced local brands when `createBrandRecord` failed or hydration raced with `createBrand()` | Hardened `brandSync.ts` + `brand.ts` to merge live in-memory brands with server brands, preserve local brands on transient server failures, and call `flushBrandSync()` immediately on brand creation and stage approvals. |
| Approved Research and Strategy kept re-appearing in To-Do / asking to re-approve | `studio/page.tsx` kept approved items inside `Queue (2)` and never tracked explicit `strategyApproved` + `strategyDeck` state; calendar failure left `Planner: Working now...` stuck forever | Added explicit `researchVerified`, `strategyApproved`, `strategyDeck` flags. Once approved, Strategy switches to green `Approved` badge + `Open 2-Week Calendar` CTA. Calendar generation shows explicit error + `Retry Now` button on failure and resets active role cleanly in `finally`. |
| Strategy rendered as 5 stacked tiny scroll-box textareas with no inline AI edit | Old `ReviewPanel.tsx` rendered raw `<textarea>` fields | Replaced with `StrategyDeckPresenter.tsx` (6-slide interactive presentation + full executive Document view) + `InlineAIEditBox.tsx` ("Edit with AI" -> type suggestion -> preview AI revision -> Apply or Refine Further) on every major section including Strategic North Star. |
| Calendar posts were unreadable and tapping cards did nothing | Old right-hand panel rendered truncated preview blocks with no full-post studio | Built full-width tabular `StudioCalendarView.tsx` (Table default + Card toggle). Clicking ANY row opens `StudioPostWorkbench.tsx` showing the entire readable Hook, Full Caption, Hashtags, Art Direction, Visual Preview, QC Gate, manual Edit, and inline Edit with AI. |
| Em-dashes appeared across UI labels and LLM outputs | Prompts and UI strings contained long dashes | Added `src/lib/text-hygiene.ts` (`NO_DASH_SYSTEM_RULE`, `stripLongDashes`, `sanitizeObjectNoDashes`), blocked long dashes in `qc-gate.ts`, stripped dashes on all LLM outputs, and added an automated test failing if any V2 file contains a long dash. |
| Black redacted badge next to NIKS in light mode | `dark:bg-zinc-800` pill collided with light mode surface | Removed old `TeamBanner.tsx` and rebuilt clean light-surface left rail using `--studio-*` CSS tokens only. |

---

## 3. Complete Page & Button Audit Matrix

### A. Root & Auth Routes

| Route | Element / Button | Where It Went Before | Where It Goes Now | Expected Outcome & State Transition | Status |
|---|---|---|---|---|---|
| `/` | Auto redirect | `/dashboard` | `/dashboard` (middleware routes unauthenticated users to `/login`) | Opens Workspace Home | Verified |
| `/login` | Sign In / Sign Up submit | Supabase Auth -> `/dashboard` | Supabase Auth -> `/dashboard` | Authenticates user and loads brands | Verified |

### B. Workspace Home (`/dashboard`)

| Element / Button | Where It Went Before | Where It Goes Now | Expected Outcome & State Transition | Status |
|---|---|---|---|---|
| `New Brand Kickoff` (Top bar) | `/onboarding/v2` | `clearActiveBrand()` -> `/onboarding/v2` | Starts clean Guided Brand Kickoff | Verified |
| `Start Guided Brand Kickoff` (Empty state) | `/onboarding/v2` | `clearActiveBrand()` -> `/onboarding/v2` | Starts clean Guided Brand Kickoff | Verified |
| Brand Card click | `/studio` (old broken UI) | `setActiveBrand(id)` -> `/studio` | Opens unified BLANC Studio for that brand | Verified |
| Trash icon -> `Delete` | Not available | `deleteBrand(id)` with inline confirmation | Archives brand cleanly without navigating | Verified |

### C. Guided Brand Kickoff (`/onboarding/v2`)

| Step | Element / Button | Where It Went Before | Where It Goes Now | Expected Outcome & State Transition | Status |
|---|---|---|---|---|---|
| Header | `Brands` back link | Not present | `/dashboard` | Returns to Workspace Home | Verified |
| Step 1 | `Back to Brands` | `/dashboard` | `/dashboard` | Returns to Workspace Home | Verified |
| Step 1 | `Start Kickoff` | Step 2 | Step 2 (`drop`) | Opens Brand Links & Deck Drop form | Verified |
| Step 2 | `Upload Existing Brand / Strategy Deck` | File picker | File picker (`.pdf,.ppt,.pptx,.doc,.docx,.txt`) | Attaches files and displays file pills | Verified |
| Step 2 | `Run Deep Research` | Deep research -> Step 4 with NIKS chat | Deep research (Scaleway primary / OpenAI fallback) -> Step 4 (Clean summary, NO BLANC chat yet) | Creates brand, flushes to Supabase immediately, opens Research Verification | Verified |
| Step 4 | `Edit` (on every research card) | Always-open raw textareas | Opens inline textarea + `Save Section` / `Cancel` | Saves directly to dossier & brand store | Verified |
| Step 4 | `Edit with AI` (on every research card) | Did not exist | Opens `InlineAIEditBox` -> `Preview Rewrite` -> `Apply This Revision` or `Refine Further` | Previews AI rewrite before applying; never blindly overwrites | Verified |
| Step 4 | `Edit List` (Verified Products) | Raw textarea | Inline editor -> `Save Products` | Updates anti-hallucination product anchor chips | Verified |
| Step 4 | `Approve Research & Brief Team` (top & bottom) | `/studio` (asked to re-approve research!) | Commits beliefs to Brand Brain, sets `researchVerified = true`, flushes to Supabase, routes to `/studio?kickoff=briefing` | Immediately launches `TeamBriefingStage` ("BLANC is briefing your team") and builds Strategy Presentation | Verified |

### D. Unified BLANC Studio (`/studio`)

#### Left Rail Navigation (Always Visible, Zero Legacy Leaks)

| Element / Button | Where It Went Before | Where It Goes Now | Expected Outcome & State Transition | Status |
|---|---|---|---|---|
| `All Brands` | `/dashboard` | `/dashboard` | Returns to Workspace Home | Verified |
| `BLANC` | Always-on narrow middle column | Native `blanc` tab (`/studio?tab=blanc`) | Shows Deliverable Artifact Cards (Strategy + inline Tabular Calendar) + full BLANC conversation stream | Verified |
| `Strategy Deck` | Cramped right textarea panel | Native `strategy` tab (`/studio?tab=strategy`) | Opens 6-slide Strategy Presentation + Document View | Verified |
| `2-Week Calendar` | Legacy blue `/calendar` ("Social Strategy Required") | Native `calendar` tab (`/studio?tab=calendar`) | Opens full-width Tabular 2-Week Calendar (+ Card toggle) | Verified |
| `Brand Brain` | Narrow 440px drawer | Native `brain` tab (`/studio?tab=brain`) | Opens full-canvas 3-ring orbital Brand Brain + searchable ledger | Verified |
| `Performance` | Legacy blue `/performance` | Native `performance` tab (`/studio?tab=performance`) | Opens native editorial Sprint Telemetry & Publishing Log | Verified |
| `Team & Settings` | Legacy blue `/settings` (hardcoded "Yash") | Native `settings` tab (`/studio?tab=settings`) | Opens live editable Brand Identity, Handles, Team Roster, Archive Brand | Verified |

#### Top Bar & Contextual BLANC Chat Drawer

| Element / Button | Where It Goes Now | Expected Outcome & State Transition | Status |
|---|---|---|---|
| `Talk to BLANC` / `Close BLANC Chat` | Toggles contextual right slide-over BLANC drawer from any tab | Sends active Strategy / Calendar / Post payload to BLANC; asks clarifying questions if vague or applies edits live | Verified |
| `Send` (in BLANC chat / drawer) | Calls `chatWithNiks` with active deliverable payload | Applies returned `updatedPayload` directly to Strategy or active Post, logs reply, flushes sync | Verified |

#### Team Briefing Stage (`TeamBriefingStage`)

| Element / Button | Where It Goes Now | Expected Outcome & State Transition | Status |
|---|---|---|---|
| Automated Briefing Sequence | Animates `Planner`, `Copywriter`, `Art Director`, `QC Gate` while generation runs | Transitions automatically to Strategy Deck (after research) or Tabular Calendar (after strategy approval) | Verified |
| `Retry Now` (if API error) | Re-runs `runStrategyBriefing()` or `runCalendarBriefing()` | Recovers cleanly with zero silent hangs | Verified |

#### Strategy Presentation & Document (`StrategyDeckPresenter`)

| Element / Button | Where It Goes Now | Expected Outcome & State Transition | Status |
|---|---|---|---|
| `Deck` / `Document` toggle | Switches between 6-slide Presentation and scrollable Document | Both views support inline editing and Edit with AI | Verified |
| Slide Pills (`01` to `06`), `Previous`, `Next Slide`, Dots | Navigates across all 6 slides | Clean state reset of open AI boxes | Verified |
| `Edit North Star with AI`, `Edit Mission with AI`, `Edit Narrative with AI`, `Edit Sample Hook with AI` | Opens `InlineAIEditBox` right inside the card | User enters suggestion -> sees Proposed Revision + BLANC clarifying question -> clicks `Apply This Revision` or `Refine Further` | Verified |
| `Edit Slide Manually` | Opens clean focused edit modal for current slide | Saves directly to `strategyDeck` + `strategy` + flushes sync | Verified |
| `Ask BLANC` / `Discuss Changes with BLANC` | Opens BLANC drawer scoped to current slide | Lets user chat through multi-slide positioning changes | Verified |
| `Approve Presentation & Build 2-Week Calendar` | Sets `strategyApproved = true`, `socialStrategyGenerated = true`, runs `TeamBriefingStage` (`calendar`) | Generates 8-post 2-week sprint and switches to Tabular Calendar; button becomes `Open 2-Week Calendar` so it NEVER asks to re-approve | Verified |

#### 2-Week Calendar (`StudioCalendarView`)

| Element / Button | Where It Goes Now | Expected Outcome & State Transition | Status |
|---|---|---|---|
| `Table` / `Cards` toggle | Switches between default full-width Table and Card Grid | Both views show Date, Channel, Format, Concept, Angle, Status, QC | Verified |
| Filter Pills (`All Posts`, `In Progress`, `Approved`) | Filters visible rows/cards | Instant client-side filtering | Verified |
| Clicking ANY Table Row or `Open Post` | Calls `handleOpenPost(task.id)` -> switches to `Post Studio` | Opens full readable Post Studio immediately (zero dead clicks) | Verified |
| `Ask BLANC` | Opens BLANC drawer scoped to `2-Week Content Calendar` | Discuss sprint balance or rework slots | Verified |
| `Rebuild 2-Week Sprint` / `Generate 2-Week Calendar` | Runs `runCalendarBriefing()` | Generates fresh 8-post sprint with error recovery | Verified |

#### Full Readable Post Studio (`StudioPostWorkbench`)

| Element / Button | Where It Goes Now | Expected Outcome & State Transition | Status |
|---|---|---|---|
| `Back to Calendar` | Returns to `/studio?tab=calendar` | Preserves all edits and approvals | Verified |
| `Draft Copy` / `Redraft Copy` | Calls `generateStudioPostDraftAction` + automatic QC Gate (max 1 retry) | Populates full Hook, Caption, Hashtags, Art Direction, and QC score | Verified |
| `Generate Visual` / `New Visual` | Calls `generateStaticVisual` | Renders visual preview directly in left mockup frame | Verified |
| `Edit with AI` (on Hook, Caption, Hashtags, Art Direction) | Opens `InlineAIEditBox` | Previews rewrite -> Apply or Refine Further -> teaches Brand Brain | Verified |
| `Edit` -> `Save & Teach Brain` (on every field) | Saves inline edit + calls `recordInlineTaskEdit` | Updates task version & feeds Loop 2 edit learning | Verified |
| `Copy Post` | Copies Hook + Caption + Hashtags to clipboard | Visual `Copied` confirmation | Verified |
| `QC Details` | Toggles full QC Gate report | Shows zero-slop, zero-long-dash, and format compliance checks | Verified |
| `Discuss with BLANC` | Opens BLANC drawer scoped to this exact post | BLANC reads full post payload and can revise directly | Verified |
| `Approve & Next` | Marks post `approved`, flushes sync, advances to next unapproved post (or returns to Calendar when all done) | Never stays stuck on already-approved posts | Verified |

#### Brand Brain (`BrandBrainWorkspace`)

| Element / Button | Where It Goes Now | Expected Outcome & State Transition | Status |
|---|---|---|---|
| Orbital SVG nodes | Selects belief in detail inspector | Visualizes Constitution, Facts, Guardrails, and Learned Lessons | Verified |
| Search & Filter Tabs (`All`, `Active`, `Proposed`, `Needs Review`) | Filters belief ledger | Instant filtering | Verified |
| `Add to Brand Brain` form | Calls `createBelief` | Persists new rule to Supabase Reasons Graph | Verified |
| `Approve`, `Retire`, `Keep As-Is` | Updates belief status via `updateBelief` / `resolveReview` | Keeps Reasons Graph clean and accurate | Verified |

#### Performance (`StudioPerformanceView`) & Team Settings (`StudioSettingsView`)

| Element / Button | Where It Goes Now | Expected Outcome & State Transition | Status |
|---|---|---|---|
| Post Title link in Publishing Log | Opens that post in Post Studio | Direct jump to edit/review | Verified |
| `Mark Published` (with optional live URL) | Calls `updateCalendarPost` + `flushBrandSync` | Tracks live published status & link | Verified |
| `Save Brand Settings` | Calls `setBrandInfo` + `flushBrandSync` | Saves brand name, industry, website, handles, and verified products | Verified |
| `Archive Brand` -> `Confirm Archive` | Calls `deleteBrand` -> `/dashboard` | Safely removes brand with 2-step confirmation | Verified |

### E. Legacy Route Redirects (Zero Dead Ends)

| Legacy Route | Redirect Target | Status |
|---|---|---|
| `/calendar` | `/studio?tab=calendar` | Verified |
| `/strategy` | `/studio?tab=strategy` | Verified |
| `/performance` | `/studio?tab=performance` | Verified |
| `/analytics` | `/studio?tab=performance` | Verified |
| `/settings` | `/studio?tab=settings` | Verified |
| `/workspace` | `/studio?tab=blanc` | Verified |
| `/trends` | `/studio?tab=blanc` | Verified |
| `/onboarding` | `/onboarding/v2` | Verified |
