'use client'

import React, { useEffect, useRef } from 'react'

export interface BrainNeuronItem {
  id: string
  label: string
  polarity: 'do' | 'avoid' | 'neutral' | 'trend'
}

interface CorticalBrain3DProps {
  items: BrainNeuronItem[]
  selectedId: string | null
  theme: 'black' | 'white'
  onSelect: (id: string) => void
}

interface Point3D {
  x: number
  y: number
  z: number
  size: number
}

// Deterministic seeded generator so SSR/hydration stays clean and brain shape is crisp
function buildCortexPoints(): Point3D[] {
  let seed = 1337
  const rand = () => {
    seed = (seed * 16807) % 2147483647
    return (seed - 1) / 2147483646
  }

  const pts: Point3D[] = []
  for (let i = 0; i < 840; i++) {
    const hemi = i % 2 === 0 ? -1 : 1
    const u = rand() * Math.PI * 2
    const v = Math.acos(2 * rand() - 1)
    let x = Math.sin(v) * Math.cos(u) * 0.52
    let y = Math.cos(v) * 0.62
    let z = Math.sin(v) * Math.sin(u) * 0.92
    x = Math.abs(x) * hemi + hemi * 0.14
    if (z > 0) x *= 0.88
    if (y > 0.15) {
      y *= 0.72
      if (Math.abs(z) < 0.45 && Math.abs(x) > 0.35) y += 0.12
    }
    const fold = 1 + 0.045 * Math.sin(x * 16 + z * 11) * Math.cos(y * 14)
    x *= fold
    y *= fold
    z *= fold
    if (Math.abs(x) < 0.17) x = hemi * (0.06 + rand() * 0.08)
    pts.push({ x, y, z, size: 0.9 + rand() * 1.3 })
  }
  for (let i = 0; i < 80; i++) {
    const u = rand() * Math.PI * 2
    const v = Math.acos(2 * rand() - 1)
    pts.push({
      x: Math.sin(v) * Math.cos(u) * 0.4,
      y: 0.46 + Math.cos(v) * 0.18,
      z: -0.56 + Math.sin(v) * Math.sin(u) * 0.24,
      size: 1.0,
    })
  }
  return pts
}

const CORTEX_POINTS = buildCortexPoints()

const ANCHOR_COORDS: [number, number, number][] = [
  [-0.42, -0.18, 0.54],
  [0.46, -0.22, 0.50],
  [-0.54, 0.26, 0.12],
  [-0.46, 0.22, -0.36],
  [0.38, 0.16, -0.66],
  [0.52, -0.26, -0.16],
  [-0.18, 0.05, 0.05],
  [0.24, 0.28, 0.32],
  [-0.36, -0.34, -0.05],
  [0.34, 0.02, 0.18],
]

export function CorticalBrain3D({ items, selectedId, theme, onSelect }: CorticalBrain3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const rotRef = useRef({ y: 0.42, x: 0.18, dragging: false, sx: 0, sy: 0 })
  const itemsRef = useRef(items)
  const selectedRef = useRef(selectedId)
  const themeRef = useRef(theme)

  useEffect(() => {
    itemsRef.current = items
    selectedRef.current = selectedId
    themeRef.current = theme
  }, [items, selectedId, theme])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let animId = 0
    let clickable: Array<{ id: string; x: number; y: number }> = []

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.max(1, Math.floor(rect.width * dpr))
      canvas.height = Math.max(1, Math.floor(rect.height * dpr))
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)

    const onDown = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top
      for (const a of clickable) {
        if (Math.hypot(mx - a.x, my - a.y) < 18) {
          onSelect(a.id)
          return
        }
      }
      rotRef.current.dragging = true
      rotRef.current.sx = e.clientX
      rotRef.current.sy = e.clientY
    }
    const onMove = (e: MouseEvent) => {
      if (!rotRef.current.dragging) return
      rotRef.current.y += (e.clientX - rotRef.current.sx) * 0.008
      rotRef.current.x = Math.max(-0.85, Math.min(0.85, rotRef.current.x + (e.clientY - rotRef.current.sy) * 0.006))
      rotRef.current.sx = e.clientX
      rotRef.current.sy = e.clientY
    }
    const onUp = () => {
      rotRef.current.dragging = false
    }

    canvas.addEventListener('mousedown', onDown)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)

    const typeCol = (pol: BrainNeuronItem['polarity'], isBlack: boolean) => {
      if (pol === 'do') return '#22c55e'
      if (pol === 'avoid') return '#ef4444'
      if (pol === 'trend') return '#38bdf8'
      return isBlack ? '#ffffff' : '#000000'
    }

    let tick = 0
    const frame = () => {
      tick += 0.016
      if (!rotRef.current.dragging) rotRef.current.y += 0.0045
      const rect = canvas.getBoundingClientRect()
      const w = rect.width
      const h = rect.height
      const cx = w / 2
      const cy = h / 2 + 8
      const scale = Math.min(w, h) * 0.37
      const isBlack = themeRef.current === 'black'
      const fg = isBlack ? '#ffffff' : '#000000'

      const cosY = Math.cos(rotRef.current.y)
      const sinY = Math.sin(rotRef.current.y)
      const cosX = Math.cos(rotRef.current.x)
      const sinX = Math.sin(rotRef.current.x)

      const proj = (p: { x: number; y: number; z: number }) => {
        const x1 = p.x * cosY - p.z * sinY
        const z1 = p.x * sinY + p.z * cosY
        const y2 = p.y * cosX - z1 * sinX
        const z2 = p.y * sinX + z1 * cosX
        const persp = 3.2 / (3.2 - z2)
        return { sx: cx + x1 * scale * persp, sy: cy + y2 * scale * persp, z: z2, persp }
      }

      ctx.clearRect(0, 0, w, h)

      const list = itemsRef.current.slice(0, 10)
      const anchors = list.map((item, i) => {
        const c = ANCHOR_COORDS[i % ANCHOR_COORDS.length]
        return { item, ...proj({ x: c[0], y: c[1], z: c[2] }) }
      })
      clickable = anchors.map((a) => ({ id: a.item.id, x: a.sx, y: a.sy }))

      const activeAnchor = anchors.find((a) => a.item.id === selectedRef.current) || anchors[0]
      const activeCol = activeAnchor ? typeCol(activeAnchor.item.polarity, isBlack) : fg

      const projectedPts = CORTEX_POINTS.map((p) => ({ ...proj(p), size: p.size })).sort((a, b) => a.z - b.z)
      for (let i = 0; i < projectedPts.length; i++) {
        const pt = projectedPts[i]
        const depth = Math.max(0.08, Math.min(1, (pt.z + 1.1) / 2.1))
        const dist = activeAnchor ? Math.hypot(pt.sx - activeAnchor.sx, pt.sy - activeAnchor.sy) : 999
        const lit = dist < 120 && Math.sin(dist * 0.036 - tick * 5.2) * 0.5 + 0.5 > 0.62
        ctx.beginPath()
        ctx.arc(pt.sx, pt.sy, pt.size * pt.persp * (lit ? 1.5 : 0.9), 0, Math.PI * 2)
        ctx.fillStyle = lit ? activeCol : fg
        ctx.globalAlpha = lit ? depth * 0.92 : depth * (isBlack ? 0.56 : 0.45)
        ctx.fill()
      }
      ctx.globalAlpha = 1

      anchors.forEach((a, i) => {
        const nxt = anchors[(i + 1) % anchors.length]
        if (!nxt) return
        const hot = a === activeAnchor || nxt === activeAnchor
        const mx = (a.sx + nxt.sx) / 2
        const my = (a.sy + nxt.sy) / 2 - 20
        ctx.beginPath()
        ctx.moveTo(a.sx, a.sy)
        ctx.quadraticCurveTo(mx, my, nxt.sx, nxt.sy)
        ctx.strokeStyle = hot ? activeCol : isBlack ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.12)'
        ctx.lineWidth = hot ? 1.7 : 0.8
        ctx.stroke()

        if (hot) {
          const p = (tick * 0.85 + i * 0.19) % 1
          const qx = (1 - p) * (1 - p) * a.sx + 2 * (1 - p) * p * mx + p * p * nxt.sx
          const qy = (1 - p) * (1 - p) * a.sy + 2 * (1 - p) * p * my + p * p * nxt.sy
          ctx.beginPath()
          ctx.arc(qx, qy, 3, 0, Math.PI * 2)
          ctx.fillStyle = activeCol
          ctx.fill()
        }
      })

      anchors.forEach((a) => {
        const hot = a === activeAnchor
        const col = typeCol(a.item.polarity, isBlack)
        ctx.beginPath()
        ctx.arc(a.sx, a.sy, hot ? 7.5 : 4.8, 0, Math.PI * 2)
        ctx.fillStyle = hot ? col : isBlack ? '#000000' : '#ffffff'
        ctx.fill()
        ctx.strokeStyle = col
        ctx.lineWidth = hot ? 2.4 : 1.5
        ctx.stroke()

        if (hot) {
          ctx.beginPath()
          ctx.arc(a.sx, a.sy, 14 + Math.sin(tick * 5) * 3.5, 0, Math.PI * 2)
          ctx.strokeStyle = col
          ctx.globalAlpha = 0.45
          ctx.lineWidth = 1.2
          ctx.stroke()
          ctx.globalAlpha = 1
          ctx.font = '700 11px -apple-system, sans-serif'
          ctx.fillStyle = fg
          ctx.textAlign = 'center'
          ctx.fillText(a.item.label.slice(0, 26), a.sx, a.sy - 16)
        }
      })

      animId = requestAnimationFrame(frame)
    }

    animId = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(animId)
      window.removeEventListener('resize', resize)
      canvas.removeEventListener('mousedown', onDown)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [onSelect])

  const isBlack = theme === 'black'
  const cardBg = isBlack ? '#070707' : '#F6F6F6'
  const cardBorder = isBlack ? '#242424' : '#DCDCDC'
  const pillBg = isBlack ? '#0E0E0E' : '#FFFFFF'
  const pillBorder = isBlack ? '#383838' : '#C4C4C4'
  const pillInk = isBlack ? '#FFFFFF' : '#000000'
  const pillMuted = isBlack ? '#9A9A9A' : '#555555'

  return (
    <div
      className="relative rounded-2xl border overflow-hidden h-[460px]"
      style={{ backgroundColor: cardBg, borderColor: cardBorder }}
    >
      <canvas ref={canvasRef} className="w-full h-full block cursor-grab active:cursor-grabbing" />
      <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2 pointer-events-none">
        <span
          className="px-3 py-1 rounded-full border text-[11px] font-mono font-semibold"
          style={{ backgroundColor: pillBg, borderColor: pillBorder, color: pillInk }}
        >
          3D Volumetric Cortex · Drag To Rotate
        </span>
        <span
          className="inline-flex items-center gap-3 px-3 py-1 rounded-full border text-[11px]"
          style={{ backgroundColor: pillBg, borderColor: cardBorder, color: pillMuted }}
        >
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: pillInk }} />
            Facts
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full inline-block bg-emerald-400" />
            Do Playbook
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full inline-block bg-red-500" />
            Avoid Guardrails
          </span>
        </span>
      </div>
    </div>
  )
}
