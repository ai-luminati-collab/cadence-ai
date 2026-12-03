'use client'

import { ARTBOARD_DIMENSIONS, sanitizeArtboardHtml, type ArtboardAspect } from './code-visual-utils'

/** One picture exactly as shown on screen: a picture address, or a code-rendered artboard. */
export type PublishVisual = { src: string; useOriginal?: boolean } | { html: string; aspect: ArtboardAspect }

const WIDTH = 1080
const proxied = (src: string) => (/^https:\/\//i.test(src) ? `/api/proxy-image?url=${encodeURIComponent(src)}` : src)

async function waitForImages(root: HTMLElement) {
  await Promise.all(
    [...root.querySelectorAll('img')].map(async (img) => {
      const src = img.getAttribute('src') || ''
      if (/^https:\/\//i.test(src)) {
        img.crossOrigin = 'anonymous'
        img.src = proxied(src)
      }
      if (img.complete && img.naturalWidth) return
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve()
        img.onerror = () => reject(new Error('image'))
        setTimeout(() => reject(new Error('image timeout')), 12_000)
      })
    })
  )
}

async function artboardCanvas(html: string, aspect: ArtboardAspect): Promise<HTMLCanvasElement> {
  const { width, height } = ARTBOARD_DIMENSIONS[aspect]
  const { default: html2canvas } = await import('html2canvas')
  const host = document.createElement('div')
  host.style.cssText = `position:fixed;left:-12000px;top:0;width:${width}px;height:${height}px;overflow:hidden;pointer-events:none;background:#09090B`
  host.innerHTML = sanitizeArtboardHtml(html)
  document.body.appendChild(host)
  try {
    await waitForImages(host)
    return await html2canvas((host.firstElementChild as HTMLElement) || host, {
      width, height, windowWidth: width, windowHeight: height, scale: 1, useCORS: true, allowTaint: false, backgroundColor: '#09090B', logging: false,
    })
  } finally {
    host.remove()
  }
}

async function pictureCanvas(src: string): Promise<HTMLCanvasElement> {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = proxied(src)
  await img.decode()
  const scale = Math.min(1, (WIDTH * 2) / (img.naturalWidth || WIDTH))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round((img.naturalWidth || WIDTH) * scale))
  canvas.height = Math.max(1, Math.round((img.naturalHeight || WIDTH) * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas')
  ctx.fillStyle = '#ffffff' // JPEG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas
}

async function png(visual: PublishVisual): Promise<Blob> {
  if ('src' in visual && visual.src.startsWith('data:image/png;base64,')) return fetch(visual.src).then(r => r.blob())
  if ('src' in visual && visual.useOriginal && /^https:\/\//i.test(visual.src)) {
    const response = await fetch(proxied(visual.src), { signal: AbortSignal.timeout(20_000) })
    const blob = await response.blob()
    if (!response.ok || blob.type !== 'image/png') throw new Error('Could not download the finished PNG.')
    return blob
  }

  const canvas = 'html' in visual ? await artboardCanvas(visual.html, visual.aspect) : await pictureCanvas(visual.src)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not render an image.')
  return blob
}

export async function downloadPostPictures(visuals: PublishVisual[], brand: string, date: string, platform: string) {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const slug = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, '-').replace(/^-|-$/g, '')
  const prefix = [slug(brand) || 'brand', slug(date), slug(platform)].join('_')
  for (const [index, visual] of visuals.entries()) {
    zip.file(prefix + '_slide-' + String(index + 1).padStart(2, '0') + '.png', await png(visual))
  }
  const url = URL.createObjectURL(await zip.generateAsync({ type: 'blob' }))
  const link = document.createElement('a')
  link.href = url
  link.download = prefix + '.zip'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/** Upload the same PNG shown in Studio and included in the ZIP. */
export async function uploadPublishVisuals(visuals: PublishVisual[], brandId: string): Promise<string[]> {
  const urls: string[] = []
  for (const visual of visuals) {
    if ('src' in visual && visual.useOriginal && /^https:\/\//i.test(visual.src)) {
      urls.push(visual.src)
      continue
    }
    const blob = await png(visual)
    const form = new FormData()
    form.append('file', new File([blob], 'post.png', { type: 'image/png' }))
    form.append('brandId', brandId)
    const res = await fetch('/api/media/upload', { method: 'POST', body: form, signal: AbortSignal.timeout(30_000) })
    const json = (await res.json().catch(() => ({}))) as { url?: string }
    if (!res.ok || !json.url?.startsWith('https://')) throw new Error('Could not upload an image.')
    urls.push(json.url)
  }
  return urls
}
