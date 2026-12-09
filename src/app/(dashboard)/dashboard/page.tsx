'use client'

import React, { useEffect, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import Image from 'next/image'
import Link from 'next/link'
import { Plus, ArrowRight, CheckCircle2, Sparkles, Calendar, Trash2, Cloud, RefreshCw, LogOut, AlertCircle } from 'lucide-react'
import { useBrandStore, syncBrandsFromServer, type BrandData } from '@/stores/brand'
import { subscribeSyncStatus, getSyncStatus, flushBrandSync, resetBrandSyncSession, type SyncStatusSnapshot } from '@/lib/sync/brandSync'
import { createClient } from '@/lib/supabase/client'
import { detectSectorCartridge } from '@/lib/sector-cartridges'
import { isOnboardingComplete } from '@/lib/brand-kit'

const emptySubscribe = () => () => {}

function getBrandStageLabel(brand: BrandData): { label: string; ready: boolean } {
  const posts = brand.agencyTasks?.filter((t) => t.stage === 'copy' || t.stage === 'visual') || []
  const approvedPosts = posts.filter((t) => t.status === 'approved').length
  if (posts.length > 0) {
    return { label: `2-Week Sprint (${approvedPosts}/${posts.length} approved)`, ready: true }
  }
  if (brand.strategyApproved) {
    return { label: 'Strategy Approved (Build Calendar)', ready: true }
  }
  if (brand.strategyDeck || brand.strategy) {
    return { label: 'Strategy Presentation Ready', ready: false }
  }
  if (brand.researchVerified) {
    return { label: 'Research Verified (Ready to Brief Team)', ready: false }
  }
  return { label: 'Research Pending', ready: false }
}

export default function DashboardPage() {
  const router = useRouter()
  const { brands, setActiveBrand, clearActiveBrand, deleteBrand } = useBrandStore()
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [syncSnap, setSyncSnap] = useState<SyncStatusSnapshot>(() => getSyncStatus())
  const [initialSyncing, setInitialSyncing] = useState(true)
  const [userEmail, setUserEmail] = useState<string | null>(null)

  useEffect(() => {
    const unsub = subscribeSyncStatus(setSyncSnap)
    let cancelled = false

    const supabase = createClient()
    supabase.auth
      .getUser()
      .then(({ data }) => {
        if (!cancelled) setUserEmail(data?.user?.email || null)
      })
      .catch(() => {})

    syncBrandsFromServer()
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setInitialSyncing(false)
      })

    return () => {
      cancelled = true
      unsub()
    }
  }, [])

  if (!mounted) {
    return (
      <div className="min-h-screen" style={{ backgroundColor: 'var(--studio-bg)' }} />
    )
  }

  const brandList = Object.values(brands).filter((b) => b && b.brandInfo)

  const handleCreateBrand = () => {
    clearActiveBrand()
    router.push('/onboarding/v2?new=1')
  }

  const handleSelectBrand = (id: string) => {
    setActiveBrand(id)
    const selected = brands[id]
    const needsResume = Boolean(selected?.brandInfo?.onboarding && !isOnboardingComplete(selected))
    const targetUrl = needsResume
      ? `/onboarding/v2?brandId=${encodeURIComponent(id)}`
      : `/studio?brandId=${encodeURIComponent(id)}`
    // Always use direct native navigation so Click #1 NEVER gets swallowed by in-flight Next.js sync Server Actions
    window.location.assign(targetUrl)
  }

  const handleRetrySync = async () => {
    await syncBrandsFromServer()
    await flushBrandSync(useBrandStore.getState().brands)
  }

  const handleSignOut = async () => {
    resetBrandSyncSession()
    const supabase = createClient()
    await supabase.auth.signOut().catch(() => {})
    // Full reload so no brand stays in memory for the next person
    window.location.assign('/login')
  }

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink)' }}
    >
      {/* Top Bar */}
      <header
        className="px-6 sm:px-10 py-4 border-b flex flex-wrap items-center justify-between gap-3"
        style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-surface)' }}
      >
        <div className="flex items-center gap-3">
          <Image
            src="/blanc-logo.svg"
            alt="BLANC"
            width={28}
            height={28}
            className="rounded-md border border-white/15"
          />
          <span className="text-base font-semibold tracking-[0.14em] uppercase">BLANC</span>
          <span
            className="text-[11px] font-mono px-2 py-0.5 rounded-full border"
            style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
          >
            Agency OS
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Cloud Sync Indicator */}
          {syncSnap.state === 'error' ? (
            <button
              type="button"
              onClick={handleRetrySync}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-red-500/40 bg-red-500/10 text-red-400 text-[11px] font-mono hover:bg-red-500/20"
              title={syncSnap.lastError || 'Cloud sync failed'}
            >
              <AlertCircle className="w-3 h-3" />
              Sync Issue (Retry)
            </button>
          ) : syncSnap.state === 'syncing' || initialSyncing ? (
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-mono"
              style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
            >
              <RefreshCw className="w-3 h-3 animate-spin" />
              Syncing Cloud DB...
            </span>
          ) : syncSnap.state === 'saved' ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 text-[11px] font-mono">
              <Cloud className="w-3 h-3" />
              Cloud Saved
            </span>
          ) : (
            <button
              type="button"
              onClick={handleRetrySync}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-mono hover:opacity-90"
              style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
            >
              <Cloud className="w-3 h-3" />
              Sync Now
            </button>
          )}

          {userEmail && (
            <span
              className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full border text-[11px] font-mono"
              style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
            >
              {userEmail}
            </span>
          )}

          {userEmail && <Link href="/account" className="rounded-xl border px-3 py-1.5 text-xs"
            style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}>Account</Link>}

          <Link
            href="/docs"
            className="inline-flex items-center px-3 py-1.5 rounded-xl border text-xs font-mono hover:opacity-85"
            style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
          >
            Docs
          </Link>

          <button
            type="button"
            onClick={handleCreateBrand}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium hover:opacity-90"
            style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
          >
            <Plus className="w-3.5 h-3.5" /> New Brand Kickoff
          </button>

          {userEmail && (
            <button
              type="button"
              onClick={handleSignOut}
              aria-label="Sign out"
              title="Sign out"
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border text-xs hover:opacity-80"
              style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl mx-auto w-full px-6 sm:px-10 py-10 space-y-8">
        <div className="space-y-1">
          {initialSyncing && !syncSnap.workspaceName ? (
            <div className="h-4 w-36 rounded animate-pulse bg-white/10" aria-label="Loading workspace name" />
          ) : (
            <div className="text-xs uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
              {syncSnap.workspaceName || 'BLANC Workspace'}
            </div>
          )}
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Your Brands</h1>
          <p className="text-sm" style={{ color: 'var(--studio-ink-muted)' }}>
            Every brand, strategy deck, Brand Brain rule, and calendar post syncs automatically to your cloud database.
          </p>
        </div>

        {initialSyncing && brandList.length === 0 ? (
          <div
            className="rounded-3xl border p-14 text-center space-y-3"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
          >
            <RefreshCw className="w-5 h-5 mx-auto animate-spin opacity-60" />
            <div className="text-sm font-medium">Loading your saved brands from cloud database...</div>
          </div>
        ) : brandList.length === 0 ? (
          <div
            className="rounded-3xl border border-dashed p-14 text-center space-y-5"
            style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }}
          >
            <div
              className="w-12 h-12 rounded-2xl border mx-auto flex items-center justify-center"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}
            >
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h2 className="text-xl font-semibold">No brands onboarded yet</h2>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--studio-ink-muted)' }}>
                Start a Guided Brand Kickoff. We research your market first, let you verify every detail, then BLANC briefs your team to build your Strategy Presentation and Calendar.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCreateBrand}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-medium hover:opacity-90"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
            >
              Start Guided Brand Kickoff <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {brandList.map((brand) => {
              const cartridge = detectSectorCartridge(brand.brandInfo?.industry, brand.brandInfo?.usp)
              const stage = getBrandStageLabel(brand)
              const postCount = brand.calendar?.length || 0

              return (
                <div
                  key={brand.id}
                  onClick={() => handleSelectBrand(brand.id)}
                  className="group rounded-3xl border p-6 flex flex-col justify-between gap-5 cursor-pointer transition-all hover:shadow-md"
                  style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
                >
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div
                        className="w-11 h-11 rounded-2xl border flex items-center justify-center text-base font-semibold"
                        style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
                      >
                        {(brand.brandInfo?.name || 'B').charAt(0).toUpperCase()}
                      </div>

                      <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        {confirmDeleteId === brand.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-lg border text-[11px]"
                              style={{ borderColor: 'var(--studio-border)' }}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                deleteBrand(brand.id)
                                setConfirmDeleteId(null)
                              }}
                              className="px-2 py-1 rounded-lg bg-red-600 text-white text-[11px] font-medium"
                            >
                              Delete
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(brand.id)}
                            aria-label="Remove brand"
                            className="p-1.5 rounded-lg opacity-45 hover:opacity-100 hover:bg-red-500/10 hover:text-red-400 transition-all"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <h2 className="text-lg font-semibold tracking-tight">
                        {brand.brandInfo?.name || 'Untitled Brand'}
                      </h2>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--studio-ink-muted)' }}>
                        {brand.brandInfo?.industry || cartridge.label}
                      </div>
                    </div>

                    <div className="space-y-2 text-xs pt-2 border-t" style={{ borderColor: 'var(--studio-border)' }}>
                      <div className="flex items-center justify-between gap-2">
                        <span style={{ color: 'var(--studio-ink-muted)' }}>Stage</span>
                        <span className="inline-flex items-center gap-1 font-medium">
                          {stage.ready && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />}
                          {stage.label}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span style={{ color: 'var(--studio-ink-muted)' }}>Calendar</span>
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Calendar className="w-3 h-3" /> {postCount} posts
                        </span>
                      </div>
                    </div>
                  </div>

                  <a
                    href={`/studio?brandId=${encodeURIComponent(brand.id)}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      setActiveBrand(brand.id)
                    }}
                    className="pt-3 border-t flex items-center justify-between text-xs font-medium hover:opacity-80"
                    style={{ borderColor: 'var(--studio-border)' }}
                  >
                    <span>Open BLANC Studio</span>
                    <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                  </a>
                </div>
              )
            })}
          </div>
        )}
      </main>
    </div>
  )
}
