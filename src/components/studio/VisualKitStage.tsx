'use client'

import React, { useState } from 'react'
import { ArrowRight, Check, CheckCircle2, Copy, Image as ImageIcon, UploadCloud } from 'lucide-react'
import type { BrandVisualKit } from '@/stores/brand'
import type { StrategySlideDeck } from '@/actions/agencySuite'
import { compressAndUploadBrandImage } from '@/lib/media-upload'

interface VisualKitStageProps {
  brandId?: string
  brandName: string
  industry: string
  deck?: StrategySlideDeck | null
  initialKit?: BrandVisualKit
  onSaveAndContinue: (kit: BrandVisualKit) => void
}

export function VisualKitStage({
  brandId,
  brandName,
  industry,
  deck,
  initialKit,
  onSaveAndContinue,
}: VisualKitStageProps) {
  const [kit, setKit] = useState<BrandVisualKit>(
    initialKit || {
      logoName: '',
      logoPlacement: 'Bottom-right safe corner (24px margin)',
      productShots: [],
      styleScreenshots: [],
      directionMode: 'hunt',
      externalBrief: '',
      sampleVisualApproved: false,
    }
  )
  const [copiedKey, setCopiedKey] = useState<'hunt' | 'prompt' | null>(null)
  // Follow the saved kit (onboarding may save a newer font after this page mounted) until the owner edits here.
  const [editedHere, setEditedHere] = useState(false)
  const [seenKit, setSeenKit] = useState(initialKit)
  if (initialKit !== seenKit) {
    setSeenKit(initialKit)
    if (initialKit && !editedHere) setKit(initialKit)
  }
  const editKit: typeof setKit = (update) => {
    setEditedHere(true)
    setKit(update)
  }

  const option1HuntPrompt = `Act as a senior Art Director helping me assemble a visual reference moodboard for my brand "${brandName}" (${industry}).

BRAND CONTEXT:
- Positioning / North Star: ${deck?.northStar || brandName}
- Target Audience: ${(deck?.coreIcps || []).map((i) => i.name).join('; ') || 'Core buyers'}
- Tone of Voice: ${(deck?.toneTraits || ['Direct', 'Credible']).join(', ')}
- Content Pillars: ${(deck?.pillars || []).map((p) => p.title).join(', ') || 'Brand Proof'}

YOUR TASK:
Search Instagram, Pinterest, Behance, and Dribbble right now and curate 12 specific, clickable visual reference links grouped into 3 distinct aesthetic directions we could choose from:
1. Direction A: Stark Editorial / Typographic Proof (high-contrast diagrams, clean data cards, sharp grids)
2. Direction B: Product-In-Context / Minimal Interface Craft (crisp UI crops, tactile framing, real work environments)
3. Direction C: Bold Cultural / Scroll-Stopping Contrast (unexpected visual metaphors, high-save carousel covers)

For EVERY link, give me:
- Direct clickable URL (Instagram post/account, Pinterest pin/board, or Behance/Dribbble shot)
- Which visual trait to borrow (layout grid, typography, lighting, or color restraint)
- Which of our Content Pillars it fits best

Rules: Avoid generic corporate templates, cheesy stock photos, and glowing neon AI brains. Zero em-dashes or en-dashes.`

  const option2BriefPrompt = `I am setting up my dedicated AI creative agency team on BLANC (Creative Director, Art Director, Copywriter, and QC Gate) for "${brandName}" (${industry}).

Using EVERYTHING you already know about me, my taste, our previous conversations, my brand's positioning, and how I like things to look and sound, write a comprehensive, agency-grade Visual & Creative Direction Bible that I can paste straight into BLANC's 3D Brand Brain.

Cover ALL 8 sections with brutal specificity (no generic buzzwords):
1. CORE VISUAL TERRITORY: What exact visual world should ${brandName} live in? Describe the mood, restraint level, and emotional impression in 2 seconds on a mobile feed.
2. COLOR ARCHITECTURE: Exact background, surface, primary ink, and accent rules (light vs. dark discipline) plus which colors or gradients are strictly forbidden.
3. TYPOGRAPHY & HIERARCHY SYSTEM: Headline presence, line-break rhythm, body legibility, monospace/data callouts, and safe padding for mobile screens.
4. PHOTOGRAPHY, UI CROPS & DIAGRAM GRAMMAR: How should product screenshots, real photography, and conceptual diagrams be framed, lit, and textured?
5. LOGO & BRAND MARK DISCIPLINE: Exact logo placement rules, minimum clear space, monochrome usage, and when to leave the logo off completely.
6. FORMAT-BY-FORMAT ART DIRECTION: Instagram Carousel Cover + Inner Slides, LinkedIn Proof Cards, and X Visual Anchors.
7. HARD VISUAL GUARDRAILS ("NEVER DO THIS"): List 8 specific visual cliches, stock tropes, and AI-generated slop tells in ${industry} that Art Director and QC Gate must reject.
8. 5 REAL REFERENCE BRANDS OR CREATORS: Name 5 real brands, publications, or design accounts whose visual craft matches my taste, and state the EXACT single element to borrow from each.

Tone: Senior Creative Director brief. Zero fluff, zero filler, zero em-dashes or en-dashes.`

  const handleCopy = async (key: 'hunt' | 'prompt', text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey(null), 1800)
    } catch {
      // ignore
    }
  }

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const uploadedUrl = await compressAndUploadBrandImage(file, brandId, 1024)
    editKit((prev) => ({ ...prev, logoName: file.name, logoDataUrl: uploadedUrl }))
  }

  const handleImageListUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'productShots' | 'styleScreenshots'
  ) => {
    const files = Array.from(e.target.files || []).slice(0, 4)
    if (files.length === 0) return
    const added = await Promise.all(
      files.map(async (f, idx) => ({
        id: `${field}_${Date.now()}_${idx}`,
        name: f.name,
        dataUrl: await compressAndUploadBrandImage(f, brandId, 1024),
      }))
    )
    editKit((prev) => ({ ...prev, [field]: [...prev[field], ...added].slice(0, 6) }))
  }

  return (
    <div className="max-w-6xl mx-auto py-6 px-5 sm:px-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b" style={{ borderColor: 'var(--studio-border)' }}>
        <div className="space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--studio-ink-muted)' }}>
            Brand Logo, Reference Screenshots &amp; Dual Visual Direction Setup
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Set up {brandName}&apos;s Logo &amp; Visual Kit once.
          </h1>
          <p className="text-xs max-w-2xl" style={{ color: 'var(--studio-ink-muted)' }}>
            Every generated image automatically inherits your Logo and Brand Kit. Per-post references stay 100% optional.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onSaveAndContinue(kit)}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold"
          style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
        >
          Save Visual Kit &amp; Open Calendar <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Logo + Product Shots + Sample Calibration */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-2xl border p-5 space-y-4" style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                01 / Brand Logo &amp; Product Assets
              </span>
              {kit.logoName && (
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-500 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Uploaded
                </span>
              )}
            </div>

            <label
              className="flex items-center justify-between gap-3 rounded-xl border border-dashed p-3.5 cursor-pointer text-xs"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            >
              <span className="inline-flex items-center gap-2 font-medium truncate">
                <UploadCloud className="w-4 h-4 shrink-0" />
                {kit.logoName || 'Upload Primary Logo (PNG, SVG, WebP)'}
              </span>
              <span className="text-[11px] underline shrink-0">Choose File</span>
              <input type="file" accept="image/*,.svg" className="hidden" onChange={(e) => void handleLogoUpload(e)} />
            </label>

            <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-xs">Brand font
                <input value={kit.font || ''} onChange={e => editKit(previous => ({ ...previous, font: e.target.value, fontUrl: undefined }))}
                  placeholder="Font family" className="mt-1 w-full rounded-lg border bg-transparent p-2" />
              </label>
              <label className="text-xs">Font file URL
                <input type="url" value={kit.fontUrl || ''} onChange={e => editKit(previous => ({ ...previous, fontUrl: e.target.value }))}
                  placeholder="https://…/brand.woff2" className="mt-1 w-full rounded-lg border bg-transparent p-2" />
              </label>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium">Product / UI Screenshots (optional)</span>
                <label className="text-[11px] underline cursor-pointer">
                  + Upload Images
                  <input type="file" multiple accept="image/*" className="hidden" onChange={(e) => void handleImageListUpload(e, 'productShots')} />
                </label>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {kit.productShots.length === 0 ? (
                  <span className="text-[11px]" style={{ color: 'var(--studio-ink-muted)' }}>
                    Add 1 to 3 product photos so Image AI never mutates packaging or UI.
                  </span>
                ) : (
                  kit.productShots.map((s) => (
                    <span key={s.id} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px]" style={{ borderColor: 'var(--studio-border-strong)' }}>
                      <ImageIcon className="w-3 h-3" /> {s.name}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Sample Lookbook Test */}
          <div className="rounded-2xl border p-5 space-y-3" style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-ink)' }}>
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
                Sample Lookbook Calibration
              </span>
              {kit.sampleVisualApproved && <span className="text-emerald-500 font-semibold">Style Approved</span>}
            </div>
            <div className="rounded-xl border p-5 bg-black text-white border-zinc-800 space-y-4">
              <div className="text-[10px] font-mono uppercase tracking-widest text-zinc-400">
                {brandName} · SAMPLE POST PREVIEW
              </div>
              <div className="text-lg font-semibold leading-snug">
                {deck?.sampleGoodLine || `Built around ${brandName}'s verified market proof.`}
              </div>
              <div className="pt-3 border-t border-zinc-800 flex items-center justify-between text-[10px] font-mono text-zinc-400">
                <span>Brand Kit Active</span>
                <span>{kit.logoName ? `[Logo: ${kit.logoName}]` : '[Upload Logo Above]'}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => editKit((prev) => ({ ...prev, sampleVisualApproved: !prev.sampleVisualApproved }))}
              className="w-full py-2 rounded-xl text-xs font-semibold border"
              style={
                kit.sampleVisualApproved
                  ? { borderColor: 'var(--studio-border-strong)' }
                  : { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)', borderColor: 'var(--studio-accent)' }
              }
            >
              {kit.sampleVisualApproved ? 'Visual Style Approved' : 'Approve Sample Visual Style'}
            </button>
          </div>
        </div>

        {/* Right: Dual ChatGPT / Claude Visual Direction Prompts + Screenshot Upload */}
        <div className="lg:col-span-7 rounded-2xl border p-6 space-y-5" style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)' }}>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--studio-ink-muted)' }}>
              02 / Set Visual Direction Using ChatGPT or Claude (2 Options)
            </div>
            <h2 className="text-base font-semibold mt-1">
              Hunt &amp; screenshot real Instagram/Pinterest references, OR extract your full 8-part Visual Bible
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => editKit((prev) => ({ ...prev, directionMode: 'hunt' }))}
              className="py-2.5 px-3 rounded-xl border text-xs font-semibold"
              style={
                kit.directionMode === 'hunt'
                  ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)', borderColor: 'var(--studio-accent)' }
                  : { borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }
              }
            >
              Option 1: ChatGPT/Claude Reference Hunt (IG &amp; Pinterest)
            </button>
            <button
              type="button"
              onClick={() => editKit((prev) => ({ ...prev, directionMode: 'prompt' }))}
              className="py-2.5 px-3 rounded-xl border text-xs font-semibold"
              style={
                kit.directionMode === 'prompt'
                  ? { backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)', borderColor: 'var(--studio-accent)' }
                  : { borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }
              }
            >
              Option 2: ChatGPT/Claude Full 8-Part Visual Bible
            </button>
          </div>

          {/* Copyable Prompt Box */}
          <div className="rounded-xl border p-4 space-y-2.5" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold">
                {kit.directionMode === 'hunt'
                  ? 'Step A: Send this prompt to ChatGPT or Claude to hunt IG & Pinterest references'
                  : 'Step A: Send this full 8-Part Creative Director prompt to your ChatGPT or Claude'}
              </span>
              <button
                type="button"
                onClick={() =>
                  void handleCopy(
                    kit.directionMode,
                    kit.directionMode === 'hunt' ? option1HuntPrompt : option2BriefPrompt
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold"
                style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
              >
                {copiedKey === kit.directionMode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === kit.directionMode ? 'Copied Prompt' : 'Copy Prompt'}
              </button>
            </div>
            <pre
              className="text-xs leading-relaxed whitespace-pre-wrap font-sans max-h-52 overflow-y-auto p-3 rounded-lg border"
              style={{ backgroundColor: 'var(--studio-surface)', borderColor: 'var(--studio-border)', color: 'var(--studio-ink-muted)' }}
            >
              {kit.directionMode === 'hunt' ? option1HuntPrompt : option2BriefPrompt}
            </pre>
          </div>

          {/* Screenshot Upload (Explaining why actual pixels beat login-walled URLs!) */}
          <div className="rounded-xl border p-4 space-y-2.5" style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold">
                  {kit.directionMode === 'hunt'
                    ? 'Step B: Upload 2 to 4 Screenshots of Your Shortlisted References (Recommended)'
                    : 'Optional Accuracy Boost: Upload 1 to 3 Visual Style Screenshots'}
                </div>
                <p className="text-[11px] mt-0.5" style={{ color: 'var(--studio-ink-muted)' }}>
                  Instagram and LinkedIn block automated scrapers behind login walls. Uploading 2 to 4 actual screenshots lets fal.ai multi-reference /edit models (Nano Banana 2 &amp; FLUX.2 Pro) lock your exact framing, lighting, and visual aesthetic.
                </p>
              </div>
              <label
                className="px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer shrink-0"
                style={{ borderColor: 'var(--studio-border-strong)' }}
              >
                + Upload Screenshots
                <input type="file" multiple accept="image/*" className="hidden" onChange={(e) => void handleImageListUpload(e, 'styleScreenshots')} />
              </label>
            </div>

            {kit.styleScreenshots.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {kit.styleScreenshots.map((s) => (
                  <span key={s.id} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px]" style={{ borderColor: 'var(--studio-border-strong)' }}>
                    <ImageIcon className="w-3 h-3" /> {s.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold">
              {kit.directionMode === 'hunt'
                ? 'Optional: Paste Reference Links or Notes'
                : 'Step B: Paste ChatGPT / Claude Full 8-Part Visual Bible Here'}
            </label>
            <textarea
              rows={4}
              value={kit.externalBrief || ''}
              onChange={(e) => editKit((prev) => ({ ...prev, externalBrief: e.target.value }))}
              placeholder={
                kit.directionMode === 'hunt'
                  ? 'Paste shortlisted Instagram/Pinterest links or notes on what you want Art Director to borrow...'
                  : 'Paste the full 8-part Visual & Creative Direction Bible here so BLANC locks it into your 3D Brand Brain...'
              }
              className="w-full rounded-xl border p-3 text-xs leading-relaxed focus:outline-none"
              style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)' }}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
