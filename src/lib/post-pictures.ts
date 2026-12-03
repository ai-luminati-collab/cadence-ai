'use client'

import { runStudioProduction } from './studio-production-client'
import { generateFalVisualAction } from '@/actions/agencySuite'
import { imageProfile } from './image-profile'
import { isScreenProductBrand } from './fal-visual-router'
import { withClientTimeout } from './client-timeout'
import { classifyDeliverableMode } from './qc-gate'
import { readOffers, type OfferScene } from './offers/catalog'
import { offerOnPost } from './offers/checks'
import type { BrandInfo, BrandVisualKit, CalendarPost } from '@/stores/brand'

export function usesPostPicture(post: CalendarPost, industry?: string) {
  return post.format !== 'Reel' && (post.deliverableMode || classifyDeliverableMode({
    platform: post.platform, format: post.format, industry, hasUploadedPhoto: Boolean(post.uploadedPhotoUrl),
  })) !== 'text_only'
}

export function postPictureAspect(post: CalendarPost) {
  return post.codeArtboardAspect || (/^pinterest/i.test(post.platform) ? '9:16' : /^(x|twitter)$/i.test(post.platform) ? '16:9' : '4:5')
}

export async function makePostPicture(input: { brandId?: string; info: Partial<BrandInfo>; visualKit?: BrandVisualKit;
  post: CalendarPost; direction?: string; background?: boolean; sync?: () => Promise<unknown> }): Promise<Partial<CalendarPost>> {
  const { post, info, visualKit, direction, brandId } = input
  const subject = [post.assetBrief || post.topic, direction && 'Owner direction: ' + direction].filter(Boolean).join('\n')
  const profile = imageProfile(info, visualKit)
  if (brandId && offerOnPost(readOffers(info), post)) {
    await input.sync?.()
    const request = async (action: string, sceneId?: string) => {
      const response = await fetch('/api/offers/scenes', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId, postId: post.id, action, sceneId, prompt: subject.slice(0, 600), refresh: Boolean(direction) }),
        signal: AbortSignal.timeout(240_000) })
      const result = await response.json() as { scene?: OfferScene; error?: string }
      if (!response.ok || !result.scene) throw new Error(result.error || 'Could not make the product picture.')
      return result.scene
    }
    const candidate = await request('generate')
    const scene = candidate.approvedAt ? candidate : await request('approve', candidate.id)
    return { generatedImageUrl: scene.url, generatedImageModel: scene.model, picturePlacement: scene.picturePlacement,
      offerSceneId: scene.id, aiMadeVisual: scene.aiMade }
  }
  const screen = isScreenProductBrand(info.industry || '')
  const urls = (shots?: BrandVisualKit['productShots']) => (shots || []).flatMap(s => s.dataUrl ? [s.dataUrl] : [])
  const product = urls(visualKit?.productShots)
  const references = [post.uploadedPhotoUrl, ...(!screen ? product : [])].filter((value): value is string => !!value)
  const style = [...urls(visualKit?.styleScreenshots), ...(screen ? product : [])]
  const generate = input.background ? (args: Parameters<typeof generateFalVisualAction>[0]) => runStudioProduction('picture', args) : generateFalVisualAction
  const result = await withClientTimeout(generate({
    brandId, brandName: info.name || '', industry: info.industry || '', subjectPrompt: subject,
    aspect: postPictureAspect(post), visualKit, imageProfile: profile, referenceImageUrls: references, styleReferenceUrls: info.imageProfile?.feel ? undefined : style,
    post: { topic: post.topic + (direction ? '\n' + direction : ''), caption: post.outerCaption, headline: post.innerCopyHeadline,
      slides: post.carouselSlides, platform: post.platform, format: post.format, concept: post.conceptSummary, pillar: post.pillar },
    hasProductPhotos: references.length > 0, preferTextFree: true,
  }), 110_000, 'The picture took too long. Try again.')
  if (!result.success || !result.data) throw new Error(result.error || 'Could not make the picture. Try again.')
  return { generatedImageUrl: result.data.imageUrl, picturePlacement: result.data.placement,
    generatedImageModel: result.data.engineLabel, aiMadeVisual: true }
}
