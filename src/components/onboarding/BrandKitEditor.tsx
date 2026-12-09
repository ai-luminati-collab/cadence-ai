'use client'

import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Loader2, Plus, Search, Upload, X } from 'lucide-react'
import type { BrandVisualKit } from '@/stores/brand'
import type { BrandKitColour, BrandKitColourJob } from '@/lib/onboarding-contracts'
import { findGoogleFont, searchGoogleFonts, type FontCategory } from '@/lib/google-fonts'
import { compressAndUploadBrandImage } from '@/lib/media-upload'
import { syncVisualKitPalette } from '@/lib/brand-kit'
import { selectBrandGoogleFont } from './onboarding-api'
import { RULE_SUGGESTIONS, fontOptions as fontPickOptions, paletteOptions, pick, samePalette, voiceOptions, type KitScreen } from './kit-picks'

/* eslint-disable @next/next/no-img-element */

const COLOUR_JOBS: Array<{ value: BrandKitColourJob; label: string }> = [
  { value: 'background', label: 'Background' },
  { value: 'text', label: 'Text' },
  { value: 'headline', label: 'Headline' },
  { value: 'accent', label: 'Accent' },
  { value: 'other', label: 'Other' },
]

const FONT_CATEGORIES: Array<{ value: FontCategory | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'sans', label: 'Sans' },
  { value: 'serif', label: 'Serif' },
  { value: 'display', label: 'Display' },
  { value: 'mono', label: 'Mono' },
]

export interface BrandKitEditorProps {
  brandId: string
  brandName: string
  kit: BrandVisualKit
  fontMatchNote?: string
  variant?: 'onboarding' | 'studio'
  onChange: (nextKit: BrandVisualKit) => void
  onApprove?: (approvedKit: BrandVisualKit) => void
  /** Onboarding approves from its own single "Approve and continue" button, so the editor hides its own. */
  hideApprove?: boolean
  /** Onboarding asks one question per screen: show only this part of the kit. */
  only?: KitScreen
}

const loadedPreviewFonts = new Set<string>()
const loadedCustomFontUrls = new Set<string>()

function loadGoogleFontPreview(families: string[]) {
  if (typeof document === 'undefined') return
  const validMissing: string[] = []
  for (const raw of families) {
    const entry = findGoogleFont(raw)
    if (!entry || loadedPreviewFonts.has(entry.family)) continue
    loadedPreviewFonts.add(entry.family)
    validMissing.push(entry.family)
  }
  if (validMissing.length === 0) return

  // Batch up to 16 families per stylesheet link; omit fixed weight lists so single-weight
  // display/serif fonts never trigger a 400 from Google Fonts css2.
  for (let i = 0; i < validMissing.length; i += 16) {
    const chunk = validMissing.slice(i, i + 16)
    const query = chunk.map((f) => `family=${encodeURIComponent(f)}`).join('&')
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.dataset.blancFontPreview = chunk.join(',')
    link.href = `https://fonts.googleapis.com/css2?${query}&display=swap`
    document.head.appendChild(link)
  }
}

function loadCustomFontPreview(family?: string, fontUrl?: string) {
  if (typeof document === 'undefined' || !family || !fontUrl) return
  if (findGoogleFont(family)) return
  const key = `${family}::${fontUrl}`
  if (loadedCustomFontUrls.has(key)) return
  loadedCustomFontUrls.add(key)
  const style = document.createElement('style')
  const safeFamily = family.replace(/["\\]/g, '')
  const safeUrl = fontUrl.replace(/["\\]/g, '')
  style.textContent = `@font-face { font-family: "${safeFamily}"; src: url("${safeUrl}"); font-display: swap; }`
  document.head.appendChild(style)
}

export function BrandKitEditor({
  brandId,
  brandName,
  kit,
  fontMatchNote,
  variant = 'onboarding',
  onChange,
  onApprove,
  hideApprove = false,
  only,
}: BrandKitEditorProps) {
  const show = (screen: KitScreen) => !only || only === screen
  const fontListId = useId()
  const [fontOpen, setFontOpen] = useState(false)
  const [fontQuery, setFontQuery] = useState('')
  const [fontCat, setFontCat] = useState<FontCategory | 'all'>('all')
  const [savingFont, setSavingFont] = useState(false)
  const [uploadingLogo, setUploadingLogo] = useState(false)
  const [uploadingProducts, setUploadingProducts] = useState(false)
  const [uploadingFont, setUploadingFont] = useState(false)
  const [fontStatus, setFontStatus] = useState<string | null>(null)
  const [newUseWord, setNewUseWord] = useState('')
  const [newNeverWord, setNewNeverWord] = useState('')
  const [newRule, setNewRule] = useState('')
  const dropdownRef = useRef<HTMLDivElement>(null)
  const fontScrollRef = useRef<HTMLDivElement>(null)
  const kitRef = useRef(kit)

  useEffect(() => {
    kitRef.current = kit
  }, [kit])

  const displayName = brandName.trim() || 'Your Brand'
  const colours: BrandKitColour[] = useMemo(() => {
    if (kit.colours && kit.colours.length > 0) return kit.colours
    if (kit.palette && kit.palette.length > 0) {
      const jobs: BrandKitColourJob[] = ['background', 'text', 'accent', 'headline', 'other', 'other']
      return kit.palette.slice(0, 6).map((hex, i) => ({ hex, job: jobs[i] || 'other' }))
    }
    return []
  }, [kit.colours, kit.palette])

  const voice = kit.voice || { oneLine: '', useWords: [], neverWords: [] }
  const rules = kit.rules || []
  // Ready choices are built from what BLANC first drafted, so picking one never reshuffles the others.
  const [baseColours, setBaseColours] = useState<BrandKitColour[]>(colours)
  if (!baseColours.length && colours.length) setBaseColours(colours)
  const [baseVoice, setBaseVoice] = useState(kit.voice)
  if (!baseVoice?.oneLine && kit.voice?.oneLine) setBaseVoice(kit.voice)
  const [baseFont] = useState(kit.font)
  const palettes = useMemo(() => paletteOptions(baseColours), [baseColours])
  const fontPicks = useMemo(() => fontPickOptions(baseFont), [baseFont])
  const voices = useMemo(() => voiceOptions(brandName, baseVoice), [brandName, baseVoice])
  useEffect(() => {
    if (only === 'font') loadGoogleFontPreview(fontPicks.map((f) => f.family))
  }, [only, fontPicks])

  // Show only still-missing items so fixing something clears its notice.
  const activeMissing = useMemo(() => {
    const items = (kit.missing || []).filter((item) => {
      const lower = item.toLowerCase()
      if (lower.includes('logo') && kit.logoDataUrl) return false
      if (lower.includes('colour') && colours.length >= 3) return false
      if (lower.includes('font') && kit.font) return false
      if (lower.includes('product') && (kit.productShots || []).length > 0) return false
      if (lower.includes('voice') && voice.oneLine.trim()) return false
      return true
    })
    return items
  }, [kit.missing, kit.logoDataUrl, colours.length, kit.font, kit.productShots, voice.oneLine])

  const fontOptions = useMemo(() => searchGoogleFonts(fontQuery, fontCat, 32), [fontQuery, fontCat])

  useEffect(() => {
    if (kit.font) {
      loadGoogleFontPreview([kit.font])
      loadCustomFontPreview(kit.font, kit.fontUrl)
    }
  }, [kit.font, kit.fontUrl])

  // Load Google Fonts css2 only for visible options in the dropdown list as the user opens/scrolls.
  useEffect(() => {
    if (!fontOpen) return
    const container = fontScrollRef.current
    if (!container) return

    // Immediately load the first few visible options, and observe the rest as they enter view.
    const pending = new Set<string>()
    let flushTimer: number | null = null
    const flush = () => {
      flushTimer = null
      if (pending.size === 0) return
      const batch = Array.from(pending)
      pending.clear()
      loadGoogleFontPreview(batch)
    }
    const schedule = (family: string) => {
      pending.add(family)
      if (flushTimer === null) {
        flushTimer = window.setTimeout(flush, 40)
      }
    }

    if (typeof IntersectionObserver === 'undefined') {
      loadGoogleFontPreview(fontOptions.slice(0, 10).map((f) => f.family))
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const family = (entry.target as HTMLElement).dataset.fontFamily
          if (family) schedule(family)
          observer.unobserve(entry.target)
        }
      },
      { root: container, rootMargin: '64px 0px' }
    )

    const nodes = container.querySelectorAll<HTMLElement>('[data-font-family]')
    nodes.forEach((node) => observer.observe(node))

    return () => {
      observer.disconnect()
      if (flushTimer !== null) window.clearTimeout(flushTimer)
    }
  }, [fontOpen, fontOptions])

  useEffect(() => {
    if (!fontOpen) return
    const onPointerDown = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setFontOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFontOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [fontOpen])

  const updateKit = (patch: Partial<BrandVisualKit>) => {
    const next = syncVisualKitPalette({ ...kitRef.current, ...patch })
    kitRef.current = next
    onChange(next)
  }

  const updateColours = (nextColours: BrandKitColour[]) => {
    updateKit({
      colours: nextColours,
      palette: nextColours.map((c) => c.hex),
    })
  }

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploadingLogo(true)
    try {
      const url = await compressAndUploadBrandImage(file, brandId, 1024)
      updateKit({ logoName: file.name, logoDataUrl: url })
    } finally {
      setUploadingLogo(false)
    }
  }

  const handleRemoveLogo = () => {
    updateKit({ logoName: undefined, logoDataUrl: undefined })
  }

  const handleProductUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 6)
    e.target.value = ''
    if (files.length === 0) return
    setUploadingProducts(true)
    try {
      const uploaded = await Promise.all(
        files.map(async (f, idx) => ({
          id: `prod_${Date.now()}_${idx}`,
          name: f.name,
          dataUrl: await compressAndUploadBrandImage(f, brandId, 1200),
        }))
      )
      updateKit({ productShots: [...(kit.productShots || []), ...uploaded].slice(0, 12) })
    } finally {
      setUploadingProducts(false)
    }
  }

  const handleSelectGoogleFont = async (family: string) => {
    setFontOpen(false)
    setSavingFont(true)
    setFontStatus(null)
    // A newly picked font must never keep the file of the font it replaces (Inter drawn with an old Afacad file).
    updateKit({ font: family, fontUrl: undefined })
    try {
      const res = await selectBrandGoogleFont({ brandId, family })
      if (res.ok) {
        updateKit({ font: res.font, fontUrl: res.fontUrl })
        setFontStatus(`Saved ${res.font} for all posts and exports.`)
      } else {
        setFontStatus(res.error)
      }
    } finally {
      setSavingFont(false)
    }
  }

  const handleCustomFontUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploadingFont(true)
    setFontStatus(null)
    try {
      const form = new FormData()
      form.append('file', file)
      form.append('brandId', brandId)
      const res = await fetch('/api/media/font', { method: 'POST', body: form })
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; url?: string; fontName?: string; error?: string }
      if (res.ok && json.ok && json.url) {
        const cleanName = json.fontName || file.name.replace(/\.[^.]+$/, '')
        updateKit({ font: cleanName, fontUrl: json.url })
        setFontStatus(`Uploaded ${cleanName}.`)
      } else {
        // Fallback for local fake mode without auth cookies
        const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Custom Font'
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result || ''))
          reader.onerror = reject
          reader.readAsDataURL(file)
        })
        updateKit({ font: cleanName, fontUrl: dataUrl })
        setFontStatus(`Loaded ${cleanName}.`)
      }
    } catch {
      setFontStatus('Could not read that font file. Try a WOFF2, TTF, or OTF file.')
    } finally {
      setUploadingFont(false)
    }
  }

  const addColour = () => {
    if (colours.length >= 6) return
    const defaults: Array<{ hex: string; job: BrandKitColourJob }> = [
      { hex: '#FFF8EE', job: 'background' },
      { hex: '#1B1B1F', job: 'text' },
      { hex: '#2A3BFF', job: 'accent' },
      { hex: '#0F7B5A', job: 'headline' },
      { hex: '#FFC83D', job: 'accent' },
      { hex: '#FF5A36', job: 'other' },
    ]
    const next = defaults[colours.length] || { hex: '#2A3BFF', job: 'other' }
    updateColours([...colours, next])
  }

  const addWord = (field: 'useWords' | 'neverWords', raw: string) => {
    const clean = raw.trim()
    if (!clean) return
    const existing = voice[field] || []
    if (!existing.some((w) => w.toLowerCase() === clean.toLowerCase())) {
      updateKit({ voice: { ...voice, [field]: [...existing, clean] } })
    }
    if (field === 'useWords') setNewUseWord('')
    else setNewNeverWord('')
  }

  const addRule = () => {
    const clean = newRule.trim()
    if (!clean) return
    updateKit({ rules: [...rules, clean] })
    setNewRule('')
  }

  const isStudio = variant === 'studio'
  const sectionClass = isStudio
    ? 'rounded-2xl border p-5 space-y-4'
    : 'ob-section'
  const sectionStyle = isStudio
    ? { backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }
    : undefined
  const inputClass = isStudio
    ? 'rounded-xl border px-3 py-2 text-xs bg-transparent focus:outline-none'
    : 'ob-input'
  const inputStyle = isStudio
    ? { borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink)' }
    : undefined
  const mutedStyle = { color: isStudio ? 'var(--studio-ink-muted)' : 'var(--soft)' }

  return (
    <div className={isStudio ? 'space-y-5' : 'ob-kit-stack'}>
      {!only && activeMissing.length > 0 && (
        <div
          className={isStudio ? 'rounded-2xl border p-4 space-y-1.5 text-xs' : 'ob-notice-warm'}
          style={
            isStudio
              ? { borderColor: 'var(--studio-warn-border)', backgroundColor: 'var(--studio-warn-bg)' }
              : undefined
          }
          data-testid="brand-kit-missing"
        >
          <div className="font-semibold text-sm">Still missing</div>
          <ul className="space-y-1 text-sm">
            {activeMissing.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      {/* 1. Logo */}
      {show('logo') && (
      <section className={sectionClass} style={sectionStyle}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className={isStudio ? 'text-sm font-semibold' : 'ob-subhead'}>Logo</h2>
            <p className="text-sm" style={mutedStyle}>
              Upload your logo or keep the one found on your website.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label
              className={
                isStudio
                  ? 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer'
                  : 's-btn-line ob-btn-sm'
              }
              style={isStudio ? { borderColor: 'var(--studio-border-strong)' } : undefined}
            >
              {uploadingLogo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              <span>{kit.logoDataUrl ? 'Replace logo' : 'Upload logo'}</span>
              <input
                type="file"
                accept="image/*,.svg"
                className="sr-only"
                aria-label="Upload logo"
                onChange={(e) => void handleLogoUpload(e)}
              />
            </label>
            {kit.logoDataUrl && (
              <button
                type="button"
                onClick={handleRemoveLogo}
                aria-label={`Remove ${kit.logoName || 'logo'}`}
                className={
                  isStudio
                    ? 'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs'
                    : 'ob-remove-btn'
                }
                style={isStudio ? { borderColor: 'var(--studio-border)' } : undefined}
              >
                <X className="w-3.5 h-3.5" /> Remove
              </button>
            )}
          </div>
        </div>

        {kit.logoDataUrl ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="logo-preview-pair">
            <div
              className="rounded-2xl p-6 flex flex-col items-center justify-center gap-2 min-h-[112px]"
              style={{ backgroundColor: '#ffffff', border: '1px solid #e7e2e6' }}
            >
              <img
                src={kit.logoDataUrl}
                alt={`${displayName} logo on light background`}
                className="max-h-14 max-w-[180px] object-contain"
              />
              <span className="text-xs" style={{ color: '#5b5963' }}>
                On light
              </span>
            </div>
            <div
              className="rounded-2xl p-6 flex flex-col items-center justify-center gap-2 min-h-[112px]"
              style={{ backgroundColor: '#1b1b1f', border: '1px solid #2f2f36' }}
            >
              <img
                src={kit.logoDataUrl}
                alt={`${displayName} logo on dark background`}
                className="max-h-14 max-w-[180px] object-contain"
              />
              <span className="text-xs" style={{ color: '#d5d2da' }}>
                On dark
              </span>
            </div>
          </div>
        ) : (
          <p className="text-sm" style={mutedStyle}>
            Missing: no logo added yet.
          </p>
        )}
      </section>
      )}

      {/* 2. Colours */}
      {show('colours') && (
      <section className={sectionClass} style={sectionStyle}>
        {only === 'colours' && (
          <div className="ob-pick-grid ob-pick-grid-4" role="radiogroup" aria-label="Colour choices" data-testid="palette-picks">
            {palettes.map((option) => {
              const selected = samePalette(option.colours, colours)
              const bg = pick(option.colours, 'background', '#FFFFFF')
              const head = pick(option.colours, 'headline', pick(option.colours, 'text', '#141414'))
              const text = pick(option.colours, 'text', '#141414')
              const accent = pick(option.colours, 'accent', head)
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`ob-pick${selected ? ' is-picked' : ''}`}
                  onClick={() => updateKit({ colours: option.colours, palette: option.colours.map((c) => c.hex) })}
                  data-palette={option.id}
                >
                  <span className="ob-pick-post" style={{ backgroundColor: bg }}>
                    <span className="ob-pick-post-brand" style={{ color: accent }}>{brandName || 'Your brand'}</span>
                    <span className="ob-pick-post-head" style={{ color: head, fontFamily: kit.font ? `"${kit.font}", sans-serif` : undefined }}>
                      Say one thing well.
                    </span>
                    <span className="ob-pick-post-body" style={{ color: text }}>A sample post in these colours.</span>
                    <span className="ob-pick-post-bar" style={{ backgroundColor: accent }} />
                  </span>
                  <span className="ob-pick-label">
                    {selected && <Check className="w-3.5 h-3.5" />} {option.label}
                  </span>
                </button>
              )
            })}
          </div>
        )}
        <details className="ob-fine-tune" open={only === 'colours' ? undefined : true} data-testid="colour-fine-tune">
          {only === 'colours' && <summary>Fine-tune colours</summary>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className={isStudio ? 'text-sm font-semibold' : 'ob-subhead'}>Colours</h2>
            <p className="text-sm" style={mutedStyle}>
              Pick 3 to 6 colours and say what each one is for.
            </p>
          </div>
          {colours.length < 6 && (
            <button
              type="button"
              onClick={addColour}
              className={
                isStudio
                  ? 'inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-medium'
                  : 's-btn-line ob-btn-sm'
              }
              style={isStudio ? { borderColor: 'var(--studio-border-strong)' } : undefined}
            >
              <Plus className="w-4 h-4" /> Add colour
            </button>
          )}
        </div>

        {colours.length === 0 ? (
          <p className="text-sm" style={mutedStyle}>
            Missing: no colours added yet.
          </p>
        ) : (
          <div className="space-y-3" data-testid="brand-kit-colours">
            {colours.map((c, idx) => (
              <div
                key={`${idx}-${c.job}`}
                className="flex flex-wrap items-center gap-3 p-3 rounded-2xl"
                style={{
                  backgroundColor: isStudio ? 'var(--studio-bg)' : 'var(--white)',
                  border: `1px solid ${isStudio ? 'var(--studio-border)' : 'var(--line)'}`,
                }}
              >
                <input
                  type="color"
                  aria-label={`Colour ${idx + 1} picker`}
                  value={/^#[0-9a-f]{6}$/i.test(c.hex) ? c.hex : '#2A3BFF'}
                  onChange={(e) => {
                    const next = colours.map((item, i) =>
                      i === idx ? { ...item, hex: e.target.value.toUpperCase() } : item
                    )
                    updateColours(next)
                  }}
                  className="w-11 h-11 rounded-xl border-0 cursor-pointer bg-transparent shrink-0"
                />
                <input
                  type="text"
                  aria-label={`Colour ${idx + 1} hex`}
                  value={c.hex}
                  onChange={(e) => {
                    const next = colours.map((item, i) =>
                      i === idx ? { ...item, hex: e.target.value.toUpperCase() } : item
                    )
                    updateColours(next)
                  }}
                  className={`${inputClass} w-28 font-mono`}
                  style={inputStyle}
                />
                <select
                  aria-label={`Colour ${idx + 1} job`}
                  value={c.job}
                  onChange={(e) => {
                    const next = colours.map((item, i) =>
                      i === idx ? { ...item, job: e.target.value as BrandKitColourJob } : item
                    )
                    updateColours(next)
                  }}
                  className={`${inputClass} w-36`}
                  style={inputStyle}
                >
                  {COLOUR_JOBS.map((j) => (
                    <option key={j.value} value={j.value}>
                      {j.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  aria-label={`Colour ${idx + 1} note`}
                  value={c.note || ''}
                  onChange={(e) => {
                    const next = colours.map((item, i) =>
                      i === idx ? { ...item, note: e.target.value } : item
                    )
                    updateColours(next)
                  }}
                  placeholder="Optional note"
                  className={`${inputClass} flex-1 min-w-[140px]`}
                  style={inputStyle}
                />
                <button
                  type="button"
                  onClick={() => updateColours(colours.filter((_, i) => i !== idx))}
                  aria-label={`Remove ${c.hex}`}
                  className={isStudio ? 'p-1.5 rounded-lg border text-xs' : 'ob-icon-remove'}
                  style={isStudio ? { borderColor: 'var(--studio-border)' } : undefined}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
        </details>
      </section>
      )}

      {/* 3. Font */}
      {show('font') && (
      <section className={sectionClass} style={sectionStyle}>
        {only === 'font' && (
          <div className="ob-pick-grid" role="radiogroup" aria-label="Font choices" data-testid="font-picks">
            {fontPicks.map((option) => {
              const selected = kit.font?.toLowerCase() === option.family.toLowerCase()
              return (
                <button
                  key={option.family}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`ob-pick ob-pick-text${selected ? ' is-picked' : ''}`}
                  onClick={() => {
                    if (findGoogleFont(option.family)) void handleSelectGoogleFont(option.family)
                    else updateKit({ font: option.family })
                  }}
                  data-font={option.family}
                >
                  <span className="ob-pick-font" style={{ fontFamily: `"${option.family}", sans-serif` }}>
                    {brandName || 'Your brand'}: say one thing well.
                  </span>
                  <span className="ob-pick-label">
                    {selected && <Check className="w-3.5 h-3.5" />} {option.label} · {option.family}
                  </span>
                </button>
              )
            })}
          </div>
        )}
        <div className="space-y-1">
          <h2 className={isStudio ? 'text-sm font-semibold' : 'ob-subhead'}>Font</h2>
          <p className="text-sm" style={mutedStyle}>
            Choose a free Google Font or upload a font file you are licensed to use.
          </p>
        </div>

        {fontMatchNote && (
          <p className="text-sm font-medium" style={{ color: isStudio ? 'var(--studio-ink)' : 'var(--pine)' }}>
            {fontMatchNote}
          </p>
        )}

        <div ref={dropdownRef} className="relative space-y-2">
          <button
            type="button"
            aria-haspopup="listbox"
            aria-expanded={fontOpen}
            aria-controls={fontListId}
            aria-label="Choose brand font"
            onClick={() => setFontOpen((o) => !o)}
            className={
              isStudio
                ? 'w-full flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm'
                : 'ob-font-trigger'
            }
            style={
              isStudio
                ? { borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-bg)' }
                : undefined
            }
          >
            <span className="flex flex-col min-w-0">
              <span className="text-xs" style={mutedStyle}>
                {kit.font || 'Choose a font'}
              </span>
              <span
                className="text-xl truncate"
                style={{ fontFamily: kit.font ? `"${kit.font}", var(--display), sans-serif` : undefined }}
              >
                {displayName}
              </span>
            </span>
            <span className="inline-flex items-center gap-2 shrink-0">
              {savingFont && <Loader2 className="w-4 h-4 animate-spin" />}
              <ChevronDown className="w-4 h-4" />
            </span>
          </button>

          {fontOpen && (
            <div
              id={fontListId}
              role="listbox"
              aria-label="Google Fonts"
              className={
                isStudio
                  ? 'rounded-2xl border p-3 space-y-2.5 shadow-lg z-30'
                  : 'ob-font-popover'
              }
              style={
                isStudio
                  ? { backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border-strong)' }
                  : undefined
              }
            >
              <div className="relative">
                <Search
                  className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  autoFocus
                  aria-label="Search fonts"
                  placeholder="Search Google Fonts..."
                  value={fontQuery}
                  onChange={(e) => setFontQuery(e.target.value)}
                  className={`${inputClass} ${isStudio ? 'pl-10' : 'ob-input-search'} w-full`}
                  style={{ ...inputStyle, paddingLeft: 42 }}
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {FONT_CATEGORIES.map((cat) => (
                  <button
                    key={cat.value}
                    type="button"
                    onClick={() => setFontCat(cat.value)}
                    className={
                      fontCat === cat.value
                        ? isStudio
                          ? 'px-2.5 py-1 rounded-full text-xs font-medium bg-white text-black'
                          : 'ob-pill ob-pill-active'
                        : isStudio
                          ? 'px-2.5 py-1 rounded-full border text-xs'
                          : 'ob-pill'
                    }
                    style={
                      isStudio && fontCat !== cat.value
                        ? { borderColor: 'var(--studio-border)' }
                        : undefined
                    }
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div
                ref={fontScrollRef}
                className="max-h-64 overflow-y-auto divide-y"
                style={{ borderColor: isStudio ? 'var(--studio-border)' : 'var(--line)' }}
              >
                {fontOptions.map((option) => {
                  const selected = kit.font?.toLowerCase() === option.family.toLowerCase()
                  return (
                    <button
                      key={option.family}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      data-font-family={option.family}
                      onClick={() => void handleSelectGoogleFont(option.family)}
                      className="w-full text-left px-3 py-2.5 flex items-center justify-between gap-3 hover:opacity-80"
                    >
                      <span className="min-w-0">
                        <span
                          className="block text-lg truncate"
                          style={{ fontFamily: `"${option.family}", sans-serif` }}
                        >
                          {displayName}
                        </span>
                        <span className="block text-xs" style={mutedStyle}>
                          {option.family} ({option.category})
                        </span>
                      </span>
                      {selected && <Check className="w-4 h-4 shrink-0" />}
                    </button>
                  )
                })}
                {fontOptions.length === 0 && (
                  <div className="p-4 text-sm" style={mutedStyle}>
                    No free fonts match &ldquo;{fontQuery}&rdquo;. Upload a font file you are licensed to use below.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <label className="text-sm underline cursor-pointer inline-flex items-center gap-1.5">
            {uploadingFont ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            <span>Upload a font file you&apos;re licensed to use</span>
            <input
              type="file"
              accept=".woff2,.woff,.ttf,.otf"
              className="sr-only"
              onChange={(e) => void handleCustomFontUpload(e)}
            />
          </label>
          {fontStatus && (
            <span className="text-xs" style={mutedStyle}>
              {fontStatus}
            </span>
          )}
        </div>
      </section>
      )}

      {/* 4. Product photos */}
      {show('logo') && (
      <section className={sectionClass} style={sectionStyle}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className={isStudio ? 'text-sm font-semibold' : 'ob-subhead'}>Product photos (optional)</h2>
            <p className="text-sm" style={mutedStyle}>
              Real photos of your product help BLANC match your look in taste cards and posts.
            </p>
          </div>
          <label
            className={
              isStudio
                ? 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer'
                : 's-btn-line ob-btn-sm'
            }
            style={isStudio ? { borderColor: 'var(--studio-border-strong)' } : undefined}
          >
            {uploadingProducts ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            <span>Upload photos</span>
            <input
              type="file"
              multiple
              accept="image/*"
              className="sr-only"
              aria-label="Upload product photos"
              onChange={(e) => void handleProductUpload(e)}
            />
          </label>
        </div>

        {(kit.productShots || []).length > 0 && (
          <div className="flex flex-wrap gap-3">
            {(kit.productShots || []).map((shot) => (
              <div
                key={shot.id}
                className="relative rounded-2xl overflow-hidden border w-24 h-24"
                style={{ borderColor: isStudio ? 'var(--studio-border)' : 'var(--line)' }}
              >
                {shot.dataUrl && (
                  <img src={shot.dataUrl} alt={shot.name} className="w-full h-full object-cover" />
                )}
                <button
                  type="button"
                  onClick={() =>
                    updateKit({
                      productShots: (kit.productShots || []).filter((p) => p.id !== shot.id),
                    })
                  }
                  aria-label={`Remove ${shot.name}`}
                  className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/75 text-white flex items-center justify-center"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
      )}

      {/* 5. Voice */}
      {show('voice') && (
      <section className={sectionClass} style={sectionStyle}>
        {only === 'voice' && (
          <div className="ob-pick-grid" role="radiogroup" aria-label="Voice choices" data-testid="voice-picks">
            {voices.map((option) => {
              const selected = voice.oneLine === option.oneLine
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`ob-pick ob-pick-text${selected ? ' is-picked' : ''}`}
                  onClick={() => updateKit({ voice: { ...voice, oneLine: option.oneLine } })}
                  data-voice={option.id}
                >
                  <span className="ob-pick-caption">&ldquo;{option.sample}&rdquo;</span>
                  <span className="ob-pick-label">
                    {selected && <Check className="w-3.5 h-3.5" />} {option.label}
                  </span>
                </button>
              )
            })}
          </div>
        )}
        <div>
          <h2 className={isStudio ? 'text-sm font-semibold' : 'ob-subhead'}>Voice</h2>
          <p className="text-sm" style={mutedStyle}>
            How {displayName} should sound in every post.
          </p>
        </div>

        <label className="block space-y-1.5">
          <span className="text-sm font-medium">In one line</span>
          <input
            type="text"
            value={voice.oneLine}
            onChange={(e) => updateKit({ voice: { ...voice, oneLine: e.target.value } })}
            placeholder="e.g. Calm and plain-spoken, with proof before hype"
            className={`${inputClass} w-full`}
            style={inputStyle}
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="block text-sm font-medium" htmlFor={`${fontListId}-use`}>
              Words to use
            </label>
            <div className="flex gap-2">
              <input
                id={`${fontListId}-use`}
                type="text"
                value={newUseWord}
                onChange={(e) => setNewUseWord(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addWord('useWords', newUseWord)
                  }
                }}
                placeholder="Add a word"
                className={`${inputClass} flex-1`}
                style={inputStyle}
              />
              <button
                type="button"
                onClick={() => addWord('useWords', newUseWord)}
                className={isStudio ? 'px-3 py-1.5 rounded-xl border text-xs' : 's-btn-line ob-btn-sm'}
                style={isStudio ? { borderColor: 'var(--studio-border-strong)' } : undefined}
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(voice.useWords || []).map((word) => (
                <span key={word} className={isStudio ? 'inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs' : 'ob-chip-good'}>
                  {word}
                  <button
                    type="button"
                    aria-label={`Remove ${word}`}
                    onClick={() =>
                      updateKit({
                        voice: { ...voice, useWords: voice.useWords.filter((w) => w !== word) },
                      })
                    }
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-sm font-medium" htmlFor={`${fontListId}-never`}>
              Words never to use
            </label>
            <div className="flex gap-2">
              <input
                id={`${fontListId}-never`}
                type="text"
                value={newNeverWord}
                onChange={(e) => setNewNeverWord(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addWord('neverWords', newNeverWord)
                  }
                }}
                placeholder="Add a banned word"
                className={`${inputClass} flex-1`}
                style={inputStyle}
              />
              <button
                type="button"
                onClick={() => addWord('neverWords', newNeverWord)}
                className={isStudio ? 'px-3 py-1.5 rounded-xl border text-xs' : 's-btn-line ob-btn-sm'}
                style={isStudio ? { borderColor: 'var(--studio-border-strong)' } : undefined}
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(voice.neverWords || []).map((word) => (
                <span key={word} className={isStudio ? 'inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs' : 'ob-chip-warn'}>
                  {word}
                  <button
                    type="button"
                    aria-label={`Remove ${word}`}
                    onClick={() =>
                      updateKit({
                        voice: { ...voice, neverWords: voice.neverWords.filter((w) => w !== word) },
                      })
                    }
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>
      )}

      {/* 6. Do and don't rules */}
      {show('rules') && (
      <section className={sectionClass} style={sectionStyle}>
        {only === 'rules' && (
          <div className="flex flex-wrap gap-2" data-testid="rule-picks">
            {RULE_SUGGESTIONS.map((rule) => {
              const on = rules.some((r) => r.toLowerCase() === rule.toLowerCase())
              return (
                <button
                  key={rule}
                  type="button"
                  aria-pressed={on}
                  className={`ob-rule-chip${on ? ' is-picked' : ''}`}
                  onClick={() => updateKit({ rules: on ? rules.filter((r) => r.toLowerCase() !== rule.toLowerCase()) : [...rules, rule] })}
                >
                  {on ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />} {rule}
                </button>
              )
            })}
          </div>
        )}
        <div>
          <h2 className={isStudio ? 'text-sm font-semibold' : 'ob-subhead'}>Do and don&apos;t rules</h2>
          <p className="text-sm" style={mutedStyle}>
            Short rules BLANC checks every draft and picture against.
          </p>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            aria-label="Add a brand rule"
            value={newRule}
            onChange={(e) => setNewRule(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                addRule()
              }
            }}
            placeholder="e.g. Never use stock photos of handshakes"
            className={`${inputClass} flex-1`}
            style={inputStyle}
          />
          <button
            type="button"
            onClick={addRule}
            className={isStudio ? 'px-3 py-1.5 rounded-xl border text-xs font-medium' : 's-btn-line ob-btn-sm'}
            style={isStudio ? { borderColor: 'var(--studio-border-strong)' } : undefined}
          >
            Add rule
          </button>
        </div>

        {rules.length > 0 && (
          <ul className="space-y-2">
            {rules.map((rule, idx) => (
              <li
                key={`${idx}-${rule}`}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm"
                style={{
                  backgroundColor: isStudio ? 'var(--studio-bg)' : 'var(--white)',
                  border: `1px solid ${isStudio ? 'var(--studio-border)' : 'var(--line)'}`,
                }}
              >
                <span>{rule}</span>
                <button
                  type="button"
                  aria-label={`Remove ${rule}`}
                  onClick={() => updateKit({ rules: rules.filter((_, i) => i !== idx) })}
                  className={isStudio ? 'p-1 rounded hover:opacity-75' : 'ob-icon-remove'}
                >
                  <X className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      )}

      {/* Approve */}
      {!hideApprove && <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <span className="text-sm" style={mutedStyle}>
          {kit.approvedAt ? 'Brand kit approved.' : 'Approve your kit so every writer and designer uses it.'}
        </span>
        <button
          type="button"
          onClick={() => {
            const approved = syncVisualKitPalette({ ...kit, approvedAt: new Date().toISOString() })
            onChange(approved)
            onApprove?.(approved)
          }}
          className={
            isStudio
              ? 'inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold'
              : 's-btn'
          }
          style={
            isStudio
              ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-accent-ink)' }
              : undefined
          }
        >
          <Check className="w-4 h-4" />
          <span>{kit.approvedAt ? 'Brand kit approved' : 'Approve brand kit'}</span>
        </button>
      </div>}
    </div>
  )
}
