import type { SupabaseClient } from '@supabase/supabase-js'
import type { MotionModel, motionRequest } from './motion'
import { MAX_CLIP_BYTES } from './render'

export async function downloadReelAsset(url: string, limit: number, allow: (url: URL) => boolean) {
  const target = new URL(url)
  if (target.protocol !== 'https:' || target.port || target.username || target.password || !allow(target))
    throw new Error('The media file could not be read.')
  const response = await fetch(target, { redirect: 'error', signal: AbortSignal.timeout(15_000) })
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit)
    throw new Error('The media file is missing or too large.')
  const reader = response.body.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const item = await reader.read()
      if (item.done) return Buffer.concat(parts, size)
      size += item.value.length
      if (size > limit) throw new Error('The media file is too large.')
      parts.push(item.value)
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

const falKey = () => (process.env.FAL_KEY || process.env.FAL_API_KEY || '').trim()
export const motionEnabled = () => process.env.BLANC_REEL_MOTION_ENABLED === 'true' && Boolean(falKey())

export async function falMotion(model: MotionModel, payload: ReturnType<typeof motionRequest>, deadline: number) {
  const key = falKey()
  const options = { redirect: 'error' as const, headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' } }
  const until = Math.min(deadline, Date.now() + 57_000)
  const call = async (path: string, init?: RequestInit) => {
    if (Date.now() >= until) throw new Error('The video model took too long.')
    const res = await fetch(`https://queue.fal.run/${path}`, { ...options, ...init,
      signal: AbortSignal.timeout(Math.min(12_000, Math.max(1, until - Date.now()))) })
    if (!res.ok) throw new Error('The video model could not finish.')
    return await res.json()
  }
  const queued = await call(model, { method: 'POST', body: JSON.stringify(payload) })
  if (typeof queued.request_id !== 'string' || !/^[a-z0-9-]+$/i.test(queued.request_id)) throw new Error('The video model did not accept the job.')
  const path = `${model.split('/').slice(0, 2).join('/')}/requests/${queued.request_id}`
  for (;;) {
    const state = await call(path + '/status')
    if (state.status === 'COMPLETED') break
    if (!['IN_PROGRESS', 'IN_QUEUE'].includes(state.status)) throw new Error('The video model could not finish.')
    await new Promise(resolve => setTimeout(resolve, 1800))
  }
  const result = await call(path)
  const url = result.video?.url
  if (typeof url !== 'string') throw new Error('The video model did not return a clip.')
  return downloadReelAsset(url, MAX_CLIP_BYTES, uri => uri.hostname.endsWith('.fal.media') ||
    uri.hostname === 'storage.googleapis.com' && uri.pathname.startsWith('/falserverless/'))
}

export async function privateClip(admin: SupabaseClient, path: string) {
  const { data } = await admin.storage.from('reel-inputs').createSignedUrl(path, 60)
  if (!data) throw new Error('One of your clips could not be read.')
  const origin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || '').origin
  return downloadReelAsset(data.signedUrl, MAX_CLIP_BYTES, uri => uri.origin === origin)
}
