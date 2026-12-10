import type { BrandData, CalendarPost } from '@/stores/brand'
import type { ArtboardAspect } from './code-visual-utils'
import { imageProfile, type Placement } from './image-profile'
import { offerOnPost } from './offers/checks'
import { readOffers } from './offers/catalog'
import { normalizePublishPlatformKey } from './publish-contract'
import { isChannel } from './channels/catalog'
import { classifyDeliverableMode } from './qc-gate'
import { fontFileFor } from './google-fonts'
import { computeSlidesWordsHash, enforceCarouselVariety, isFakeExploreCta, planSlides, withPhotoCover, type SlidePlan } from './post-layouts'

type Slide = { headline: string; body?: string }
export interface PostDesign {
  aspect: ArtboardAspect
  slides: Slide[]
  photo?: string
  palette: ReturnType<typeof imageProfile>['palette']
  font: string
  fontUrl?: string
  logo?: string
  brandName: string
  placement?: Placement
  cta?: string
  keepPhotoIntact?: boolean
  /** One designed layout per slide. Absent on posts made before layouts, which keep their old look. */
  plans?: SlidePlan[]
  headlineWeight?: 400 | 700
}

export function usesPostPicture(post: CalendarPost, industry?: string) {
  return post.format !== 'Reel' && (post.deliverableMode || classifyDeliverableMode({
    platform: post.platform, format: post.format, industry, hasUploadedPhoto: Boolean(post.uploadedPhotoUrl),
  })) !== 'text_only'
}

export function postPictureAspect(post: CalendarPost) {
  return post.codeArtboardAspect || (/^pinterest/i.test(post.platform) ? '9:16' : /^(x|twitter)$/i.test(post.platform) ? '16:9' : '4:5')
}

/** These channels already review and bind the exact stored media before sending. */
export function needsSavedArtwork(brand: Pick<BrandData, 'brandInfo'>, post: CalendarPost) {
  return usesPostPicture(post, brand.brandInfo?.industry) && Boolean(
    post.offerSelection || offerOnPost(readOffers(brand.brandInfo), post)
      || [post.platform, ...post.platforms || []].some(platform => isChannel(normalizePublishPlatformKey(platform))),
  )
}

/** The words on each picture: carousel slides, or one headline with its supporting line. */
export function designSlides(post: CalendarPost): Slide[] {
  const caption = post.outerCaption || Object.values(post.platformCaptions || {})[0] || ''
  const rawFallbackHeadline = (caption.split('\n').find(Boolean) || post.topic || '').trim()
  const fallbackHeadline = rawFallbackHeadline.length > 110
    ? (rawFallbackHeadline.match(/^[^.!?]{12,110}[.!?]/)?.[0] || rawFallbackHeadline.slice(0, 108).replace(/\s+\S*$/, '') + '…')
    : rawFallbackHeadline
  return post.format === 'Carousel' && post.carouselSlides?.length
    ? post.carouselSlides.map(({ headline, body }) => ({ headline, body }))
    : [{ headline: post.innerCopyHeadline || fallbackHeadline, body: post.innerCopySubcopy || '' }]
}

/** Only include fields that change the pixels, so a caption-only edit can reuse the PNGs. */
export function postDesign(brand: Pick<BrandData, 'brandInfo' | 'visualKit'>, post: CalendarPost): PostDesign {
  const info = brand.brandInfo || {}
  const kit = brand.visualKit
  const profile = imageProfile(info, kit)
  const caption = post.outerCaption || Object.values(post.platformCaptions || {})[0] || ''
  const slides = designSlides(post)
  const photo = post.generatedImageUrl || post.uploadedPhotoUrl
  const wordsHash = computeSlidesWordsHash(slides)
  const rawCta = post.cta && !isFakeExploreCta(post.cta) && [caption, ...slides.map(slide => slide.body)].some(text => text?.includes(post.cta!))
    ? post.cta
    : undefined
  const planMatchesWords = Boolean(
    post.designPlan?.length
    && post.designPlan.length === slides.length
    && (!post.designPlanHash || post.designPlanHash === wordsHash)
  )
  const resolvedPlans = planMatchesWords
    ? (slides.length > 1 ? enforceCarouselVariety(post.designPlan!.slice(0, slides.length)) : post.designPlan!.slice(0, slides.length))
    : (post.designPlan?.length || post.designPlanHash)
      ? (() => {
          const fresh = planSlides({ slides, hasPhoto: Boolean(photo), carousel: slides.length > 1, cta: rawCta })
          return photo ? withPhotoCover(fresh) : fresh
        })()
      : undefined
  return {
    aspect: postPictureAspect(post), slides, photo,
    palette: profile.palette, font: profile.font, fontUrl: fontFileFor(profile.font, kit?.fontUrl), logo: profile.logos[0],
    brandName: brand.brandInfo?.name || '', placement: post.picturePlacement
      ? { layout: post.picturePlacement.layout, textSpace: post.picturePlacement.textSpace } : undefined,
    cta: rawCta, keepPhotoIntact: true,
    ...(resolvedPlans?.length ? { plans: resolvedPlans } : {}),
  }
}

export function pictureInputs(brand: Pick<BrandData, 'brandInfo' | 'visualKit'>, post: CalendarPost) {
  return JSON.stringify(['post-artwork-v3', postDesign(brand, post)])
}

export function channelArtworkUrls(urls: string[], platform?: string) {
  const key = normalizePublishPlatformKey(platform)
  return key === 'pinterest' || key === 'google_business_profile' ? urls.slice(0, 1) : urls
}

export const sameArtworkUrls = (one: readonly string[], two: readonly string[]) =>
  one.length === two.length && one.every((url, index) => url === two[index])
