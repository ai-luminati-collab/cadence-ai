'use client'

import { useEffect, useRef } from 'react'
import s from './brain.module.css'

type Dot = { x: number; y: number }

export default function Particles({ url, checked }: { url: string; checked: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = ref.current
    const ctx = element?.getContext('2d')
    if (!element || !ctx) return
    const source = new Image()
    const locator = new URL(url, location.href)
    if (locator.origin !== location.origin && locator.protocol !== 'data:') source.crossOrigin = 'anonymous'
    let active = true
    source.onload = () => {
      if (!active || !source.naturalWidth) return
      try {
        const resolution = document.createElement('canvas')
        const map = resolution.getContext('2d', { willReadFrequently: true })
        if (!map) return
        resolution.width = 156
        resolution.height = 62
        const scale = Math.min(150 / source.naturalWidth, 57 / source.naturalHeight)
        const w = source.naturalWidth * scale
        const h = source.naturalHeight * scale
        map.drawImage(source, (156 - w) / 2, (62 - h) / 2, w, h)
        const { data } = map.getImageData(0, 0, 156, 62)
        const topLeft = (Math.round((62 - h) / 2) * 156 + Math.round((156 - w) / 2)) * 4
        const backed = data[topLeft + 3] > 225
        const luma = (offset: number) => data[offset] * 0.2126 + data[offset + 1] * 0.7152 + data[offset + 2] * 0.0722
        const background = luma(topLeft)
        const dots: Dot[] = []
        for (let y = 0; y < 62; y++) {
          for (let x = 0; x < 156; x++) {
            const offset = (y * 156 + x) * 4
            if (data[offset + 3] < 72 || backed && Math.abs(luma(offset) - background) < 30) continue
            dots.push({ x, y })
          }
        }
        if (dots.length < 12) return
        ctx.clearRect(0, 0, 780, 310)
        dots.forEach(({ x, y }) => {
          const active = (x * 71 + y * 29) % 10 < checked
          ctx.fillStyle = active ? '#2a3bff' : '#8c99d6'
          ctx.beginPath()
          ctx.arc(x * 5 + 2.5, y * 5 + 2.5, active ? 2.55 : 1.8, 0, Math.PI * 2)
          ctx.fill()
        })
        element.dataset.ready = 'true'
      } catch {
        // Remote marks without canvas permissions stay visible as an ordinary image.
      }
    }
    source.src = url
    return () => { active = false }
  }, [url, checked])
  return <canvas ref={ref} width={780} height={310} className={s.canvas} aria-hidden />
}
