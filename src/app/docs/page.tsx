import type { Metadata } from 'next'
import Link from 'next/link'
import Image from 'next/image'

export const metadata: Metadata = {
  title: 'Documentation & Architecture | BLANC',
  description:
    'Plain-English architecture guide covering where BLANC is hosted, the shared open-source agent runtime, the 5 core specialists, the 2-stage calendar workflow, Clean-Room Brain Import, and live connectors.',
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
            <a href="#workflow" className="hover:text-white">2-Stage Flow</a>
            <a href="#hosting" className="hover:text-white">4-Building Map</a>
            <a href="#agents" className="hover:text-white">5 Specialists</a>
            <a href="#brain" className="hover:text-white">Brand Brain</a>
            <a href="#images" className="hover:text-white">Visuals &amp; Reels</a>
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
            Founder &amp; Marketer Architecture Reference
          </div>
          <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight leading-tight max-w-3xl">
            How BLANC runs your agency under the hood, explained in plain English.
          </h1>
          <p className="text-sm sm:text-base text-white/65 max-w-2xl leading-relaxed">
            No buzzwords and no inflated claims. This page documents the exact 4 cloud buildings where BLANC runs,
            the 1 Shared Open-Source Runtime powering our 5 Core Specialists, what is a real tool-calling agent versus
            fast deterministic code, and how your 3D Brand Brain stays clean and sharp.
          </p>
        </section>

        {/* 01. Clean 2-Stage Workflow & Brain Import */}
        <section id="workflow" className="space-y-6 border-b border-white/15 pb-14">
          <div className="space-y-1">
            <div className="text-xs font-mono text-white/45">01 / CLEAN 2-STAGE OPERATING FLOW</div>
            <h2 className="text-2xl font-semibold tracking-tight">How You Work With BLANC Every Month</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                step: 'STEP 01',
                title: 'Clean-Room Brain Import',
                body: 'Copy our 1-click ChatGPT/Claude export prompt or upload a .md file. Review every extracted fact with explicit Yes/No switches and answer sharp MCQ/short questions so zero gibberish pollutes your 3D Brand Brain.',
              },
              {
                step: 'STEP 02',
                title: 'Strategy & Visual Kit',
                body: 'Bring your own strategy or generate a 6-slide Strategy Deck (exportable to PPTX, Vector PDF, or Google Slides) and upload your real logo and visual references.',
              },
              {
                step: 'STEP 03',
                title: 'Stage 1: Calendar Approval',
                body: 'Review clean Mon-Sun calendar squares (Platform, Format, Pillar/Bucket, Title). Click any square for a crisp 2-line concept, edit directly, chat with BLANC pre-loaded with that slot, or preview 1 draft before locking.',
              },
              {
                step: 'STEP 04',
                title: 'Stage 2: 3-Tier Visual Studio',
                body: 'Produce every slot with our 3-Tier Visual Studio (Tier 1 Bespoke Code-Rendered HTML/CSS/SVG + 2x PNG export, Tier 2 fal.ai 4-Engine Router, Tier 3 Hybrid Real Photo + Code Overlay) alongside a calm 1-row Verification Bar and clean Outer Caption.',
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

        {/* 02. The 4 Buildings Where BLANC Runs */}
        <section id="hosting" className="space-y-6 border-b border-white/15 pb-14">
          <div className="space-y-1">
            <div className="text-xs font-mono text-white/45">02 / HOSTING &amp; SHARED RUNTIME</div>
            <h2 className="text-2xl font-semibold tracking-tight">The 4 Cloud Buildings That Run BLANC</h2>
            <p className="text-sm text-white/65 max-w-2xl">
              BLANC is not 5 separate servers stitched together. It is one clean TypeScript codebase operating across
              4 specialized cloud buildings.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              {
                tag: 'BUILDING 1 · SOURCE VAULT',
                name: 'GitHub',
                role: 'Stores every line of code, agent rules, and automated QA checks.',
                detail: 'Every push to main is checked by ESLint, TypeScript strict mode, 65 database security tests, and build verification before going live.',
              },
              {
                tag: 'BUILDING 2 · OFFICE & RUNTIME',
                name: 'Vercel Serverless',
                role: 'Hosts the BLANC web app, API endpoints, OAuth callbacks, and scheduled crons.',
                detail: 'Runs our 1 Shared Specialist Runtime (src/lib/agent-runtime.ts) so every specialist wakes up on demand in milliseconds and costs $0 when idle.',
              },
              {
                tag: 'BUILDING 3 · OPEN-SOURCE AI ENGINE',
                name: 'Scaleway Generative APIs (EU)',
                role: 'Provides the raw open-weight AI reasoning models (Qwen3-235B, Llama 3.3 70B, DeepSeek, Mistral Small).',
                detail: 'Strictly Open-Source Only by default (Zero Data Retention in Europe). Claude and ChatGPT are disabled by default so you never burn closed-model token bills.',
              },
              {
                tag: 'BUILDING 4 · MEMORY VAULT',
                name: 'Supabase (PostgreSQL + Auth + RLS)',
                role: 'Stores accounts, workspaces, brands, calendars, 3D Brand Brain memories, and audit history.',
                detail: 'Protected by strict Row-Level Security so no workspace can ever see another brand or memory.',
              },
            ].map((b) => (
              <div key={b.name} className="rounded-2xl border border-white/15 bg-[#0A0A0A] p-5 space-y-2">
                <div className="text-[10px] font-mono text-emerald-400 uppercase tracking-wider">{b.tag}</div>
                <div className="text-base font-semibold">{b.name}</div>
                <div className="text-xs text-white/85">{b.role}</div>
                <p className="text-xs text-white/60 leading-relaxed">{b.detail}</p>
              </div>
            ))}
          </div>

          {/* Plain English: Shared Runtime + Tool-Calling vs Proactive */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-white/15 bg-[#070707] p-5 space-y-2">
              <div className="text-[11px] font-mono uppercase text-white/50">Plain English: What Is a Shared Runtime?</div>
              <p className="text-xs text-white/75 leading-relaxed">
                Think of a kitchen with 1 high-end commercial oven and 5 specialist recipe binders. Instead of paying
                for 5 separate kitchens that break independently, all 5 BLANC specialists share 1 rock-solid runtime
                engine (<code className="text-white">agent-runtime.ts</code>) that handles open-source Scaleway calls,
                scoped Brand Brain injection, tool calling, JSON validation, and zero-dash hygiene.
              </p>
            </div>
            <div className="rounded-2xl border border-white/15 bg-[#070707] p-5 space-y-2">
              <div className="text-[11px] font-mono uppercase text-white/50">Tool-Calling Agent vs. Proactive Agent</div>
              <p className="text-xs text-white/75 leading-relaxed">
                A <strong>Tool-Calling Agent</strong> decides on its own which real tools to invoke (web search,
                Brain read, calendar edit, deck builder) across multiple reasoning loops until the job is solved. A{' '}
                <strong>Proactive Agent</strong> adds a heartbeat trigger (like our Growth &amp; Social Intelligence
                Agent running on a schedule and escalating urgent moments straight to BLANC without waiting to be asked).
              </p>
            </div>
          </div>
        </section>

        {/* 03. Hub-and-Spoke 5-Specialist Roster */}
        <section id="agents" className="space-y-6 border-b border-white/15 pb-14">
          <div className="space-y-1">
            <div className="text-xs font-mono text-white/45">03 / HUB-AND-SPOKE AGENT ARCHITECTURE</div>
            <h2 className="text-2xl font-semibold tracking-tight">1 Supervisor + 5 Core Specialists + 2 Code Engines</h2>
            <p className="text-sm text-white/65 max-w-2xl">
              Specialists NEVER talk directly to you and NEVER rewrite your Brand Brain behind your back. Every
              specialist reports strictly to BLANC, and BLANC brings clean, verified options to you.
            </p>
          </div>

          <pre className="rounded-2xl border border-white/15 bg-[#070707] p-5 text-[11px] sm:text-xs font-mono text-white/80 overflow-x-auto leading-relaxed">
{`                           [ YOU (FOUNDER / MARKETER) ]
                                        |
                                        v
                     +-------------------------------------+
                     |   BLANC (Creative Director Hub)     |
                     |   10 Live Tools · Only Brain Writer |
                     +------------------+------------------+
                                        |
        +---------------+---------------+---------------+---------------+
        v               v               v               v               v
 [1. Growth &      [2. Calendar    [3. Copy &      [4. Visual &    [5. Community &
  Social Intel]     Strategist]     Narrative]      Reel Director]  Engagement]
  Multi-step tool   Stage 1 grid    Static inner,   Layouts +       Reply drafts +
  loop + retro +    & 2-line        Carousel 1-5,   1-Page Reel     buyer objection
  urgent alerts     concepts        Outer Caption   Shoot Sheets    mining
        |               |               |               |               |
        +---------------+---------------+---------------+---------------+
                                        |
                                        v
            [ Shared Open-Source Scaleway Runtime + Deterministic QC Gate ]
            [ Read-Only Scoped Slice of Your 3D Brand Brain (Supabase)    ]`}
          </pre>

          <div className="overflow-x-auto rounded-2xl border border-white/15 bg-[#0A0A0A]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/15 text-white/50 font-mono uppercase">
                <tr>
                  <th className="px-4 py-3">Unit</th>
                  <th className="px-4 py-3">True Type</th>
                  <th className="px-4 py-3">Exact Job</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10 text-white/80">
                <tr>
                  <td className="px-4 py-3 font-semibold text-white">BLANC Creative Director</td>
                  <td className="px-4 py-3 font-mono text-emerald-400">Multi-Step Tool Agent (10 Tools)</td>
                  <td className="px-4 py-3">Your single front-door partner. Dispatches specialists, edits Strategy &amp; Calendar, proposes Brand Brain memories, and surfaces urgent escalations.</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-white">1. Growth &amp; Social Intelligence</td>
                  <td className="px-4 py-3 font-mono text-emerald-400">Multi-Step Tool Agent + Proactive</td>
                  <td className="px-4 py-3">Runs live web/competitor/Reel search + previous-month retrospective, applies a strict 2-question relevance filter, returns verified URLs only, and immediately escalates urgent moments to BLANC.</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-white">2. Calendar &amp; Campaign Strategist</td>
                  <td className="px-4 py-3 font-mono text-sky-400">Scoped Specialist (Open-Source)</td>
                  <td className="px-4 py-3">Builds Stage 1 Mon-Sun calendars balancing your Content Pillars, Buckets, platforms, and crisp 2-line concepts with zero auto-approvals.</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-white">3. Copy &amp; Narrative Specialist</td>
                  <td className="px-4 py-3 font-mono text-sky-400">Scoped Specialist (Open-Source)</td>
                  <td className="px-4 py-3">Produces Stage 2 short Static Inner Copy, Carousel Slide 1 to 5 text, and ONE clean platform-native Outer Caption anchored to verified products.</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-white">4. Visual &amp; Reel Director</td>
                  <td className="px-4 py-3 font-mono text-sky-400">Scoped Specialist (Open-Source)</td>
                  <td className="px-4 py-3">Selects editorial graphic layouts and writes 1-Page Reel Shoot &amp; Edit Sheets (shot list, lighting, framing, editing pace, audio direction, verified references only).</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-white">5. Community &amp; Engagement</td>
                  <td className="px-4 py-3 font-mono text-sky-400">Scoped Specialist (Open-Source)</td>
                  <td className="px-4 py-3">Drafts sharp on-brand comment replies and mines recurring buyer objections to feed back to BLANC for next month&apos;s posts.</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-white">Presentation Director (On-Demand)</td>
                  <td className="px-4 py-3 font-mono text-sky-400">Scoped Specialist (Open-Source)</td>
                  <td className="px-4 py-3">Called on demand by BLANC to build agency-grade 16:9 decks across 7 visual layouts, score every slide, and export to PPTX, Vector PDF, or Google Slides.</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-white">2-Layer Verification &amp; QC Gate</td>
                  <td className="px-4 py-3 font-mono text-amber-400">0ms Code Gate + Adversarial Verifier</td>
                  <td className="px-4 py-3">Layer 1 deterministically blocks placeholders, long dashes, impossible formats, banned hashtags, and skipped claims in 0ms. Layer 2 runs an adversarial open-source Claim Bank &amp; Guardrail auditor that blocks publish-ready approval on unverified stats, invented testimonials, or guardrail breaches.</td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-white">Visual &amp; Deck Printer</td>
                  <td className="px-4 py-3 font-mono text-amber-400">Deterministic Code Engine (0ms)</td>
                  <td className="px-4 py-3">Renders crisp SVG graphics with your real uploaded logo and exports native OpenXML PPTX and jsPDF files directly with zero API cost.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* 04. Scoped Brand Brain & 3-Filter Self-Learning */}
        <section id="brain" className="space-y-6 border-b border-white/15 pb-14">
          <div className="space-y-1">
            <div className="text-xs font-mono text-white/45">04 / 3D BRAND BRAIN &amp; MEMORY HYGIENE</div>
            <h2 className="text-2xl font-semibold tracking-tight">Zero Garbage In, Scoped Memory Out</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-5 space-y-2">
              <div className="text-[11px] font-mono uppercase text-emerald-400">Clean-Room Import</div>
              <div className="text-sm font-semibold">ChatGPT / Claude / Markdown Gate</div>
              <p className="text-xs text-white/70 leading-relaxed">
                Imports open in a distraction-free Pitch Black window. Every extracted fact gets an explicit Yes/No
                switch plus targeted MCQ/short/long clarifying questions before a single memory touches your Brain.
              </p>
            </div>
            <div className="rounded-2xl border border-white/15 bg-[#0A0A0A] p-5 space-y-2">
              <div className="text-[11px] font-mono uppercase text-white/50">Read-Only Scoped Slices</div>
              <div className="text-sm font-semibold">Universal Core + Task Slice</div>
              <p className="text-xs text-white/70 leading-relaxed">
                Every specialist receives your compact Universal Brand Core (~300 tokens: North Star, verified
                products, hard bans) plus ONLY the slice needed for that task. Only BLANC can propose memory writes.
              </p>
            </div>
            <div className="rounded-2xl border border-white/15 bg-[#0A0A0A] p-5 space-y-2">
              <div className="text-[11px] font-mono uppercase text-white/50">3-Filter Self-Learning</div>
              <div className="text-sm font-semibold">Learns Your Taste Without Noise</div>
              <p className="text-xs text-white/70 leading-relaxed">
                BLANC buffers 5 real post edits, extracts at most 1 repeatable rule, checks for conflicts against
                existing rules, suppresses previously rejected ideas, and always waits for your 1-click approval.
              </p>
            </div>
          </div>
        </section>

        {/* 05. Visuals & Reel References */}
        <section id="images" className="space-y-6 border-b border-white/15 pb-14">
          <div className="space-y-1">
            <div className="text-xs font-mono text-white/45">05 / VISUALS &amp; VERIFIED REEL REFERENCES</div>
            <h2 className="text-2xl font-semibold tracking-tight">Crisp Graphics &amp; Zero Hallucinated Links</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-6 space-y-2.5">
              <div className="text-[11px] font-mono uppercase text-emerald-400">Live Now ($0 API Cost)</div>
              <h3 className="text-base font-semibold">Programmatic Editorial Graphics + Verified Reel Sheets</h3>
              <p className="text-xs text-white/75 leading-relaxed">
                Static posts and Carousel slides 1 to 5 render programmatically with your real uploaded logo and zero
                garbled AI typography. For Reels, BLANC builds a crisp 1-Page Shoot &amp; Edit Sheet and enforces a
                strict zero-fabrication rule: reference URLs are ONLY shown when returned by live search or saved by you.
              </p>
            </div>

            <div className="rounded-2xl border border-white/15 bg-[#0A0A0A] p-6 space-y-2.5">
              <div className="text-[11px] font-mono uppercase text-amber-400">Optional Add-On</div>
              <h3 className="text-base font-semibold">Open-Weight Photorealistic Image Layer (FLUX.1)</h3>
              <p className="text-xs text-white/75 leading-relaxed">
                Scaleway Generative APIs currently focuses on open-weight text and reasoning models. Whenever you want
                photorealistic AI product scenes, our /api/generate-image route can connect directly to open-weight
                FLUX.1 Schnell / Kontext via Fal.ai, Together AI, or Replicate.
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
                status: 'Live',
                detail: 'Connects any LinkedIn profile via OpenID Connect + w_member_social and publishes directly to LinkedIn Posts API (Linkedin-Version: 202611).',
              },
              {
                name: 'Meta Unified Login (Instagram & Facebook Pages)',
                status: 'Live for invited testers until Meta App Review',
                detail: 'System-user OAuth flow with /privacy, /terms, /data-deletion, and HMAC-verified deletion callback ready for public Meta App Review.',
              },
              {
                name: 'Native BLANC MCP Server (/api/mcp)',
                status: 'Live with a workspace token',
                detail: 'Lets an AI client read the brains and calendars of one workspace, propose rules, comment, and approve posts that passed their check.',
              },
              {
                name: 'Slack @blanc Events Webhook (/api/webhooks/slack)',
                status: 'Available once your Slack app is set up',
                detail: 'Turns @blanc mentions into Brand Brain proposals. Every request is signature checked, and a person approves each one.',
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

        {/* Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-4 text-xs text-white/45 pb-8">
          <span>BLANC Autonomous Creative Agency OS</span>
          <div className="flex items-center gap-4">
            <Link href="/privacy" className="hover:text-white">Privacy</Link>
            <Link href="/terms" className="hover:text-white">Terms</Link>
            <Link href="/data-deletion" className="hover:text-white">Data Deletion</Link>
            <Link href="/" className="hover:text-white">Home</Link>
          </div>
        </footer>
      </main>
    </div>
  )
}
