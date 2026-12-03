'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { START_SITE_KEY } from '@/lib/site-config'
import { useRouter } from 'next/navigation'
import {
  ArrowRight,
  UploadCloud,
  CheckCircle2,
  Loader2,
  FileText,
  Sparkles,
  Clock,
  Pencil,
  ArrowLeft,
} from 'lucide-react'
import { useBrandStore, type BrandInfo } from '@/stores/brand'
import { BillingMessage } from '@/components/studio/BillingMessage'
import { flushBrandSync, getSyncStatus } from '@/lib/sync/brandSync'
import {
  startBrandDeepResearch,
  pollDeepResearch,
  synthesizeResearchReport,
  researchBrand,
  type BrandResearch,
} from '@/actions/research'
import { extractFromMultipleSources } from '@/actions/productExtractor'
import { commitVerifiedResearch } from '@/actions/agencySuite'
import { detectSectorCartridge } from '@/lib/sector-cartridges'
import { sanitizeObjectNoDashes, stripLongDashes } from '@/lib/text-hygiene'
import { InlineAIEditBox } from '@/components/studio/InlineAIEditBox'
import type { AgencyTask } from '@/lib/task-lifecycle'

type OnboardingStep = 'preflight' | 'drop' | 'researching' | 'review'

const RESEARCH_SECTIONS: Array<{
  key: keyof Pick<
    BrandResearch,
    'summary' | 'uspHypothesis' | 'audienceInsight' | 'competitorAnalysis' | 'psychographicTriggers' | 'visualDirective'
  >
  label: string
  rows: number
}> = [
  { key: 'summary', label: 'Brand Summary & Market Position', rows: 4 },
  { key: 'uspHypothesis', label: 'Core Differentiator (USP Hypothesis)', rows: 3 },
  { key: 'audienceInsight', label: 'Target ICP & Buying Psychology', rows: 4 },
  { key: 'competitorAnalysis', label: 'Competitive Landscape', rows: 4 },
  { key: 'psychographicTriggers', label: 'Psychographic Triggers', rows: 3 },
  { key: 'visualDirective', label: 'Visual Art Direction', rows: 3 },
]

export default function GuidedOnboardingV2Page() {
  const router = useRouter()
  const {
    createBrand,
    setActiveBrand,
    setBrandInfo,
    setResearchData,
    setResearchVerified,
    setStrategyApproved,
    setStrategyDeck,
    setOnboardingStage,
    setAgencyTasks,
    addClaimBankItems,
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

  // Clean display cards with on-demand Edit or Edit with AI (NO BLANC chat panel at this stage!)
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [aiKey, setAiKey] = useState<string | null>(null)
  const [draftVal, setDraftVal] = useState('')

  const timerRef = useRef<NodeJS.Timeout | null>(null)
  const cancelledRef = useRef(false)

  useEffect(() => {
    return () => {
      cancelledRef.current = true
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [])

  // The website typed on the home page comes along, once.
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const typed = localStorage.getItem(START_SITE_KEY)
        if (!typed) return
        localStorage.removeItem(START_SITE_KEY)
        setWebsite((w) => w || typed)
      } catch {
        /* Storage is blocked: the field stays empty. */
      }
    }, 0)
    return () => clearTimeout(t)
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
          if (prodRes?.success && prodRes.data?.offers?.length) {
            extractedProducts = prodRes.data.offers.map((p) => p.name)
          }
        }
      }

      setProgressStage(1)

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

      if (extractedProducts.length > 0) {
        finalResearch.coreProducts = Array.from(new Set([...(finalResearch.coreProducts || []), ...extractedProducts]))
      }

      const cleanResearch = sanitizeObjectNoDashes(finalResearch)

      const brandId = `brand_${Date.now()}`
      const info: BrandInfo = sanitizeObjectNoDashes({
        name: cleanResearch.brandName || brandName.trim() || 'Untitled Brand',
        industry: cleanResearch.industry || industry.trim() || 'General',
        website: website.trim() || undefined,
        aiResearchMode: true,
        primaryAudiences: cleanResearch.discoveredAudiences || [],
        primaryGoals: goal ? [goal, ...(cleanResearch.discoveredGoals || [])] : cleanResearch.discoveredGoals || [],
        tone: cleanResearch.suggestedTone || [],
        communicationStyle: cleanResearch.communicationStyle || 'Short & Punchy',
        platforms: cleanResearch.suggestedPlatforms?.length
          ? cleanResearch.suggestedPlatforms
          : ['Instagram', 'LinkedIn'],
        usp: cleanResearch.uspHypothesis,
        competitors: cleanResearch.competitorAnalysis,
        coreProducts: cleanResearch.coreProducts || [],
        visualDirective: cleanResearch.visualDirective,
        referenceUrls: [],
        platformHandles: instagramHandle ? { instagram: instagramHandle.replace(/^@/, '') } : undefined,
        extraNotes: deckNotes || undefined,
      })

      createBrand(brandId, info)
      setResearchData(cleanResearch)
      setStrategyApproved(false)
      setStrategyDeck(null)
      setCreatedBrandId(brandId)
      setDossier(cleanResearch)
      setProgressStage(4)
      // Persist immediately so navigating away never loses the brand.
      await flushBrandSync(useBrandStore.getState().brands).catch(() => {})
      const syncError = getSyncStatus().lastError
      if (syncError?.endsWith('/studio?tab=billing')) throw new Error(syncError)
      setStep('review')
    } catch (err) {
      setError(stripLongDashes(err instanceof Error ? err.message : 'Research failed.'))
      setStep('drop')
    } finally {
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }

  const updateDossierField = (key: keyof BrandResearch, val: string | string[]) => {
    if (!dossier) return
    if (createdBrandId) setActiveBrand(createdBrandId)
    const next = sanitizeObjectNoDashes({ ...dossier, [key]: val })
    setDossier(next)
    setResearchData(next)
    const active = createdBrandId ? useBrandStore.getState().brands[createdBrandId] : null
    if (active?.brandInfo) {
      setBrandInfo({
        ...active.brandInfo,
        usp: next.uspHypothesis || active.brandInfo.usp,
        competitors: next.competitorAnalysis || active.brandInfo.competitors,
        visualDirective: next.visualDirective || active.brandInfo.visualDirective,
        coreProducts: next.coreProducts || active.brandInfo.coreProducts,
      })
    }
  }

  const handleApproveResearchAndBriefTeam = async () => {
    if (!dossier || !createdBrandId) return
    setCommitting(true)
    setActiveBrand(createdBrandId)
    try {
      const cleanDossier = sanitizeObjectNoDashes(dossier)
      setResearchData(cleanDossier)

      // Seed Verified Claim Bank from founder-approved research and supplied brief
      const seededClaims: Array<{ claim: string; source: 'founder' | 'scraped' | 'hypothesis'; sourceUrl?: string; approved: boolean }> = []
      if (goal.trim()) {
        seededClaims.push({ claim: stripLongDashes(goal.trim()), source: 'founder', approved: true })
      }
      for (const prod of cleanDossier.coreProducts || []) {
        if (prod.trim()) {
          seededClaims.push({
            claim: `Verified offering: ${stripLongDashes(prod.trim())}`,
            source: cleanDossier.websiteScraped ? 'scraped' : 'founder',
            sourceUrl: cleanDossier.websiteScraped ? website.trim() || undefined : undefined,
            approved: true,
          })
        }
      }
      if (cleanDossier.uspHypothesis && !/\[Hypothesis/i.test(cleanDossier.uspHypothesis)) {
        seededClaims.push({
          claim: stripLongDashes(cleanDossier.uspHypothesis),
          source: 'founder',
          approved: true,
        })
      }
      if (seededClaims.length > 0) {
        addClaimBankItems(seededClaims, createdBrandId)
      }

      const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T | null> =>
        Promise.race([promise.catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))])

      setActiveBrand(createdBrandId)
      setResearchVerified(true)
      setStrategyApproved(false)
      setStrategyDeck(null)
      setOnboardingStage('fork')
      completeOnboarding()

      const now = new Date().toISOString()
      const researchTask: AgencyTask = {
        id: 'task_research',
        brandId: createdBrandId,
        stage: 'research',
        assignedRole: 'niks',
        title: `${cleanDossier.brandName || brandName}: Brand Research Dossier`,
        subtitle: 'Verified by founder and seeded into Brand Brain',
        status: 'approved',
        currentVersion: 1,
        payload: cleanDossier as unknown as Record<string, unknown>,
        versions: [
          {
            version: 1,
            payload: cleanDossier as unknown as Record<string, unknown>,
            changeSummary: 'Founder verified research',
            authorRole: 'user',
            createdAt: now,
          },
        ],
        updatedAt: now,
      }
      setAgencyTasks([researchTask])

      // Commit verified research & flush cloud sync in parallel with tight 4.5s guard (no 15-18s sequential lag or button flicker!)
      await Promise.all([
        withTimeout(commitVerifiedResearch(createdBrandId, cleanDossier), 4500),
        withTimeout(flushBrandSync(useBrandStore.getState().brands), 4500),
      ])

      router.push(`/offers?onboarding=1&brandId=${encodeURIComponent(createdBrandId)}`)
    } catch {
      setCommitting(false)
    }
  }

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink)' }}
    >
      {/* Quiet Editorial Top Bar */}
      <header
        className="px-6 py-4 border-b flex items-center justify-between"
        style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-surface)' }}
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => router.push('/dashboard')}
            className="inline-flex items-center gap-1 text-xs hover:opacity-75"
            style={{ color: 'var(--studio-ink-muted)' }}
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Brands
          </button>
          <span style={{ color: 'var(--studio-border-strong)' }}>/</span>
          <span className="text-sm font-semibold tracking-tight">Guided Brand Kickoff</span>
        </div>

        <div className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
          {([
            ['preflight', '01 Overview'],
            ['drop', '02 Brand Links'],
            ['researching', '03 Research'],
            ['review', '04 Verify'],
          ] as const).map(([key, label]) => (
            <span
              key={key}
              className="px-2.5 py-1 rounded-full border hidden sm:inline-block"
              style={
                step === key
                  ? { borderColor: 'var(--studio-ink)', color: 'var(--studio-ink)', fontWeight: 600, backgroundColor: 'var(--studio-bg)' }
                  : { borderColor: 'var(--studio-border)' }
              }
            >
              {label}
            </span>
          ))}
        </div>
      </header>

      {/* STEP 1: PRE-FLIGHT EXPECTATIONS */}
      {step === 'preflight' && (
        <main className="flex-1 flex items-center justify-center p-6">
          <div
            className="max-w-xl w-full rounded-3xl border p-8 space-y-6 shadow-sm"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
          >
            <div className="inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full border" style={{ borderColor: 'var(--studio-border)' }}>
              <Clock className="w-3.5 h-3.5" /> Guided Brand Kickoff (takes 5 to 10 minutes)
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl font-semibold tracking-tight">
                Start like a real kickoff with a senior Creative Director.
              </h1>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                We never skip research or dump generic captions. Here is the exact sequence:
              </p>
            </div>

            <div className="space-y-3">
              {[
                ['01. Brand Drop', 'Share your website URL, handles, and any existing brand or strategy deck.'],
                ['02. Non-Negotiable Deep Research', 'We study your product, competitors, and buyers, then show you a clean summary to verify or edit before anything else runs.'],
                ['03. BLANC Briefs Your Team', 'Once you approve the research, BLANC briefs Planner, Copywriter, Art Director, and QC Gate to present your Strategy Presentation and 2-Week Calendar.'],
              ].map(([title, desc]) => (
                <div
                  key={title}
                  className="p-4 rounded-2xl border"
                  style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-bg)' }}
                >
                  <div className="text-xs font-semibold">{title}</div>
                  <div className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                    {desc}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => router.push('/dashboard')}
                className="px-4 py-2.5 rounded-xl border text-xs font-medium"
                style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
              >
                Back to Brands
              </button>
              <button
                type="button"
                onClick={() => setStep('drop')}
                className="px-5 py-2.5 rounded-xl text-xs font-medium inline-flex items-center gap-2"
                style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
              >
                Start Kickoff <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </main>
      )}

      {/* STEP 2: MINIMAL BRAND DROP */}
      {step === 'drop' && (
        <main className="flex-1 flex items-center justify-center p-6">
          <form
            onSubmit={handleStartResearch}
            className="max-w-xl w-full rounded-3xl border p-8 space-y-5 shadow-sm"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
          >
            <div>
              <h1 className="text-xl font-semibold tracking-tight">Drop your brand links and deck</h1>
              <p className="text-xs mt-1" style={{ color: 'var(--studio-ink-muted)' }}>
                Upload any existing brand or strategy deck so BLANC respects what is already sharp.
              </p>
            </div>

            {error && (
              <div
                className="p-3.5 rounded-xl border text-xs font-medium"
                style={{ backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', color: '#991B1B' }}
              >
                <BillingMessage text={error} />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Brand Name</label>
                <input
                  type="text"
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder="e.g. Gist, Koji Coffee Co."
                  className="w-full rounded-xl border px-3.5 py-2.5 text-xs focus:outline-none"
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
                  className="w-full rounded-xl border px-3.5 py-2.5 text-xs focus:outline-none"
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
                  className="w-full rounded-xl border px-3.5 py-2.5 text-xs focus:outline-none"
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
                  className="w-full rounded-xl border px-3.5 py-2.5 text-xs focus:outline-none"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium">Primary goal right now (1 line)</label>
              <input
                type="text"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="e.g. Build high-trust demand on LinkedIn and Instagram without sounding like generic AI"
                className="w-full rounded-xl border px-3.5 py-2.5 text-xs focus:outline-none"
                style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
              />
            </div>

            <div
              className="rounded-2xl border border-dashed p-4 space-y-2"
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
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border text-[11px]"
                      style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-surface)' }}
                    >
                      <FileText className="w-3 h-3" /> {f.name}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                Sector Calibration: <strong style={{ color: 'var(--studio-ink)' }}>{cartridge.label}</strong>
              </span>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl text-xs font-medium inline-flex items-center gap-2"
                style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
              >
                Run Deep Research <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        </main>
      )}

      {/* STEP 3: NON-NEGOTIABLE DEEP RESEARCH PROGRESS */}
      {step === 'researching' && (
        <main className="flex-1 flex items-center justify-center p-6">
          <div
            className="max-w-lg w-full rounded-3xl border p-8 space-y-6 shadow-sm"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
          >
            <div className="flex items-center justify-between">
              <div className="inline-flex items-center gap-2 text-xs font-medium">
                <Loader2 className="w-4 h-4 animate-spin" /> Running Deep Brand Research...
              </div>
              <span className="text-xs font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
                {Math.floor(elapsedSec / 60)}:{String(elapsedSec % 60).padStart(2, '0')}
              </span>
            </div>

            <h2 className="text-lg font-semibold tracking-tight">
              Studying {brandName || website} and calibrating your {cartridge.label} team
            </h2>

            <div className="space-y-2.5 text-xs">
              {[
                'Reading website pages and uploaded brand deck',
                'Investigating direct competitors, customer sentiment, and market position',
                'Mapping core products, ICP buying triggers, and category cliches to ban',
                'Preparing clean Research Summary for your verification',
              ].map((label, idx) => {
                const done = progressStage > idx
                const active = progressStage === idx
                return (
                  <div
                    key={label}
                    className="flex items-center gap-2.5 p-3.5 rounded-xl border"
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

      {/* STEP 4: CLEAN BRAND SUMMARY & MARKET POSITION VERIFICATION (NO BLANC CHAT YET!) */}
      {step === 'review' && dossier && createdBrandId && (
        <main className="flex-1 max-w-4xl mx-auto w-full py-8 px-5 sm:px-8 space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b" style={{ borderColor: 'var(--studio-border)' }}>
            <div className="space-y-1">
              <div className="text-xs uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
                Research Complete: Verify Brand Summary &amp; Market Position
              </div>
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                {dossier.brandName || brandName}
              </h1>
              <p className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                Edit any section directly or refine it with AI. Once you approve, BLANC will brief your team and build your Strategy Presentation.
              </p>
            </div>

            <button
              type="button"
              onClick={handleApproveResearchAndBriefTeam}
              disabled={committing}
              className="px-5 py-3 rounded-xl text-xs font-medium inline-flex items-center gap-2 disabled:opacity-50"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
            >
              {committing ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              {committing ? 'Locking into Brand Brain...' : 'Approve Research & Brief Team'}
            </button>
          </div>

          {(dossier.websiteScraped === false || (dossier.evidenceGaps && dossier.evidenceGaps.length > 0)) && (
            <div
              className="rounded-2xl border p-5 space-y-2"
              style={{
                borderColor: 'var(--studio-warn-border)',
                backgroundColor: 'var(--studio-warn-bg)',
              }}
            >
              <div
                className="text-[11px] font-mono uppercase tracking-wider font-semibold"
                style={{ color: 'var(--studio-warn-ink)' }}
              >
                {dossier.websiteScraped === false
                  ? 'Evidence Gap Notice: Website Was Unavailable or Placeholder'
                  : 'Items To Verify Before Approving'}
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--studio-ink)' }}>
                Any assumption marked{' '}
                <code
                  className="px-1 py-0.5 rounded border"
                  style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
                >
                  [Hypothesis - verify]
                </code>{' '}
                was inferred without live website proof. Edit or remove anything you cannot substantiate so only verified facts enter your Claim Bank.
              </p>
              {dossier.evidenceGaps && dossier.evidenceGaps.length > 0 && (
                <ul className="list-disc pl-5 text-xs space-y-1" style={{ color: 'var(--studio-warn-ink)' }}>
                  {dossier.evidenceGaps.slice(0, 5).map((gap, i) => (
                    <li key={i}>{stripLongDashes(gap)}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="space-y-4">
            {RESEARCH_SECTIONS.map((field) => {
              const val = String(dossier[field.key] || '')
              const isEditing = editingKey === field.key
              const isAi = aiKey === field.key

              return (
                <div
                  key={field.key}
                  className="rounded-2xl border p-6 space-y-2.5"
                  style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                      {field.label}
                    </span>
                    {!isEditing && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingKey(null)
                            setAiKey(isAi ? null : field.key)
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium hover:opacity-80"
                          style={{ borderColor: 'var(--studio-ink)', backgroundColor: 'var(--studio-bg)' }}
                        >
                          <Sparkles className="w-3 h-3" /> Edit with AI
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAiKey(null)
                            setEditingKey(field.key)
                            setDraftVal(val)
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs hover:opacity-80"
                          style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }}
                        >
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                      </div>
                    )}
                  </div>

                  {isEditing ? (
                    <div className="space-y-2">
                      <textarea
                        rows={field.rows}
                        value={draftVal}
                        onChange={(e) => setDraftVal(e.target.value)}
                        autoFocus
                        className="w-full rounded-xl border p-3 text-sm leading-relaxed focus:outline-none"
                        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-ink)' }}
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingKey(null)}
                          className="px-3 py-1.5 rounded-lg border text-xs"
                          style={{ borderColor: 'var(--studio-border)' }}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            updateDossierField(field.key, draftVal)
                            setEditingKey(null)
                          }}
                          className="px-4 py-1.5 rounded-lg text-xs font-medium"
                          style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
                        >
                          Save Section
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm leading-relaxed whitespace-pre-wrap">
                      {val || 'Not captured yet. Click Edit to add details.'}
                    </p>
                  )}

                  {isAi && (
                    <InlineAIEditBox
                      brandId={createdBrandId}
                      brandName={dossier.brandName || brandName}
                      industry={dossier.industry || industry || 'General'}
                      sectionLabel={field.label}
                      currentContent={val}
                      contextSummary={dossier.summary}
                      onApply={(nextVal) => updateDossierField(field.key, nextVal)}
                      onClose={() => setAiKey(null)}
                    />
                  )}
                </div>
              )
            })}

            {/* Verified Products Anchor Card */}
            <div
              className="rounded-2xl border p-6 space-y-3"
              style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                  Verified Products / Services (Locked Against Hallucination)
                </span>
                {editingKey !== 'coreProducts' && (
                  <button
                    type="button"
                    onClick={() => {
                      setAiKey(null)
                      setEditingKey('coreProducts')
                      setDraftVal((dossier.coreProducts || []).join(', '))
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs"
                    style={{ borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }}
                  >
                    <Pencil className="w-3 h-3" /> Edit List
                  </button>
                )}
              </div>

              {editingKey === 'coreProducts' ? (
                <div className="space-y-2">
                  <textarea
                    rows={2}
                    value={draftVal}
                    onChange={(e) => setDraftVal(e.target.value)}
                    placeholder="Comma or newline separated exact product names..."
                    className="w-full rounded-xl border p-3 text-sm focus:outline-none"
                    style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-ink)' }}
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingKey(null)}
                      className="px-3 py-1.5 rounded-lg border text-xs"
                      style={{ borderColor: 'var(--studio-border)' }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateDossierField(
                          'coreProducts',
                          draftVal
                            .split(/[\n,]/)
                            .map((s) => s.trim())
                            .filter(Boolean)
                        )
                        setEditingKey(null)
                      }}
                      className="px-4 py-1.5 rounded-lg text-xs font-medium"
                      style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
                    >
                      Save Products
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {(dossier.coreProducts || []).length > 0 ? (
                    (dossier.coreProducts || []).map((prod) => (
                      <span
                        key={prod}
                        className="px-3 py-1.5 rounded-full border text-xs font-medium"
                        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                      >
                        {prod}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
                      No products listed yet. Click Edit List to add your exact products.
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end pt-2 pb-8">
            <button
              type="button"
              onClick={handleApproveResearchAndBriefTeam}
              disabled={committing}
              className="px-6 py-3 rounded-xl text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
            >
              {committing ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              {committing ? 'Locking into Brand Brain...' : 'Approve Research & Brief Team'}
            </button>
          </div>
        </main>
      )}
    </div>
  )
}
