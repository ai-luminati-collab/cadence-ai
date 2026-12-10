'use client'

import { runStudioProduction } from './studio-production-client'
import { generateFalVisualAction } from '@/actions/agencySuite'
import { imageProfile } from './image-profile'
import { isScreenProductBrand } from './fal-visual-router'
import { withClientTimeout } from './client-timeout'
import { postPictureAspect } from './post-design'
export { postPictureAspect, usesPostPicture } from './post-design'
import type { BrandInfo, BrandVisualKit, CalendarPost } from '@/stores/brand'

export async function makePostPicture(input: { brandId?: string; info: Partial<BrandInfo>; visualKit?: BrandVisualKit;
  post: CalendarPost; direction?: string; background?: boolean; signal?: AbortSignal; sync?: () => Promise<unknown> }): Promise<Partial<CalendarPost>> {
  const { post, info, visualKit, direction, brandId, signal } = input
  if (input.sync && (await input.sync()) === false) {
    throw new Error('Could not save the draft. Try again.')
  }
  const subject = [post.assetBrief || post.topic, direction && 'Owner direction: ' + direction].filter(Boolean).join('\n')
  const profile = imageProfile(info, visualKit)
  const screen = isScreenProductBrand(info.industry || '')
  const urls = (shots?: BrandVisualKit['productShots']) => (shots || []).flatMap(s => s.dataUrl ? [s.dataUrl] : [])
  const infoRefs = (info.brandReferences || []).flatMap(r => r.url ? [r.url] : [])
  const product = urls(visualKit?.productShots)
  const references = Array.from(new Set([post.uploadedPhotoUrl, ...(!screen ? product : [])].filter((value): value is string => !!value)))
  const style = Array.from(new Set([...urls(visualKit?.styleScreenshots), ...infoRefs, ...(screen ? product : [])]))
  const generate = brandId
    ? (args: Parameters<typeof generateFalVisualAction>[0]) => runStudioProduction('picture', args, { signal })
    : generateFalVisualAction
  const result = await withClientTimeout(generate({
    brandId, brandName: info.name || '', industry: info.industry || '', subjectPrompt: subject,
    aspect: postPictureAspect(post), visualKit, imageProfile: profile, referenceImageUrls: references, styleReferenceUrls: style.length ? style : undefined,
    post: { topic: post.topic + (direction ? '\n' + direction : ''), caption: post.outerCaption, headline: post.innerCopyHeadline,
      slides: post.carouselSlides, platform: post.platform, format: post.format, concept: post.conceptSummary, pillar: post.pillar },
    hasProductPhotos: references.length > 0, preferTextFree: true,
  }), 240_000, 'The picture took too long. Try again.')
  if (!result.success || !result.data) throw new Error(result.error || 'Could not make the picture. Try again.')
  return { generatedImageUrl: result.data.imageUrl, picturePlacement: result.data.placement,
    generatedImageModel: result.data.engineLabel, aiMadeVisual: true }
}
