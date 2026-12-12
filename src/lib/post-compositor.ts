'use client'

import { ARTBOARD_DIMENSIONS } from './code-visual-utils'
import { BUDGETS, COULD_NOT_FINISH_MESSAGE } from './copy-jobs'
import type { PostDesign } from './post-design'
import { drawPostPicture } from './draw-post-picture'

function loadImage(url: string, timeoutMs = 12_000): Promise<HTMLImageElement> {
  const img = new Image()
  img.src = /^https:\/\//i.test(url) ? '/api/proxy-image?url=' + encodeURIComponent(url) : url
  return Promise.race([
    img.decode().then(() => img),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(COULD_NOT_FINISH_MESSAGE)), timeoutMs),
    ),
  ])
}

const fonts = new Map<string, Promise<string>>()
function loadFont(family: string, url?: string): Promise<string> {
  const key = family + '|' + url
  const previous = fonts.get(key)
  if (previous) return previous
  const name = family.replace(/[^\p{L}\p{N} -]/gu, '').trim() || 'Arial'
  const ready = (async () => {
    if (url && /^(?:https:\/\/|data:(?:font\/|application\/))/i.test(url)) {
      const response = await fetch(url, { signal: AbortSignal.timeout(8_000) })
      if (!response.ok) throw new Error('Could not load the brand font.')
      const face = await new FontFace(name, await response.arrayBuffer()).load()
      document.fonts.add(face)
    } else {
      const local = await new FontFace(name, 'local("' + name + '")').load().catch(() => null)
      if (local) document.fonts.add(local)
      else {
        const link = document.createElement('link')
        link.rel = 'stylesheet'
        link.href = 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(name) + ':wght@400;700&display=swap'
        await new Promise<void>(resolve => {
          const timer = setTimeout(resolve, 4000)
          link.onload = link.onerror = () => { clearTimeout(timer); resolve() }
          document.head.appendChild(link)
        })
      }
    }
    await Promise.all([document.fonts.load('400 32px "' + name + '"'), document.fonts.load('700 70px "' + name + '"')])
    return '"' + name + '", sans-serif'
  })().catch(error => { fonts.delete(key); throw error })
  fonts.set(key, ready)
  return ready
}

export async function composePostPictures(input: PostDesign, timeoutMs: number = BUDGETS.browserRenderMs): Promise<string[]> {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    const [photo, logo, family] = await Promise.race([
      Promise.all([
        input.photo ? loadImage(input.photo) : undefined,
        input.logo ? loadImage(input.logo) : undefined,
        loadFont(input.font, input.fontUrl),
      ]),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(COULD_NOT_FINISH_MESSAGE)), timeoutMs)
      }),
    ])
    return input.slides.map((_, index) => {
      const { width, height } = ARTBOARD_DIMENSIONS[input.aspect]
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error(COULD_NOT_FINISH_MESSAGE)
      drawPostPicture<HTMLImageElement>(ctx, input, index, { photo, logo, family })
      return canvas.toDataURL('image/png')
    })
  } finally {
    if (timer) clearTimeout(timer)
  }
}
