'use client'

import React, { useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  ExternalLink,
  Loader2,
  ShieldCheck,
  Sun,
  Moon,
} from 'lucide-react'
import type { CustomPresentationDeck } from '@/lib/presentation-agent'
import {
  generateCustomPresentationPptxBuffer,
  generateCustomPresentationPdfBytes,
} from '@/lib/pptx-exporter'

function triggerFileDownload(bytes: Uint8Array, mime: string, filename: string) {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const blob = new Blob([copy.buffer], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 2500)
}

export function PresentationPreviewCard({ deck }: { deck: CustomPresentationDeck }) {
  const [idx, setIdx] = useState(0)
  const [theme, setTheme] = useState<'black' | 'white'>(deck.theme || 'white')
  const [busy, setBusy] = useState<'pptx' | 'pdf' | 'slides' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const slides = deck.slides || []
  const slide = slides[idx] || slides[0]
  if (!slide) return null

  const slug =
    (deck.title || deck.brandName || 'blanc')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'blanc-deck'

  const themedDeck: CustomPresentationDeck = { ...deck, theme }

  const handleExportPptx = async () => {
    setBusy('pptx')
    setNotice(null)
    try {
      const bytes = await generateCustomPresentationPptxBuffer(themedDeck)
      triggerFileDownload(
        bytes,
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        `${slug}.pptx`
      )
    } finally {
      setBusy(null)
    }
  }

  const handleExportPdf = async () => {
    setBusy('pdf')
    setNotice(null)
    try {
      const bytes = generateCustomPresentationPdfBytes(themedDeck)
      triggerFileDownload(bytes, 'application/pdf', `${slug}.pdf`)
    } finally {
      setBusy(null)
    }
  }

  const handleOpenGoogleSlides = async () => {
    setBusy('slides')
    const slidesPopup = window.open('https://docs.google.com/presentation/u/0/create', '_blank')
    try {
      const bytes = await generateCustomPresentationPptxBuffer(themedDeck)
      triggerFileDownload(
        bytes,
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        `${slug}.pptx`
      )
      setNotice(
        slidesPopup
          ? 'Downloaded .pptx and opened Google Slides. Click File -> Import slides -> Upload and select the downloaded .pptx.'
          : 'Downloaded .pptx. Open slides.new and click File -> Import slides -> Upload to edit in Google Slides.'
      )
    } finally {
      setBusy(null)
    }
  }

  const isLight = theme === 'white'
  const cardBg = isLight ? '#FFFFFF' : '#050505'
  const cardInk = isLight ? '#0A0A0A' : '#FFFFFF'
  const cardMuted = isLight ? '#525252' : '#A3A3A3'
  const cardSurface = isLight ? '#F5F5F5' : '#111111'
  const cardBorder = isLight ? '#E2E2E2' : '#262626'

  return (
    <div
      className="mt-3 rounded-2xl border overflow-hidden space-y-0"
      style={{ borderColor: 'var(--studio-border-strong)', backgroundColor: 'var(--studio-surface)' }}
    >
      {/* Top Toolbar */}
      <div
        className="px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2"
        style={{ borderColor: 'var(--studio-border)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold truncate">{deck.title}</span>
          <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full border border-emerald-500/40 text-emerald-500">
            <ShieldCheck className="w-3 h-3" /> Craft {deck.audit.score}/10
          </span>
          <span className="text-[10px] font-mono opacity-60">
            {slides.length} slides
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'black' ? 'white' : 'black'))}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-mono"
            style={{ borderColor: 'var(--studio-border-strong)' }}
            title="Switch deck export theme"
          >
            {isLight ? <Moon className="w-3 h-3" /> : <Sun className="w-3 h-3" />}
            {isLight ? 'Dark' : 'Light'}
          </button>

          <button
            type="button"
            onClick={() => void handleExportPptx()}
            disabled={busy !== null}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold"
            style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
          >
            {busy === 'pptx' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
            PPTX
          </button>

          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={busy !== null}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium"
            style={{ borderColor: 'var(--studio-border-strong)' }}
          >
            {busy === 'pdf' ? <Loader2 className="w-3 h-3 animate-spin" /> : <FileText className="w-3 h-3" />}
            PDF
          </button>

          <button
            type="button"
            onClick={() => void handleOpenGoogleSlides()}
            disabled={busy !== null}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium"
            style={{ borderColor: 'var(--studio-border-strong)' }}
          >
            {busy === 'slides' ? <Loader2 className="w-3 h-3 animate-spin" /> : <ExternalLink className="w-3 h-3" />}
            Google Slides
          </button>
        </div>
      </div>

      {/* Live 16:9 Slide Canvas Preview */}
      <div
        className="p-5 sm:p-6 min-h-[250px] flex flex-col justify-between gap-4 border-l-4"
        style={{ backgroundColor: cardBg, color: cardInk, borderLeftColor: cardInk }}
      >
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider" style={{ color: cardMuted }}>
            <span>{slide.num} | {slide.kicker}</span>
            <span>{slide.layout.replace(/_/g, ' ')}</span>
          </div>
          <h3 className="text-lg sm:text-xl font-semibold tracking-tight leading-snug">{slide.headline}</h3>
          {slide.subtitle && (
            <p className="text-xs leading-relaxed" style={{ color: cardMuted }}>{slide.subtitle}</p>
          )}
          {slide.callout && (
            <div className="rounded-lg border px-3 py-2 text-xs font-medium" style={{ backgroundColor: cardSurface, borderColor: cardBorder }}>
              {slide.callout}
            </div>
          )}
        </div>

        {/* Layout-specific preview body */}
        {slide.stats && slide.stats.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {slide.stats.slice(0, 4).map((st, sIdx) => (
              <div key={sIdx} className="rounded-xl border p-3 space-y-1" style={{ backgroundColor: cardSurface, borderColor: cardBorder }}>
                <div className="text-base font-bold" style={{ color: sIdx === 0 ? '#10b981' : cardInk }}>{st.value}</div>
                <div className="text-xs font-semibold">{st.label}</div>
                {st.detail && <div className="text-[11px]" style={{ color: cardMuted }}>{st.detail}</div>}
              </div>
            ))}
          </div>
        )}

        {slide.bars && slide.bars.length > 0 && (
          <div className="space-y-2">
            {slide.bars.slice(0, 4).map((b, bIdx) => (
              <div key={bIdx} className="rounded-lg border p-2.5 space-y-1.5" style={{ backgroundColor: cardSurface, borderColor: cardBorder }}>
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>{b.label}</span>
                  <span className="font-mono">{b.percent}%</span>
                </div>
                <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: cardBorder }}>
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${b.percent}%`, backgroundColor: bIdx === 0 ? '#10b981' : cardInk }}
                  />
                </div>
                <div className="text-[11px]" style={{ color: cardMuted }}>{b.detail}</div>
              </div>
            ))}
          </div>
        )}

        {slide.columns && slide.columns.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {slide.columns.slice(0, 2).map((col, cIdx) => (
              <div
                key={cIdx}
                className="rounded-xl border p-3 space-y-1.5"
                style={{
                  backgroundColor: cardSurface,
                  borderColor:
                    col.accent === 'positive' ? '#10b98155' : col.accent === 'negative' ? '#ef444455' : cardBorder,
                }}
              >
                <div
                  className="text-[10px] font-mono uppercase font-semibold"
                  style={{
                    color: col.accent === 'positive' ? '#10b981' : col.accent === 'negative' ? '#ef4444' : cardMuted,
                  }}
                >
                  {col.heading}
                </div>
                <ul className="space-y-1 text-[11px]">
                  {col.bullets.slice(0, 4).map((bl, bi) => (
                    <li key={bi}>• {bl}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}

        {slide.steps && slide.steps.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            {slide.steps.slice(0, 4).map((st, sIdx) => (
              <div key={sIdx} className="rounded-xl border p-2.5 space-y-1" style={{ backgroundColor: cardSurface, borderColor: cardBorder }}>
                <span className="inline-block text-[10px] font-mono font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: cardInk, color: cardBg }}>
                  {st.step}
                </span>
                <div className="text-xs font-semibold">{st.title}</div>
                <div className="text-[11px]" style={{ color: cardMuted }}>{st.detail}</div>
              </div>
            ))}
          </div>
        )}

        {slide.quote && (
          <div className="rounded-xl border-l-2 pl-3 py-1 space-y-1" style={{ borderColor: '#10b981' }}>
            <div className="text-sm font-semibold">&ldquo;{slide.quote}&rdquo;</div>
            {slide.quoteAuthor && <div className="text-[10px] font-mono uppercase text-emerald-500">{slide.quoteAuthor}</div>}
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t text-[10px] font-mono" style={{ borderColor: cardBorder, color: cardMuted }}>
          <span>{deck.brandName} · Presentation Director</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIdx((i) => Math.max(0, i - 1))}
              disabled={idx === 0}
              className="p-1 rounded border disabled:opacity-30"
              style={{ borderColor: cardBorder }}
            >
              <ChevronLeft className="w-3 h-3" />
            </button>
            <span>{idx + 1} / {slides.length}</span>
            <button
              type="button"
              onClick={() => setIdx((i) => Math.min(slides.length - 1, i + 1))}
              disabled={idx >= slides.length - 1}
              className="p-1 rounded border disabled:opacity-30"
              style={{ borderColor: cardBorder }}
            >
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-2 text-[11px] border-t bg-emerald-500/10 text-emerald-400" style={{ borderColor: 'var(--studio-border)' }}>
          {notice}
        </div>
      )}
    </div>
  )
}
