'use server'

import { createClient as createAdminClient } from '@supabase/supabase-js'
import { guardAI, requireUser } from '@/lib/auth/session'
import { withOwnerAi } from '@/lib/billing/ai-usage'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin } from '@/lib/server/admin'
import {
  pollFalVisualJob,
  signFalVisualJob,
  startFalVisualJob,
  verifyFalVisualJob,
} from '@/lib/fal-visual-router'
import { libraryVibeClusters, readReferenceLibrary } from '@/lib/reference-library'
import { STYLE_PATTERN_FIELDS } from '@/lib/style-patterns'
import type { BrandData, BrandVisualKit } from '@/stores/brand'
import type { TasteAnswer } from '@/lib/onboarding-contracts'

const BUCKET = 'brand-media'

export interface TasteCardPlanItem {
  cardId: string
  cluster: string
  isContrast: boolean
  subjectPrompt: string
  tags: Record<string, string>
  fakeUrl?: string
}

const CONTRAST_AXES: Array<{
  medium: string
  mix: 'graphics' | 'people' | 'balance'
  faces: 'real' | 'none'
  energy: string
  light: string
  framing: string
}> = [
  { medium: 'clean graphic editorial poster', mix: 'graphics', faces: 'none', energy: 'calm', light: 'soft daylight', framing: 'wide calm negative space' },
  { medium: 'bold graphic colour-block composition', mix: 'graphics', faces: 'none', energy: 'bold', light: 'crisp studio light', framing: 'tight bold crop' },
  { medium: 'real documentary photograph with a real person', mix: 'people', faces: 'real', energy: 'calm', light: 'natural window light', framing: 'medium candid frame' },
  { medium: 'tactile close-up photograph of materials and hands', mix: 'balance', faces: 'none', energy: 'calm', light: 'directional side light', framing: 'close-up detail' },
  { medium: 'dark moody studio still life', mix: 'graphics', faces: 'none', energy: 'calm', light: 'low-key rim light', framing: 'wide atmospheric space' },
  { medium: 'bright playful illustration and cut shapes', mix: 'graphics', faces: 'none', energy: 'bold', light: 'bright even light', framing: 'flat lay overhead' },
  { medium: 'warm 35mm film moment with a real person in motion', mix: 'people', faces: 'real', energy: 'bold', light: 'warm golden hour', framing: 'wide candid frame' },
  { medium: 'minimalist object hero on a clean stone surface', mix: 'balance', faces: 'none', energy: 'calm', light: 'soft diffused studio', framing: 'close-up centred' },
]

/**
 * Builds up to 20 taste card specs grounded in `libraryVibeClusters()`.
 * Cards 1-8 spread across distinct clusters and contrast axes.
 * Cards 9-20 lean toward loved/liked looks when `firstEightAnswers` are provided,
 * inserting one deliberate contrast card in every four.
 */
export async function getTasteCardPlanAction(params: {
  brandName: string
  industry?: string
  firstEightAnswers?: TasteAnswer[]
}): Promise<TasteCardPlanItem[]> {
  const entries = readReferenceLibrary()
  const clusters = libraryVibeClusters(entries)
  const clusterNames = clusters.length > 0 ? clusters.map((c) => c.cluster) : ['editorial-minimal', 'bold-graphic', 'tactile-craft', 'documentary-real', 'dark-moody', 'bright-playful', 'warm-film', 'studio-product']

  const byCluster = new Map<string, (typeof entries)[number]>()
  for (const entry of entries) {
    if (!byCluster.has(entry.vibeCluster)) byCluster.set(entry.vibeCluster, entry)
  }

  const buildItem = (index: number, cluster: string, axis: (typeof CONTRAST_AXES)[number], isContrast: boolean): TasteCardPlanItem => {
    const sample = byCluster.get(cluster)
    const tags: Record<string, string> = {}
    for (const key of STYLE_PATTERN_FIELDS) {
      tags[key] = (sample?.[key] || '').trim() || (key === 'energy' ? axis.energy : key === 'light' ? axis.light : key === 'framing' ? axis.framing : key === 'people' ? (axis.faces === 'real' ? 'real person' : 'no people') : cluster)
    }
    tags.energy = axis.energy
    tags.light = axis.light
    tags.framing = axis.framing
    tags.mix = axis.mix
    tags.faces = axis.faces

    const industryLabel = params.industry || 'modern brand'
    const subjectPrompt = [
      `Create a ${axis.medium} suited for a ${industryLabel} brand (${cluster.replace(/-/g, ' ')} look).`,
      `Energy: ${tags.energy}. Light: ${tags.light}. Framing: ${tags.framing}.`,
      axis.faces === 'none' ? 'Do not include human faces.' : 'Include a natural, unposed real person.',
      `Mood: ${tags.mood}. Colours: ${tags.colours}. Strictly zero text, words, letters, or logos.`,
    ].join(' ')

    return {
      cardId: `taste_card_${index + 1}`,
      cluster,
      isContrast,
      subjectPrompt,
      tags,
    }
  }

  const plan: TasteCardPlanItem[] = []
  for (let i = 0; i < 8; i++) {
    plan.push(buildItem(i, clusterNames[i % clusterNames.length], CONTRAST_AXES[i % CONTRAST_AXES.length], false))
  }

  // Cards 9-20: lean toward liked/loved answers if available, with 1 contrast card in every 4.
  const positives = (params.firstEightAnswers || []).filter((a) => a.answer === 'love' || a.answer === 'like')
  const likedClusters = positives.length > 0
    ? Array.from(new Set(positives.map((a) => a.tags.mood || a.tags.setting || clusterNames[0])))
    : []
  const rejectedClusters = new Set(
    (params.firstEightAnswers || [])
      .filter((a) => a.answer === 'no')
      .map((a) => a.cardId)
  )
  const preferredPool = positives.length > 0
    ? plan.filter((item) => positives.some((p) => p.cardId === item.cardId)).map((i) => i.cluster)
    : clusterNames.slice(0, 4)
  const contrastPool = clusterNames.filter((c) => !preferredPool.includes(c))
  const safePreferred = preferredPool.length > 0 ? preferredPool : clusterNames
  const safeContrast = contrastPool.length > 0 ? contrastPool : clusterNames

  void likedClusters
  void rejectedClusters

  for (let i = 8; i < 20; i++) {
    const isContrast = (i - 8) % 4 === 3
    const cluster = isContrast
      ? safeContrast[(i - 8) % safeContrast.length]
      : safePreferred[(i - 8) % safePreferred.length]
    const axis = CONTRAST_AXES[(i + (isContrast ? 3 : 0)) % CONTRAST_AXES.length]
    plan.push(buildItem(i, cluster, axis, isContrast))
  }

  return plan
}

async function storeTasteImageInBrandMedia(
  brandId: string,
  userId: string,
  cardId: string,
  sourceUrl: string
): Promise<string> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!supabaseUrl || !serviceRoleKey || !/^https:\/\//i.test(sourceUrl)) return sourceUrl

  try {
    const res = await fetch(sourceUrl, { signal: AbortSignal.timeout(15_000) })
    if (!res.ok) return sourceUrl
    const bytes = Buffer.from(await res.arrayBuffer())
    const admin = createAdminClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    await admin.storage.createBucket(BUCKET, { public: true }).catch(() => {})
    const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36) || 'user'
    const safeBrand = brandId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'shared'
    const objectPath = `${safeUser}/${safeBrand}/taste/${cardId}_${Date.now()}.png`
    const { error } = await admin.storage.from(BUCKET).upload(objectPath, bytes, {
      contentType: 'image/png',
      upsert: true,
    })
    if (!error) {
      const { data } = admin.storage.from(BUCKET).getPublicUrl(objectPath)
      if (data?.publicUrl) return data.publicUrl
    }
  } catch {
    // Keep original URL if storage copy fails.
  }
  return sourceUrl
}

async function readSavedBrandIdentity(brandId: string): Promise<{ brandName: string; industry: string } | null> {
  if (!brandId || brandId.length > 100) return null
  try {
    const { supabase } = await requireUser()
    const { data } = await supabase.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle()
    const doc = data?.data as BrandData | undefined
    if (doc?.brandInfo) {
      return {
        brandName: (doc.brandInfo.name || '').trim().slice(0, 120) || 'Brand',
        industry: (doc.brandInfo.industry || '').trim().slice(0, 120) || 'Brand',
      }
    }
  } catch {
    // Fall back to admin lookup in local dev when session cookies are absent
    if (process.env.NODE_ENV === 'development') {
      const admin = getAdmin()
      const { data } = await admin?.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle() ?? { data: null }
      const doc = data?.data as BrandData | undefined
      if (doc?.brandInfo) {
        return {
          brandName: (doc.brandInfo.name || '').trim().slice(0, 120) || 'Brand',
          industry: (doc.brandInfo.industry || '').trim().slice(0, 120) || 'Brand',
        }
      }
    }
  }
  return null
}

/**
 * Starts a GPT Image 2 job for a single taste card via startFalVisualJob directly,
 * using the same brand access and billing checks as the post production route.
 * Reads brandName and industry from the saved brand on the server, rebuilds the taste
 * plan server-side, and ignores any client-supplied prompt, brandName, or industry.
 */
export async function startTasteCardAction(params: {
  brandId: string
  cardId: string
  firstEightAnswers?: TasteAnswer[]
  visualKit?: BrandVisualKit | null
  productPhotoUrls?: string[]
}): Promise<
  | { success: true; status: 'done'; url: string }
  | { success: true; status: 'queued'; jobToken: string }
  | { success: false; error: string }
> {
  await guardAI()
  const access = await checkBrandAccess(params.brandId, 'edit')
  if (!access.ok) return { success: false, error: access.error }

  const savedIdentity = await readSavedBrandIdentity(params.brandId)
  if (!savedIdentity) return { success: false, error: 'Brand not found.' }

  const plan = await getTasteCardPlanAction({
    brandName: savedIdentity.brandName,
    industry: savedIdentity.industry,
    firstEightAnswers: params.firstEightAnswers,
  })
  const planItem = plan.find((item) => item.cardId === params.cardId)
  if (!planItem) {
    return { success: false, error: 'Unknown taste card.' }
  }

  return withOwnerAi(params.brandId, async () => {
    const started = await startFalVisualJob({
      brandName: savedIdentity.brandName,
      industry: savedIdentity.industry,
      subjectPrompt: planItem.subjectPrompt,
      aspect: '4:5',
      visualKit: params.visualKit,
      referenceImageUrls: (params.productPhotoUrls || []).slice(0, 2),
      hasProductPhotos: Boolean(params.productPhotoUrls?.length),
      preferTextFree: true,
    })
    if (!started.ok) return { success: false, error: started.error }
    if (started.status === 'done') {
      const stored = await storeTasteImageInBrandMedia(params.brandId, access.userId || 'user', planItem.cardId, started.data.imageUrl)
      return { success: true, status: 'done', url: stored }
    }
    return {
      success: true,
      status: 'queued',
      jobToken: signFalVisualJob(started.job, params.brandId),
    }
  })
}

export async function pollTasteCardAction(params: {
  brandId: string
  cardId: string
  jobToken: string
}): Promise<
  | { success: true; status: 'pending' }
  | { success: true; status: 'done'; url: string }
  | { success: false; error: string }
> {
  await guardAI()
  const access = await checkBrandAccess(params.brandId, 'edit')
  if (!access.ok) return { success: false, error: access.error }

  const job = verifyFalVisualJob(params.jobToken, params.brandId)
  if (!job) return { success: false, error: 'Picture session expired.' }

  const polled = await pollFalVisualJob(job)
  if (!polled.ok) return { success: false, error: polled.error }
  if (polled.status === 'done') {
    const stored = await storeTasteImageInBrandMedia(params.brandId, access.userId || 'user', params.cardId, polled.data.imageUrl)
    return { success: true, status: 'done', url: stored }
  }
  return { success: true, status: 'pending' }
}
