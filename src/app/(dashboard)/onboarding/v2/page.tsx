'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { Logo } from '@/components/site/chrome'
import { START_SITE_KEY } from '@/lib/site-config'
import {
  useBrandStore,
  syncBrandsFromServer,
  type BrandData,
  type BrandInfo,
  type BrandVisualKit,
  type CompetitorHandle,
} from '@/stores/brand'
import { flushBrandSync, getSyncStatus } from '@/lib/sync/brandSync'
import { extractFromMultipleSources } from '@/actions/productExtractor'
import { commitVerifiedResearch } from '@/actions/agencySuite'
import type { BrandResearch } from '@/actions/research'
import { sanitizeObjectNoDashes, stripLongDashes } from '@/lib/text-hygiene'
import type { AgencyTask } from '@/lib/task-lifecycle'
import { imageProfile } from '@/lib/image-profile'
import {
  buildPlaybackSentence,
  isOnboardingComplete,
  syncVisualKitPalette,
  type TasteSummary,
} from '@/lib/brand-kit'
import { readOffers, type Offer } from '@/lib/offers/catalog'
import {
  buildNewOffersFromOnboardingDrafts,
  seedOnboardingOfferDrafts,
  type OnboardingOfferDraft,
} from '@/lib/offers/remember'
import type {
  OnboardingAudit,
  TasteAnswer,
  TasteCard,
} from '@/lib/onboarding-contracts'
import {
  detectWebsiteBrandKit,
  getTastePlan,
  makeTasteCard,
  runBackgroundResearch,
  runOnboardingAudit,
} from '@/components/onboarding/onboarding-api'
import { StepWelcome } from '@/components/onboarding/StepWelcome'
import { StepWebsite } from '@/components/onboarding/StepWebsite'
import { StepPlatforms } from '@/components/onboarding/StepPlatforms'
import { StepCompetitors } from '@/components/onboarding/StepCompetitors'
import { StepBrandKit } from '@/components/onboarding/StepBrandKit'
import { StepTaste } from '@/components/onboarding/StepTaste'
import { StepResearch } from '@/components/onboarding/StepResearch'
import { StepPlayback } from '@/components/onboarding/StepPlayback'
import '@/components/onboarding/onboarding.css'

const STEP_IDS = [
  'welcome',
  'website',
  'platforms',
  'competitors',
  'brand_kit',
  'taste',
  'research',
  'playback',
] as const

const TOTAL_STEPS = STEP_IDS.length
const emptySubscribe = () => () => {}

function defaultVisualKit(): BrandVisualKit {
  return {
    productShots: [],
    styleScreenshots: [],
    directionMode: 'prompt',
    colours: [],
    palette: [],
    voice: { oneLine: '', useWords: [], neverWords: [] },
    rules: [],
    missing: [],
  }
}

export default function GuidedOnboardingV2Page() {
  const router = useRouter()
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false)

  const brands = useBrandStore((s) => s.brands)
  const {
    createBrand,
    setActiveBrand,
    setBrandInfoForBrand,
    setResearchDataForBrand,
    setVisualKitForBrand,
    setResearchVerified,
    setStrategyApproved,
    setStrategyDeck,
    setOnboardingStage,
    setAgencyTasks,
    addClaimBankItems,
    completeOnboarding,
  } = useBrandStore()

  const [step, setStep] = useState<number>(1)
  const [brandId, setBrandId] = useState<string | null>(null)
  const [brandName, setBrandName] = useState('')
  const [website, setWebsite] = useState('')
  const [goal, setGoal] = useState('')
  const [deckFiles, setDeckFiles] = useState<File[]>([])
  const [step2Busy, setStep2Busy] = useState(false)
  const [step2Error, setStep2Error] = useState<string | null>(null)

  // Background research status
  const [researchStatus, setResearchStatus] = useState<string | null>(null)
  const [researchError, setResearchError] = useState<string | null>(null)

  // Brand kit website detection state
  const [kitDraftLoading, setKitDraftLoading] = useState(false)
  const [fontMatchNote, setFontMatchNote] = useState<string | undefined>(undefined)

  // Taste cards state
  const [tasteCards, setTasteCards] = useState<TasteCard[]>([])
  const [tasteLoadingMore, setTasteLoadingMore] = useState(false)
  const [tasteBillingError, setTasteBillingError] = useState<string | null>(null)

  // Step 7 audit + offer import + commit state
  const [auditLoading, setAuditLoading] = useState(false)
  const [auditProgressText, setAuditProgressText] = useState<string | null>(null)
  const [offersMeta, setOffersMeta] = useState<{ shopifyEnabled: boolean; shop?: string }>({
    shopifyEnabled: false,
  })
  const [committing, setCommitting] = useState(false)
  const [finishing, setFinishing] = useState(false)

  const cancelledRef = useRef(false)
  const resumedRef = useRef(false)
  const serverSyncedRef = useRef(false)
  const researchStartedForRef = useRef<string | null>(null)
  const kitDraftStartedForRef = useRef<string | null>(null)
  const tasteWave1StartedForRef = useRef<string | null>(null)
  const tasteWave2StartedForRef = useRef<string | null>(null)
  const auditStartedForRef = useRef<string | null>(null)
  const [storeHydrated, setStoreHydrated] = useState(() =>
    typeof window !== 'undefined' ? useBrandStore.persist.hasHydrated() : false
  )

  const brand: BrandData | null = brandId ? brands[brandId] || null : null
  const brandInfo = brand?.brandInfo || null
  const visualKit: BrandVisualKit = useMemo(
    () => brand?.visualKit || defaultVisualKit(),
    [brand?.visualKit]
  )

  useEffect(() => {
    cancelledRef.current = false
    if (useBrandStore.persist.hasHydrated()) {
      const t = window.setTimeout(() => setStoreHydrated(true), 0)
      return () => {
        cancelledRef.current = true
        window.clearTimeout(t)
      }
    }
    const unsub = useBrandStore.persist.onFinishHydration(() => {
      setStoreHydrated(true)
    })
    return () => {
      cancelledRef.current = true
      unsub()
    }
  }, [])

  // Pre-fill website typed on the marketing home page once
  useEffect(() => {
    if (!mounted) return
    try {
      const typed = localStorage.getItem(START_SITE_KEY)
      if (!typed) return
      localStorage.removeItem(START_SITE_KEY)
      setWebsite((prev) => prev || typed)
    } catch {
      // ignore storage errors
    }
  }, [mounted])

  // Resume an unfinished brand or redirect finished brands to Studio once hydrated
  useEffect(() => {
    if (!mounted || !storeHydrated || resumedRef.current || brandId) return

    const applyResume = (allBrands: Record<string, BrandData>, currentActiveId: string | null): boolean => {
      const sp = new URLSearchParams(window.location.search)
      const isNew = sp.get('new') === '1'
      const urlId = sp.get('brandId')

      if (urlId && allBrands[urlId]) {
        const target = allBrands[urlId]
        if (isOnboardingComplete(target)) {
          resumedRef.current = true
          router.replace(`/studio?brandId=${encodeURIComponent(urlId)}`)
          return true
        }
        resumedRef.current = true
        setBrandId(urlId)
        setActiveBrand(urlId)
        setBrandName(target.brandInfo?.name || '')
        setWebsite(target.brandInfo?.website || '')
        setGoal(target.brandInfo?.primaryGoals?.[0] || '')
        const savedStep = target.brandInfo?.onboarding?.step
        setStep(typeof savedStep === 'number' && savedStep >= 1 && savedStep <= TOTAL_STEPS ? savedStep : 2)
        return true
      }

      if (isNew) return false

      const candidate =
        (currentActiveId && allBrands[currentActiveId] && !isOnboardingComplete(allBrands[currentActiveId])
          ? allBrands[currentActiveId]
          : null) ||
        Object.values(allBrands).find(
          (b) => b?.brandInfo?.onboarding && !isOnboardingComplete(b)
        ) ||
        null

      if (candidate) {
        resumedRef.current = true
        setBrandId(candidate.id)
        setActiveBrand(candidate.id)
        setBrandName(candidate.brandInfo?.name || '')
        setWebsite(candidate.brandInfo?.website || '')
        setGoal(candidate.brandInfo?.primaryGoals?.[0] || '')
        const savedStep = candidate.brandInfo?.onboarding?.step
        setStep(typeof savedStep === 'number' && savedStep >= 1 && savedStep <= TOTAL_STEPS ? savedStep : 2)
        window.history.replaceState(null, '', `/onboarding/v2?brandId=${encodeURIComponent(candidate.id)}`)
        return true
      }
      return false
    }

    const initialState = useBrandStore.getState()
    const timer = window.setTimeout(() => {
      if (cancelledRef.current || resumedRef.current) return
      const resumedLocally = applyResume(initialState.brands, initialState.activeBrandId)
      if (!resumedLocally && !serverSyncedRef.current) {
        serverSyncedRef.current = true
        void syncBrandsFromServer()
          .then((synced) => {
            if (!synced || cancelledRef.current || resumedRef.current) return
            const latest = useBrandStore.getState()
            applyResume(latest.brands, latest.activeBrandId)
          })
          .catch(() => {})
      }
    }, 0)
    return () => window.clearTimeout(timer)
  }, [mounted, storeHydrated, brands, brandId, router, setActiveBrand])

  const persistProgress = useCallback(
    async (targetBrandId: string, nextStep: number, completedStepId?: string) => {
      const live = useBrandStore.getState().brands[targetBrandId]
      if (!live?.brandInfo) return
      const prev = live.brandInfo.onboarding || {
        step: nextStep,
        done: [],
        startedAt: new Date().toISOString(),
      }
      const nextDone = completedStepId
        ? Array.from(new Set([...(prev.done || []), completedStepId]))
        : prev.done || []
      setBrandInfoForBrand(targetBrandId, {
        ...live.brandInfo,
        onboarding: {
          ...prev,
          step: nextStep,
          done: nextDone,
        },
      })
      await flushBrandSync(useBrandStore.getState().brands).catch(() => {})
    },
    [setBrandInfoForBrand]
  )

  const startResearchInBackground = useCallback(
    async (targetBrandId: string, name: string, site: string, founderGoal: string, files: File[]) => {
      researchStartedForRef.current = targetBrandId
      setResearchError(null)
      setResearchStatus('Reading your website...')

      let extractedDeckContext = ''
      let extractedProducts: string[] = []
      if (files.length > 0) {
        const parsedDocs: { source: string; text: string }[] = []
        for (const f of files.slice(0, 3)) {
          const fd = new FormData()
          fd.append('files', f)
          const res = await fetch('/api/upload', { method: 'POST', body: fd }).catch(() => null)
          if (res?.ok) {
            const json = await res.json().catch(() => ({}))
            if (json.documents?.[0]) parsedDocs.push(json.documents[0])
          }
        }
        if (parsedDocs.length > 0) {
          extractedDeckContext = parsedDocs.map((d) => `[${d.source}]\n${d.text.slice(0, 4000)}`).join('\n\n')
          const prodRes = await extractFromMultipleSources({
            parsedDocs,
            urls: site ? [site] : [],
          }).catch(() => null)
          if (prodRes?.success && prodRes.data?.offers?.length) {
            extractedProducts = prodRes.data.offers.map((p) => p.name)
          }
        }
      }

      const res = await runBackgroundResearch({
        brandName: name,
        website: site || undefined,
        goal: founderGoal || undefined,
        deckNotes: extractedDeckContext || undefined,
        extractedProducts,
        onProgress: (label) => {
          if (!cancelledRef.current) setResearchStatus(label)
        },
        isCancelled: () => cancelledRef.current,
      }).catch(() => ({ ok: false as const, error: 'Could not finish reading your website. You can continue and add details yourself.' }))

      if (cancelledRef.current) return
      if (!res.ok) {
        setResearchStatus(null)
        setResearchError(stripLongDashes(res.error))
        return
      }

      const cleanResearch = sanitizeObjectNoDashes(res.data)
      setResearchDataForBrand(targetBrandId, cleanResearch)

      // Merge research into brandInfo without overwriting platforms chosen in Step 3
      const live = useBrandStore.getState().brands[targetBrandId]
      if (live?.brandInfo) {
        const merged: BrandInfo = sanitizeObjectNoDashes({
          ...live.brandInfo,
          industry: cleanResearch.industry || live.brandInfo.industry || 'General',
          primaryAudiences: cleanResearch.discoveredAudiences || live.brandInfo.primaryAudiences || [],
          primaryGoals: founderGoal
            ? Array.from(new Set([founderGoal, ...(cleanResearch.discoveredGoals || [])]))
            : cleanResearch.discoveredGoals || live.brandInfo.primaryGoals || [],
          tone: cleanResearch.suggestedTone || live.brandInfo.tone || [],
          communicationStyle: cleanResearch.communicationStyle || live.brandInfo.communicationStyle || 'Short and plain',
          usp: cleanResearch.uspHypothesis || live.brandInfo.usp,
          competitors: cleanResearch.competitorAnalysis || live.brandInfo.competitors,
          coreProducts: cleanResearch.coreProducts || live.brandInfo.coreProducts || [],
          visualDirective: cleanResearch.visualDirective || live.brandInfo.visualDirective,
          extraNotes: extractedDeckContext || live.brandInfo.extraNotes,
        })
        setBrandInfoForBrand(targetBrandId, merged)
        void flushBrandSync(useBrandStore.getState().brands).catch(() => {})
      }

      setResearchStatus(null)
    },
    [setBrandInfoForBrand, setResearchDataForBrand]
  )

  const draftBrandKitInBackground = useCallback(
    async (targetBrandId: string, name: string, site?: string) => {
      if (kitDraftStartedForRef.current === targetBrandId) return
      const live = useBrandStore.getState().brands[targetBrandId]
      // Do not overwrite if user already has colours, font, or approved kit saved
      if (
        live?.visualKit &&
        (live.visualKit.approvedAt ||
          (live.visualKit.colours && live.visualKit.colours.length > 0) ||
          live.visualKit.font)
      ) {
        kitDraftStartedForRef.current = targetBrandId
        return
      }
      kitDraftStartedForRef.current = targetBrandId
      setKitDraftLoading(true)
      try {
        const draft = await detectWebsiteBrandKit({
          brandId: targetBrandId,
          brandName: name,
          website: site,
          research: live?.researchData,
        })
        if (cancelledRef.current) {
          kitDraftStartedForRef.current = null
          return
        }
        if (draft.fontMatchNote) setFontMatchNote(draft.fontMatchNote)

        const current = useBrandStore.getState().brands[targetBrandId]
        const prevKit = current?.visualKit || defaultVisualKit()
        // Only fill empty fields so any user edit made meanwhile is preserved
        const nextKit = syncVisualKitPalette({
          ...prevKit,
          logoDataUrl: prevKit.logoDataUrl || draft.logoDataUrl,
          logoName: prevKit.logoName || draft.logoName,
          font: prevKit.font || draft.matchedFont,
          colours: prevKit.colours && prevKit.colours.length > 0 ? prevKit.colours : draft.colours,
          voice:
            prevKit.voice && prevKit.voice.oneLine
              ? prevKit.voice
              : draft.voice,
          rules: prevKit.rules && prevKit.rules.length > 0 ? prevKit.rules : draft.rules,
          missing: draft.missing,
        })
        setVisualKitForBrand(targetBrandId, nextKit)
        void flushBrandSync(useBrandStore.getState().brands).catch(() => {})
      } finally {
        if (!cancelledRef.current) setKitDraftLoading(false)
      }
    },
    [setVisualKitForBrand]
  )

  const runTasteGeneration = useCallback(
    async (targetBrandId: string, wave: 1 | 2, firstEightAnswers?: TasteAnswer[], force = false) => {
      const live = useBrandStore.getState().brands[targetBrandId]
      const name = live?.brandInfo?.name || brandName || 'Your Brand'
      const industry = live?.brandInfo?.industry || ''
      const brandGoal = live?.brandInfo?.primaryGoals?.[0] || goal || ''
      const wave1Key = `${targetBrandId}:${industry.toLowerCase().trim()}`
      if (!force && wave === 1 && tasteWave1StartedForRef.current === wave1Key) return
      if (!force && wave === 2 && tasteWave2StartedForRef.current === targetBrandId) return
      if (wave === 1) tasteWave1StartedForRef.current = wave1Key
      if (wave === 2) tasteWave2StartedForRef.current = targetBrandId

      setTasteLoadingMore(true)
      try {
        const plan = await getTastePlan({
          brandName: name,
          industry: industry || undefined,
          goal: brandGoal || undefined,
          firstEightAnswers,
        }).catch(() => [])
        const slice = wave === 1 ? plan.slice(0, 8) : plan.slice(8, 20)
        if (wave === 1 && (live?.brandInfo?.tasteAnswers?.length || 0) === 0 && slice.length > 0) {
          setTasteCards([])
        }
        for (const item of slice) {
          if (cancelledRef.current) {
            if (wave === 1) tasteWave1StartedForRef.current = null
            else tasteWave2StartedForRef.current = null
            return
          }
          try {
            const latestBrand = useBrandStore.getState().brands[targetBrandId]
            const productPhotoUrls = (latestBrand?.visualKit?.productShots || [])
              .map((p) => p.dataUrl)
              .filter((u): u is string => Boolean(u))
            const res = await makeTasteCard({
              brandId: targetBrandId,
              brandName: name,
              industry: industry || 'Brand',
              planItem: item,
              firstEightAnswers,
              visualKit: latestBrand?.visualKit,
              productPhotoUrls,
            })
            if (cancelledRef.current) return
            if (!res.ok) {
              if (res.billingBlocked) {
                setTasteBillingError(res.error)
                break
              }
              continue
            }
            setTasteCards((prev) =>
              prev.some((c) => c.cardId === res.card.cardId) ? prev : [...prev, res.card]
            )
          } catch {
            // A single failed or timed-out card must never abort the rest of the deck.
            continue
          }
        }
      } catch {
        // Keep any cards already loaded and let the user retry cleanly.
      } finally {
        if (!cancelledRef.current) setTasteLoadingMore(false)
      }
    },
    [brandName, goal]
  )

  // Ensure taste cards and brand kit draft are populated when resuming mid-flow
  useEffect(() => {
    if (!brandId || !brandInfo) return
    if (step >= 3 && kitDraftStartedForRef.current !== brandId) {
      void draftBrandKitInBackground(brandId, brandInfo.name, brandInfo.website)
    }
    const wave1Key = `${brandId}:${(brandInfo.industry || '').toLowerCase().trim()}`
    const canStartTaste = step >= 6 || Boolean((brandInfo.industry || '').trim())
    if (canStartTaste && tasteWave1StartedForRef.current !== wave1Key && (brandInfo.tasteAnswers?.length || 0) === 0) {
      void runTasteGeneration(brandId, 1)
    }
    if (step >= 6 && tasteWave2StartedForRef.current !== brandId) {
      const existing = brandInfo.tasteAnswers || []
      if (existing.length >= 8) {
        void runTasteGeneration(brandId, 2, existing.slice(0, 8))
      }
    }
    if (step >= 7 && !brand?.researchData && researchStartedForRef.current !== brandId) {
      void startResearchInBackground(brandId, brandInfo.name, brandInfo.website || '', brandInfo.primaryGoals?.[0] || '', [])
    }
  }, [brandId, brandInfo, brand?.researchData, step, draftBrandKitInBackground, runTasteGeneration, startResearchInBackground])

  // Read posts as soon as competitors are confirmed (leaving step 4), so the audit is ready by step 7.
  // A run is keyed by the confirmed competitor list: changing the list later reads again.
  const triggerAudit = useCallback(
    async (targetBrandId: string, force = false) => {
      const live = useBrandStore.getState().brands[targetBrandId]
      if (!live?.brandInfo) return
      const approvedComps = (live.brandInfo.competitorHandles || []).filter((c) => Boolean(c.approvedAt))
      const runKey = targetBrandId + ':' + approvedComps.map((c) => c.name.toLowerCase()).sort().join('|')
      const saved = live.brandInfo.onboardingAudit
      const savedNames = new Set((saved?.accounts || []).filter((a) => a.side === 'competitor').map((a) => a.name.toLowerCase()))
      const savedMatches = Boolean(saved?.accounts?.length) && approvedComps.every((c) => savedNames.has(c.name.toLowerCase()))
      if (!force && savedMatches) {
        auditStartedForRef.current = runKey
        return
      }
      if (!force && auditStartedForRef.current === runKey) return
      auditStartedForRef.current = runKey

      setAuditLoading(true)
      setAuditProgressText(
        approvedComps.length
          ? `Reading recent posts from ${live.brandInfo.name} and ${approvedComps.map((c) => c.name).join(', ')}...`
          : `Reading recent posts from ${live.brandInfo.name}...`
      )
      try {
        const result: OnboardingAudit = await runOnboardingAudit(targetBrandId, {
          brandName: live.brandInfo.name,
          competitorNames: approvedComps.map((c) => c.name),
        })
        if (cancelledRef.current) {
          auditStartedForRef.current = null
          return
        }
        const latest = useBrandStore.getState().brands[targetBrandId]
        if (latest?.brandInfo) {
          setBrandInfoForBrand(targetBrandId, {
            ...latest.brandInfo,
            onboardingAudit: result,
          })
          void flushBrandSync(useBrandStore.getState().brands).catch(() => {})
        }
      } finally {
        if (!cancelledRef.current) {
          setAuditLoading(false)
          setAuditProgressText(null)
        }
      }
    },
    [setBrandInfoForBrand]
  )

  useEffect(() => {
    if (step >= 5 && brandId) void triggerAudit(brandId, false)
  }, [step, brandId, triggerAudit])

  useEffect(() => {
    if (step === 7 && brandId) {
      const controller = new AbortController()
      void fetch(`/api/offers?brandId=${encodeURIComponent(brandId)}`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { shopifyEnabled?: boolean; shop?: string } | null) => {
          if (data && !controller.signal.aborted) {
            setOffersMeta({ shopifyEnabled: Boolean(data.shopifyEnabled), shop: data.shop })
          }
        })
        .catch(() => {})
      return () => controller.abort()
    }
  }, [step, brandId, triggerAudit])

  // Step 2 Continue: create brand immediately, flush sync, check billing block, kick off background tasks
  const handleStep2Continue = async () => {
    const cleanName = brandName.trim()
    const cleanSite = website.trim()
    if (!cleanName && !cleanSite) {
      setStep2Error('Enter your brand name or website so BLANC knows who to read about.')
      return
    }
    setStep2Busy(true)
    setStep2Error(null)
    try {
      let activeId = brandId
      if (!activeId || !useBrandStore.getState().brands[activeId]) {
        activeId = `brand_${Date.now()}`
        const now = new Date().toISOString()
        const initialInfo: BrandInfo = sanitizeObjectNoDashes({
          name: cleanName || cleanSite.replace(/^https?:\/\//i, '').split('/')[0] || 'Untitled Brand',
          industry: '',
          website: cleanSite || undefined,
          aiResearchMode: true,
          primaryAudiences: [],
          primaryGoals: goal.trim() ? [goal.trim()] : [],
          tone: [],
          communicationStyle: '',
          platforms: [],
          referenceUrls: [],
          onboarding: {
            step: 3,
            done: ['welcome', 'website'],
            startedAt: now,
          },
        })
        createBrand(activeId, initialInfo)
        setVisualKitForBrand(activeId, defaultVisualKit())
        setStrategyApproved(false)
        setStrategyDeck(null)
        setBrandId(activeId)
        window.history.replaceState(null, '', `/onboarding/v2?brandId=${encodeURIComponent(activeId)}`)
      } else {
        const live = useBrandStore.getState().brands[activeId]
        if (live?.brandInfo) {
          setBrandInfoForBrand(activeId, {
            ...live.brandInfo,
            name: cleanName || live.brandInfo.name,
            website: cleanSite || undefined,
            primaryGoals: goal.trim() ? [goal.trim()] : live.brandInfo.primaryGoals || [],
            onboarding: {
              ...(live.brandInfo.onboarding || { step: 3, done: [], startedAt: new Date().toISOString() }),
              step: 3,
              done: Array.from(new Set([...(live.brandInfo.onboarding?.done || []), 'welcome', 'website'])),
            },
          })
        }
      }

      await flushBrandSync(useBrandStore.getState().brands).catch(() => {})
      const syncError = getSyncStatus().lastError
      if (syncError?.endsWith('/studio?tab=billing')) {
        setStep2Error(syncError)
        setStep2Busy(false)
        return
      }

      const finalId = activeId
      setStep(3)
      // Kick off background research and brand kit detection. Taste cards wait for industry/research or Step 6 so cards fit the brand's sector.
      void startResearchInBackground(finalId, cleanName || cleanSite, cleanSite, goal.trim(), deckFiles)
      void draftBrandKitInBackground(finalId, cleanName || cleanSite, cleanSite || undefined)
    } catch (err) {
      setStep2Error(stripLongDashes(err instanceof Error ? err.message : 'Could not save your brand.'))
    } finally {
      setStep2Busy(false)
    }
  }

  const goToStep = async (nextStep: number, completedId?: string) => {
    setStep(nextStep)
    window.scrollTo({ top: 0, behavior: 'smooth' })
    if (brandId) {
      await persistProgress(brandId, nextStep, completedId)
    }
  }

  const handlePlatformsChange = useCallback(
    (nextPlatforms: string[], nextHandles: Record<string, string>) => {
      if (!brandId) return
      const live = useBrandStore.getState().brands[brandId]
      if (!live?.brandInfo) return
      setBrandInfoForBrand(brandId, {
        ...live.brandInfo,
        platforms: nextPlatforms,
        platformHandles: nextHandles,
      })
    },
    [brandId, setBrandInfoForBrand]
  )

  const handleCompetitorsChange = useCallback(
    (nextCompetitors: CompetitorHandle[]) => {
      if (!brandId) return
      const live = useBrandStore.getState().brands[brandId]
      if (!live?.brandInfo) return
      setBrandInfoForBrand(brandId, {
        ...live.brandInfo,
        competitorHandles: nextCompetitors,
      })
      void flushBrandSync(useBrandStore.getState().brands).catch(() => {})
    },
    [brandId, setBrandInfoForBrand]
  )

  const handleVisualKitChange = useCallback(
    (nextKit: BrandVisualKit) => {
      if (!brandId) return
      const synced = syncVisualKitPalette(nextKit)
      setVisualKitForBrand(brandId, synced)
      const live = useBrandStore.getState().brands[brandId]
      if (live?.brandInfo) {
        const kitHexes = synced.colours?.length
          ? synced.colours.map((c) => c.hex).filter(Boolean)
          : synced.palette || []
        const bgHex = synced.colours?.find((c) => c.job === 'background')?.hex || kitHexes[0]
        const accentHex = synced.colours?.find((c) => c.job === 'accent')?.hex || kitHexes[1]
        const extraHexes = kitHexes.filter((h) => h && h !== bgHex && h !== accentHex)
        const nextLogos = synced.logoDataUrl
          ? [
              { id: 'kit_logo', name: synced.logoName || 'Brand logo', url: synced.logoDataUrl, type: 'image' as const, addedAt: new Date().toISOString() },
              ...(live.brandInfo.brandLogos || []).filter((l) => l.url !== synced.logoDataUrl && l.id !== 'kit_logo'),
            ]
          : live.brandInfo.brandLogos
        const nextInfo = {
          ...live.brandInfo,
          headingFont: synced.font || live.brandInfo.headingFont,
          ...(bgHex ? { primaryColorHex: bgHex } : {}),
          ...(accentHex ? { secondaryColorHex: accentHex } : {}),
          ...(extraHexes.length ? { additionalColors: extraHexes } : {}),
          ...(nextLogos ? { brandLogos: nextLogos } : {}),
        }
        setBrandInfoForBrand(brandId, {
          ...nextInfo,
          imageProfile: imageProfile(nextInfo, synced),
        })
      }
      void flushBrandSync(useBrandStore.getState().brands).catch(() => {})
    },
    [brandId, setVisualKitForBrand, setBrandInfoForBrand]
  )

  const handleTasteAnswersChange = useCallback(
    (answers: TasteAnswer[], summary: TasteSummary) => {
      if (!brandId) return
      const live = useBrandStore.getState().brands[brandId]
      if (!live?.brandInfo) return

      // Write loved and liked cards into visualKit.styleScreenshots (deduplicated)
      const prevKit = live.visualKit || defaultVisualKit()
      const existingNonTaste = (prevKit.styleScreenshots || []).filter((s) => !s.id.startsWith('taste_'))
      const likedRefs = answers
        .filter((a) => a.answer === 'love' || a.answer === 'like')
        .map((a) => ({
          id: `taste_${a.cardId}`,
          name: `Taste ${a.answer}: ${a.cardId}`,
          dataUrl: a.url,
        }))
      const nextKit: BrandVisualKit = {
        ...prevKit,
        styleScreenshots: [...existingNonTaste, ...likedRefs],
      }
      setVisualKitForBrand(brandId, nextKit)

      const baseProfile = imageProfile(live.brandInfo, nextKit)
      setBrandInfoForBrand(brandId, {
        ...live.brandInfo,
        tasteAnswers: answers,
        imageProfile: {
          ...baseProfile,
          feel: summary.profilePatch.feel,
          people: summary.profilePatch.people,
          settings: summary.profilePatch.settings,
          avoid: summary.profilePatch.avoid,
        },
      })
      void flushBrandSync(useBrandStore.getState().brands).catch(() => {})

      // Trigger adaptive second wave (cards 9-20) once the first 8 answers are in
      if (answers.length >= 8 && tasteWave2StartedForRef.current !== brandId) {
        void runTasteGeneration(brandId, 2, answers.slice(0, 8))
      }
    },
    [brandId, setVisualKitForBrand, setBrandInfoForBrand, runTasteGeneration]
  )

  const offerDrafts: OnboardingOfferDraft[] = useMemo(() => {
    if (!brandInfo) return []
    if (brandInfo.onboardingOfferDrafts) return brandInfo.onboardingOfferDrafts
    const seedNames = brand?.researchData?.coreProducts || brandInfo.coreProducts || []
    return seedOnboardingOfferDrafts(seedNames, readOffers(brandInfo), brand?.researchData)
  }, [brandInfo, brand?.researchData])

  const handleOfferDraftsChange = useCallback(
    (nextDrafts: OnboardingOfferDraft[]) => {
      if (!brandId) return
      const live = useBrandStore.getState().brands[brandId]
      if (!live?.brandInfo) return
      const keptNames = nextDrafts.map((d) => d.name.trim()).filter(Boolean)
      setBrandInfoForBrand(brandId, {
        ...live.brandInfo,
        onboardingOfferDrafts: nextDrafts,
        coreProducts: keptNames,
      })
      if (live.researchData) {
        setResearchDataForBrand(brandId, {
          ...live.researchData,
          coreProducts: keptNames,
        })
      }
      void flushBrandSync(useBrandStore.getState().brands).catch(() => {})
    },
    [brandId, setBrandInfoForBrand, setResearchDataForBrand]
  )

  const handleUpdateResearchField = useCallback(
    (key: keyof BrandResearch, val: string | string[]) => {
      if (!brandId) return
      const live = useBrandStore.getState().brands[brandId]
      if (!live?.researchData) return
      const next = sanitizeObjectNoDashes({ ...live.researchData, [key]: val })
      setResearchDataForBrand(brandId, next)
      if (live.brandInfo) {
        setBrandInfoForBrand(brandId, {
          ...live.brandInfo,
          usp: next.uspHypothesis || live.brandInfo.usp,
          communicationStyle: next.communicationStyle || live.brandInfo.communicationStyle,
          coreProducts: next.coreProducts || live.brandInfo.coreProducts,
        })
      }
      void flushBrandSync(useBrandStore.getState().brands).catch(() => {})
    },
    [brandId, setResearchDataForBrand, setBrandInfoForBrand]
  )

  const handleStep7Approve = async () => {
    if (!brandId) return
    const live = useBrandStore.getState().brands[brandId]
    if (!live?.researchData || !live.brandInfo) return

    setCommitting(true)
    setActiveBrand(brandId)
    try {
      const existingOffers = readOffers(live.brandInfo)
      const activeDrafts =
        live.brandInfo.onboardingOfferDrafts ||
        seedOnboardingOfferDrafts(
          live.researchData.coreProducts || live.brandInfo.coreProducts || [],
          existingOffers,
          live.researchData
        )
      const keptNames = activeDrafts.map((d) => d.name.trim()).filter(Boolean)
      const cleanResearch = sanitizeObjectNoDashes({
        ...live.researchData,
        coreProducts: keptNames,
      })
      setResearchDataForBrand(brandId, cleanResearch)

      // Turn kept Step 7 offer names into real offers without duplicating or deleting existing saved offers.
      const newOffers = buildNewOffersFromOnboardingDrafts(activeDrafts, existingOffers)
      let confirmedNewOffers: Offer[] = newOffers.map((offer) => ({
        ...offer,
        confirmedAt: offer.confirmedAt || new Date().toISOString(),
      }))

      if (newOffers.length > 0) {
        // Ensure brand document is saved before POST /api/offers reads it.
        await Promise.race([
          flushBrandSync(useBrandStore.getState().brands).catch(() => {}),
          new Promise((r) => setTimeout(r, 3000)),
        ])
        const requestId =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `00000000-0000-4000-8000-${String(Date.now()).slice(-12).padStart(12, '0')}`
        const apiResult = await Promise.race([
          fetch('/api/offers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              brandId,
              method: 'confirm',
              offers: newOffers,
              requestId,
              initial: false,
            }),
          })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
          new Promise<null>((r) => setTimeout(() => r(null), 6000)),
        ]) as { offers?: Offer[] } | null
        if (apiResult?.offers?.length) {
          confirmedNewOffers = apiResult.offers
        }
      }

      const latestAfterOffers = useBrandStore.getState().brands[brandId]
      if (latestAfterOffers?.brandInfo) {
        const priorOffers = readOffers(latestAfterOffers.brandInfo)
        const newIds = new Set(confirmedNewOffers.map((o) => o.id))
        const mergedOffers = [...priorOffers.filter((o) => !newIds.has(o.id)), ...confirmedNewOffers]
        setBrandInfoForBrand(brandId, {
          ...latestAfterOffers.brandInfo,
          coreProducts: keptNames,
          onboardingOfferDrafts: activeDrafts,
          ...(mergedOffers.length > 0 || latestAfterOffers.brandInfo.offers
            ? { offers: mergedOffers }
            : {}),
        })
      }

      // Seed Verified Claim Bank from approved research
      const seededClaims: Array<{ claim: string; source: 'founder' | 'scraped' | 'hypothesis'; sourceUrl?: string; approved: boolean }> = []
      const founderGoal = live.brandInfo.primaryGoals?.[0]
      if (founderGoal) {
        seededClaims.push({ claim: stripLongDashes(founderGoal), source: 'founder', approved: true })
      }
      for (const prod of cleanResearch.coreProducts || []) {
        if (prod.trim()) {
          seededClaims.push({
            claim: `Verified offering: ${stripLongDashes(prod.trim())}`,
            source: cleanResearch.websiteScraped ? 'scraped' : 'founder',
            sourceUrl: cleanResearch.websiteScraped ? live.brandInfo.website || undefined : undefined,
            approved: true,
          })
        }
      }
      if (cleanResearch.uspHypothesis && !/\[Hypothesis/i.test(cleanResearch.uspHypothesis)) {
        seededClaims.push({
          claim: stripLongDashes(cleanResearch.uspHypothesis),
          source: 'founder',
          approved: true,
        })
      }
      if (seededClaims.length > 0) {
        addClaimBankItems(seededClaims, brandId)
      }

      setResearchVerified(true)
      setStrategyApproved(false)
      setStrategyDeck(null)

      const now = new Date().toISOString()
      const researchTask: AgencyTask = {
        id: 'task_research',
        brandId,
        stage: 'research',
        assignedRole: 'niks',
        title: `${cleanResearch.brandName || live.brandInfo.name}: Brand Research`,
        subtitle: 'Confirmed by owner and saved to Brand Brain',
        status: 'approved',
        currentVersion: 1,
        payload: cleanResearch as unknown as Record<string, unknown>,
        versions: [
          {
            version: 1,
            payload: cleanResearch as unknown as Record<string, unknown>,
            changeSummary: 'Owner confirmed research',
            authorRole: 'user',
            createdAt: now,
          },
        ],
        updatedAt: now,
      }
      setAgencyTasks([researchTask])

      await persistProgress(brandId, 8, 'research')

      const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T | null> =>
        Promise.race([promise.catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))])

      await Promise.all([
        withTimeout(commitVerifiedResearch(brandId, cleanResearch), 4500),
        withTimeout(flushBrandSync(useBrandStore.getState().brands), 4500),
      ])

      setStep(8)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } finally {
      setCommitting(false)
    }
  }

  const handleStep8Finish = async () => {
    if (!brandId) return
    setFinishing(true)
    setActiveBrand(brandId)
    try {
      const live = useBrandStore.getState().brands[brandId]
      if (live?.brandInfo) {
        const now = new Date().toISOString()
        const prev = live.brandInfo.onboarding || { step: 8, done: [], startedAt: now }
        setBrandInfoForBrand(brandId, {
          ...live.brandInfo,
          onboarding: {
            ...prev,
            step: 8,
            done: Array.from(new Set([...(prev.done || []), 'playback'])),
            finishedAt: now,
          },
        })
      }
      setOnboardingStage('fork')
      completeOnboarding()
      await Promise.race([
        flushBrandSync(useBrandStore.getState().brands).catch(() => {}),
        new Promise((r) => setTimeout(r, 4000)),
      ])
      router.push(`/studio?kickoff=fork&brandId=${encodeURIComponent(brandId)}`)
    } finally {
      setFinishing(false)
    }
  }

  if (!mounted) {
    return <div className="site ob-shell" />
  }

  const pct = Math.round((step / TOTAL_STEPS) * 100)
  const playbackSentence = brand ? buildPlaybackSentence(brand) : `${brandName || 'Your brand'}: ready to plan your posts. Right?`

  return (
    <div className="site ob-shell">
      <header className="ob-header">
        <div className="ob-header-inner">
          <button
            type="button"
            onClick={() => router.push('/dashboard')}
            aria-label="Back to your brands"
            style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }}
          >
            <Logo width={112} />
          </button>

          <div className="ob-progress-wrap" aria-label={`Step ${step} of ${TOTAL_STEPS}`}>
            <span className="ob-step-label" data-testid="onboarding-step-counter">
              Step {step} of {TOTAL_STEPS}
            </span>
            <div
              className="ob-progress-track"
              role="progressbar"
              aria-valuemin={1}
              aria-valuemax={TOTAL_STEPS}
              aria-valuenow={step}
            >
              <div className="ob-progress-fill" style={{ width: `${pct}%` }} />
            </div>
          </div>
        </div>
      </header>

      <main className={step === 4 ? 'ob-main ob-main-wide' : 'ob-main'}>
        {step === 1 && <StepWelcome onStart={() => setStep(2)} />}

        {step === 2 && (
          <StepWebsite
            brandName={brandName}
            website={website}
            goal={goal}
            deckFiles={deckFiles}
            busy={step2Busy}
            error={step2Error}
            onBrandNameChange={setBrandName}
            onWebsiteChange={setWebsite}
            onGoalChange={setGoal}
            onAddDeckFiles={(picked) =>
              setDeckFiles((prev) => {
                const existing = new Set(prev.map((f) => f.name))
                return [...prev, ...picked.filter((f) => !existing.has(f.name))]
              })
            }
            onRemoveDeckFile={(name) => setDeckFiles((prev) => prev.filter((f) => f.name !== name))}
            onBack={() => setStep(1)}
            onContinue={() => void handleStep2Continue()}
          />
        )}

        {step === 3 && brandId && brandInfo && (
          <StepPlatforms
            brandId={brandId}
            brandName={brandInfo.name}
            website={brandInfo.website}
            selectedPlatforms={brandInfo.platforms || []}
            platformHandles={brandInfo.platformHandles || {}}
            onChange={handlePlatformsChange}
            onBack={() => void goToStep(2)}
            onContinue={() => void goToStep(4, 'platforms')}
          />
        )}

        {step === 4 && brandId && brandInfo && (
          <StepCompetitors
            brandId={brandId}
            brandName={brandInfo.name}
            selectedPlatforms={brandInfo.platforms || []}
            competitors={brandInfo.competitorHandles || []}
            onChange={handleCompetitorsChange}
            onBack={() => void goToStep(3)}
            onSkip={() => void goToStep(5, 'competitors')}
            onContinue={() => void goToStep(5, 'competitors')}
          />
        )}

        {step === 5 && brandId && brandInfo && (
          <StepBrandKit
            brandId={brandId}
            brandName={brandInfo.name}
            kit={visualKit}
            fontMatchNote={fontMatchNote}
            loadingDraft={kitDraftLoading}
            onChange={handleVisualKitChange}
            onApprove={handleVisualKitChange}
            onBack={() => void goToStep(4)}
            onContinue={() => void goToStep(6, 'brand_kit')}
          />
        )}

        {step === 6 && brandId && brandInfo && (
          <StepTaste
            brandName={brandInfo.name}
            cards={tasteCards}
            loadingMore={tasteLoadingMore}
            billingError={tasteBillingError}
            answers={brandInfo.tasteAnswers || []}
            savedFeel={brandInfo.imageProfile?.feel}
            onAnswersChange={handleTasteAnswersChange}
            onConfirmSummary={(summary) =>
              handleTasteAnswersChange(brandInfo.tasteAnswers || [], summary)
            }
            onRetryLoad={() => {
              const existing = brandInfo.tasteAnswers || []
              if (existing.length >= 8) {
                void runTasteGeneration(brandId, 2, existing.slice(0, 8), true)
              } else {
                void runTasteGeneration(brandId, 1, undefined, true)
              }
            }}
            onBack={() => void goToStep(5)}
            onSkip={() => void goToStep(7, 'taste')}
            onContinue={() => void goToStep(7, 'taste')}
          />
        )}

        {step === 7 && brandId && brandInfo && (
          <StepResearch
            brandId={brandId}
            brandName={brandInfo.name}
            research={brand?.researchData || null}
            researchStatus={researchStatus}
            researchError={researchError}
            offerDrafts={offerDrafts}
            shopifyEnabled={offersMeta.shopifyEnabled}
            shopDomain={offersMeta.shop}
            audit={brandInfo.onboardingAudit || null}
            auditLoading={auditLoading}
            auditProgressText={auditProgressText}
            committing={committing}
            onUpdateField={handleUpdateResearchField}
            onOfferDraftsChange={handleOfferDraftsChange}
            onRetryResearch={() =>
              void startResearchInBackground(brandId, brandInfo.name, brandInfo.website || '', goal.trim(), deckFiles)
            }
            onRetryAudit={() => void triggerAudit(brandId, true)}
            onBack={() => void goToStep(6)}
            onApprove={() => void handleStep7Approve()}
          />
        )}

        {step === 8 && brandId && (
          <StepPlayback
            sentence={playbackSentence}
            finishing={finishing}
            onYes={() => void handleStep8Finish()}
            onJumpToStep={(target) => void goToStep(target)}
            onBack={() => void goToStep(7)}
          />
        )}
      </main>

      {researchStatus && step >= 3 && step <= 6 && (
        <div className="ob-bg-pill" role="status" aria-live="polite" data-testid="bg-research-pill">
          <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--blue)' }} />
          <span>{researchStatus}</span>
        </div>
      )}
    </div>
  )
}
