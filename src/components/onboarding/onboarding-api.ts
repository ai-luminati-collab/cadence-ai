// Single adapter for onboarding external / Claude-owned capabilities.
// When NEXT_PUBLIC_ONBOARDING_FAKES === '1', returns deterministic canned data from ./fakes.ts
// with zero real picture, Apify, or web-search calls.
// Otherwise, calls the real server actions from @/lib/competitors/actions, @/actions/brandKit,
// @/actions/taste, and @/actions/research.

import {
  pollDeepResearch,
  researchBrand,
  startBrandDeepResearch,
  synthesizeResearchReport,
  type BrandResearch,
} from '@/actions/research'
import {
  detectWebsiteBrandKitAction,
  selectGoogleFontAction,
} from '@/actions/brandKit'
import {
  getTasteCardPlanAction,
  pollTasteCardAction,
  startTasteCardAction,
  type TasteCardPlanItem,
} from '@/actions/taste'
import {
  findPages as findPagesAction,
  runOnboardingAudit as runOnboardingAuditAction,
  scanCompetitors as scanCompetitorsAction,
} from '@/lib/competitors/actions'
import { parallelCall } from '@/lib/parallel-call'
import type { CompetitorScan, FoundPages, Platform } from '@/lib/competitors/scan'
import type { AuditAccount, AuditPost, OnboardingAudit } from '@/lib/competitors/audit'
import type { BrandVisualKit } from '@/stores/brand'
import type { TasteAnswer, TasteCard } from '@/lib/onboarding-contracts'
import {
  buildFakeTasteCards,
  fakeDetectWebsiteBrandKit,
  fakeFindPages,
  fakeResearchBrand,
  fakeRunOnboardingAudit,
  fakeScanCompetitors,
  type WebsiteKitDraft,
} from './fakes'


const run = <T,>(job: string, ...args: unknown[]) => parallelCall<T>('/api/onboarding/run', job, ...args)

export type { CompetitorScan, FoundPages, Platform }
export type { AuditAccount, AuditPost, OnboardingAudit }
export type { TasteAnswer, TasteCard }
export type { WebsiteKitDraft } from './fakes'

export function isOnboardingFakesEnabled(): boolean {
  return process.env.NEXT_PUBLIC_ONBOARDING_FAKES === '1'
}

/**
 * Search the web for this brand's competitors.
 * `exclude` holds names already kept or removed so removed ones never come back.
 */
export async function scanCompetitors(
  brandId: string,
  exclude?: string[]
): Promise<CompetitorScan> {
  if (isOnboardingFakesEnabled()) {
    return fakeScanCompetitors(brandId, exclude)
  }
  return run<Awaited<ReturnType<typeof scanCompetitorsAction>>>('scanCompetitors', brandId, exclude)
}

/**
 * Find the social pages of one brand by name (and website if known).
 * Used for the brand itself in Step 3 and for competitors added by name in Step 4.
 */
export async function findPages(
  brandId: string,
  name: string,
  website?: string
): Promise<FoundPages | null> {
  if (isOnboardingFakesEnabled()) {
    return fakeFindPages(brandId, name, website)
  }
  return run<Awaited<ReturnType<typeof findPagesAction>>>('findPages', brandId, name, website)
}

/**
 * Run the initial onboarding audit across the brand and approved competitors.
 */
export async function runOnboardingAudit(
  brandId: string,
  context?: { brandName?: string; competitorNames?: string[] }
): Promise<OnboardingAudit> {
  if (isOnboardingFakesEnabled()) {
    return fakeRunOnboardingAudit(brandId, context)
  }
  return run<Awaited<ReturnType<typeof runOnboardingAuditAction>>>('runOnboardingAudit', brandId)
}

/**
 * Inspect the brand's website for font, logo, colours, and initial Brand Kit draft.
 */
export async function detectWebsiteBrandKit(params: {
  brandId: string
  brandName: string
  website?: string
  research?: BrandResearch | null
}): Promise<WebsiteKitDraft> {
  if (isOnboardingFakesEnabled()) {
    return fakeDetectWebsiteBrandKit(params.brandName, params.website)
  }
  const res = await run<Awaited<ReturnType<typeof detectWebsiteBrandKitAction>>>('detectWebsiteBrandKitAction', params)
  if (res.ok && res.data) return res.data
  return {
    colours: [],
    matchedFont: 'Inter',
    voice: { oneLine: '', useWords: [], neverWords: [] },
    rules: [],
    missing: [
      'Could not read your website automatically. Add your logo, colours, and voice below.',
    ],
  }
}

/**
 * Download a chosen Google Font woff2 into brand-media and return { font, fontUrl }.
 */
export async function selectBrandGoogleFont(params: {
  brandId: string
  family: string
}): Promise<{ ok: true; font: string; fontUrl?: string } | { ok: false; error: string }> {
  if (isOnboardingFakesEnabled()) {
    return {
      ok: true,
      font: params.family,
      fontUrl: `https://fonts.gstatic.com/fake/${encodeURIComponent(params.family.toLowerCase().replace(/\s+/g, '-'))}.woff2`,
    }
  }
  return run<Awaited<ReturnType<typeof selectGoogleFontAction>>>('selectGoogleFontAction', params)
}

/**
 * Build the 20-card taste plan (first 8 diverse across curated clusters,
 * cards 9-20 leaning toward liked looks with 1 contrast card in every 4).
 */
export async function getTastePlan(params: {
  brandName: string
  industry?: string
  goal?: string
  firstEightAnswers?: TasteAnswer[]
}): Promise<TasteCardPlanItem[]> {
  if (isOnboardingFakesEnabled()) {
    const cards = buildFakeTasteCards(params.brandName, 20)
    return cards.map((c) => ({
      cardId: c.cardId,
      cluster: c.cluster,
      isContrast: Boolean(c.isContrast),
      subjectPrompt: `${c.cluster} visual for ${params.brandName}`,
      tags: c.tags,
      fakeUrl: c.url,
    }))
  }
  try {
    return await run<Awaited<ReturnType<typeof getTasteCardPlanAction>>>('getTasteCardPlanAction', params)
  } catch {
    return []
  }
}

/**
 * Generate a single taste card picture (queued GPT Image 2 via startTasteCard / pollTasteCard,
 * or instant local SVG card under fakes).
 */
export async function makeTasteCard(params: {
  brandId: string
  brandName: string
  industry: string
  planItem: TasteCardPlanItem
  firstEightAnswers?: TasteAnswer[]
  visualKit?: BrandVisualKit | null
  productPhotoUrls?: string[]
  signal?: AbortSignal
}): Promise<{ ok: true; card: TasteCard } | { ok: false; error: string; billingBlocked?: boolean }> {
  if (isOnboardingFakesEnabled()) {
    const fallbackUrl =
      params.planItem.fakeUrl ||
      buildFakeTasteCards(params.brandName, 20).find((c) => c.cardId === params.planItem.cardId)?.url ||
      buildFakeTasteCards(params.brandName, 1)[0].url
    return {
      ok: true,
      card: {
        cardId: params.planItem.cardId,
        url: fallbackUrl,
        cluster: params.planItem.cluster,
        isContrast: params.planItem.isContrast,
        tags: params.planItem.tags,
      },
    }
  }

  if (params.planItem.libraryUrl) {
    return {
      ok: true,
      card: {
        cardId: params.planItem.cardId,
        url: params.planItem.libraryUrl,
        cluster: params.planItem.cluster,
        isContrast: params.planItem.isContrast,
        tags: params.planItem.tags,
      },
    }
  }

  try {
    const started = await run<Awaited<ReturnType<typeof startTasteCardAction>>>('startTasteCardAction', {
      brandId: params.brandId,
      cardId: params.planItem.cardId,
      firstEightAnswers: params.firstEightAnswers,
      visualKit: params.visualKit,
      productPhotoUrls: params.productPhotoUrls,
    })

    if (!started?.success) {
      return {
        ok: false,
        error: started?.error || 'Could not make this picture.',
        billingBlocked: Boolean(started?.error?.endsWith('/studio?tab=billing')),
      }
    }

    if (started.status === 'done' && started.url) {
      return {
        ok: true,
        card: {
          cardId: params.planItem.cardId,
          url: started.url,
          cluster: params.planItem.cluster,
          isContrast: params.planItem.isContrast,
          tags: params.planItem.tags,
        },
      }
    }

    if (started.status === 'queued' && started.jobToken) {
      const deadline = Date.now() + 90_000
      while (Date.now() < deadline) {
        if (params.signal?.aborted) {
          return { ok: false, error: 'Cancelled.' }
        }
        await new Promise((r) => setTimeout(r, 2500))
        const polled = await run<Awaited<ReturnType<typeof pollTasteCardAction>>>('pollTasteCardAction', {
          brandId: params.brandId,
          cardId: params.planItem.cardId,
          jobToken: started.jobToken,
        }).catch(() => ({ success: false as const, error: 'Could not reach the server.' }))
        if (!polled?.success) {
          return { ok: false, error: polled?.error || 'Could not finish this picture.' }
        }
        if (polled.status === 'done' && polled.url) {
          return {
            ok: true,
            card: {
              cardId: params.planItem.cardId,
              url: polled.url,
              cluster: params.planItem.cluster,
              isContrast: params.planItem.isContrast,
              tags: params.planItem.tags,
            },
          }
        }
      }
    }

    return { ok: false, error: 'This picture took too long.' }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not load this picture.',
    }
  }
}

/**
 * Run brand research in the background (uses existing deep-research -> quick-research flow,
 * or fast fake research under NEXT_PUBLIC_ONBOARDING_FAKES=1).
 */
export async function runBackgroundResearch(params: {
  brandName: string
  website?: string
  goal?: string
  deckNotes?: string
  extractedProducts?: string[]
  onProgress?: (label: string) => void
  isCancelled?: () => boolean
}): Promise<{ ok: true; data: BrandResearch } | { ok: false; error: string }> {
  if (isOnboardingFakesEnabled()) {
    params.onProgress?.('Reading your website...')
    await new Promise((r) => setTimeout(r, 120))
    if (params.isCancelled?.()) return { ok: false, error: 'Cancelled' }
    const fake = await fakeResearchBrand(params.brandName, params.website, params.goal)
    if (params.extractedProducts?.length) {
      fake.coreProducts = Array.from(new Set([...(fake.coreProducts || []), ...params.extractedProducts]))
    }
    return { ok: true, data: fake }
  }

  const combinedBrief = [
    params.goal ? `Founder goal: ${params.goal}` : '',
    params.deckNotes ? `Uploaded Brand Deck Summary:\n${params.deckNotes.slice(0, 3500)}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')

  params.onProgress?.('Reading your website...')
  let finalResearch: BrandResearch | null = null

  const started = await run<Awaited<ReturnType<typeof startBrandDeepResearch>>>('startBrandDeepResearch', 
    params.brandName.trim() || undefined,
    undefined,
    params.website?.trim() || undefined,
    combinedBrief || undefined
  )

  if (started.success && started.interactionId) {
    params.onProgress?.('Studying your market and buyers...')
    for (let attempt = 0; attempt < 48; attempt++) {
      if (params.isCancelled?.()) return { ok: false, error: 'Cancelled' }
      await new Promise((r) => setTimeout(r, 5000))
      const poll = await run<Awaited<ReturnType<typeof pollDeepResearch>>>('pollDeepResearch', started.interactionId)
      if (poll.status === 'completed' && poll.report) {
        params.onProgress?.('Writing up what BLANC found...')
        const synth = await run<Awaited<ReturnType<typeof synthesizeResearchReport>>>('synthesizeResearchReport', 
          poll.report,
          params.brandName.trim() || params.website?.trim() || 'Brand',
          'Consumer Brand'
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
    params.onProgress?.('Reading your website...')
    const quick = await run<Awaited<ReturnType<typeof researchBrand>>>('researchBrand', 
      params.brandName.trim() || params.website?.trim() || 'Brand',
      'General',
      params.website?.trim() || undefined,
      combinedBrief || undefined
    )
    if (quick.success && quick.data) {
      finalResearch = quick.data
    }
  }

  if (!finalResearch) {
    return {
      ok: false,
      error: started.error || 'Could not finish reading your website right now.',
    }
  }

  if (params.extractedProducts?.length) {
    finalResearch.coreProducts = Array.from(
      new Set([...(finalResearch.coreProducts || []), ...params.extractedProducts])
    )
  }

  return { ok: true, data: finalResearch }
}
