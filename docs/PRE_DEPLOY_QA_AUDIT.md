# Cadence (BLANC Autonomous Marketing OS) Pre-Deploy QA Audit & Route Map

**Mandatory Release Rule:** Before EVERY deployment to production (`main` / Vercel), every route, button, state transition, API endpoint, and automated gate listed below MUST be verified. Zero beige, zero em-dashes or en-dashes, zero "NIKS" or "Blanc Mode", zero auto-approved posts, and zero silent failures.

---

## 1. Automated Pre-Deploy Gate (Run Locally & Enforced by `.github/workflows/qa.yml`)

Run:

```bash
npm run qa:check
```

Enforces:
1. `npx tsc --noEmit` (zero TypeScript errors)
2. `npx eslint` across Studio pages, components, actions, and API routes (zero errors)
3. `npm run test:db` (44/44 Supabase RLS & persistence tests passing)
4. `npm run test:v2` (Belief compiler, Sector cartridges, QC gate, Task lifecycle, Scaleway/ZDR routing, Zero-Long-Dash engine, and Repo Hygiene Gate across all 26 active V2 files)
5. `npx next build --webpack` (clean production build across all pages & API routes)

---

## 2. Production Architecture & Verified Surfaces

### A. Visual & Identity Guarantees
- **Theme:** Default **Pitch Black (`#000000`)** with instant 1-click **Pure White (`#FFFFFF`)** toggle (`data-studio-theme="black" | "white"`). Zero beige or pastel AI gradients.
- **Identity:** Single Creative Director identity `BLANC` everywhere.
- **Typography Hygiene:** Automated regex gate blocking `\u2014` and `\u2013` across all UI, actions, prompts, and API responses.
- **Brand Brain:** Finalized **3D Volumetric Cortical Brain** ONLY (`CorticalBrain3D.tsx`, 920-point rotating anatomical 2-hemisphere point cloud with drag-to-orbit and live 3D synaptic firing cascades, no option picker).

### B. Linear Onboarding Flow (`/onboarding/v2` -> `/studio?kickoff=fork`)
1. **Guided Brand Kickoff (`/onboarding/v2`):** Brand links + deck drop -> Thorough deep research -> Clean Research Verification (NO BLANC chat yet) -> `Approve Research & Brief Team` routes to `/studio?kickoff=fork`.
2. **Strategy Fork (`StrategyForkStage.tsx`):**
   - **Option A (Bring Your Own Strategy):** Paste existing strategy -> choose `Suggest & Discuss First` OR `Use Exactly As Given`.
   - **Option B (Agency Pitch):** `Brief My Team & Build Presentation` -> launches `TeamBriefingStage.tsx` (2-column Live Agency War-Room Debrief + "While Your Team Works" panel) -> delivers 6-slide Strategy Presentation.
3. **6-Slide Strategy Presentation (`StrategyDeckPresenter.tsx`):**
   - `Edit This Slide with AI` present in header on ALL 6 slides (`01` through `06`).
   - Slide 05 explicitly separates **Content Pillars** (strategic themes) AND **Repeatable Content Buckets** (monthly formats/cadence).
   - `Approve & Set Up Logo + Visual Kit` routes directly to `VisualKitStage.tsx`.
4. **Logo & Visual Kit (`VisualKitStage.tsx`):**
   - Brand Logo upload + Product/UI shots + Sample Lookbook Calibration.
   - Dual ChatGPT/Claude visual prompts:
     - **Option 1:** IG/Pinterest/Behance Reference Hunt prompt + 2 to 4 Reference Screenshot drop.
     - **Option 2:** Full 8-Part Creative Director Visual Bible prompt + optional 1 to 3 Reference Screenshots.
   - Per-post reference overrides stay 100% optional.
5. **Calendar Squares (`StudioCalendarView.tsx`):**
   - Default real Mon-Sun **Calendar Squares** grid + `Table` toggle.
   - `Complete Full-Month Calendar` button expands sprint to full 30-day calendar.
   - **Zero auto-approved posts.** Explicit `Approve Calendar & Launch Workspace` collapses onboarding into the consolidated left-rail `Onboarding` archive.

### C. Consolidated Post-Onboarding Live Workspace (6-Item Left Rail)

| Rail Item | Component | Verified Capabilities | Status |
|---|---|---|---|
| `BLANC` | `studio/page.tsx` | Full-screen BLANC command room + 3-Day Automated Trend & Competitor Radar (X, LinkedIn, Meta, Reddit) + inline Calendar Squares + `Complete Full-Month Calendar` + `Run 3-Day Trend Scan` + live chat composer | Verified |
| `Today & Approvals` | `TodayApprovalsView.tsx` | Daily action inbox: posts awaiting sign-off, Brand Brain memory proposals, Slack `@cadence` briefs, and 3-day trend slots with 1-click approve or inspect | Verified |
| `Schedules` | `SchedulesView.tsx` | 20th-of-month Calendar drop, 3-day Industry & Trend Research, 3-day Competitor Study, Weekly Brain Consolidation + `Run Now`, `Pause/Resume`, `Add Custom Schedule` | Verified |
| `Brand Brain` | `BrandBrainWorkspace.tsx` + `CorticalBrain3D.tsx` | Finalized 3D Volumetric Cortical Brain + Belief Inspector + Teach New Memory (`DO Playbook` / `AVOID Guardrail` / `Verified Fact`) + search/filter ledger | Verified |
| `Connectors & MCP` | `ConnectorsMcpView.tsx` | Meta Graph API, LinkedIn API, X API v2, Slack `@cadence` live simulator, and Native Cadence MCP Server copyable Claude Desktop JSON config | Verified |
| `Onboarding` | Consolidated Archive | Re-open and edit Strategy Deck, Logo & Visual Kit, Strategy Fork, Calendar Grid, Performance, or Brand Settings anytime | Verified |

### D. Post & Visual Studio (`StudioPostWorkbench.tsx`)
- `Logo Auto-Applied` badge (brand kit inherited automatically; optional per-post reference override).
- Image Model & Aspect Ratio selectors.
- Full readable Hook, Caption, Hashtags, Art Direction + `Edit with AI` and manual `Edit`.
- **Drop Comment Routing:** `Minor (Route To Specialist Team)` vs `Major (Escalate To BLANC)` with live routing feed.
- Explicit `Approve This Post` -> `Schedule via API` (zero auto-approvals).

### E. Live Production API Endpoints

| Endpoint | Method | Auth / Security | Purpose | Status |
|---|---|---|---|---|
| `/api/mcp` | `GET`, `POST` | Bearer `CADENCE_MCP_TOKEN` (exempted from cookie auth in `middleware.ts`) | Real JSON-RPC 2.0 Streamable HTTP MCP Server (`list_brands`, `read_brand_brain`, `add_brand_belief`, `get_calendar`, `comment_on_post`, `approve_post`) | Verified |
| `/api/webhooks/slack` | `POST` | HMAC-SHA256 `SLACK_SIGNING_SECRET` + 5-min replay guard + `event_id` deduplication | Captures `@cadence` mentions into Brand Brain proposals & next-month campaign briefs | Verified |
| `/api/cron/trend-competitor-radar` | `GET` | Bearer `CRON_SECRET` (`vercel.json` schedule `0 8 */3 * *`) | Runs automated 3-day industry, trend, and competitor scans across active brands | Verified |
