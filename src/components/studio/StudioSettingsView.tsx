'use client'

import React, { useState } from 'react'
import { Check, Trash2, Users, Cpu, ShieldCheck, Globe } from 'lucide-react'
import type { BrandData, BrandInfo } from '@/stores/brand'
import type { SectorCartridge } from '@/lib/sector-cartridges'

interface StudioSettingsViewProps {
  brand: BrandData
  cartridge: SectorCartridge
  onSaveBrandInfo: (nextInfo: BrandInfo) => void
  onDeleteBrand: () => void
}

export function StudioSettingsView({
  brand,
  cartridge,
  onSaveBrandInfo,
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

  return (
    <div className="max-w-4xl mx-auto py-6 px-5 sm:px-8 space-y-6">
      <div>
        <div className="text-xs uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
          Workspace Configuration
        </div>
        <h1 className="text-2xl font-semibold tracking-tight mt-0.5">
          Team &amp; Brand Settings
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
            <Globe className="w-4 h-4" /> Brand Identity &amp; Product Anchors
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
            <label className="text-xs font-medium">Verified Products / Offers (comma separated)</label>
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

      {/* Active Specialist Team Calibration */}
      <div
        className="rounded-3xl border p-6 space-y-4"
        style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}
      >
        <div className="flex items-center justify-between pb-3 border-b" style={{ borderColor: 'var(--studio-border)' }}>
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Users className="w-4 h-4" /> Calibrated BLANC Team ({cartridge.label})
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border" style={{ borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}>
            <Cpu className="w-3.5 h-3.5" /> Scaleway Primary / OpenAI Fallback
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {[
            ['Creative Director', cartridge.specialistTitles.niks],
            ['Calendar Strategist', cartridge.specialistTitles.planner],
            ['Brand Copywriter', cartridge.specialistTitles.copywriter],
            ['Visual Systems', cartridge.specialistTitles.artDirector],
            ['Quality Assurance', 'QC Gate (Zero Slop, Zero Long Dashes, Fact Check)'],
          ].map(([role, title]) => (
            <div key={role} className="rounded-xl border p-3.5" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}>
              <div className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>{role}</div>
              <div className="font-semibold mt-0.5">{title}</div>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs pt-1" style={{ color: 'var(--studio-ink-muted)' }}>
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Zero-long-dash guard and Brand Brain compliance are enforced across all generated deliverables.</span>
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
