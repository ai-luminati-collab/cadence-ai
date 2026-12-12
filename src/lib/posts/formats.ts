import type { CalendarPost } from '@/stores/brand'
import { isFakeExploreCta } from '@/lib/post-layouts'
import { normalizeFormat, normalizePlatform } from './types'

/**
 * Format-integrity guarantees (Phase 1, Item F):
 *  - static: always has non-empty headline copy.
 *  - carousel: every slide has text and slide 1 is never blank.
 *  - reel: preserves photo/template mode AND own-clips path cleanly.
 *  - linkedin text: always deliverableMode = 'text_only' with clean post text.
 */
export function normalizeProducedPostForFormat(post: CalendarPost): CalendarPost {
  const format = normalizeFormat(post.format)
  const platform = normalizePlatform(post.platform)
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
          visualNote: (slide?.visualNote || '').trim(),
        }
      })

    const ensuredSlides = sanitizedSlides.length >= 2
      ? sanitizedSlides
      : [
          {
            slideNum: 1,
            headline: fallbackCoverHeadline,
            body: (post.innerCopySubcopy || '').trim(),
            visualNote: '',
          },
          {
            slideNum: 2,
            headline: (post.conceptSummary || post.topic || 'Why it matters').slice(0, 80),
            body: (post.outerCaption || '').split('\n').slice(0, 2).join(' ').slice(0, 180),
            visualNote: '',
          },
          {
            slideNum: 3,
            headline: rawCta || 'Take the next step',
            body: (post.outerCaption || '').split('\n').slice(-1)[0]?.slice(0, 160) || '',
            visualNote: '',
          },
        ]

    // Slide 1 is NEVER blank.
    if (!ensuredSlides[0].headline.trim()) {
      ensuredSlides[0] = { ...ensuredSlides[0], headline: fallbackCoverHeadline }
    }

    return {
      ...post,
      format: 'Carousel',
      carouselSlides: ensuredSlides,
      innerCopyHeadline: ensuredSlides[0].headline,
      innerCopySubcopy: ensuredSlides[0].body || post.innerCopySubcopy,
    }
  }

  // Static post
  const headline =
    (post.innerCopyHeadline || '').trim() ||
    (post.topic || '').trim() ||
    (post.outerCaption || '').split('\n').find((line) => line.trim())?.trim() ||
    'New post'
  const body = (post.innerCopySubcopy || '').trim()
  return {
    ...post,
    format: 'Static',
    innerCopyHeadline: headline,
    innerCopySubcopy: body,
  }
}
