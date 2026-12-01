# BLANC Autonomous Creative Agency OS

**Live Production:** https://cadence-ai-one.vercel.app  
**Public Architecture Docs:** https://cadence-ai-one.vercel.app/docs

BLANC is an autonomous AI creative agency operating system built for founders and marketers. You work with one Creative Director (**BLANC**), who coordinates 5 backend specialists over a shared open-source runtime, enforces strict Brand Brain memory hygiene, and delivers clean Stage 1 Calendars and Stage 2 production assets ready to publish directly to LinkedIn and Meta.

---

## 1. Where BLANC Runs (4 Cloud Buildings)

| Building | Platform | Role |
|---|---|---|
| **Source Vault** | GitHub | Codebase, agent skills, QA workflow, and automated pre-push gate. |
| **Office & Runtime** | Vercel Serverless | Hosts the Next.js 16 App Router app, Server Actions, API routes, OAuth callbacks, scheduled crons, and our 1 Shared Specialist Runtime (`src/lib/agent-runtime.ts`). |
| **Open-Source AI Engine** | Scaleway Generative APIs (EU ZDR) | Runs strictly open-weight reasoning models (`qwen3-235b-a22b-instruct-2507`, `llama-3.3-70b-instruct`, `deepseek-r1-distill-llama-70b`, `mistral-small-3.2-24b-instruct-2506`) by default. Closed models (Claude/OpenAI) are disabled unless explicitly opted in. |
| **Memory Vault** | Supabase (PostgreSQL + Auth + RLS) | Stores accounts, workspaces, brands, calendars, versioned brand documents, and the 3D Brand Brain (`beliefs` table) with strict Row-Level Security. |

---

## 2. Hub-and-Spoke Agent Architecture

Every specialist runs on the shared open-source runtime (`src/lib/agent-runtime.ts`), receives a compact Universal Brand Core (~300 tokens) plus its read-only task-scoped Brand Brain slice, and reports strictly up to BLANC. Only BLANC can propose Brand Brain writes.

| Unit | True Type | File | Job |
|---|---|---|---|
| **BLANC Creative Director** | Multi-Step Tool Agent (10 Tools) | `src/lib/blanc-agent.ts` | Single front-door partner. Dispatches specialists, edits Strategy & Calendar, builds custom decks, proposes Brand Brain rules, and surfaces urgent escalations. |
| **1. Growth & Social Intelligence** | Multi-Step Tool Agent + Proactive | `src/lib/specialist-agents.ts` | Live web/competitor/Reel search + previous-month retrospective + 2-question relevance filter + verified URLs only + immediate urgent escalation to BLANC. |
| **2. Calendar & Campaign Strategist** | Scoped Specialist | `src/actions/agencySuite.ts` | Sequences Stage 1 Mon-Sun calendars across Content Pillars and Buckets with crisp 2-line concepts and zero auto-approvals. |
| **3. Copy & Narrative Specialist** | Scoped Specialist | `src/lib/specialist-agents.ts` | Produces Stage 2 short Static Inner Copy, Carousel Slides 1 to 5, and ONE clean platform-native Outer Caption. |
| **4. Visual & Reel Director** | Scoped Specialist | `src/lib/specialist-agents.ts` | Chooses editorial layouts and writes 1-Page Reel Shoot & Edit Sheets with verified reference URLs only. |
| **5. Community & Engagement** | Scoped Specialist | `src/lib/specialist-agents.ts` | Drafts on-brand comment replies and mines recurring buyer objections for future posts. |
| **Presentation Director** | Scoped Specialist (On-Demand) | `src/lib/presentation-agent.ts` | Generates agency-grade 16:9 decks across 7 layouts, audits slide craft, and exports to PPTX, Vector PDF, and Google Slides. |
| **Deterministic QC Gate** | Deterministic Code Engine (0ms) | `src/lib/qc-gate.ts` | Blocks AI cliches, banned words, placeholder leaks, and long dashes (`\u2014`, `\u2013`). |
| **Visual & Deck Printer** | Deterministic Code Engine (0ms) | `src/lib/visual-renderer.ts`, `src/lib/pptx-exporter.ts` | Renders crisp branded SVGs with your real logo and exports native OpenXML `.pptx` and `jsPDF` files at $0 API cost. |

---

## 3. Core Product Workflows

1. **Clean-Room Brand Brain Import (`BrandMemoryImportModal.tsx`)**: Distraction-free Pitch Black window inside Brand Brain with 1-click ChatGPT/Claude export prompt, `.md`/`.txt` upload or paste, explicit **Yes, Save / No, Skip** toggles per extracted fact, and MCQ/short/long clarifying questions before committing to Supabase.
2. **Stage 1: Calendar Approval (`StudioCalendarView.tsx`)**: Clean Mon-Sun calendar squares, Platform/Format filters, lightweight 2-line concept popup, **Chat with BLANC** pre-loaded with exact slot context, **Preview 1 Draft**, and one CTA: **Approve Calendar & Produce Content**.
3. **Stage 2: Content Production (`Stage2ProductionModal.tsx`)**: Clean 2-column modal. Left = Visual + Inner Copy (Static), Slide 1 to 5 Switcher (Carousel), or 1-Page Reel Shoot Sheet (Reel). Right = ONLY Outer Caption (with platform tabs) + **Edit with BLANC** + **Approve** + **Publish Live**.
4. **Live Publishing & Connectors**: Official LinkedIn OAuth 2.0 + versioned `/rest/posts`, Meta Unified Login (Instagram & Facebook Pages) + public `/privacy`, `/terms`, `/data-deletion` + HMAC callbacks, images and carousels, scheduled publishing, Slack `@blanc` proposals, and an MCP server with one token per workspace.

---

## 4. Local Development & Mandatory QA Gate

```bash
npm install
npm run dev
```

Before pushing any change to `main`, the mandatory pre-push hook (`.git/hooks/pre-push`) and GitHub Actions (`.github/workflows/qa.yml`) enforce:

```bash
bash .git/hooks/pre-push
```

This verifies:
- `eslint` across all active UI, agent, runtime, sync, and API files (0 errors)
- `npx tsc --noEmit` (0 TypeScript errors)
- `npm run test:db` (65 database security tests)
- `npm run test:v2` (logic, publishing, scheduling and hygiene tests)
- `npx next build --webpack` (full production compilation)

### Required Production Environment Variables
- `SCALEWAY_API_KEY` (EU open-source AI runtime with `GenerativeApisModelAccess` across All Projects)
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`
- `META_APP_ID`, `META_CONFIG_ID`, `META_APP_SECRET`
- `CRON_SECRET` (background jobs and scheduled posts), `SLACK_SIGNING_SECRET` (only for Slack)
- Optional: `CONNECTION_ENC_KEY`, `SCALEWAY_VISION_MODEL`, `MORNING_PING_EMAIL`, `SLACK_WEBHOOK_URL`, `RESEND_API_KEY`

### Database setup (once, in Supabase > SQL Editor)
1. `supabase/migrations/20261202_publishing.sql`
2. `supabase/migrations/20261202_scheduler_timer.sql` (put your `CRON_SECRET` in it first)
