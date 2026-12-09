import type { BrandResearch } from '@/actions/research'
import type {
  AuditAccount,
  BrandKitColour,
  CompetitorScan,
  FoundPages,
  OnboardingAudit,
  TasteCard,
} from '@/lib/onboarding-contracts'

function svgDataUrl(svg: string): string {
  if (typeof window !== 'undefined' && typeof window.btoa === 'function') {
    return `data:image/svg+xml;base64,${window.btoa(unescape(encodeURIComponent(svg)))}`
  }
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`
}

function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (ch) =>
    ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '&' ? '&amp;' : ch === "'" ? '&apos;' : '&quot;'
  )
}

const FAKE_COMPETITOR_POOL: FoundPages[] = [
  {
    name: 'Hootsuite',
    website: 'https://www.hootsuite.com',
    why: 'Targets the same marketing teams with multi-channel scheduling and analytics.',
    handles: {
      instagram: 'https://www.instagram.com/hootsuite/',
      linkedin: 'https://www.linkedin.com/company/hootsuite/',
      facebook: 'https://www.facebook.com/hootsuite/',
      x: 'https://x.com/hootsuite',
    },
  },
  {
    name: 'Buffer',
    website: 'https://buffer.com',
    why: 'Speaks directly to small teams and founders building a steady posting habit.',
    handles: {
      instagram: 'https://www.instagram.com/buffer/',
      linkedin: 'https://www.linkedin.com/company/bufferapp/',
      facebook: 'https://www.facebook.com/bufferapp/',
      x: 'https://x.com/buffer',
    },
  },
  {
    name: 'Sprout Social',
    website: 'https://sproutsocial.com',
    why: 'Competes on brand listening, reporting, and social team workflows.',
    handles: {
      instagram: 'https://www.instagram.com/sproutsocial/',
      linkedin: 'https://www.linkedin.com/company/sprout-social-inc-/',
      x: 'https://x.com/SproutSocial',
    },
  },
  {
    name: 'Later',
    website: 'https://later.com',
    why: 'Visual-first feed planner aimed at Instagram and creator-led brands.',
    handles: {
      instagram: 'https://www.instagram.com/latermedia/',
      linkedin: 'https://www.linkedin.com/company/latermedia/',
      facebook: 'https://www.facebook.com/latermedia/',
    },
  },
  {
    name: 'Metricool',
    website: 'https://metricool.com',
    why: 'Combines competitor tracking, scheduling, and plain performance reports.',
    handles: {
      instagram: 'https://www.instagram.com/metricool/',
      linkedin: 'https://www.linkedin.com/company/metricool/',
    },
  },
  {
    name: 'Planoly',
    website: 'https://www.planoly.com',
    why: 'Popular with independent shops planning visual grids and product launches.',
    handles: {
      instagram: 'https://www.instagram.com/planoly/',
      linkedin: 'https://www.linkedin.com/company/planoly/',
      facebook: 'https://www.facebook.com/planoly/',
    },
  },
  {
    name: 'Loomly',
    website: 'https://www.loomly.com',
    why: 'Focuses on post ideas, approvals, and brand calendars for growing teams.',
    handles: {
      instagram: 'https://www.instagram.com/loomly/',
      linkedin: 'https://www.linkedin.com/company/loomly/',
    },
  },
  {
    name: 'Publer',
    website: 'https://publer.com',
    why: 'Fast everyday scheduling tool used by solo founders and small agencies.',
    handles: {
      instagram: 'https://www.instagram.com/publerio/',
      linkedin: 'https://www.linkedin.com/company/publer/',
    },
  },
  {
    name: 'Typefully',
    website: 'https://typefully.com',
    why: 'Clean writing and publishing workspace for LinkedIn and X founders.',
    handles: {
      linkedin: 'https://www.linkedin.com/company/typefully/',
      x: 'https://x.com/typefully',
    },
  },
]

export async function fakeScanCompetitors(brandId: string, exclude: string[] = []): Promise<CompetitorScan> {
  const forceFail =
    brandId.includes('failscan') ||
    exclude.includes('__FAIL_SCAN__') ||
    (typeof window !== 'undefined' && window.localStorage?.getItem('blanc:fake-scan-fail') === '1')

  if (forceFail) {
    return { status: 'failed', competitors: [] }
  }

  const excluded = new Set(exclude.map((n) => n.trim().toLowerCase()).filter(Boolean))
  const available = FAKE_COMPETITOR_POOL.filter((c) => !excluded.has(c.name.toLowerCase()))
  const picked = available.slice(0, 6)
  return {
    status: picked.length > 0 ? 'found' : 'none',
    competitors: picked,
  }
}

export async function fakeFindPages(
  _brandId: string,
  name: string,
  website?: string
): Promise<FoundPages | null> {
  const cleanName = (name || '').trim() || 'Your Brand'
  const slug = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 24) || 'brand'

  // Deliberately finds 2 of 3 core platforms (Instagram + LinkedIn; Facebook missing)
  // so both found rows and "Not found" paste rows are exercised in tests.
  return {
    name: cleanName,
    website: website || `https://${slug}.com`,
    handles: {
      instagram: `https://www.instagram.com/${slug}/`,
      linkedin: `https://www.linkedin.com/company/${slug}/`,
    },
  }
}

function fakeThumb(bg: string, accent: string, title: string): string {
  return svgDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320">` +
      `<rect width="320" height="320" rx="24" fill="${bg}"/>` +
      `<circle cx="248" cy="86" r="46" fill="${accent}" opacity="0.9"/>` +
      `<rect x="28" y="196" width="200" height="18" rx="9" fill="${accent}" opacity="0.85"/>` +
      `<text x="28" y="256" font-family="system-ui,sans-serif" font-size="22" font-weight="600" fill="#ffffff">${escapeXml(title)}</text>` +
      `</svg>`
  )
}

export async function fakeRunOnboardingAudit(
  _brandId: string,
  context?: { brandName?: string; competitorNames?: string[] }
): Promise<OnboardingAudit> {
  const brandName = context?.brandName || 'Your Brand'
  const firstComp = context?.competitorNames?.[0] || 'Hootsuite'
  const secondComp = context?.competitorNames?.[1] || firstComp

  const accounts: AuditAccount[] = [
    {
      side: 'competitor',
      name: firstComp,
      platform: 'linkedin',
      status: 'read',
      postsRead: 20,
      usual: 84,
      enoughData: true,
      best: [
        {
          link: `https://www.linkedin.com/posts/${firstComp.toLowerCase().replace(/[^a-z0-9]/g, '')}_benchmark-1`,
          date: '2026-11-28',
          format: 'Carousel',
          firstLine: 'We checked 1,200 posts to see what actually kept readers past slide two.',
          likes: 245,
          comments: 38,
          picture: fakeThumb('#1B1B1F', '#FFC83D', 'Benchmark study'),
        },
        {
          link: `https://www.linkedin.com/posts/${firstComp.toLowerCase().replace(/[^a-z0-9]/g, '')}_teardown-2`,
          date: '2026-11-21',
          format: 'Static',
          firstLine: 'Three real questions buyers asked before switching.',
          likes: 198,
          comments: 29,
          picture: fakeThumb('#0F7B5A', '#C9F2D5', 'Buyer questions'),
        },
        {
          link: `https://www.linkedin.com/posts/${firstComp.toLowerCase().replace(/[^a-z0-9]/g, '')}_checklist-3`,
          date: '2026-11-14',
          format: 'Carousel',
          firstLine: 'A plain one-page weekly check for small social teams.',
          likes: 176,
          comments: 24,
          picture: fakeThumb('#2A3BFF', '#FFD9E8', 'Weekly check'),
        },
      ],
      worst: [
        {
          link: `https://www.linkedin.com/posts/${firstComp.toLowerCase().replace(/[^a-z0-9]/g, '')}_promo-1`,
          date: '2026-11-26',
          format: 'Static',
          firstLine: 'Excited to announce our latest webinar registration link.',
          likes: 14,
          comments: 1,
          picture: fakeThumb('#5B5963', '#E7E2E6', 'Webinar link'),
        },
        {
          link: `https://www.linkedin.com/posts/${firstComp.toLowerCase().replace(/[^a-z0-9]/g, '')}_promo-2`,
          date: '2026-11-18',
          format: 'Text',
          firstLine: 'Happy Monday! What are you working on this week?',
          likes: 19,
          comments: 2,
        },
      ],
      tryThis: [
        'Try leading with one real number or comparison on the first slide.',
        'Try answering one concrete buyer question per post instead of general tips.',
      ],
    },
    {
      side: 'brand',
      name: brandName,
      platform: 'instagram',
      status: 'read',
      postsRead: 6,
      usual: null,
      enoughData: false,
      best: [],
      worst: [],
      tryThis: [],
      note: 'Only 6 posts with likes, not enough to call winners',
    },
    {
      side: 'competitor',
      name: secondComp,
      platform: 'facebook',
      status: 'failed',
      postsRead: 0,
      usual: null,
      enoughData: false,
      best: [],
      worst: [],
      tryThis: [],
      note: `Couldn't read Facebook for ${secondComp}, moving on.`,
    },
  ]

  return {
    ranAt: new Date().toISOString(),
    accounts,
  }
}

export interface WebsiteKitDraft {
  logoDataUrl?: string
  logoName?: string
  colours: BrandKitColour[]
  detectedFont?: string
  matchedFont: string
  fontMatchNote?: string
  voice: { oneLine: string; useWords: string[]; neverWords: string[] }
  rules: string[]
  missing: string[]
}

export function fakeBrandLogoSvg(brandName: string): string {
  const initials = (brandName || 'B')
    .split(/\s+/)
    .map((w) => w[0] || '')
    .join('')
    .slice(0, 2)
    .toUpperCase()
  return svgDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="72" viewBox="0 0 220 72">` +
      `<rect x="4" y="8" width="56" height="56" rx="16" fill="#2A3BFF"/>` +
      `<text x="32" y="45" text-anchor="middle" font-family="system-ui,sans-serif" font-size="24" font-weight="700" fill="#FFF8EE">${escapeXml(initials)}</text>` +
      `<text x="74" y="45" font-family="system-ui,sans-serif" font-size="26" font-weight="600" fill="#1B1B1F">${escapeXml((brandName || 'Brand').slice(0, 12))}</text>` +
      `</svg>`
  )
}

export async function fakeDetectWebsiteBrandKit(
  brandName: string,
  website?: string
): Promise<WebsiteKitDraft> {
  void website
  return {
    logoDataUrl: fakeBrandLogoSvg(brandName),
    logoName: `${(brandName || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-logo.svg`,
    colours: [
      { hex: '#FFF8EE', job: 'background', note: 'Warm paper base' },
      { hex: '#1B1B1F', job: 'text', note: 'Primary dark ink' },
      { hex: '#2A3BFF', job: 'accent', note: 'Main highlight colour' },
      { hex: '#0F7B5A', job: 'headline', note: 'Secondary accent' },
    ],
    detectedFont: 'Circular',
    matchedFont: 'Plus Jakarta Sans',
    fontMatchNote: 'Your site uses Circular. The closest free match is Plus Jakarta Sans.',
    voice: {
      oneLine: 'Calm and plain-spoken, with proof before hype',
      useWords: ['clear', 'proof', 'source', 'plain'],
      neverWords: ['seamless', 'game-changing', 'elevate'],
    },
    rules: [
      'Show one real example before making a claim',
      'Avoid stock photos of people smiling at laptops',
    ],
    missing: ['No product photos found on your website'],
  }
}

const FAKE_TASTE_TEMPLATES: Array<{
  cluster: string
  bg: string
  fg: string
  accent: string
  shape: 'circles' | 'editorial' | 'grid' | 'portrait' | 'product' | 'photo'
  label: string
  tags: Record<string, string>
}> = [
  {
    cluster: 'editorial-minimal',
    bg: '#FBF7F0',
    fg: '#1B1B1F',
    accent: '#D97736',
    shape: 'editorial',
    label: 'Warm Editorial Minimal',
    tags: {
      background: 'warm paper', colours: 'warm cream, espresso, terracotta', energy: 'calm',
      setting: 'editorial studio', light: 'soft daylight', framing: 'generous whitespace',
      people: 'no people', avoid: 'clutter, neon', mood: 'calm, refined',
      mix: 'graphics', faces: 'none',
    },
  },
  {
    cluster: 'bold-graphic',
    bg: '#2A3BFF',
    fg: '#FFFFFF',
    accent: '#FFC83D',
    shape: 'circles',
    label: 'Bold Graphic Contrast',
    tags: {
      background: 'cobalt blue', colours: 'blue, yellow, white', energy: 'bold',
      setting: 'graphic poster', light: 'flat studio', framing: 'tight bold crop',
      people: 'no people', avoid: 'muted beige', mood: 'energetic, playful',
      mix: 'graphics', faces: 'none',
    },
  },
  {
    cluster: 'tactile-craft',
    bg: '#EFE7DA',
    fg: '#2B241E',
    accent: '#0F7B5A',
    shape: 'product',
    label: 'Tactile Craft Close-up',
    tags: {
      background: 'linen and wood', colours: 'warm sand, pine, clay', energy: 'calm',
      setting: 'craft workbench', light: 'directional window light', framing: 'close-up texture',
      people: 'hands only', avoid: 'plastic gloss', mood: 'honest, tactile',
      mix: 'balance', faces: 'none',
    },
  },
  {
    cluster: 'documentary-real',
    bg: '#E8ECEF',
    fg: '#1B1B1F',
    accent: '#FF5A36',
    shape: 'portrait',
    label: 'Real People Documentary',
    tags: {
      background: 'everyday room', colours: 'cool grey, daylight, warm skin', energy: 'calm',
      setting: 'real workplace', light: 'natural candid', framing: 'medium candid shot',
      people: 'real people in motion', avoid: 'posed stock smiles', mood: 'human, candid',
      mix: 'people', faces: 'real',
    },
  },
  {
    cluster: 'dark-moody',
    bg: '#16171C',
    fg: '#F7F4EE',
    accent: '#E2B46E',
    shape: 'editorial',
    label: 'Dark Studio Editorial',
    tags: {
      background: 'charcoal dark', colours: 'dark charcoal, gold, cream', energy: 'calm',
      setting: 'dark studio', light: 'side rim light', framing: 'dramatic negative space',
      people: 'no people', avoid: 'bright pastels', mood: 'focused, understated',
      mix: 'graphics', faces: 'none',
    },
  },
  {
    cluster: 'bright-playful',
    bg: '#FFD9E8',
    fg: '#1B1B1F',
    accent: '#FF5A36',
    shape: 'grid',
    label: 'Bright Playful Collage',
    tags: {
      background: 'blush pink', colours: 'pink, coral, sun yellow', energy: 'bold',
      setting: 'colourful studio', light: 'crisp overhead light', framing: 'playful flat lay',
      people: 'no people', avoid: 'stiff corporate grey', mood: 'upbeat, expressive',
      mix: 'graphics', faces: 'none',
    },
  },
  {
    cluster: 'warm-film',
    bg: '#F4E5CE',
    fg: '#33251B',
    accent: '#B95B2B',
    shape: 'photo',
    label: 'Warm 35mm Film Moment',
    tags: {
      background: 'sunlit cafe', colours: 'warm amber, film grain, cream', energy: 'calm',
      setting: 'afternoon sunlit interior', light: 'golden hour daylight', framing: 'wide atmospheric',
      people: 'real person from side', avoid: 'sterile studio flash', mood: 'warm, nostalgic',
      mix: 'people', faces: 'real',
    },
  },
  {
    cluster: 'studio-product',
    bg: '#F4F5F7',
    fg: '#1B1B1F',
    accent: '#2A3BFF',
    shape: 'product',
    label: 'Crisp Studio Object',
    tags: {
      background: 'clean light grey', colours: 'cool stone, slate, cobalt', energy: 'calm',
      setting: 'minimal plinth', light: 'even softbox light', framing: 'centred wide margin',
      people: 'no people', avoid: 'busy backgrounds', mood: 'crisp, trustworthy',
      mix: 'graphics', faces: 'none',
    },
  },
  {
    cluster: 'luxury-still-life',
    bg: '#ECE6DC',
    fg: '#211E1A',
    accent: '#7D6347',
    shape: 'editorial',
    label: 'Quiet Still Life',
    tags: {
      background: 'travertine stone', colours: 'warm stone, bronze, off-white', energy: 'calm',
      setting: 'sculptural table', light: 'hard architectural shadow', framing: 'off-centre still life',
      people: 'no people', avoid: 'cartoon shapes', mood: 'quiet, editorial',
      mix: 'graphics', faces: 'none',
    },
  },
  {
    cluster: 'documentary-real',
    bg: '#DCE8E2',
    fg: '#132A23',
    accent: '#0F7B5A',
    shape: 'portrait',
    label: 'Founder At Work',
    tags: {
      background: 'bright studio', colours: 'cool mint, pine, daylight', energy: 'calm',
      setting: 'real studio desk', light: 'soft north window', framing: 'mid-shot with breathing room',
      people: 'real founder speaking', avoid: 'corporate suit stock', mood: 'approachable, real',
      mix: 'people', faces: 'real',
    },
  },
]

function renderTasteCardSvg(
  brandName: string,
  tpl: (typeof FAKE_TASTE_TEMPLATES)[number],
  index: number
): string {
  const safeBrand = escapeXml((brandName || 'Your Brand').slice(0, 18))
  const art =
    tpl.shape === 'circles'
      ? `<circle cx="310" cy="190" r="110" fill="${tpl.accent}"/><rect x="64" y="250" width="180" height="180" rx="44" fill="${tpl.fg}" opacity="0.16"/>`
      : tpl.shape === 'portrait'
        ? `<circle cx="240" cy="210" r="64" fill="${tpl.accent}" opacity="0.88"/><path d="M120 410c0-68 54-112 120-112s120 44 120 112" fill="${tpl.fg}" opacity="0.22"/>`
        : tpl.shape === 'product'
          ? `<rect x="135" y="130" width="210" height="250" rx="28" fill="${tpl.accent}" opacity="0.9"/><rect x="170" y="175" width="140" height="24" rx="12" fill="${tpl.bg}" opacity="0.85"/><rect x="170" y="216" width="90" height="14" rx="7" fill="${tpl.bg}" opacity="0.6"/>`
          : tpl.shape === 'grid'
            ? `<rect x="60" y="110" width="168" height="168" rx="24" fill="${tpl.accent}"/><rect x="252" y="110" width="168" height="168" rx="84" fill="${tpl.fg}" opacity="0.15"/><rect x="60" y="300" width="360" height="110" rx="24" fill="#ffffff" opacity="0.65"/>`
            : `<rect x="64" y="116" width="352" height="236" rx="26" fill="${tpl.accent}" opacity="0.24"/><circle cx="348" cy="186" r="44" fill="${tpl.accent}"/><rect x="92" y="280" width="210" height="16" rx="8" fill="${tpl.fg}" opacity="0.5"/>`

  return svgDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="600" viewBox="0 0 480 600">` +
      `<rect width="480" height="600" fill="${tpl.bg}"/>` +
      art +
      `<text x="48" y="486" font-family="system-ui,sans-serif" font-size="24" font-weight="600" fill="${tpl.fg}">${escapeXml(tpl.label)}</text>` +
      `<text x="48" y="522" font-family="system-ui,sans-serif" font-size="15" fill="${tpl.fg}" opacity="0.72">${safeBrand}  Look ${index + 1}</text>` +
      `</svg>`
  )
}

export function buildFakeTasteCards(brandName: string, total = 20): TasteCard[] {
  const cards: TasteCard[] = []
  for (let i = 0; i < total; i++) {
    const tpl = FAKE_TASTE_TEMPLATES[i % FAKE_TASTE_TEMPLATES.length]
    const isSecondWave = i >= 8
    const isContrast = isSecondWave && (i - 8) % 4 === 3
    cards.push({
      cardId: `taste_card_${i + 1}`,
      url: renderTasteCardSvg(brandName, tpl, i),
      cluster: tpl.cluster,
      isContrast,
      tags: { ...tpl.tags },
    })
  }
  return cards
}

export async function fakeResearchBrand(
  brandName: string,
  website?: string,
  goal?: string
): Promise<BrandResearch> {
  const name = (brandName || '').trim() || 'Your Brand'
  const site = (website || '').trim() || 'your website'
  return {
    brandName: name,
    industry: 'B2B Software',
    websiteScraped: true,
    evidenceGaps: [],
    summary: `${name} helps busy teams save time by turning scattered reading and notes into clear, source-linked summaries they can trust. Found on ${site}.`,
    discoveredAudiences: [
      'Founders and operators who read across email, docs, and Slack every day',
      'Product and research leads who need verifiable notes they can share with a team',
    ],
    audienceInsight: `People who choose ${name} are tired of vague AI summaries that hide where a claim came from. They want speed without giving up accuracy.`,
    discoveredGoals: [
      goal?.trim() || `Build steady inbound trust and signups for ${name}`,
      'Show concrete proof of how the product works in real daily moments',
    ],
    suggestedTone: ['Calm', 'Plain-spoken', 'Specific'],
    suggestedPlatforms: ['LinkedIn', 'Instagram'],
    competitorAnalysis: 'Most rivals post generic feature lists and hype-heavy product announcements. Plain breakdowns and honest comparisons stand out.',
    uspHypothesis: `${name} links every summary line straight back to its source sentence so readers never have to guess whether it is right.`,
    psychographicTriggers: 'Relief from information overload, confidence when quoting a detail in a meeting, and respect for clear craft.',
    industryContext: 'Readers are growing sceptical of unverified AI output and reward tools that show their working.',
    coreProducts: [`${name} Desktop`, `${name} Team Workspace`],
    communicationStyle: 'Short, calm, and plain-spoken',
    contentFrequency: '3x per week',
    visualDirective: 'Clean editorial layouts on warm paper with generous breathing room and crisp typography.',
    toneSamples: [
      {
        tone: 'Plain-spoken',
        caption: `${name} links every summary line back to the exact sentence it came from.`,
        description: 'Direct and grounded in product truth.',
      },
    ],
  }
}
