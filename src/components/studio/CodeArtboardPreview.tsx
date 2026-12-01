'use client'

import React, { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Code2, Download, Loader2, Maximize2, AlertCircle } from 'lucide-react'
import { ARTBOARD_DIMENSIONS, sanitizeArtboardHtml, type ArtboardAspect } from '@/lib/code-visual-utils'

interface CodeArtboardPreviewProps {
  html: string
  aspect: ArtboardAspect
  title: string
  designType?: string
  showCodeToggle?: boolean
}

/**
 * Sandboxed, pixel-exact Code-Rendered Artboard Previewer with:
 * - True 1080x1350 / 1080x1080 / 1200x675 responsive CSS scaling
 * - Automatic DOM overflow detection (scrollHeight/scrollWidth check)
 * - 1-click 2x Retina PNG export (zero heavy npm dependencies) + HTML code inspector
 */
export function CodeArtboardPreview({
  html,
  aspect,
  title,
  designType,
  showCodeToggle = true,
}: CodeArtboardPreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const artboardRef = useRef<HTMLDivElement | null>(null)
  const [scale, setScale] = useState(0.38)
  const [overflowing, setOverflowing] = useState(false)
  const [showCode, setShowCode] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportNote, setExportNote] = useState<string | null>(null)

  const dims = ARTBOARD_DIMENSIONS[aspect] || ARTBOARD_DIMENSIONS['4:5']
  const safeHtml = sanitizeArtboardHtml(html)

  useEffect(() => {
    const updateScale = () => {
      const el = containerRef.current
      if (!el) return
      const w = el.clientWidth
      if (w > 0) {
        setScale(Math.min(1, w / dims.width))
      }
    }
    updateScale()
    const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScale) : null
    if (obs && containerRef.current) obs.observe(containerRef.current)
    return () => obs?.disconnect()
  }, [dims.width])

  useEffect(() => {
    const checkOverflow = () => {
      const root = artboardRef.current?.firstElementChild as HTMLElement | null
      if (!root) return
      const hasOverflow = root.scrollHeight > dims.height + 6 || root.scrollWidth > dims.width + 6
      setOverflowing(hasOverflow)
    }
    const t = setTimeout(checkOverflow, 120)
    return () => clearTimeout(t)
  }, [safeHtml, dims.width, dims.height])

  const handleExportPng = async () => {
    if (exporting) return
    setExporting(true)
    setExportNote(null)
    let offscreenHost: HTMLDivElement | null = null
    try {
      const { default: html2canvas } = await import('html2canvas')

      // Mount a full-size 1:1 offscreen clone so html2canvas renders exact crisp 2x Retina pixels
      offscreenHost = document.createElement('div')
      offscreenHost.style.position = 'fixed'
      offscreenHost.style.left = '-12000px'
      offscreenHost.style.top = '0'
      offscreenHost.style.width = `${dims.width}px`
      offscreenHost.style.height = `${dims.height}px`
      offscreenHost.style.overflow = 'hidden'
      offscreenHost.style.pointerEvents = 'none'
      offscreenHost.style.background = '#09090B'
      offscreenHost.innerHTML = safeHtml
      document.body.appendChild(offscreenHost)

      // Proxy any external https:// photo URLs (e.g. fal.media) through our same-origin proxy so canvas is never tainted
      const imgs = Array.from(offscreenHost.querySelectorAll('img'))
      await Promise.all(
        imgs.map(async (img) => {
          const src = img.getAttribute('src') || ''
          if (/^https:\/\//i.test(src)) {
            img.crossOrigin = 'anonymous'
            img.src = `/api/proxy-image?url=${encodeURIComponent(src)}`
          }
          if (!img.complete) {
            await new Promise<void>((resolve) => {
              img.onload = () => resolve()
              img.onerror = () => resolve()
              setTimeout(resolve, 8000)
            })
          }
        })
      )

      const targetEl = (offscreenHost.firstElementChild as HTMLElement) || offscreenHost
      const canvas = await html2canvas(targetEl, {
        width: dims.width,
        height: dims.height,
        windowWidth: dims.width,
        windowHeight: dims.height,
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: '#09090B',
        logging: false,
      })

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
      if (!blob) throw new Error('PNG blob generation failed')

      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      const slug = (title || 'blanc-graphic').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'blanc-graphic'
      a.href = url
      a.download = `${slug}-${dims.width * 2}x${dims.height * 2}.png`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      setTimeout(() => URL.revokeObjectURL(url), 2500)
      setExportNote(`Exported ${dims.width * 2}x${dims.height * 2}px Retina PNG.`)
    } catch {
      setExportNote('Could not rasterize PNG right now. Please retry.')
    } finally {
      if (offscreenHost && offscreenHost.parentNode) {
        offscreenHost.parentNode.removeChild(offscreenHost)
      }
      setExporting(false)
    }
  }

  const scaledHeight = Math.round(dims.height * scale)

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2 font-mono" style={{ color: 'var(--studio-ink-muted)' }}>
          <span>{designType || 'Code Artboard'}</span>
          <span>·</span>
          <span>{dims.width}x{dims.height}px</span>
          {overflowing ? (
            <span className="inline-flex items-center gap-1 text-amber-400">
              <AlertCircle className="w-3 h-3" /> Tight fit
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <CheckCircle2 className="w-3 h-3" /> Pixel fit OK
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {showCodeToggle && (
            <button
              type="button"
              onClick={() => setShowCode((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] hover:opacity-85"
              style={{ borderColor: 'var(--studio-border-strong)' }}
            >
              {showCode ? <Maximize2 className="w-3 h-3" /> : <Code2 className="w-3 h-3" />}
              {showCode ? 'Preview' : 'HTML/CSS'}
            </button>
          )}
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportPng()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--studio-accent)', color: 'var(--studio-bg)' }}
          >
            {exporting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
            Download 2x PNG
          </button>
        </div>
      </div>

      {showCode ? (
        <pre
          className="rounded-xl border p-3.5 text-[11px] font-mono overflow-x-auto max-h-[380px] leading-relaxed whitespace-pre-wrap"
          style={{ backgroundColor: 'var(--studio-bg)', borderColor: 'var(--studio-border-strong)', color: 'var(--studio-ink-muted)' }}
        >
          {safeHtml}
        </pre>
      ) : (
        <div
          ref={containerRef}
          className="w-full rounded-2xl border overflow-hidden relative"
          style={{
            height: `${Math.max(220, scaledHeight)}px`,
            borderColor: 'var(--studio-border-strong)',
            backgroundColor: '#09090B',
          }}
        >
          <div
            ref={artboardRef}
            style={{
              width: `${dims.width}px`,
              height: `${dims.height}px`,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
              pointerEvents: 'none',
            }}
            dangerouslySetInnerHTML={{ __html: safeHtml }}
          />
        </div>
      )}

      {exportNote && (
        <div className="text-[11px] font-mono text-emerald-400">{exportNote}</div>
      )}
    </div>
  )
}
