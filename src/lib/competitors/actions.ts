'use server'

import { requireUser } from '@/lib/auth/session'
import { getAdmin } from '@/lib/server/admin'
import { brandMayRun } from '@/lib/billing/entitlements'
import { extractWebsiteContent } from '@/lib/jina'
import { callZdrChat } from '@/lib/zdr-provider'
import type { BrandData } from '@/stores/brand'
import { apifyToken, readApifyPosts, searchGoogle } from './apify'
import { AUDIT_PLATFORMS, runAudit, type AuditTarget, type OnboardingAudit } from './audit'
import {
  PLATFORMS, findPages as findPagesFor, pageLink, scanCompetitors as scanFor,
  type CompetitorScan, type FoundPages, type Platform, type ScanDeps,
} from './scan'

/**
 * Server actions for onboarding (brief 3, section 6). Each one checks that the signed-in user can read the brand
 * (row-level security on brand_documents) and that the brand may spend, before any paid call. Nothing here throws to
 * the screen: trouble comes back as "failed", "none" or null, and the owner carries on.
 */

async function readBrand(brandId: unknown): Promise<BrandData | null> {
  if (typeof brandId !== 'string' || !brandId || brandId.length > 100) return null
  const { supabase } = await requireUser()
  const { data } = await supabase.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle()
  return (data?.data as BrandData | undefined) ?? null
}

async function maySpend(brandId: string): Promise<boolean> {
  const admin = getAdmin()
  if (!admin) return process.env.NODE_ENV !== 'production'
  return (await brandMayRun(admin, brandId).catch(() => ({ ok: false as const, reason: '' }))).ok
}

function tickedPlatforms(brand: BrandData): Platform[] {
  const ticked = (brand.brandInfo?.platforms || []).map(name => {
    const lower = name.toLowerCase().trim()
    return lower === 'twitter' || lower === 'x (twitter)' ? 'x' : lower
  }).filter((name): name is Platform => (PLATFORMS as string[]).includes(name))
  return ticked.length ? [...new Set(ticked)] : PLATFORMS
}

function deps(): ScanDeps {
  const token = apifyToken()
  return {
    search: queries => searchGoogle(token, queries),
    readWebsite: url => extractWebsiteContent(url),
    think: async (system, user) => (await callZdrChat({
      job: 'competitor-scan', system, user, maxTokens: 1800, temperature: 0.2,
    })).text,
  }
}

const cleanText = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''

export async function scanCompetitors(brandId: string, exclude?: string[]): Promise<CompetitorScan> {
  try {
    const brand = await readBrand(brandId)
    if (!brand?.brandInfo || !(await maySpend(brandId))) {
      console.info('[BLANC:competitor-scan]', JSON.stringify({ status: 'failed', why: brand?.brandInfo ? 'plan or credit limit' : 'brand not found' }))
      return { status: 'failed', competitors: [] }
    }
    const info = brand.brandInfo
    const skip = (Array.isArray(exclude) ? exclude : []).map(name => cleanText(name, 80)).filter(Boolean).slice(0, 40)
    return await scanFor({
      name: info.name, website: info.website, industry: info.industry, products: info.coreProducts,
      audience: info.primaryAudiences, summary: info.usp,
    }, skip, tickedPlatforms(brand), deps())
  } catch {
    return { status: 'failed', competitors: [] }
  }
}

export async function findPages(brandId: string, name: string, website?: string): Promise<FoundPages | null> {
  try {
    const brand = await readBrand(brandId)
    const cleanName = cleanText(name, 80)
    if (!brand || !cleanName || !(await maySpend(brandId))) return null
    return await findPagesFor(cleanName, cleanText(website, 300) || undefined, tickedPlatforms(brand), deps())
  } catch {
    return null
  }
}

export async function runOnboardingAudit(brandId: string): Promise<OnboardingAudit> {
  const empty = { ranAt: new Date().toISOString(), accounts: [] }
  try {
    const brand = await readBrand(brandId)
    if (!brand?.brandInfo || !(await maySpend(brandId))) return empty
    const handlesOf = (raw: Record<string, string> | undefined) => Object.fromEntries(AUDIT_PLATFORMS.flatMap(platform => {
      const link = raw?.[platform] ? pageLink(platform, raw[platform]) : null
      return link ? [[platform, link]] : []
    })) as AuditTarget['handles']
    const targets: AuditTarget[] = [
      { side: 'brand', name: brand.brandInfo.name, handles: handlesOf(brand.brandInfo.platformHandles) },
      ...(brand.brandInfo.competitorHandles || []).filter(c => c.approvedAt).slice(0, 5)
        .map(c => ({ side: 'competitor' as const, name: c.name, handles: handlesOf(c.handles) })),
    ]
    const token = apifyToken()
    return await runAudit(targets, (platform, profile) => readApifyPosts(token, platform, profile), new Date())
  } catch {
    return empty
  }
}
