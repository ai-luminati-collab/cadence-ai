import type { CalendarPost } from '@/stores/brand'
import {
  computeSlidesWordsHash,
  enforceCarouselVariety,
  isFakeExploreCta,
  planSlides,
  withPhotoCover,
} from '@/lib/post-layouts'
import { normalizeFormat, normalizePlatform } from './types'

/**
 * Format-integrity guarantees (Phase 1, Item F):
 *  - static: always has a valid designPlan + non-empty slide 1 headline.
 *  - carousel: every slide has text, slide 1 is never blank, and slides vary through the layout picker.
 *  - reel: preserves photo/template mode AND own-clips path cleanly.
 *  - linkedin text: always deliverableMode = 'text_only' with clean post text.
 */
export function normalizeProducedPostForFormat(post: CalendarPost): CalendarPost {
  const format = normalizeFormat(post.format)
  const platform = normalizePlatform(post.platform)
  const photo = post.generatedImageUrl || post.uploadedPhotoUrl
  const rawCta = post.cta && !isFakeExploreCta(post.cta) ? post.cta : undefined

  if (format === 'text' || (platform === 'linkedin' && post.deliverableMode === 'text_only')) {
    return {
      ...post,
      format: format === 'text' ? 'Text' : post.format,
      deliverableMode: 'text_only',
    }
  }

  if (format === 'reel') {
    const caption = (post.outerCaption || '').trim()
    const existingShots = post.reelShootSheet?.shots || []
    const fallbackShots = existingShots.length > 0
      ? existingShots
      : [
          {
            timeWindow: '0-3s',
            visualAction: 'Open on your main product or workspace in clean light.',
            onScreenText: (post.innerCopyHeadline || post.topic || 'Look closely').slice(0, 72),
            spokenLine: (caption.split('\n')[0] || post.topic || '').slice(0, 140),
          },
          {
            timeWindow: '3-10s',
            visualAction: 'Show the product in use or two close-up detail angles.',
            onScreenText: (post.innerCopySubcopy || post.conceptSummary || 'How it works').slice(0, 90),
            spokenLine: (post.conceptSummary || caption || post.topic || '').slice(0, 180),
          },
          {
            timeWindow: '10-15s',
            visualAction: 'End on the finished product with your brand mark.',
            onScreenText: rawCta || 'Save this for later',
            spokenLine: rawCta || 'Link in bio to see more.',
          },
        ]

    return {
      ...post,
      format: 'Reel',
      deliverableMode: 'reel_shoot',
      reelShootSheet: {
        referenceLinks: post.reelShootSheet?.referenceLinks || [],
        shots: fallbackShots,
        shootSpecs: post.reelShootSheet?.shootSpecs || {
          locationAndLighting: 'Natural daylight, clean background',
          framingAndMovement: 'Vertical 9:16, steady frame',
          editingPace: 'Clean cuts every 2 to 4 seconds',
        },
        audioDirection: post.reelShootSheet?.audioDirection || {
          voiceoverStyle: 'Direct and conversational',
          musicVibe: 'Light background track',
          balanceNote: 'Keep voice clearly ahead of music',
        },
      },
    }
  }

  if (format === 'carousel') {
    const rawSlides = Array.isArray(post.carouselSlides) ? post.carouselSlides : []
    const fallbackCoverHeadline =
      (post.innerCopyHeadline || '').trim() ||
      (post.topic || '').trim() ||
      (post.outerCaption || '').split('\n').find((line) => line.trim())?.trim() ||
      'Key points'

    const sanitizedSlides = rawSlides
      .map((slide, index) => {
        const headline = (slide?.headline || '').trim() || (index === 0 ? fallbackCoverHeadline : `Point ${index + 1}`)
        const body = (slide?.body || '').trim()
        return {
          slideNum: index + 1,
          headline,
          body: body || (index === 0 ? (post.innerCopySubcopy || '').trim() : ''),
          visualNote: (slide?.visualNote || '').trim() || `Clean editorial layout for slide ${index + 1}`,
        }
      })

    const ensuredSlides = sanitizedSlides.length >= 2
      ? sanitizedSlides
      : [
          {
            slideNum: 1,
            headline: fallbackCoverHeadline,
            body: (post.innerCopySubcopy || '').trim(),
            visualNote: 'Cover slide with crisp brand typography',
          },
          {
            slideNum: 2,
            headline: (post.conceptSummary || post.topic || 'Why it matters').slice(0, 80),
            body: (post.outerCaption || '').split('\n').slice(0, 2).join(' ').slice(0, 180),
            visualNote: 'Supporting breakdown slide',
          },
          {
            slideNum: 3,
            headline: rawCta || 'Take the next step',
            body: (post.outerCaption || '').split('\n').slice(-1)[0]?.slice(0, 160) || '',
            visualNote: 'Closing slide with clear next step',
          },
        ]

    // Slide 1 is NEVER blank.
    if (!ensuredSlides[0].headline.trim()) {
      ensuredSlides[0] = { ...ensuredSlides[0], headline: fallbackCoverHeadline }
    }

    const slideInputs = ensuredSlides.map(({ headline, body }) => ({ headline, body }))
    const wordsHash = computeSlidesWordsHash(slideInputs)
    const rawPlan = planSlides({
      slides: slideInputs,
      hasPhoto: Boolean(photo),
      carousel: true,
      cta: rawCta,
    })
    const coveredPlan = photo ? (withPhotoCover(rawPlan) ?? rawPlan) : rawPlan
    const variedPlan = enforceCarouselVariety(coveredPlan)

    return {
      ...post,
      format: 'Carousel',
      carouselSlides: ensuredSlides,
      innerCopyHeadline: ensuredSlides[0].headline,
      innerCopySubcopy: ensuredSlides[0].body || post.innerCopySubcopy,
      designPlan: variedPlan,
      designPlanHash: wordsHash,
    }
  }

  // Static post
  const headline =
    (post.innerCopyHeadline || '').trim() ||
    (post.topic || '').trim() ||
    (post.outerCaption || '').split('\n').find((line) => line.trim())?.trim() ||
    'New post'
  const body = (post.innerCopySubcopy || '').trim()
  const slideInputs = [{ headline, body }]
  const wordsHash = computeSlidesWordsHash(slideInputs)
  const rawPlan = planSlides({
    slides: slideInputs,
    hasPhoto: Boolean(photo),
    carousel: false,
    cta: rawCta,
  })
  const plan = photo ? withPhotoCover(rawPlan) : rawPlan

  return {
    ...post,
    format: 'Static',
    innerCopyHeadline: headline,
    innerCopySubcopy: body,
    designPlan: plan,
    designPlanHash: wordsHash,
  }
}
