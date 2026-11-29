import type { Metadata } from 'next'
import Link from 'next/link'
import Image from 'next/image'

export const metadata: Metadata = {
  title: 'Documentation & Architecture | BLANC',
  description:
    'Plain-English documentation covering how BLANC works, programming languages, infrastructure, open-source AI models, agents, visual engine, connectors, and security.',
}

export default function DocsPage() {
  return (
    <div className="min-h-screen bg-black text-white">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-white/15 bg-black/90 backdrop-blur px-6 py-4">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <Image
              src="/blanc-logo.svg"
              alt="BLANC"
              width={28}
              height={28}
              className="rounded-md border border-white/15"
            />
            <span className="text-sm font-semibold tracking-[0.18em] uppercase">BLANC</span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-full border border-white/20 text-white/60">
              Docs &amp; Architecture
            </span>
          </Link>

          <nav className="flex flex-wrap items-center gap-4 text-xs text-white/70">
            <a href="#workflow" className="hover:text-white">How It Works</a>
            <a href="#stack" className="hover:text-white">Tech Stack</a>
            <a href="#ai-models" className="hover:text-white">Open AI Models</a>
            <a href="#agents" className="hover:text-white">Agents</a>
            <a href="#images" className="hover:text-white">Images</a>
            <a href="#connectors" className="hover:text-white">Connectors</a>
            <Link
              href="/dashboard"
              className="px-3.5 py-1.5 rounded-lg bg-white text-black font-semibold hover:opacity-90"
            >
              Open Workspace
            </Link>
          </nav>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-14 space-y-16">
        {/* Hero */}
        <section className="space-y-4 border-b border-white/15 pb-12">
          <div className="text-xs font-mono uppercase tracking-[0.2em] text-white/50">
            Founder &amp; Operator Reference
          </div>
          <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight leading-tight max-w-3xl">
            Everything happening under the hood of BLANC, explained in plain English.
          </h1>
          <p className="text-sm sm:text-base text-white/65 max-w-2xl leading-relaxed">
            This guide explains what programming languages, cloud infrastructure, database tables, open-source AI models,
            autonomous agents, presentation tools, and social publishing APIs power BLANC today.
          </p>
        </section>

        {/* 01. How BLANC Works */}
        <section id="workflow" className="space-y-6 border-b border-white/15 pb-14">
          <div className="space-y-1">
            <div className="text-xs font-mono text-white/45">01 / END-TO-END WORKFLOW</div>
            <h2 className="text-2xl font-semibold tracking-tight">How BLANC Runs Your Brand</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                step: 'STEP 01',
                title: 'Guided Brand Kickoff',
                body: 'You enter your brand URL, sector, and product details. BLANC researches your market and lets you verify every fact before saving to Supabase.',
              },
              {
                step: 'STEP 02',
                title: 'Strategy Presentation',
                body: 'Bring your own strategy or generate a 6-slide Strategy Deck with selectable Content Pillars and Buckets. Export anytime to PPTX, PDF, or Google Slides.',
              },
              {
                step: 'STEP 03',
                title: 'Logo, Visual Kit & Calendar',
                body: 'Upload your real logo and visual references. Planner sequences Calendar Squares across Mon-Sun with zero auto-approvals.',
              },
              {
                step: 'STEP 04',
                title: 'Approve & Publish Live',
                body: 'Inspect any post, drop Minor or Major comments, render crisp branded visuals, approve with 1 click, and publish directly to LinkedIn and Meta.',
              },
            ].map((item) => (
              <div key={item.step} className="rounded-2xl border border-white/15 bg-[#0A0A0A] p-5 space-y-2">
                <div className="text-[11px] font-mono text-emerald-400">{item.step}</div>
                <div className="text-sm font-semibold">{item.title}</div>
                <p className="text-xs text-white/65 leading-relaxed">{item.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 02. Tech Stack & Infrastructure */}
        <section id="stack" className="space-y-6 border-b border-white/15 pb-14">
          <div className="space-y-1">
            <div className="text-xs font-mono text-white/45">02 / LANGUAGES &amp; INFRASTRUCTURE</div>
            <h2 className="text-2xl font-semibold tracking-tight">Exact Tech Stack Behind BLANC</h2>
            <p className="text-sm text-white/65 max-w-2xl">
              BLANC is a single full-stack TypeScript codebase. No fragmented microservices, no external glue tools required.
            </p>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-white/15 bg-[#0A0A0A]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/15 text-white/50 font-mono uppercase">
                <tr>
                  <th className="px-5 py-3.5">Layer</th>
                  <th className="px-5 py-3.5">Technology</th>
                  <th className="px-5 py-3.5">What It Does</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10 text-white/80">
                <tr>
                  <td className="px-5 py-3.5 font-semibold text-white">Language</td>
                  <td className="px-5 py-3.5 font-mono">TypeScript (strict mode)</td>
                  <td className="px-5 py-3.5">Powers both the browser UI and all backend API routes + Server Actions.</td>
                </tr>
                <tr>
                  <td className="px-5 py-3.5 font-semibold text-white">Web Framework</td>
                  <td className="px-5 py-3.5 font-mono">Next.js 16 (App Router) + React 19</td>
                  <td className="px-5 py-3.5">Renders pages, handles Server Actions, API webhooks, OAuth callbacks, and cron routes.</td>
                </tr>
                <tr>
                  <td className="px-5 py-3.5 font-semibold text-white">Styling &amp; 3D Brain</td>
                  <td className="px-5 py-3.5 font-mono">Tailwind CSS + HTML5 Canvas 3D</td>
                  <td className="px-5 py-3.5">Monochrome Pitch Black / Pure White UI plus the interactive 3D Volumetric Cortical Brand Brain.</td>
                </tr>
                <tr>
                  <td className="px-5 py-3.5 font-semibold text-white">Database &amp; Auth</td>
                  <td className="px-5 py-3.5 font-mono">Supabase (PostgreSQL + Auth + RLS)</td>
                  <td className="px-5 py-3.5">Stores user accounts, workspaces, brands, versioned brand_documents, beliefs (Brand Brain), and audit change logs with strict Row-Level Security.</td>
                </tr>
                <tr>
                  <td className="px-5 py-3.5 font-semibold text-white">Local Cache &amp; Sync</td>
                  <td className="px-5 py-3.5 font-mono">Zustand + IndexedDB (idb-keyval)</td>
                  <td className="px-5 py-3.5">Instant local responsiveness paired with automatic self-healing cloud sync to Supabase Postgres.</td>
                </tr>
                <tr>
                  <td className="px-5 py-3.5 font-semibold text-white">Hosting &amp; Cron</td>
                  <td className="px-5 py-3.5 font-mono">Vercel Serverless + GitHub Actions CI</td>
                  <td className="px-5 py-3.5">Auto-deploys every verified commit on main and executes scheduled radar/ping routes.</td>
                </tr>
                <tr>
                  <td className="px-5 py-3.5 font-semibold text-white">Presentations Engine</td>
                  <td className="px-5 py-3.5 font-mono">OpenXML PresentationML (JSZip) + jsPDF</td>
                  <td className="px-5 py-3.5">Builds native editable 16:9 .pptx decks, vector PDFs, and Google Slides imports right in the browser.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* 03. Open-Source AI Models */}
        <section id="ai-models" className="space-y-6 border-b border-white/15 pb-14">
          <div className="space-y-1">
            <div className="text-xs font-mono text-white/45">03 / AI MODEL ARCHITECTURE</div>
            <h2 className="text-2xl font-semibold tracking-tight">Open-Source First (Zero Closed-Model Lock-In)</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-6 space-y-3">
              <div className="text-xs font-mono uppercase tracking-wider text-emerald-400">Active Default Mode</div>
              <h3 className="text-base font-semibold">Open-Weight Models via Scaleway Generative APIs</h3>
              <p className="text-xs text-white/75 leading-relaxed">
                BLANC runs strictly on open-source text and reasoning models (Qwen3-235B, Llama 3.3 70B, DeepSeek,
                Mistral Small) hosted on EU Zero-Data-Retention Scaleway infrastructure. Claude and ChatGPT are disabled
                by default so testing and operations never burn expensive closed-source API spend.
              </p>
              <div className="text-[11px] font-mono text-white/60 pt-2 border-t border-white/10">
                Required env var: SCALEWAY_API_KEY (with GenerativeApisModelAccess IAM policy)
              </div>
            </div>

            <div className="rounded-2xl border border-white/15 bg-[#0A0A0A] p-6 space-y-3">
              <div className="text-xs font-mono uppercase tracking-wider text-white/50">Future SaaS Roadmap</div>
              <h3 className="text-base font-semibold">Per-User Model Picker &amp; Usage Metering</h3>
              <p className="text-xs text-white/75 leading-relaxed">
                Because all agent calls go through one unified OpenAI-compatible provider layer, BLANC can later expose
                a workspace model selector (Open-Source Included vs. Claude / GPT Pro add-on) where each customer only
                pays for the exact model tier they choose.
              </p>
              <div className="text-[11px] font-mono text-white/60 pt-2 border-t border-white/10">
                Deterministic Anti-Slop QC Gate enforces quality regardless of model choice.
              </div>
            </div>
          </div>
        </section>

        {/* 04. Agent Roster */}
        <section id="agents" className="space-y-6 border-b border-white/15 pb-14">
          <div className="space-y-1">
            <div className="text-xs font-mono text-white/45">04 / AUTONOMOUS AGENTS</div>
            <h2 className="text-2xl font-semibold tracking-tight">Real Tool-Calling Agents (Not Prompt Wrappers)</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              {
                name: 'BLANC Creative Director',
                role: '9 live executable tools',
                body: 'Reads your Brand Brain, searches the live web, edits full Strategy slides (e.g. expanding 2 ICPs to 3), adds/updates Calendar posts, drafts QC-verified copy, audits brain health, and builds full custom presentations.',
              },
              {
                name: 'Presentation Director Agent',
                role: '7 visual slide layouts + Craft Audit',
                body: 'Architects agency-grade decks (Cover, Stat Grid, Comparison Split, Pillar Bars, Process Timeline, Spotlight Quote, Action Roadmap), scores every slide out of 10, and exports to PPTX, PDF, or Google Slides.',
              },
              {
                name: 'Brand Brain Curator',
                role: 'Structured memory & conflict guard',
                body: 'Separates unlimited verified product facts from tight voice rules. Buffers 5 real post edits before proposing 1 clean rule, checks conflicts, suppresses rejected rules, and supports 1-click Revert.',
              },
              {
                name: 'Planner Specialist',
                role: 'Calendar sequencing',
                body: 'Maps your selected Content Pillars and Buckets onto real Mon-Sun calendar dates without auto-approving a single post.',
              },
              {
                name: 'Copywriter & Art Director',
                role: 'Post Workbench execution',
                body: 'Writes platform-native hooks and captions anchored to verified products while wiring your logo and visual references into crisp monochrome layouts.',
              },
              {
                name: 'Deterministic QC Gate',
                role: 'Hard rule enforcement',
                body: 'Programmatically blocks AI cadence clichés, banned buzzwords, placeholder leaks, unverified claims, and long dashes before anything reaches your inbox.',
              },
            ].map((agent) => (
              <div key={agent.name} className="rounded-2xl border border-white/15 bg-[#0A0A0A] p-5 space-y-2">
                <div className="text-sm font-semibold">{agent.name}</div>
                <div className="text-[11px] font-mono text-emerald-400">{agent.role}</div>
                <p className="text-xs text-white/65 leading-relaxed">{agent.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 05. Visual & Image Pipeline */}
        <section id="images" className="space-y-6 border-b border-white/15 pb-14">
          <div className="space-y-1">
            <div className="text-xs font-mono text-white/45">05 / IMAGE &amp; VISUAL PIPELINE</div>
            <h2 className="text-2xl font-semibold tracking-tight">Where We Are on Visuals &amp; Images</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-6 space-y-2.5">
              <div className="text-[11px] font-mono uppercase text-emerald-400">Layer 1: Live Now ($0 API Cost)</div>
              <h3 className="text-base font-semibold">Programmatic Agency-Grade Visual Engine</h3>
              <p className="text-xs text-white/75 leading-relaxed">
                For text-heavy LinkedIn and Instagram graphics (Editorial Proof Cards, Comparison Splits, Carousel
                Covers, Metric Receipts), BLANC renders pixel-sharp SVG graphics programmatically with your real
                uploaded logo. Zero garbled AI spelling, zero distorted logos, instant generation.
              </p>
            </div>

            <div className="rounded-2xl border border-white/15 bg-[#0A0A0A] p-6 space-y-2.5">
              <div className="text-[11px] font-mono uppercase text-amber-400">Layer 2: Open-Source Photorealistic Option</div>
              <h3 className="text-base font-semibold">Photorealistic AI Scenes (FLUX.1 / Open Weights)</h3>
              <p className="text-xs text-white/75 leading-relaxed">
                Scaleway Generative APIs currently hosts text/reasoning models and does not host text-to-image models.
                For photorealistic product photography, our existing /api/generate-image route can be switched from
                OpenAI Image to open-weight FLUX.1 Schnell / FLUX.1 Kontext via Together AI, Fal.ai, or Replicate as
                soon as you choose your preferred image host.
              </p>
            </div>
          </div>
        </section>

        {/* 06. Live Connectors & APIs */}
        <section id="connectors" className="space-y-6 border-b border-white/15 pb-14">
          <div className="space-y-1">
            <div className="text-xs font-mono text-white/45">06 / LIVE PUBLISHING &amp; PROTOCOLS</div>
            <h2 className="text-2xl font-semibold tracking-tight">Connected Platforms &amp; APIs</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            {[
              {
                name: 'LinkedIn OAuth 2.0 + Versioned /rest/posts',
                status: 'Live (Public Self-Serve)',
                detail: 'Connects any LinkedIn profile via OpenID Connect + w_member_social and publishes directly to LinkedIn Posts API (Linkedin-Version: 202611).',
              },
              {
                name: 'Meta Unified Login (Instagram & Facebook Pages)',
                status: 'Live (App Roles / Ready for App Review)',
                detail: 'System-user OAuth flow with /privacy, /terms, /data-deletion, and HMAC-verified deletion callback ready for public Meta App Review.',
              },
              {
                name: 'Native BLANC MCP Server (/api/mcp)',
                status: 'Live (JSON-RPC 2.0)',
                detail: 'Streamable HTTP MCP server letting external AI clients inspect your Brand Brain, review posts, and queue approvals.',
              },
              {
                name: 'Slack @blanc Events Webhook (/api/webhooks/slack)',
                status: 'Live (HMAC Verified)',
                detail: 'Captures team @blanc mentions in Slack, verifies HMAC signatures, deduplicates retries, and queues Brand Brain proposals.',
              },
            ].map((c) => (
              <div key={c.name} className="rounded-2xl border border-white/15 bg-[#0A0A0A] p-5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-white">{c.name}</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full border border-emerald-500/40 text-emerald-400">
                    {c.status}
                  </span>
                </div>
                <p className="text-white/65 leading-relaxed">{c.detail}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 07. Quality & Governance */}
        <section className="space-y-4">
          <div className="text-xs font-mono text-white/45">07 / SECURITY &amp; PRE-DEPLOY GATES</div>
          <h2 className="text-2xl font-semibold tracking-tight">Automated Quality Enforcement</h2>
          <p className="text-sm text-white/65 leading-relaxed max-w-3xl">
            Every code push runs an automatic Git pre-push gate plus GitHub Actions CI verifying TypeScript types,
            ESLint rules, 44 Supabase Row-Level Security database tests, dynamic hygiene checks across all active files
            (zero long dashes, zero legacy naming, USD pricing), PPTX archive generation tests, and a full Next.js
            production build before Vercel deploys.
          </p>
        </section>

        <footer className="pt-8 border-t border-white/15 flex flex-wrap items-center justify-between gap-4 text-xs font-mono text-white/50">
          <span>BLANC · Autonomous Creative Agency OS</span>
          <div className="flex items-center gap-5">
            <Link href="/" className="hover:text-white">Home</Link>
            <Link href="/dashboard" className="hover:text-white">Workspace</Link>
            <Link href="/privacy" className="hover:text-white">Privacy</Link>
            <Link href="/terms" className="hover:text-white">Terms</Link>
          </div>
        </footer>
      </main>
    </div>
  )
}
