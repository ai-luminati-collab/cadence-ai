# BLANC Autonomous Creative Agency OS Pre-Deploy QA Audit & Route Map

**Mandatory Release Rule:** Before EVERY deployment to production (`main` / Vercel), every route, specialist runtime, state transition, API endpoint, and automated gate listed below MUST pass. Zero em-dashes or en-dashes, zero legacy naming, zero non-USD currency symbols in UI, zero auto-approved posts, zero fabricated URLs, and strictly open-source Scaleway models by default.

---

## 1. Automated Pre-Deploy Gate (`.git/hooks/pre-push` & `.github/workflows/qa.yml`)

Run:

```bash
bash .git/hooks/pre-push
```

Enforces:
1. `npx eslint` across Landing, Docs, Login, Legal, Dashboard, Studio, Onboarding, Components, Server Actions, Agent Runtime, Specialists, Social Skill, Brain Curator, Visual/PPTX Engine, Cloud Sync, and API routes (0 errors)
2. `npx tsc --noEmit` (0 TypeScript errors)
3. `npm run test:db` (44/44 Supabase RLS & persistence tests passing)
4. `npm run test:v2` (13/13 unit + dynamic directory-wide hygiene gate tests covering 40+ active files)
5. `npx next build --webpack` (clean production build across all routes & API endpoints)

---

## 2. Production Architecture & Verified Surfaces

### A. Visual, Model & Identity Guarantees
- **Theme:** Default **Pitch Black (`#000000`)** with instant 1-click **Pure White (`#FFFFFF`)** toggle (`data-studio-theme="black" | "white"`).
- **Identity:** Single Creative Director identity **BLANC** everywhere.
- **Open-Source Only Policy:** `isOpenModelsOnlyMode()` defaults to `true`. All text and specialist calls execute on Scaleway Generative APIs EU open-weight models (`qwen3-235b-a22b-instruct-2507`, `llama-3.3-70b-instruct`, `deepseek-r1-distill-llama-70b`, `mistral-small-3.2-24b-instruct-2506`). Closed models (Claude/OpenAI) never run unless `ALLOW_CLOSED_MODEL_FALLBACK=true`.
- **Typography Hygiene:** Automated regex gate blocking `\u2014` and `\u2013` across all UI, prompts, exports, and API responses.
- **Brand Brain:** 3D Volumetric Cortical Brain (`CorticalBrain3D.tsx`) backed by Supabase `beliefs` table with scoped read-only slices for specialists and Clean-Room ChatGPT/Claude/MD Import (`BrandMemoryImportModal.tsx`).

### B. Hub-and-Spoke Specialist Runtime
- **Shared Runtime:** `src/lib/agent-runtime.ts` (Scaleway execution, scoped Brand Brain context builder, tool-calling loop, structured JSON parser).
- **Editable Social Skill:** `src/lib/skills/social-first-skill.ts` (selective 2-case-study retrieval by platform and format).
- **Supervisor:** `src/lib/blanc-agent.ts` (BLANC Creative Director with 10 live tools including `consult_growth_intelligence` and `create_presentation`).
- **5 Core Backend Specialists (`src/lib/specialist-agents.ts` + `src/actions/agencySuite.ts`):**
  1. Growth & Social Intelligence Agent (multi-step tool loop + previous-month retro + 2-question filter + verified URLs only + immediate urgent escalation)
  2. Calendar & Campaign Strategist (Stage 1 Mon-Sun grid with 2-line concepts)
  3. Copy & Narrative Specialist (Stage 2 Static inner copy, Carousel Slides 1 to 5, clean Outer Caption)
  4. Visual & Reel Director (editorial layout selection + 1-Page Reel Shoot & Edit Sheet with verified references only)
  5. Community & Engagement Specialist (on-brand comment replies + buyer objection mining)
- **On-Demand Presentation Director (`src/lib/presentation-agent.ts` + `src/lib/pptx-exporter.ts`):** 7-layout agency deck builder with Craft Audit, native OpenXML `.pptx`, Vector PDF (`jsPDF`), and Google Slides export.
- **2 Deterministic Code Engines:** `src/lib/qc-gate.ts` (0ms anti-slop & hygiene gate) and `src/lib/visual-renderer.ts` (0ms branded SVG generator using the real uploaded logo).

### C. Linear Onboarding & 2-Stage Calendar Flow
1. **Guided Brand Kickoff (`/onboarding/v2` -> `/studio?kickoff=fork`)**: Brand links + doc drop -> research -> verification -> Strategy Fork.
2. **Strategy Fork & 6-Slide Strategy Deck (`StrategyForkStage.tsx` -> `StrategyDeckPresenter.tsx`)**: Bring your own strategy or generate a 6-slide Strategy Deck with selectable Content Pillars and Content Buckets + PPTX/PDF/Google Slides export.
3. **Logo & Visual Kit (`VisualKitStage.tsx`)**: Brand logo upload + visual references.
4. **Stage 1: Calendar Approval (`StudioCalendarView.tsx`)**: Clean Mon-Sun squares, Platform & Format filter pills, lightweight 2-line concept popup, **Chat with BLANC** pre-loaded with exact slot context, **Preview 1 Draft**, and primary CTA **Approve Calendar & Produce Content**. Zero auto-approved posts.
5. **Stage 2: Content Production (`Stage2ProductionModal.tsx`)**: Clean 2-column modal. Left = Visual + Inner Copy (Static), Slide 1 to 5 Switcher (Carousel), or 1-Page Reel Shoot Sheet (Reel). Right = ONLY Outer Caption (with platform tabs) + **Edit with BLANC** + **Approve** + **Publish Live**.

### D. Consolidated Post-Onboarding Live Workspace (6-Item Left Rail)

| Rail Item | Component | Verified Capabilities | Status |
|---|---|---|---|
| `BLANC` | `studio/page.tsx` | Full-screen BLANC command room + Growth Intelligence cards + inline Stage 1/Stage 2 Calendar + **Run Growth Intelligence** + **Complete Full-Month Calendar** + live chat composer | Verified |
| `Today & Approvals` | `TodayApprovalsView.tsx` | Daily action inbox: urgent Growth Intelligence escalations, posts awaiting sign-off, Brand Brain memory proposals, Slack `@blanc` briefs | Verified |
| `Schedules` | `SchedulesView.tsx` | 20th-of-month Calendar drop, 3-day Growth & Trend Research, 3-day Competitor Study, Weekly Brain Consolidation + `Run Now`, `Pause/Resume`, `Add Custom Schedule` | Verified |
| `Brand Brain` | `BrandBrainWorkspace.tsx` + `BrandMemoryImportModal.tsx` | 3D Volumetric Cortical Brain + **Import from ChatGPT / Claude / MD** Clean-Room Window (Yes/No memory switches + MCQ/Short/Long questions) + Teach New Memory + ledger | Verified |
| `Connectors & MCP` | `ConnectorsMcpView.tsx` | Live LinkedIn OAuth 2.0, Meta Unified Login (Instagram & Facebook Pages), X API v2, Slack `@blanc`, and Native BLANC MCP Server JSON config | Verified |
| `Onboarding` | Consolidated Archive | Re-open and edit Strategy Deck, Logo & Visual Kit, Strategy Fork, Calendar Grid, Performance, or Brand Settings anytime | Verified |

### E. Public Pages & Production API Endpoints

| Route / Endpoint | Method | Auth / Security | Purpose | Status |
|---|---|---|---|---|
| `/docs` | `GET` | Public (exempted in middleware) | Plain-English founder & marketer architecture guide, 4-building hosting map, 5-specialist roster, 2-stage flow | Verified |
| `/privacy`, `/terms`, `/data-deletion` | `GET` | Public (exempted in middleware) | Public Meta App Review & compliance pages | Verified |
| `/api/auth/linkedin/*` | `GET` | OAuth 2.0 (`openid profile email w_member_social`) | Self-serve LinkedIn OAuth connect, callback, status | Verified |
| `/api/auth/meta/*` | `GET`, `POST` | Meta OAuth + HMAC-SHA256 signed requests | Meta Unified Login + `/data-deletion` & `/deauthorize` callbacks | Verified |
| `/api/publish` | `POST` | Authenticated workspace user | Publishes approved Stage 2 posts directly to LinkedIn (`/rest/posts`, `Linkedin-Version: 202611`) and Meta Graph API | Verified |
| `/api/mcp` | `GET`, `POST` | Bearer token (exempted from cookie auth) | JSON-RPC 2.0 Streamable HTTP MCP Server | Verified |
| `/api/webhooks/slack` | `POST` | HMAC-SHA256 `SLACK_SIGNING_SECRET` + replay guard | Captures `@blanc` mentions into Brand Brain proposals & campaign briefs | Verified |
| `/api/cron/trend-competitor-radar` | `GET` | Bearer `CRON_SECRET` | Automated 3-day industry, trend, and competitor radar | Verified |
