'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  CheckCircle2,
  ShieldCheck,
  Terminal,
  Brain,
  Calendar,
  Sparkles,
  Sun,
  Moon,
  Bell,
  Layers,
} from 'lucide-react'
import { CorticalBrain3D } from '@/components/studio/CorticalBrain3D'

interface BlancLandingPageProps {
  isSignedIn: boolean
}

const HERO_NEURONS = [
  { id: 'n1', label: 'Core Truth', polarity: 'neutral' as const },
  { id: 'n2', label: 'DO Playbook', polarity: 'do' as const },
  { id: 'n3', label: 'Anti-Slop Bans', polarity: 'avoid' as const },
  { id: 'n4', label: 'Verified Products', polarity: 'neutral' as const },
  { id: 'n5', label: '3-Day Radar', polarity: 'trend' as const },
  { id: 'n6', label: 'ICP Triggers', polarity: 'do' as const },
]

export function BlancLandingPage({ isSignedIn }: BlancLandingPageProps) {
  const [theme, setTheme] = useState<'black' | 'white'>('black')
  const [selectedNeuron, setSelectedNeuron] = useState<string>('n2')

  const isBlack = theme === 'black'
  const bg = isBlack ? '#000000' : '#FFFFFF'
  const surface = isBlack ? '#0A0A0A' : '#F6F6F6'
  const border = isBlack ? '#222222' : '#E2E2E2'
  const borderStrong = isBlack ? '#3A3A3A' : '#BDBDBD'
  const ink = isBlack ? '#FFFFFF' : '#000000'
  const muted = isBlack ? '#9A9A9A' : '#555555'

  return (
    <div style={{ backgroundColor: bg, color: ink }} className="min-h-screen transition-colors">
      {/* Sticky Minimal Architectural Header */}
      <header
        className="sticky top-0 z-40 border-b backdrop-blur-md"
        style={{
          borderColor: border,
          backgroundColor: isBlack ? 'rgba(0,0,0,0.88)' : 'rgba(255,255,255,0.9)',
        }}
      >
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="inline-flex items-center gap-2.5 shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/blanc-logo.svg" alt="BLANC" className="w-8 h-8 rounded-lg border" style={{ borderColor: borderStrong }} />
            <span className="text-sm font-semibold tracking-[0.12em] sm:tracking-[0.18em]">BLANC</span>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-xs" style={{ color: muted }}>
            <a href="#problem" className="hover:opacity-80">Why Others Fail</a>
            <a href="#agents" className="hover:opacity-80">Real Agents</a>
            <a href="#workflow" className="hover:opacity-80">How It Works</a>
            <a href="#trust" className="hover:opacity-80">Why Trust BLANC</a>
            <a href="#faq" className="hover:opacity-80">FAQ</a>
            <Link href="/docs" className="hover:opacity-80">Docs</Link>
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'black' ? 'white' : 'black'))}
              aria-label={isBlack ? 'Switch to white' : 'Switch to black'}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-mono"
              style={{ borderColor: borderStrong, backgroundColor: surface }}
            >
              {isBlack ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isBlack ? 'White' : 'Black'}</span>
            </button>

            {isSignedIn ? (
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold"
                style={{ backgroundColor: ink, color: bg }}
              >
                Go to Dashboard <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="px-3.5 py-2 rounded-xl border text-xs font-medium"
                  style={{ borderColor: borderStrong }}
                >
                  Log in
                </Link>
                <Link
                  href="/dashboard"
                  className="whitespace-nowrap inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs font-semibold"
                  style={{ backgroundColor: ink, color: bg }}
                >
                  <span className="sm:hidden">Start</span><span className="hidden sm:inline">Open Dashboard</span> <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-5 sm:px-8">
        {/* HERO SECTION */}
        <section className="py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center border-b" style={{ borderColor: border }}>
          <div className="lg:col-span-7 space-y-6">
            <div
              className="inline-flex items-center gap-2 px-3 py-1 rounded-full border text-[11px] font-mono uppercase tracking-wider"
              style={{ borderColor: borderStrong, backgroundColor: surface, color: muted }}
            >
              <Sparkles className="w-3 h-3" /> Autonomous AI Creative Agency OS
            </div>

            <h1 className="text-4xl sm:text-6xl font-semibold tracking-tight leading-[1.05]">
              Your Autonomous Creative Director. Zero AI Slop.
            </h1>

            <p className="text-base sm:text-lg leading-relaxed max-w-xl" style={{ color: muted }}>
              BLANC researches your market, pitches a 6-slide strategy with real Content Pillars &amp; Buckets, renders agency-grade visuals with your real logo, learns your taste in a 3D Brand Brain, and waits for your approval before anything publishes.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href={isSignedIn ? '/onboarding/v2' : '/login'}
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl text-sm font-semibold"
                style={{ backgroundColor: ink, color: bg }}
              >
                Start Free Brand Kickoff <ArrowRight className="w-4 h-4" />
              </Link>
              <a
                href="#workflow"
                className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl border text-sm font-medium"
                style={{ borderColor: borderStrong, backgroundColor: surface }}
              >
                See How BLANC Works
              </a>
            </div>

            <div className="grid grid-cols-3 gap-4 pt-4 border-t" style={{ borderColor: border }}>
              {[
                ['Zero Auto-Posts', 'Every post needs your explicit click'],
                ['Real Tool Agents', 'Reads Brain, searches web, edits live'],
                ['One Review Inbox', 'See what is waiting in one place'],
              ].map(([t, d]) => (
                <div key={t} className="space-y-0.5">
                  <div className="text-xs font-semibold">{t}</div>
                  <div className="text-[11px]" style={{ color: muted }}>{d}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Live Interactive 3D Brand Brain + Agent Trace Card */}
          <div className="lg:col-span-5 space-y-3">
            <CorticalBrain3D
              items={HERO_NEURONS}
              selectedId={selectedNeuron}
              theme={theme}
              onSelect={(id) => setSelectedNeuron(id)}
            />
            <div
              className="rounded-2xl border p-4 space-y-2 text-xs font-mono"
              style={{ backgroundColor: surface, borderColor: borderStrong }}
            >
              <div className="flex items-center justify-between text-[10px] uppercase tracking-wider" style={{ color: muted }}>
                <span className="inline-flex items-center gap-1.5">
                  <Terminal className="w-3 h-3" /> Example BLANC tool trace
                </span>
                <span className="text-emerald-500">4 tools executed</span>
              </div>
              <div className="space-y-1 text-[11px]">
                <div>1. read_brand_brain -&gt; 6 verified facts, 14 voice rules</div>
                <div>2. search_live_web -&gt; scanned competitor launches</div>
                <div>3. manage_calendar_posts -&gt; updated Dec 03 proof slot</div>
                <div>4. draft_and_qc_post -&gt; checked against your Brain</div>
              </div>
            </div>
          </div>
        </section>

        {/* THE PROBLEM SECTION */}
        <section id="problem" className="py-16 sm:py-20 space-y-8 border-b" style={{ borderColor: border }}>
          <div className="max-w-2xl space-y-2">
            <div className="text-xs font-mono uppercase tracking-widest" style={{ color: muted }}>
              Why AI Marketing Tools Get Cancelled
            </div>
            <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight">
              Founders do not quit AI tools because they are slow. They quit because the output is embarrassing.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[
              {
                num: '01',
                title: 'Generic AI Slop Fatigue',
                body: 'Most tools dump "Elevate your seamless workflow" captions and warped AI text images. By Week 3, editing drafts takes longer than writing from scratch.',
              },
              {
                num: '02',
                title: 'Zero Brand Memory',
                body: 'You correct the same tone mistake on Monday, Wednesday, and Friday. Static prompt wrappers forget your voice the moment you open a new tab.',
              },
              {
                num: '03',
                title: 'Disconnected Copy-Paste Chaos',
                body: 'Writing in one tool, fixing logos in Canva, copying into a scheduler, and praying you remember to log into a dashboard breaks down every single month.',
              },
            ].map((card) => (
              <div
                key={card.num}
                className="rounded-2xl border p-6 space-y-3"
                style={{ backgroundColor: surface, borderColor: border }}
              >
                <div className="text-xs font-mono" style={{ color: muted }}>{card.num}</div>
                <h3 className="text-base font-semibold">{card.title}</h3>
                <p className="text-xs leading-relaxed" style={{ color: muted }}>{card.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* REAL AGENTS SECTION */}
        <section id="agents" className="py-16 sm:py-20 space-y-8 border-b" style={{ borderColor: border }}>
          <div className="max-w-2xl space-y-2">
            <div className="text-xs font-mono uppercase tracking-widest" style={{ color: muted }}>
              Built On Real Tool-Calling Agents
            </div>
            <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight">
              Ask BLANC to change your strategy, add 3 posts, or research competitors. It executes directly.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[
              {
                icon: Terminal,
                title: 'BLANC Creative Director Agent',
                detail: 'Calls live tools to inspect your workspace, rewrite any full strategy slide (e.g. expand 2 ICPs to 3), add or reschedule calendar posts, and verify copy through QC Gate.',
              },
              {
                icon: Brain,
                title: 'Self-Learning 3D Brand Brain',
                detail: 'Separates unlimited verified product facts from tight voice guardrails. Buffers 5 real post edits before proposing 1 clean rule, checks conflicts, and supports 1-click Revert.',
              },
              {
                icon: Layers,
                title: 'Agency-Grade Visual Engine',
                detail: 'Renders pixel-sharp monochrome proof cards, comparison splits, and carousel covers with your real uploaded SVG logo, plus reference-locked photorealistic renders.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-2xl border p-6 space-y-3"
                style={{ backgroundColor: surface, borderColor: borderStrong }}
              >
                <item.icon className="w-5 h-5" />
                <h3 className="text-base font-semibold">{item.title}</h3>
                <p className="text-xs leading-relaxed" style={{ color: muted }}>{item.detail}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 4-STEP AGENCY WORKFLOW */}
        <section id="workflow" className="py-16 sm:py-20 space-y-8 border-b" style={{ borderColor: border }}>
          <div className="max-w-2xl space-y-2">
            <div className="text-xs font-mono uppercase tracking-widest" style={{ color: muted }}>
              How BLANC Runs Your Brand Every Month
            </div>
            <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight">
              Structured like a senior creative agency, without the $3,000/month retainer.
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                step: 'STEP 01',
                icon: Sparkles,
                title: 'Deep Research First',
                desc: 'We study your product, competitors, and buyer triggers before writing a single word. You verify every fact.',
              },
              {
                step: 'STEP 02',
                icon: Layers,
                title: 'Interactive Strategy Deck',
                desc: 'Bring your own strategy or get a 6-slide presentation with clickable Content Pillars, Buckets, and Formats.',
              },
              {
                step: 'STEP 03',
                icon: Calendar,
                title: 'Calendar Squares & Visuals',
                desc: 'Full Mon-Sun calendar grid. Click any square to render crisp branded cards, drop Minor/Major comments, or approve.',
              },
              {
                step: 'STEP 04',
                icon: Bell,
                title: 'Morning Approvals & Publish',
                desc: 'Turn on monthly planning and 3-day market scans if you want them. Review, approve, then publish now or pick a time.',
              },
            ].map((w) => (
              <div
                key={w.step}
                className="rounded-2xl border p-5 space-y-3"
                style={{ backgroundColor: surface, borderColor: border }}
              >
                <div className="flex items-center justify-between text-[11px] font-mono" style={{ color: muted }}>
                  <span>{w.step}</span>
                  <w.icon className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-semibold">{w.title}</h3>
                <p className="text-xs leading-relaxed" style={{ color: muted }}>{w.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* WHY TRUST BLANC + WHO WE ARE */}
        <section id="trust" className="py-16 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-8 border-b" style={{ borderColor: border }}>
          <div className="lg:col-span-5 space-y-3">
            <div className="text-xs font-mono uppercase tracking-widest" style={{ color: muted }}>
              Who We Are &amp; Why Trust Us
            </div>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              Built by operators who got tired of babysitting AI marketing tools.
            </h2>
            <p className="text-xs leading-relaxed" style={{ color: muted }}>
              We built BLANC because real brands cannot afford hallucinated product specs, cheesy LinkedIn bro-etry, or auto-posted mistakes. Every guardrail in BLANC exists to protect founder reputation first.
            </p>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              ['Zero Auto-Approvals', 'Nothing ever publishes without your explicit click in Post Studio or Today & Approvals.'],
              ['Hard Anti-AI-Slop QC Gate', 'Deterministically blocks AI cadence clichés, banned buzzwords, placeholder leaks, and long dashes.'],
              ['Verified Product Anchors', 'Locks your real product names and capabilities into the Brain so copywriters never invent fake features.'],
              ['1-Click Reversible Memory', 'Every Brand Brain rule is visible, conflict-checked, deterministically verified, and reversible in 1 click.'],
            ].map(([title, desc]) => (
              <div
                key={title}
                className="rounded-2xl border p-5 space-y-1.5"
                style={{ backgroundColor: surface, borderColor: border }}
              >
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold">
                  <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" /> {title}
                </div>
                <p className="text-xs leading-relaxed" style={{ color: muted }}>{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="py-16 sm:py-20 space-y-6 border-b" style={{ borderColor: border }}>
          <h2 className="text-2xl font-semibold tracking-tight">Common Questions</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              [
                'What if I already have a content strategy?',
                'During onboarding, BLANC asks if you already have one. Paste it in and choose either "Suggest & Discuss" or "Use Exactly As Given" without rewriting your vision.',
              ],
              [
                'Will BLANC ever post to my LinkedIn or Instagram automatically without permission?',
                'Never. Every post starts unapproved. You review copy and visuals, drop comments if needed, and click Approve before publishing.',
              ],
              [
                'Can my team tag BLANC in Slack or connect Claude via MCP?',
                'Yes. Create a workspace token to connect an MCP client such as Claude, or link a Slack workspace so @blanc mentions become proposals you approve.',
              ],
              [
                'Why do the static visuals look cleaner than normal AI image generators?',
                'BLANC never asks an image model to spell paragraph text or redraw your logo. Typography and proof cards render programmatically with your real SVG/PNG logo, while photo scenes use reference-locked models.',
              ],
            ].map(([q, a]) => (
              <div
                key={q}
                className="rounded-2xl border p-5 space-y-2"
                style={{ backgroundColor: surface, borderColor: border }}
              >
                <div className="text-sm font-semibold">{q}</div>
                <p className="text-xs leading-relaxed" style={{ color: muted }}>{a}</p>
              </div>
            ))}
          </div>
        </section>

        {/* FINAL CTA */}
        <section className="py-20 text-center space-y-5">
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-widest" style={{ color: muted }}>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> Ready In 5 Minutes
          </div>
          <h2 className="text-3xl sm:text-5xl font-semibold tracking-tight max-w-2xl mx-auto">
            Replace AI slop with an autonomous agency brain that actually learns.
          </h2>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              href={isSignedIn ? '/dashboard' : '/login'}
              className="inline-flex items-center gap-2 px-7 py-3.5 rounded-xl text-sm font-semibold"
              style={{ backgroundColor: ink, color: bg }}
            >
              {isSignedIn ? 'Open Your BLANC Workspace' : 'Start Free Brand Kickoff'} <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
          <p className="text-[11px] font-mono pt-4" style={{ color: muted }}>
            BLANC · Autonomous Creative Agency OS · Pitch Black &amp; Pure White
          </p>
          <div className="flex flex-wrap items-center justify-center gap-5 pt-1 text-[11px] font-mono" style={{ color: muted }}>
            <Link href="/docs" className="hover:underline">Docs</Link>
            <Link href="/privacy" className="hover:underline">Privacy Policy</Link>
            <Link href="/terms" className="hover:underline">Terms of Service</Link>
            <Link href="/data-deletion" className="hover:underline">Data Deletion</Link>
          </div>
        </section>
      </main>
    </div>
  )
}
