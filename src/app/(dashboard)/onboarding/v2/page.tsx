'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  ArrowRight,
  UploadCloud,
  CheckCircle2,
  Loader2,
  FileText,
  Sparkles,
  Clock,
  Send,
} from 'lucide-react'
import { useBrandStore, type BrandInfo } from '@/stores/brand'
import {
  startBrandDeepResearch,
  pollDeepResearch,
  synthesizeResearchReport,
  researchBrand,
  type BrandResearch,
} from '@/actions/research'
import { extractFromMultipleSources } from '@/actions/productExtractor'
import { commitVerifiedResearch, chatWithNiks } from '@/actions/agencySuite'
import { detectSectorCartridge } from '@/lib/sector-cartridges'
import type { AgencyTask } from '@/lib/task-lifecycle'

type OnboardingStep = 'preflight' | 'drop' | 'researching' | 'review'

export default function GuidedOnboardingV2Page() {
  const router = useRouter()
  const {
    createBrand,
    setResearchData,
    setResearchVerified,
    setAgencyTasks,
    appendNiksMessage,
    completeOnboarding,
  } = useBrandStore()

  const [step, setStep] = useState<OnboardingStep>('preflight')
  const [brandName, setBrandName] = useState('')
  const [website, setWebsite] = useState('')
  const [industry, setIndustry] = useState('')
  const [instagramHandle, setInstagramHandle] = useState('')
  const [goal, setGoal] = useState('')
  const [deckFiles, setDeckFiles] = useState<File[]>([])
  const [deckNotes, setDeckNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  // Research state
  const [progressStage, setProgressStage] = useState(0)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [dossier, setDossier] = useState<BrandResearch | null>(null)
  const [createdBrandId, setCreatedBrandId] = useState<string | null>(null)
  const [committing, setCommitting] = useState(false)

  // Research-review chat with NIKS
  const [reviewChat, setReviewChat] = useState<{ role: 'user' | 'niks'; text: string }[]>([
    {
      role: 'niks',
      text: "Here's what I uncovered about your brand, products, competitors, and audience. Fix anything directly in the cards on the right — or just tell me here what's wrong before we lock it into the Brand Brain.",
    },
  ])
  const [chatInput, setChatInput] = useState('')
  const [chatLoading, setChatLoading] = useState(false)

  const timerRef = useRef<NodeJS.Timeout | null>(null)
  const cancelledRef = useRef(false)

  useEffect(() => {
    return () => {
      cancelledRef.current = true
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [])

  const cartridge = useMemo(
    () => detectSectorCartridge(industry || dossier?.industry, goal || dossier?.summary),
    [industry, goal, dossier?.industry, dossier?.summary]
  )

  const handleStartResearch = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!brandName.trim() && !website.trim()) {
      setError('Enter your brand name or website URL so we can research accurately.')
      return
    }
    setError(null)
    setStep('researching')
    setProgressStage(0)
    setElapsedSec(0)
    cancelledRef.current = false

    timerRef.current = setInterval(() => {
      setElapsedSec((s) => s + 1)
    }, 1000)

    try {
      // 1. Parse uploaded brand deck / docs if provided
      let extractedDeckContext = ''
      let extractedProducts: string[] = []
      if (deckFiles.length > 0) {
        const parsedDocs: { source: string; text: string }[] = []
        for (const f of deckFiles.slice(0, 3)) {
          const fd = new FormData()
          fd.append('files', f)
          const res = await fetch('/api/upload', { method: 'POST', body: fd })
          if (res.ok) {
            const json = await res.json()
            if (json.documents?.[0]) parsedDocs.push(json.documents[0])
          }
        }
        if (parsedDocs.length > 0) {
          extractedDeckContext = parsedDocs.map((d) => `[${d.source}]\n${d.text.slice(0, 4000)}`).join('\n\n')
          setDeckNotes(extractedDeckContext)
          const prodRes = await extractFromMultipleSources({ parsedDocs, urls: website ? [website] : [] }).catch(() => null)
          if (prodRes?.success && prodRes.data?.products?.length) {
            extractedProducts = prodRes.data.products.map((p) => p.name)
          }
        }
      }

      setProgressStage(1)

      // 2. Launch non-negotiable Deep Research (with graceful fast fallback if o3-deep-research unavailable)
      const combinedBrief = [
        goal ? `Founder goal: ${goal}` : '',
        instagramHandle ? `Instagram: ${instagramHandle}` : '',
        extractedDeckContext ? `Uploaded Brand Deck Summary:\n${extractedDeckContext.slice(0, 3500)}` : '',
      ]
        .filter(Boolean)
        .join('\n\n')

      let finalResearch: BrandResearch | null = null
      const started = await startBrandDeepResearch(
        brandName.trim() || undefined,
        industry.trim() || undefined,
        website.trim() || undefined,
        combinedBrief || undefined
      )

      if (started.success && started.interactionId) {
        setProgressStage(2)
        // Poll up to ~4 minutes
        for (let attempt = 0; attempt < 48; attempt++) {
          if (cancelledRef.current) return
          await new Promise((r) => setTimeout(r, 5000))
          const poll = await pollDeepResearch(started.interactionId)
          if (poll.status === 'completed' && poll.report) {
            setProgressStage(3)
            const synth = await synthesizeResearchReport(
              poll.report,
              brandName.trim() || website.trim(),
              industry.trim() || 'Consumer Brand'
            )
            if (synth.success && synth.data) {
              finalResearch = synth.data
            }
            break
          }
          if (poll.status === 'failed') break
        }
      }

      // Resilient fallback to fast multi-page researchBrand() (works with Prem ZDR / Scaleway / Claude / OpenAI!)
      if (!finalResearch) {
        setProgressStage(2)
        const quick = await researchBrand(
          brandName.trim() || website.trim(),
          industry.trim() || 'General',
          website.trim() || undefined,
          combinedBrief || undefined
        )
        if (quick.success && quick.data) {
          finalResearch = quick.data
        }
      }

      if (!finalResearch) {
        const reason = started.error || 'Research could not complete. Please verify your URL and API keys, then try again.'
        throw new Error(reason)
      }

      // Merge any deck-extracted products so nothing is lost
      if (extractedProducts.length > 0) {
        finalResearch.coreProducts = Array.from(new Set([...(finalResearch.coreProducts || []), ...extractedProducts]))
      }

      // Create brand immediately so user can chat with NIKS about the research
      const brandId = `brand_${Date.now()}`
      const info: BrandInfo = {
        name: finalResearch.brandName || brandName.trim() || 'Untitled Brand',
        industry: finalResearch.industry || industry.trim() || 'General',
        website: website.trim() || undefined,
        aiResearchMode: true,
        primaryAudiences: finalResearch.discoveredAudiences || [],
        primaryGoals: goal ? [goal, ...(finalResearch.discoveredGoals || [])] : finalResearch.discoveredGoals || [],
        tone: finalResearch.suggestedTone || [],
        communicationStyle: finalResearch.communicationStyle || 'Short & Punchy',
        platforms: finalResearch.suggestedPlatforms?.length
          ? finalResearch.suggestedPlatforms
          : ['Meta (Instagram & Facebook)', 'LinkedIn'],
        usp: finalResearch.uspHypothesis,
        competitors: finalResearch.competitorAnalysis,
        coreProducts: finalResearch.coreProducts || [],
        visualDirective: finalResearch.visualDirective,
        referenceUrls: [],
        platformHandles: instagramHandle ? { instagram: instagramHandle.replace(/^@/, '') } : undefined,
        extraNotes: deckNotes || undefined,
      }

      createBrand(brandId, info)
      setResearchData(finalResearch)
      setCreatedBrandId(brandId)
      setDossier(finalResearch)
      setProgressStage(4)
      setStep('review')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Research failed.')
      setStep('drop')
    } finally {
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }

  const handleResearchChat = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!chatInput.trim() || !dossier || !createdBrandId || chatLoading) return
    const text = chatInput.trim()
    setChatInput('')
    setReviewChat((prev) => [...prev, { role: 'user', text }])
    setChatLoading(true)

    try {
      const storeBrand = useBrandStore.getState().brands[createdBrandId]
      if (!storeBrand?.brandInfo) return

      const res = await chatWithNiks(
        {
          brandId: createdBrandId,
          mode: 'normal',
          userMessage: text,
          activeTaskId: 'task_research',
          activeTaskTitle: 'Research Dossier',
          activeTaskStage: 'research',
          activeTaskPayload: dossier as unknown as Record<string, unknown>,
          recentHistory: reviewChat.map((m) => ({ role: m.role, content: m.text })),
        },
        storeBrand.brandInfo,
        null
      )

      if (res.success && res.data) {
        if (res.data.updatedPayload) {
          const next = { ...dossier, ...(res.data.updatedPayload as Partial<BrandResearch>) }
          setDossier(next)
          setResearchData(next)
        }
        setReviewChat((prev) => [...prev, { role: 'niks', text: res.data!.reply }])
      } else {
        setReviewChat((prev) => [...prev, { role: 'niks', text: res.error || 'Could not update dossier right now.' }])
      }
    } finally {
      setChatLoading(false)
    }
  }

  const handleApproveResearchAndEnterStudio = async () => {
    if (!dossier || !createdBrandId) return
    setCommitting(true)
    try {
      setResearchData(dossier)
      await commitVerifiedResearch(createdBrandId, dossier).catch(() => {})
      setResearchVerified(true)
      completeOnboarding()

      const now = new Date().toISOString()
      const researchTask: AgencyTask = {
        id: 'task_research',
        brandId: createdBrandId,
        stage: 'research',
        assignedRole: 'niks',
        title: `${dossier.brandName || brandName} — Brand Research Dossier`,
        subtitle: 'Verified by founder · Seeded into Brand Brain',
        status: 'approved',
        currentVersion: 1,
        payload: dossier as unknown as Record<string, unknown>,
        versions: [{ version: 1, payload: dossier as unknown as Record<string, unknown>, changeSummary: 'Founder verified research', authorRole: 'user', createdAt: now }],
        updatedAt: now,
      }
      setAgencyTasks([researchTask])
      appendNiksMessage({
        id: `niks_start_${Date.now()}`,
        mode: 'normal',
        role: 'niks',
        deskLabel: cartridge.specialistTitles.niks,
        content: `Verified research is locked into your Brand Brain. Click "Approve Research → Strategy" on the right — or tell me any last positioning nuance — and I'll pitch your Social Content Strategy Deck.`,
        linkedTaskId: researchTask.id,
        createdAt: now,
      })

      router.push('/studio')
    } finally {
      setCommitting(false)
    }
  }

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink)' }}
    >
      {/* Quiet Top Bar */}
      <header
        className="px-6 py-4 border-b flex items-center justify-between"
        style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-surface)' }}
      >
        <div className="flex items-center gap-2.5 text-sm font-semibold tracking-tight">
          <span>Cadence</span>
          <span style={{ color: 'var(--studio-ink-muted)' }}>/</span>
          <span className="font-normal text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
            Guided Brand Kickoff
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
          {(['preflight', 'drop', 'researching', 'review'] as OnboardingStep[]).map((s, i) => (
            <span
              key={s}
              className="px-2.5 py-1 rounded-full border"
              style={
                step === s
                  ? { borderColor: 'var(--studio-ink)', color: 'var(--studio-ink)', fontWeight: 500 }
                  : { borderColor: 'var(--studio-border)' }
              }
            >
              0{i + 1}
            </span>
          ))}
        </div>
      </header>

      {/* STEP 0: PRE-FLIGHT EXPECTATIONS */}
      {step === 'preflight' && (
        <main className="flex-1 flex items-center justify-center p-6">
          <div
            className="max-w-xl w-full rounded-2xl border p-8 space-y-6"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
          >
            <div className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border" style={{ borderColor: 'var(--studio-border)' }}>
              <Clock className="w-3.5 h-3.5" /> Set aside ~10 minutes — or come back when ready
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl font-semibold tracking-tight">
                Treat this like your first kickoff with a senior agency Creative Director.
              </h1>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                We don&apos;t skip research or dump generic captions. Here is exactly what happens next:
              </p>
            </div>

            <div className="space-y-3">
              {[
                ['01 · Brand Drop', 'Share your website URL, handles, and any existing brand/strategy deck.'],
                ['02 · Non-Negotiable Deep Research', 'Our analyst studies your product, competitors, and buyers — then you edit or correct anything before we proceed.'],
                ['03 · Strategy → 2-Week Social Sprint', 'NIKS pitches your content strategy (leaving what already works untouched), then appoints your sector-tuned team to deliver QC-checked posts.'],
              ].map(([title, desc]) => (
                <div
                  key={title}
                  className="p-3.5 rounded-xl border"
                  style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-bg)' }}
                >
                  <div className="text-xs font-semibold">{title}</div>
                  <div className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                    {desc}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                onClick={() => router.push('/dashboard')}
                className="px-4 py-2.5 rounded-xl border text-xs font-medium"
                style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
              >
                I&apos;ll come back later
              </button>
              <button
                onClick={() => setStep('drop')}
                className="px-5 py-2.5 rounded-xl text-xs font-medium inline-flex items-center gap-2"
                style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
              >
                Start Kickoff <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </main>
      )}

      {/* STEP 1: MINIMAL BRAND DROP */}
      {step === 'drop' && (
        <main className="flex-1 flex items-center justify-center p-6">
          <form
            onSubmit={handleStartResearch}
            className="max-w-xl w-full rounded-2xl border p-8 space-y-5"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
          >
            <div>
              <h1 className="text-xl font-semibold tracking-tight">Drop your brand links & deck</h1>
              <p className="text-xs mt-1" style={{ color: 'var(--studio-ink-muted)' }}>
                If you already have a brand or strategy deck, upload it — NIKS will respect what&apos;s already sharp.
              </p>
            </div>

            {error && (
              <div
                className="p-3.5 rounded-xl border text-xs font-medium"
                style={{
                  backgroundColor: '#FEF2F2',
                  borderColor: '#FCA5A5',
                  color: '#991B1B',
                }}
              >
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Brand Name</label>
                <input
                  type="text"
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder="e.g. Kōji Coffee Co."
                  className="w-full rounded-xl border px-3 py-2 text-xs focus:outline-none"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Website URL</label>
                <input
                  type="text"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="https://yourbrand.com"
                  className="w-full rounded-xl border px-3 py-2 text-xs focus:outline-none"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Industry / Niche</label>
                <input
                  type="text"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  placeholder="e.g. D2C Cold Brew, B2B SaaS"
                  className="w-full rounded-xl border px-3 py-2 text-xs focus:outline-none"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Instagram / LinkedIn Handle (optional)</label>
                <input
                  type="text"
                  value={instagramHandle}
                  onChange={(e) => setInstagramHandle(e.target.value)}
                  placeholder="@yourbrand"
                  className="w-full rounded-xl border px-3 py-2 text-xs focus:outline-none"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium">What are you trying to achieve right now? (1 line)</label>
              <input
                type="text"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="e.g. Drive repeat D2C orders on Instagram without sounding like every other coffee brand"
                className="w-full rounded-xl border px-3 py-2 text-xs focus:outline-none"
                style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
              />
            </div>

            {/* Optional Existing Strategy/Brand Deck Upload */}
            <div
              className="rounded-xl border border-dashed p-4 space-y-2"
              style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }}
            >
              <label className="flex items-center justify-between cursor-pointer text-xs">
                <span className="inline-flex items-center gap-2 font-medium">
                  <UploadCloud className="w-4 h-4" /> Upload Existing Brand / Strategy Deck (PDF, PPTX, DOCX)
                </span>
                <span style={{ color: 'var(--studio-ink-muted)' }}>Optional</span>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.ppt,.pptx,.doc,.docx,.txt"
                  className="hidden"
                  onChange={(e) => setDeckFiles(Array.from(e.target.files || []))}
                />
              </label>
              {deckFiles.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {deckFiles.map((f) => (
                    <span
                      key={f.name}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px]"
                      style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-surface)' }}
                    >
                      <FileText className="w-3 h-3" /> {f.name}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Live Detected Sector Cartridge */}
            <div className="flex items-center justify-between text-xs pt-1" style={{ color: 'var(--studio-ink-muted)' }}>
              <span>
                Detected Sector Team: <strong style={{ color: 'var(--studio-ink)' }}>{cartridge.label}</strong>
              </span>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl text-xs font-medium inline-flex items-center gap-2"
                style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
              >
                Run Deep Research <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        </main>
      )}

      {/* STEP 2: NON-NEGOTIABLE DEEP RESEARCH PROGRESS */}
      {step === 'researching' && (
        <main className="flex-1 flex items-center justify-center p-6">
          <div
            className="max-w-lg w-full rounded-2xl border p-8 space-y-6"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
          >
            <div className="flex items-center justify-between">
              <div className="inline-flex items-center gap-2 text-xs font-medium">
                <Loader2 className="w-4 h-4 animate-spin" /> Running Deep Brand Research…
              </div>
              <span className="text-xs font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                {Math.floor(elapsedSec / 60)}:{String(elapsedSec % 60).padStart(2, '0')}
              </span>
            </div>

            <h2 className="text-lg font-semibold tracking-tight">
              Studying {brandName || website} &amp; calibrating your {cartridge.label} team
            </h2>

            <div className="space-y-2.5 text-xs">
              {[
                'Reading website pages & uploaded brand deck',
                'Investigating direct competitors, customer sentiment & market positioning',
                'Mapping core products, ICP psychographics & category clichés to ban',
                'Synthesizing editable Research Dossier for your verification',
              ].map((label, idx) => {
                const done = progressStage > idx
                const active = progressStage === idx
                return (
                  <div
                    key={label}
                    className="flex items-center gap-2.5 p-3 rounded-xl border"
                    style={{
                      borderColor: active ? 'var(--studio-ink)' : 'var(--studio-border)',
                      backgroundColor: 'var(--studio-bg)',
                      opacity: done || active ? 1 : 0.45,
                    }}
                  >
                    {done ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : active ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <span className="w-4 h-4 rounded-full border shrink-0" style={{ borderColor: 'var(--studio-border-strong)' }} />
                    )}
                    <span>{label}</span>
                  </div>
                )
              })}
            </div>
          </div>
        </main>
      )}

      {/* STEP 3: EDITABLE RESEARCH REVIEW (SPLIT: NIKS CHAT + INLINE EDITABLE DOSSIER) */}
      {step === 'review' && dossier && (
        <main className="flex-1 flex flex-col lg:flex-row min-h-0">
          {/* Left: NIKS Chat for correcting research conversationally */}
          <section
            className="w-full lg:w-[40%] border-r flex flex-col"
            style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-surface)' }}
          >
            <div className="px-5 py-3.5 border-b" style={{ borderColor: 'var(--studio-border)' }}>
              <div className="text-xs font-semibold">{cartridge.specialistTitles.niks}</div>
              <div className="text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                Verify Research · Edit inline on the right or tell me here
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {reviewChat.map((m, i) => (
                <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'space-y-1'}>
                  <div
                    className="max-w-[88%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed"
                    style={
                      m.role === 'user'
                        ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }
                        : { backgroundColor: 'var(--studio-bg)', border: '1px solid var(--studio-border)' }
                    }
                  >
                    {m.text}
                  </div>
                </div>
              ))}
              {chatLoading && (
                <div className="text-xs inline-flex items-center gap-2" style={{ color: 'var(--studio-ink-muted)' }}>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Updating research dossier…
                </div>
              )}
            </div>

            <form onSubmit={handleResearchChat} className="p-4 border-t flex gap-2" style={{ borderColor: 'var(--studio-border)' }}>
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="e.g. Swap Competitor B for Brand X, or fix our flagship SKU…"
                className="flex-1 rounded-xl border px-3 py-2 text-xs focus:outline-none"
                style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
              />
              <button
                type="submit"
                disabled={chatLoading || !chatInput.trim()}
                className="px-3.5 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1 disabled:opacity-45"
                style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </section>

          {/* Right: Inline Editable Research Dossier */}
          <section className="flex-1 overflow-y-auto p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                  Verified Research Dossier · Every field is editable
                </div>
                <h1 className="text-xl font-semibold tracking-tight mt-0.5">
                  {dossier.brandName || brandName}
                </h1>
              </div>

              <button
                onClick={handleApproveResearchAndEnterStudio}
                disabled={committing}
                className="px-5 py-2.5 rounded-xl text-xs font-medium inline-flex items-center gap-2 disabled:opacity-50"
                style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
              >
                {committing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                Approve Research → Enter NIKS Studio
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4">
              {[
                { key: 'summary' as const, label: 'Brand Summary & Market Position', rows: 3 },
                { key: 'uspHypothesis' as const, label: 'Core Differentiator (USP Hypothesis)', rows: 2 },
                { key: 'audienceInsight' as const, label: 'Target ICP & Buying Psychology', rows: 3 },
                { key: 'competitorAnalysis' as const, label: 'Competitive Landscape', rows: 3 },
                { key: 'psychographicTriggers' as const, label: 'Psychographic Triggers', rows: 2 },
                { key: 'visualDirective' as const, label: 'Visual Art Direction', rows: 2 },
              ].map((field) => (
                <div
                  key={field.key}
                  className="rounded-xl border p-4 space-y-1.5"
                  style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
                >
                  <label className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                    {field.label}
                  </label>
                  <textarea
                    rows={field.rows}
                    value={String(dossier[field.key] || '')}
                    onChange={(e) => setDossier({ ...dossier, [field.key]: e.target.value })}
                    className="w-full rounded-lg border p-2.5 text-xs leading-relaxed focus:outline-none"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                  />
                </div>
              ))}

              <div
                className="rounded-xl border p-4 space-y-1.5"
                style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
              >
                <label className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                  Exact Verified Products / Services (comma or newline separated — anti-hallucination anchor)
                </label>
                <textarea
                  rows={2}
                  value={(dossier.coreProducts || []).join(', ')}
                  onChange={(e) =>
                    setDossier({
                      ...dossier,
                      coreProducts: e.target.value
                        .split(/[\n,]/)
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                  className="w-full rounded-lg border p-2.5 text-xs leading-relaxed focus:outline-none"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                />
              </div>
            </div>
          </section>
        </main>
      )}
    </div>
  )
}
