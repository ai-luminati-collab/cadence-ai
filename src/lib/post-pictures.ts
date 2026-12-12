'use client'

import { withClientTimeout } from './client-timeout'
import type { BrandInfo, BrandVisualKit, CalendarPost } from '@/stores/brand'
import type { FinishedPictures } from './post-artwork'

export { postPictureAspect, usesPostPicture } from './post-design'

export async function makePostPicture(input: { brandId?: string; info: Partial<BrandInfo>; visualKit?: BrandVisualKit;
  post: CalendarPost; direction?: string; background?: boolean; signal?: AbortSignal; sync?: () => Promise<unknown> }): Promise<Partial<CalendarPost>> {
  const { post, direction, brandId, signal } = input
  if (!brandId || input.sync && (await input.sync()) === false) {
    throw new Error('Save the draft before making its picture.')
  }
  const response = await withClientTimeout(fetch('/api/studio/pictures', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ brandId, postId: post.id, direction }), signal,
  }), 230_000, 'The picture is taking a while. Try again.')
  const result = await response.json().catch(() => null) as FinishedPictures | { error?: string } | null
  if (!response.ok || !result || !('urls' in result) || result.author !== 'claude') {
    throw new Error(result && 'error' in result && result.error || 'The picture is still waiting to be finished.')
  }
  return { finishedPictures: result, pictureStatus: 'ready', aiMadeVisual: true }
}
