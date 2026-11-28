'use client'

import React, { useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, ArrowRight, CheckCircle2, Sparkles, Calendar, Trash2 } from 'lucide-react'
import { useBrandStore, type BrandData } from '@/stores/brand'
import { detectSectorCartridge } from '@/lib/sector-cartridges'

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

  if (!mounted) {
    return (
      <div className="min-h-screen" style={{ backgroundColor: 'var(--studio-bg)' }} />
    )
  }

  const brandList = Object.values(brands).filter((b) => b && b.brandInfo)

  const handleCreateBrand = () => {
    clearActiveBrand()
    router.push('/onboarding/v2')
  }

  const handleSelectBrand = (id: string) => {
    setActiveBrand(id)
    router.push('/studio')
  }

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink)' }}
    >
      {/* Top Bar */}
      <header
        className="px-6 sm:px-10 py-4 border-b flex items-center justify-between"
        style={{ borderColor: 'var(--studio-border)', backgroundColor: 'var(--studio-surface)' }}
      >
        <div className="flex items-center gap-2.5">
          <span className="text-base font-semibold tracking-tight">Cadence</span>
          <span className="text-xs px-2 py-0.5 rounded-full border" style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}>
            BLANC Studio
          </span>
        </div>

        <button
          type="button"
          onClick={handleCreateBrand}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium hover:opacity-90"
          style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
        >
          <Plus className="w-3.5 h-3.5" /> New Brand Kickoff
        </button>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl mx-auto w-full px-6 sm:px-10 py-10 space-y-8">
        <div className="space-y-1">
          <div className="text-xs uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
            Agency Workspace
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Your Brands</h1>
          <p className="text-sm" style={{ color: 'var(--studio-ink-muted)' }}>
            Select a brand to enter BLANC Studio, or start a Guided Brand Kickoff for a new client.
          </p>
        </div>

        {brandList.length === 0 ? (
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
                Start a Guided Brand Kickoff. We research your market first, let you verify every detail, then BLANC briefs your team to build your Strategy Presentation and 2-Week Calendar.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCreateBrand}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-medium hover:opacity-90"
              style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-surface)' }}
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
                            className="p-1.5 rounded-lg opacity-45 hover:opacity-100 hover:bg-red-50 hover:text-red-600 transition-all"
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
                          {stage.ready && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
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

                  <div className="pt-3 border-t flex items-center justify-between text-xs font-medium" style={{ borderColor: 'var(--studio-border)' }}>
                    <span>Open BLANC Studio</span>
                    <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </main>
    </div>
  )
}
