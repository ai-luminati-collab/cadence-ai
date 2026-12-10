'use client'

import React, { useState } from 'react'
import { Check, Trash2, Palette, ShieldCheck, Globe } from 'lucide-react'
import type { BrandData, BrandInfo, BrandVisualKit } from '@/stores/brand'
import type { SectorCartridge } from '@/lib/sector-cartridges'
import { BrandKitEditor } from '@/components/onboarding/BrandKitEditor'
import { syncVisualKitPalette } from '@/lib/brand-kit'

const EMPTY_VISUAL_KIT: BrandVisualKit = {
  productShots: [],
  styleScreenshots: [],
  directionMode: 'hunt',
}

interface StudioSettingsViewProps {
  brand: BrandData
  cartridge: SectorCartridge
  onSaveBrandInfo: (nextInfo: BrandInfo) => void
  onSaveVisualKit?: (nextKit: BrandVisualKit) => void
  onDeleteBrand: () => void
}

export function StudioSettingsView({
  brand,
  cartridge,
  onSaveBrandInfo,
  onSaveVisualKit,
  onDeleteBrand,
}: StudioSettingsViewProps) {
  const info = brand.brandInfo
  const [name, setName] = useState(info?.name || '')
  const [industry, setIndustry] = useState(info?.industry || '')
  const [website, setWebsite] = useState(info?.website || '')
  const [products, setProducts] = useState((info?.coreProducts || []).join(', '))
  const [instagram, setInstagram] = useState(info?.platformHandles?.instagram || '')
  const [linkedin, setLinkedin] = useState(info?.platformHandles?.linkedin || '')
  const [saved, setSaved] = useState(false)
  const [kitSaved, setKitSaved] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault()
    if (!info) return
    onSaveBrandInfo({
      ...info,
      name: name.trim() || info.name,
      industry: industry.trim() || info.industry,
      website: website.trim() || undefined,
      coreProducts: products
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean),
      platformHandles: {
        ...(info.platformHandles || {}),
        ...(instagram.trim() ? { instagram: instagram.replace(/^@/, '').trim() } : {}),
        ...(linkedin.trim() ? { linkedin: linkedin.trim() } : {}),
      },
    })
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  const handleVisualKitUpdate = (nextKit: BrandVisualKit) => {
    const synced = syncVisualKitPalette(nextKit)
    onSaveVisualKit?.(synced)
    setKitSaved(true)
    setTimeout(() => setKitSaved(false), 2000)
  }

  return (
    <div className="max-w-4xl mx-auto py-6 px-5 sm:px-8 space-y-6">
      <div>
        <div className="text-xs uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
          Workspace Settings
        </div>
        <h1 className="text-2xl font-semibold tracking-tight mt-0.5">
          Brand Settings
        </h1>
      </div>

      {/* Brand Profile Form */}
      <form
        onSubmit={handleSave}
        className="rounded-3xl border p-6 space-y-5"
        style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
      >
        <div className="flex items-center justify-between pb-3 border-b" style={{ borderColor: 'var(--studio-border)' }}>
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Globe className="w-4 h-4" /> Brand Identity &amp; Products
          </div>
          {saved && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
              <Check className="w-3.5 h-3.5" /> Saved
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="text-xs font-medium">Brand Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border px-3.5 py-2 text-xs focus:outline-none"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Industry / Niche</label>
            <input
              type="text"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              className="w-full rounded-xl border px-3.5 py-2 text-xs focus:outline-none"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Website URL</label>
            <input
              type="text"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder="https://yourbrand.com"
              className="w-full rounded-xl border px-3.5 py-2 text-xs focus:outline-none"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Instagram Handle</label>
            <input
              type="text"
              value={instagram}
              onChange={(e) => setInstagram(e.target.value)}
              placeholder="@yourbrand"
              className="w-full rounded-xl border px-3.5 py-2 text-xs focus:outline-none"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="text-xs font-medium">LinkedIn Page / Handle</label>
            <input
              type="text"
              value={linkedin}
              onChange={(e) => setLinkedin(e.target.value)}
              placeholder="company/yourbrand"
              className="w-full rounded-xl border px-3.5 py-2 text-xs focus:outline-none"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Products (comma separated)</label>
            <input
              type="text"
              value={products}
              onChange={(e) => setProducts(e.target.value)}
              className="w-full rounded-xl border px-3.5 py-2 text-xs focus:outline-none"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            />
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            className="px-5 py-2 rounded-xl text-xs font-medium"
            style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }}
          >
            Save Brand Settings
          </button>
        </div>
      </form>

      {/* Logo, Colours, Font & Reference Pictures */}
      <div
        data-testid="brand-settings-visual-kit"
        className="rounded-3xl border p-6 space-y-4"
        style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
      >
        <div className="flex items-center justify-between pb-3 border-b" style={{ borderColor: 'var(--studio-border)' }}>
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Palette className="w-4 h-4" /> Logo, Colours &amp; Font
          </div>
          {kitSaved && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
              <Check className="w-3.5 h-3.5" /> Saved
            </span>
          )}
        </div>
        <BrandKitEditor
          brandId={brand.id}
          brandName={info?.name || 'Your Brand'}
          kit={brand.visualKit || EMPTY_VISUAL_KIT}
          variant="studio"
          onChange={handleVisualKitUpdate}
          onApprove={handleVisualKitUpdate}
        />
      </div>

      {/* Brand Standards */}
      <div
        className="rounded-3xl border p-6 space-y-3"
        style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
      >
        <div className="text-sm font-semibold">
          Brand Standards ({cartridge.label})
        </div>
        <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--studio-ink-muted)' }}>
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Every post is checked against your saved facts, products, and Brand Brain rules before you approve it.</span>
        </div>
      </div>

      {/* Danger Zone */}
      <div
        className="rounded-3xl border p-6 flex flex-wrap items-center justify-between gap-4"
        style={{ backgroundColor: '#FEF2F2', borderColor: '#FCA5A5' }}
      >
        <div>
          <div className="text-sm font-semibold text-red-800">Archive This Brand</div>
          <p className="text-xs text-red-700 mt-0.5">
            Remove {info?.name || 'this brand'} from your active workspace list.
          </p>
        </div>

        {confirmDelete ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="px-3.5 py-2 rounded-xl border border-red-300 bg-white text-xs font-medium text-red-800"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onDeleteBrand}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-700 text-white text-xs font-medium"
            >
              <Trash2 className="w-3.5 h-3.5" /> Confirm Archive
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-red-300 bg-white text-xs font-medium text-red-700 hover:bg-red-50"
          >
            <Trash2 className="w-3.5 h-3.5" /> Archive Brand
          </button>
        )}
      </div>
    </div>
  )
}
