import type {
  AgentControlItem,
  BrandIdentity,
  BrandKitScreenProps,
  BusinessSlug,
  CompetitorHighlight,
  ConnectorCardDetail,
  ConnectorsScreenProps,
  EditLessonCandidate,
  GoalTargetProgress,
  HomeScreenProps,
  KitSection,
  MetricCardData,
  MonthBriefIdea,
  MonthPostPreview,
  MonthScreenProps,
  OwnerTaskItem,
  PauseState,
  PerformancePostSummary,
  PostDetailScreenProps,
  ProductLibraryItem,
  ReviewFlagItem,
  SampleState,
  SchedulePostItem,
  TeamActivityItem,
  WeeklyDecisionData,
  WeeklyNoteData,
  WeekScreenProps,
  WhatsNextData,
} from './types'

export const BUSINESS_LIST: Array<{ slug: BusinessSlug; label: string }> = [
  { slug: 'grey-soul', label: 'Grey Soul Coffee Roasters (Café)' },
  { slug: 'northline', label: 'Northline Bike Repair (Service)' },
  { slug: 'kora-clay', label: 'Kora Clay Goods (Online store)' },
]

export const STATE_LIST: Array<{ id: SampleState; label: string }> = [
  { id: 'normal', label: 'Normal week' },
  { id: 'first_week', label: 'First week (few numbers)' },
  { id: 'quiet', label: 'Quiet week' },
  { id: 'failed', label: 'Something failed' },
  { id: 'held', label: 'Held post' },
  { id: 'paused', label: 'Paused' },
]

export function formatLocaleNumber(value: number, locale = 'en-IN'): string {
  return new Intl.NumberFormat(locale).format(value)
}

export function formatLocalePrice(amount: number, locale = 'en-IN', currency = 'INR'): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(amount)
}

export const BRANDS: Record<BusinessSlug, BrandIdentity> = {
  'grey-soul': {
    id: 'brand_grey_soul',
    slug: 'grey-soul',
    name: 'Grey Soul Coffee Roasters',
    category: 'Specialty coffee café & roastery',
    location: 'Koregaon Park, Pune',
    locale: 'en-IN',
    currency: 'INR',
    timeZone: 'Asia/Kolkata',
    website: 'greysoulcoffee.in',
    handle: '@greysoulcoffee',
    logoMark: 'grey-soul',
    brandColors: { primary: '#3B2A23', accent: '#9A5B2C', surface: '#F6EAD9' },
  },
  northline: {
    id: 'brand_northline',
    slug: 'northline',
    name: 'Northline Bike Repair',
    category: 'Bicycle service & tune-up workshop',
    location: 'Indiranagar, Bengaluru',
    locale: 'en-IN',
    currency: 'INR',
    timeZone: 'Asia/Kolkata',
    website: 'northlinebikes.in',
    handle: '@northlinebikes',
    logoMark: 'northline',
    brandColors: { primary: '#1E4B8F', accent: '#D4652F', surface: '#EBF2FC' },
  },
  'kora-clay': {
    id: 'brand_kora_clay',
    slug: 'kora-clay',
    name: 'Kora Clay Goods',
    category: 'Handmade stoneware online store',
    location: 'Jaipur · Ships across India',
    locale: 'en-IN',
    currency: 'INR',
    timeZone: 'Asia/Kolkata',
    website: 'koraclay.in',
    handle: '@koraclaygoods',
    logoMark: 'kora-clay',
    brandColors: { primary: '#A14F35', accent: '#3F5D4E', surface: '#FBECE3' },
  },
}

interface BusinessAssets {
  photos: [string, string, string, string, string, string, string]
  alts: [string, string, string, string, string, string, string]
  products: ProductLibraryItem[]
  postTitles: [string, string, string, string, string, string, string]
  headlines: [string, string, string, string, string, string, string]
  sublines: [string, string, string, string, string, string, string]
  captions: [string, string, string, string, string, string, string]
  competitorName: string
  competitorExample: string
  competitorFinding: string
  competitorTake: string
  goalName: string
  signalLabel: string
  topReason: string
  quietReason: string
  metricsBase: [MetricCardData, MetricCardData, MetricCardData, MetricCardData]
  kitFacts: Array<{ title: string; guidance: string; source: string; excerpt: string; date: string }>
  kitCustomers: Array<{ title: string; guidance: string; source: string; excerpt: string; date: string }>
  kitWhyUs: Array<{ title: string; guidance: string; source: string; excerpt: string; date: string }>
  voiceTraits: string[]
  voiceUse: string[]
  voiceAvoid: string[]
  voiceGood: string
  voiceBad: string
  guardrails: Array<{ title: string; guidance: string; source: string; excerpt: string }>
  calendarDates: string[]
  rationalePairs: Array<{ because: string; doing: string; source: string; weekTheme: string }>
}

const BUSINESS_ASSETS: Record<BusinessSlug, BusinessAssets> = {
  'grey-soul': {
    photos: [
      '/sample/marlow/roast.jpg',
      '/sample/marlow/kettle.jpg',
      '/sample/marlow/grind.jpg',
      '/sample/marlow/jar.jpg',
      '/sample/marlow/fridge.jpg',
      '/sample/marlow/cover.jpg',
      '/sample/marlow/end.jpg',
    ],
    alts: [
      'Freshly roasted single-estate coffee beans cooling in the roaster tray',
      'Gooseneck kettle pouring hot water over a ceramic pour-over dripper',
      'Fine espresso grind falling into a steel portafilter at the bar',
      'Amber glass jar of cold brew concentrate on the wooden counter',
      'Chilled ready-to-drink cold brew bottles lined up in the café fridge',
      'Morning sunlight across the espresso machine and pour-over counter',
      'Two ceramic cups of filter coffee served on a warm stone table',
    ],
    products: [
      {
        id: 'prod_ratnagiri',
        name: 'Ratnagiri Estate Washed (250g)',
        priceFormatted: formatLocalePrice(799),
        photo: '/sample/marlow/roast.jpg',
        photoAlt: 'Freshly roasted single-estate coffee beans cooling in the roaster tray',
        isCurrent: true,
        confirmed: true,
        usedInPostsCount: 3,
        updatedAt: '10 Dec 2026',
      },
      {
        id: 'prod_coldbrew',
        name: 'Cold Brew Concentrate (500ml)',
        priceFormatted: formatLocalePrice(320),
        photo: '/sample/marlow/jar.jpg',
        photoAlt: 'Amber glass jar of cold brew concentrate on the wooden counter',
        isCurrent: true,
        confirmed: true,
        usedInPostsCount: 2,
        updatedAt: '09 Dec 2026',
      },
      {
        id: 'prod_flight',
        name: 'Weekend Pour-over Flight',
        priceFormatted: formatLocalePrice(280),
        photo: '/sample/marlow/kettle.jpg',
        photoAlt: 'Gooseneck kettle pouring hot water over a ceramic pour-over dripper',
        isCurrent: true,
        confirmed: false,
        usedInPostsCount: 1,
        updatedAt: '11 Dec 2026',
      },
    ],
    postTitles: [
      'Tuesday fresh roast batch',
      'How to dial Ratnagiri at home',
      'Cold brew bottles back in the fridge',
      'Mid-week pour-over quiet hour',
      'Friday whole-bean pickup reminder',
      'Saturday morning tasting bar',
      'What regulars ordered this week',
    ],
    headlines: [
      'Roast day: Ratnagiri Estate',
      '3 steps for cleaner filter coffee',
      'Cold brew back in the chiller',
      'Slow pour, quiet corner',
      'Order beans before 4 pm',
      'Saturday pour-over flight · ₹280',
      '“Best washed pour-over in KP.”',
    ],
    sublines: [
      '250g bags · ₹799 · Roasted in Pune',
      'Medium grind · 92°C · 2:45 brew',
      '₹320 bottle · 6 servings at home',
      'Koregaon Park bar · Open till 9 pm',
      'Reply on WhatsApp to hold a bag',
      'Two single estates side by side',
      'Google review · 6 Dec 2026',
    ],
    captions: [
      'Ratnagiri Estate Washed came off the roaster at 7 am. Sweet orange and jaggery notes. 250g bags are ₹799 at the counter or on greysoulcoffee.in.',
      'Brewing Ratnagiri at home? Use 15g medium grind, 240ml water just off the boil, and finish pouring by 2:45.',
      'Chilled 500ml cold brew concentrate is stocked for the week at ₹320. Pour over ice with water or oat milk.',
      'Quiet tables by the window until 4 pm today. Drop in for a hand-poured V60 while the afternoon stays cool.',
      'Need whole beans for the weekend? Reply on WhatsApp before 4 pm today and we will grind to your brewer and keep it at the bar.',
      'Saturday tasting flight: two seasonal estates side by side for ₹280. Starting 9 am at Lane 6, Koregaon Park.',
      '“Finally a roaster in Pune that prints the roast date on every bag.” — from a 6 Dec Google review. Fresh bags go on the shelf every Tuesday.',
    ],
    competitorName: 'Third Wave Koregaon Park',
    competitorExample: 'Winter spiced latte reel with ₹299 walk-in combo',
    competitorFinding: 'Their winter reel got 1,840 views in 3 days by showing the pour in the first two seconds.',
    competitorTake: 'Skip syrups. Answer with a 6-second roast-crack clip for Ratnagiri Estate Washed at ₹799, aimed at home brewers.',
    goalName: 'More weekend café visits and whole-bean bag pickups',
    signalLabel: 'Instagram saves + WhatsApp bag holds',
    topReason: 'Close-up pouring in the first two seconds and an exact brew ratio gave home brewers a reason to save it.',
    quietReason: 'Wide counter photo without a clear price or pickup time gave regulars no reason to reply.',
    metricsBase: [
      {
        id: 'm_followers',
        label: 'Instagram reach (30d)',
        value: formatLocaleNumber(8258),
        rawValue: 8258,
        trend: '+18% vs prior 30 days',
        trendDirection: 'up',
        updatedAt: '12 Dec 2026, 08:30 IST',
        source: 'Instagram Insights (connected)',
        period: '12 Nov – 11 Dec 2026',
        comparison: 'Up from 6,998 in the previous 30 days',
        meaning: 'More Pune coffee drinkers saw your roast-day reels than last month.',
        blancTake: 'Keep leading Tuesdays with a short pour or roast clip—those drove 62% of total reach.',
      },
      {
        id: 'm_saves',
        label: 'Post saves',
        value: formatLocaleNumber(214),
        rawValue: 214,
        trend: '+42 saves',
        trendDirection: 'up',
        updatedAt: '12 Dec 2026, 08:30 IST',
        source: 'Instagram Insights (connected)',
        period: '12 Nov – 11 Dec 2026',
        comparison: 'Up from 172 saves in the prior 30 days',
        meaning: 'Brew guides and price-clear bag posts are being bookmarked for weekend visits.',
        blancTake: 'Repeat the 3-step brew recipe format once every two weeks.',
      },
      {
        id: 'm_whatsapp',
        label: 'WhatsApp bag holds',
        value: formatLocaleNumber(31),
        rawValue: 31,
        trend: '+9 replies',
        trendDirection: 'up',
        updatedAt: '11 Dec 2026, 19:00 IST',
        source: 'Owner-confirmed WhatsApp tally',
        period: 'Last 4 Fridays',
        comparison: 'Up from 22 holds last month',
        meaning: 'Friday 4 pm Status reminders turn regulars into guaranteed weekend bag sales.',
        blancTake: 'Keep the Friday reminder short with a 4 pm grind cutoff.',
      },
      {
        id: 'm_google',
        label: 'Google rating',
        value: '4.7 ★',
        rawValue: 4.7,
        trend: '14 new reviews',
        trendDirection: 'up',
        updatedAt: '12 Dec 2026, 08:15 IST',
        source: 'Google Business Profile',
        period: '318 total reviews',
        comparison: 'Up from 4.6 across 304 reviews',
        meaning: 'Recent reviewers mention the printed roast date and calm seating.',
        blancTake: 'Quote verified reviews without naming customers unless they agree.',
      },
    ],
    kitFacts: [
      {
        title: 'Ratnagiri Estate Washed · ₹799 (250g)',
        guidance: 'Washed Chikmagalur lot with orange peel and jaggery notes. Roasted every Tuesday morning. Ground to order at the counter.',
        source: 'greysoulcoffee.in menu',
        excerpt: 'Ratnagiri Estate Washed — 250g ₹799, roasted weekly in Pune.',
        date: '10 Dec 2026',
      },
      {
        title: 'Cold Brew Concentrate · ₹320 (500ml)',
        guidance: 'Steeped 18 hours, makes 6 glasses. Counter pickup and local Swiggy Minis only; no pan-India shipping for glass bottles.',
        source: 'Owner confirmation',
        excerpt: 'Glass bottles stay counter pickup in Pune only.',
        date: '09 Dec 2026',
      },
      {
        title: 'Café hours & location',
        guidance: 'Lane 6, Koregaon Park, Pune. Open Tuesday–Sunday, 8:00 am – 9:00 pm. Closed Mondays for cupping and maintenance.',
        source: 'Google Business Profile',
        excerpt: 'Tue–Sun 08:00–21:00 · Closed Mon · Lane 6, Koregaon Park.',
        date: '11 Dec 2026',
      },
    ],
    kitCustomers: [
      {
        title: 'Home pour-over brewers',
        guidance: 'Buy 250g bags every two weeks. They look for roast dates, elevation, and a simple starting recipe rather than tasting jargon.',
        source: 'Google review',
        excerpt: '“They print the exact roast date and help you pick a grind for Aeropress.”',
        date: '06 Dec 2026',
      },
      {
        title: 'Morning laptop regulars',
        guidance: 'Drop in 8:30–11:30 am on weekdays. They care about calm tables, reliable filter coffee, and quick counter pickup.',
        source: 'Owner interview',
        excerpt: 'Weekday mornings are mostly designers and founders who want a quiet cup.',
        date: '02 Dec 2026',
      },
    ],
    kitWhyUs: [
      {
        title: 'Roasted in small Tuesday batches',
        guidance: 'Unlike large café chains with month-old shelf bags, every bag at Grey Soul carries the week’s roast date.',
        source: 'Website & counter label',
        excerpt: 'Roasted Tuesdays in Pune; bags rest 48 hours before retail shelf.',
        date: '10 Dec 2026',
      },
      {
        title: 'Zero-intimidation brewing help',
        guidance: 'Baristas explain grind and water temperature in plain words, never talking down to first-time filter drinkers.',
        source: 'Google reviews (8 mentions)',
        excerpt: '“Asked about my French press and left with exact ratios written on the bag.”',
        date: '08 Dec 2026',
      },
    ],
    voiceTraits: ['Warm and unhurried', 'Specific about coffee, never snobby', 'Short lines like a barista talking over the counter'],
    voiceUse: ['roast date', 'brew', 'estate', 'counter', 'grind to order', 'poured'],
    voiceAvoid: ['artisanal', 'coffee connoisseur', 'guilt-free', 'best in Pune', 'caffeine fix'],
    voiceGood: 'Ratnagiri Estate came off the roaster at 7 am. Sweet orange notes, ₹799 for 250g.',
    voiceBad: 'Elevate your morning ritual with Pune’s most artisanal caffeine experience!',
    guardrails: [
      {
        title: 'No medical or energy claims',
        guidance: 'Never claim cold brew boosts metabolism, focus, or health. Stick to flavour, steep time, and serving count.',
        source: 'Policy guardrail · Owner confirmed',
        excerpt: 'Keep coffee copy about taste and craft, never health claims.',
      },
      {
        title: 'Customer faces require written consent',
        guidance: 'Show hands, cups, and bags by default. Hold any post featuring a customer’s face until consent is recorded.',
        source: 'Owner preference',
        excerpt: 'Ask before posting any guest sitting at the bar.',
      },
      {
        title: 'Never promise pan-India shipping on glass cold brew',
        guidance: 'Only whole-bean bags ship nationwide. Cold brew bottles are Pune counter pickup only.',
        source: 'Operations fact',
        excerpt: 'Glass cold brew bottles break in courier transit—counter pickup only.',
      },
    ],
    calendarDates: [
      'Every Tuesday · Fresh roast batch lands at 8 am',
      '20 Dec · Winter Solstice cupping morning (10 am)',
      '24 Dec · Christmas Eve gift box cutoff at 4 pm',
      '25 Dec · Café open 9 am – 2 pm only',
    ],
    rationalePairs: [
      {
        because: 'Your 3-step brew reel earned 42 saves last month (double your counter photos)',
        doing: 'We are scheduling two short home-brew guides this month alongside fresh roast drops.',
        source: 'Instagram Insights · 12 Dec',
        weekTheme: 'Week 1 · Fresh Roast & Home Dial-In',
      },
      {
        because: 'Friday WhatsApp Status bag reminders brought 31 confirmed pickups in 4 weeks',
        doing: 'We are keeping one crisp Friday afternoon Status with the 4 pm grind cutoff.',
        source: 'WhatsApp tally · 11 Dec',
        weekTheme: 'Week 2 · Regulars & Weekend Flights',
      },
    ],
  },

  northline: {
    photos: [
      '/lab/chat-v3/counter.webp',
      '/lab/chat-v3/press.webp',
      '/lab/chat-v3/boxes.webp',
      '/lab/chat-v2/grill.webp',
      '/lab/chat-v2/takeaway.webp',
      '/lab/chat-v3/review.webp',
      '/lab/chat-v3/half.webp',
    ],
    alts: [
      'Hands handing over a serviced item at the blue service window',
      'Close-up of workshop equipment in active use',
      'Prepared service boxes and parts organised at the counter',
      'Detailed tool setup on the workshop bench',
      'Packed pickup kit ready for a customer handover',
      'Quiet counter table with customer review note',
      'Side-by-side comparison on the workshop counter',
    ],
    products: [
      {
        id: 'prod_tuneup',
        name: 'Full Monsoon & Commuter Tune-up',
        priceFormatted: formatLocalePrice(1250),
        photo: '/lab/chat-v3/counter.webp',
        photoAlt: 'Workshop service window ready for bike drop-off and pickup',
        isCurrent: true,
        confirmed: true,
        usedInPostsCount: 3,
        updatedAt: '10 Dec 2026',
      },
      {
        id: 'prod_tubeless',
        name: 'Tubeless Sealant & Valve Setup',
        priceFormatted: formatLocalePrice(799),
        photo: '/lab/chat-v3/press.webp',
        photoAlt: 'Workshop bench tools prepared for tubeless tyre conversion',
        isCurrent: true,
        confirmed: true,
        usedInPostsCount: 2,
        updatedAt: '09 Dec 2026',
      },
      {
        id: 'prod_quickcheck',
        name: 'Quick Brake & Gear Check',
        priceFormatted: formatLocalePrice(499),
        photo: '/lab/chat-v3/boxes.webp',
        photoAlt: 'Organised service kits ready at the Indiranagar workshop',
        isCurrent: true,
        confirmed: false,
        usedInPostsCount: 2,
        updatedAt: '11 Dec 2026',
      },
    ],
    postTitles: [
      'Brake squeal check in 15 minutes',
      'Why chain wear ruins your cassette',
      'Same-day commuter drop-off window',
      'Tubeless sealant top-up reminder',
      'Weekend Cubbon ride prep slot',
      'Saturday 8 am drop-off slots open',
      'Rider note from Indiranagar',
    ],
    headlines: [
      'Squealing brakes? ₹499 check',
      'Replace the chain, save ₹3,200',
      'Drop by 9 am, ride home at 6',
      'Tubeless setup · ₹799 per wheel',
      '3 slots left before Sunday ride',
      'Full commuter tune-up · ₹1,250',
      '“Shifting felt brand new on 100ft Rd.”',
    ],
    sublines: [
      'Same-day turnaround · Indiranagar',
      'Free chain-gauge check at the door',
      'WhatsApp your bike model to book',
      'Includes fresh tape & sealant',
      'Reply on WhatsApp to hold a stand',
      'Brakes, gears, true wheels & wash',
      'Google review · 5 Dec 2026',
    ],
    captions: [
      'Wet roads grind brake pads fast. Book a Quick Brake & Gear Check for ₹499—in before 10 am, ready before your evening ride.',
      'A worn chain stretches and chews through your rear cassette. Roll in for a free 30-second gauge check before a ₹900 part turns into a ₹3,200 bill.',
      'Commuter drop-off is open 8:30 am – 7:30 pm, Tue–Sun at 12th Main, Indiranagar. Reply on WhatsApp with your bike photo for a clear quote first.',
      'Running low on sealant after two months? Fresh tubeless setup and valve check is ₹799.',
      'Heading to Nandi Hills or Cubbon Park this Sunday? Three Friday workshop stands are still open—message us to lock one.',
      'Full Commuter Tune-up (₹1,250): deep drivetrain degreaser, gear indexing, brake bleed check, and wheel truing.',
      '“No upselling, clear bill on WhatsApp before they touched a bolt.” — 5 Dec Google review.',
    ],
    competitorName: 'PedalFix Koramangala',
    competitorExample: 'Doorstep ₹699 basic wash ad running across Bengaluru',
    competitorFinding: 'Their ad drew 28 comments asking whether they actually adjust hydraulic brakes at the doorstep.',
    competitorTake: 'Highlight what only a real workshop stand can do: accurate hydraulic bleed and wheel truing with same-day pickup at ₹1,250.',
    goalName: 'More booked workshop service stands each week',
    signalLabel: 'WhatsApp booking messages + Google direction taps',
    topReason: 'Naming the exact ₹3,200 repair riders avoid made commuters save and forward the post to riding groups.',
    quietReason: 'General shop photo without a service price or turnaround time got few taps.',
    metricsBase: [
      {
        id: 'm_bookings',
        label: 'WhatsApp booking chats',
        value: formatLocaleNumber(46),
        rawValue: 46,
        trend: '+12 chats vs prior 30d',
        trendDirection: 'up',
        updatedAt: '12 Dec 2026, 08:30 IST',
        source: 'Owner-logged WhatsApp bookings',
        period: '12 Nov – 11 Dec 2026',
        comparison: 'Up from 34 booking chats last month',
        meaning: 'Clear price + turnaround posts bring ready-to-book riders instead of price-only queries.',
        blancTake: 'Keep putting turnaround time (“drop 9 am, ride 6 pm”) in the headline.',
      },
      {
        id: 'm_gmaps',
        label: 'Google direction taps',
        value: formatLocaleNumber(184),
        rawValue: 184,
        trend: '+22%',
        trendDirection: 'up',
        updatedAt: '12 Dec 2026, 08:15 IST',
        source: 'Google Business Profile',
        period: '12 Nov – 11 Dec 2026',
        comparison: 'Up from 151 direction requests',
        meaning: 'Local Bengaluru cyclists searching “cycle repair near me” are picking Northline.',
        blancTake: 'Post one fresh workshop photo to Google Business Profile every Tuesday.',
      },
      {
        id: 'm_reach',
        label: 'Instagram reach (30d)',
        value: formatLocaleNumber(1420),
        rawValue: 1420,
        trend: '+14%',
        trendDirection: 'up',
        updatedAt: '12 Dec 2026, 08:30 IST',
        source: 'Instagram public snapshot',
        period: '12 Nov – 11 Dec 2026',
        comparison: 'Up from 1,245 last month',
        meaning: 'Maintenance checklists get shared in Bengaluru cycling WhatsApp groups.',
        blancTake: 'Connect Instagram Insights to see exact saves and profile taps.',
      },
      {
        id: 'm_rating',
        label: 'Google rating',
        value: '4.8 ★',
        rawValue: 4.8,
        trend: '9 new reviews',
        trendDirection: 'up',
        updatedAt: '12 Dec 2026, 08:15 IST',
        source: 'Google Business Profile',
        period: '192 total reviews',
        comparison: 'Steady at 4.8 across 192 reviews',
        meaning: 'Riders repeatedly praise transparent upfront WhatsApp estimates.',
        blancTake: 'Keep replying to every review within 48 hours.',
      },
    ],
    kitFacts: [
      {
        title: 'Full Commuter Tune-up · ₹1,250',
        guidance: 'Complete drivetrain wash, gear indexing, brake alignment, bolt torque check, and wheel truing. Same-day if dropped before 10 am.',
        source: 'northlinebikes.in service sheet',
        excerpt: 'Full Tune-up ₹1,250 · Same-day turnaround for morning drop-offs.',
        date: '10 Dec 2026',
      },
      {
        title: 'Quick Brake & Gear Check · ₹499',
        guidance: 'Pad wear inspection, rotor wipe, cable tension, and derailleur alignment. Spare parts quoted separately on WhatsApp before fitting.',
        source: 'Owner confirmation',
        excerpt: '₹499 labour only; parts always approved on WhatsApp first.',
        date: '08 Dec 2026',
      },
      {
        title: 'Workshop hours & address',
        guidance: '12th Main, HAL 2nd Stage, Indiranagar, Bengaluru. Tue–Sun 8:30 am – 7:30 pm. Closed Mondays.',
        source: 'Google Business Profile',
        excerpt: 'Tue–Sun 08:30–19:30 · Closed Monday · Indiranagar.',
        date: '11 Dec 2026',
      },
    ],
    kitCustomers: [
      {
        title: 'Daily office commuters',
        guidance: 'Ride hybrids or geared bikes 8–15 km daily. They cannot leave a bike for 3 days—same-day turnaround and honest quotes win them over.',
        source: 'Google reviews',
        excerpt: '“Dropped my hybrid on the way to work and picked it up smooth at 6:30 pm.”',
        date: '05 Dec 2026',
      },
      {
        title: 'Weekend road & gravel riders',
        guidance: 'Prep bikes on Thursday/Friday before Sunday Nandi Hills rides. Care about precise indexing, tubeless reliability, and torque specs.',
        source: 'Owner interview',
        excerpt: 'Friday afternoon gets slammed before weekend group rides.',
        date: '01 Dec 2026',
      },
    ],
    kitWhyUs: [
      {
        title: 'Upfront WhatsApp estimate before any part change',
        guidance: 'No surprise bills at pickup. We send a photo of worn parts and wait for your OK.',
        source: 'Owner interview & reviews',
        excerpt: 'Every replacement part gets a photo and price on WhatsApp first.',
        date: '08 Dec 2026',
      },
      {
        title: 'Real truing stands & torque wrenches',
        guidance: 'Proper workshop tools instead of hurried roadside fixes.',
        source: 'northlinebikes.in',
        excerpt: 'Park Tool stands, calibrated torque checks, hydraulic bleed kits.',
        date: '10 Dec 2026',
      },
    ],
    voiceTraits: ['Straight-talking mechanic', 'Practical and reassuring', 'Zero jargon without plain explanation'],
    voiceUse: ['stand', 'same-day', 'quote first', 'roll in', 'smooth shifting', 'commuter'],
    voiceAvoid: ['premium experience', 'world-class', 'guaranteed forever', 'revolutionary'],
    voiceGood: 'Drop your bike by 9 am, ride it home at 6 pm. ₹499 brake and gear check.',
    voiceBad: 'Experience world-class cycling excellence with our luxury bike spa!',
    guardrails: [
      {
        title: 'Always separate labour from spare parts',
        guidance: 'State clearly when a service price covers labour only and parts are quoted separately.',
        source: 'Owner confirmation',
        excerpt: 'Never let a rider think ₹499 includes new Shimano pads.',
      },
      {
        title: 'No safety guarantees without inspection',
        guidance: 'Never promise a bike is “100% crash-proof” or quote carbon frame repairs without seeing the bike in person.',
        source: 'Policy guardrail',
        excerpt: 'Inspect cracked frames in person; never quote structural repairs blind.',
      },
    ],
    calendarDates: [
      'Every Friday · Weekend Nandi ride prep cutoff at 3 pm',
      '14 Dec · Indiranagar Community Slow Ride (7 am)',
      '25 Dec · Workshop closed for Christmas',
    ],
    rationalePairs: [
      {
        because: 'Posts explaining one concrete cost-saver (like chain wear) drove 3× more WhatsApp bookings',
        doing: 'We are pairing one plain maintenance tip with one same-day booking reminder each week.',
        source: 'WhatsApp bookings · 12 Dec',
        weekTheme: 'Week 1 · Commuter Safety & Clear Pricing',
      },
      {
        because: 'Google direction taps grew 22% after weekly workshop photos went live',
        doing: 'We are keeping one Tuesday Google Business Profile photo showing real counter handovers.',
        source: 'Google Business Profile · 12 Dec',
        weekTheme: 'Week 2 · Weekend Ride Readiness',
      },
    ],
  },

  'kora-clay': {
    photos: [
      '/sample/marlow/jar.jpg',
      '/sample/marlow/end.jpg',
      '/sample/marlow/kettle.jpg',
      '/lab/chat-v3/boxes.webp',
      '/sample/marlow/cover.jpg',
      '/lab/chat-v3/half.webp',
      '/lab/chat-v3/review.webp',
    ],
    alts: [
      'Glazed stoneware vessel resting on a warm timber studio shelf',
      'Two handmade speckled clay cups side by side on a cream table',
      'Ceramic pour-over dripper in matte stoneware glaze',
      'Double-walled kraft shipping boxes packed with protective paper',
      'Small-batch stoneware pieces lined up on the Jaipur studio table',
      'Two stoneware plates showing glaze variation side by side',
      'Handmade mug beside a warm cup on a linen table',
    ],
    products: [
      {
        id: 'prod_tumblers',
        name: 'Matte Chai Tumbler Set (2 pcs)',
        priceFormatted: formatLocalePrice(799),
        photo: '/sample/marlow/end.jpg',
        photoAlt: 'Two handmade speckled stoneware chai tumblers on a stone table',
        isCurrent: true,
        confirmed: true,
        usedInPostsCount: 3,
        updatedAt: '10 Dec 2026',
      },
      {
        id: 'prod_dripper',
        name: 'Speckled Pour-over Dripper',
        priceFormatted: formatLocalePrice(1450),
        photo: '/sample/marlow/kettle.jpg',
        photoAlt: 'Handmade stoneware pour-over dripper on a ceramic carafe',
        isCurrent: true,
        confirmed: true,
        usedInPostsCount: 2,
        updatedAt: '09 Dec 2026',
      },
      {
        id: 'prod_plates',
        name: 'Stoneware Dinner Plate Pair',
        priceFormatted: formatLocalePrice(1899),
        photo: '/lab/chat-v3/half.webp',
        photoAlt: 'Two handmade dinner plates set side by side',
        isCurrent: true,
        confirmed: false,
        usedInPostsCount: 2,
        updatedAt: '11 Dec 2026',
      },
    ],
    postTitles: [
      'Kiln opening: 40 chai tumbler sets',
      'How we pack stoneware so it arrives whole',
      'Dishwasher & microwave test notes',
      'Small-batch pour-over dripper restock',
      'Gift wrap & handwritten note option',
      'Inside the Saturday glaze table',
      'Unboxing note from Mumbai',
    ],
    headlines: [
      '40 tumbler sets · Out of the kiln',
      'Packed to survive Indian couriers',
      'Microwave & dishwasher safe',
      'Speckled dripper · ₹1,450',
      'Free gift note on orders over ₹1,500',
      'Dinner plate pair · ₹1,899',
      '“Zero chips, arrived in 3 days.”',
    ],
    sublines: [
      'Set of 2 · ₹799 · Ships in 48 hrs',
      'Free replacement if anything chips',
      'Fired at 1,220°C stoneware',
      'Fits standard V60 #02 filters',
      'Order by 18 Dec for Christmas gifting',
      'Wheel-thrown in Jaipur · Limited batch',
      'Verified buyer review · 7 Dec',
    ],
    captions: [
      'Kiln batch #19 just cooled. 40 sets of our Matte Chai Tumblers (set of 2, ₹799) are live on koraclay.in. Ships across India in 48 hours.',
      'Worried about ordering ceramic online? Every mug sits in double-corrugated honeycomb wrap—and if a piece ever arrives chipped, we replace it free with one photo.',
      'Fired to 1,220°C stoneware so you can reheat your morning chai in the microwave and pop it straight in the dishwasher.',
      'Our Speckled Pour-over Dripper (₹1,450) is back in 18 pieces. Fits standard V60 size 02 paper filters.',
      'Gifting stoneware for Christmas? Add a handwritten card free on orders above ₹1,500. Order by 18 Dec for metro delivery.',
      'Dinner Plate Pair (₹1,899): wide rim, matte sand glaze, slight speckles unique to each firing.',
      '“Opened the box in Bandra expecting bubble wrap—found zero plastic and not a scratch on either cup.” — verified buyer, 7 Dec.',
    ],
    competitorName: 'ClayCraft Studio India',
    competitorExample: 'Festive 25% flash sale carousel on Instagram',
    competitorFinding: 'Their sale post got 960 likes, and 11 comments asked whether pieces break during shipping.',
    competitorTake: 'Do not discount stoneware. Answer the buyer’s real worry with our packing & free-replacement reel at full price (₹799).',
    goalName: 'More online store orders from Instagram and Pinterest',
    signalLabel: 'Store link clicks + product page saves',
    topReason: 'Showing the exact packing test and free-chip-replacement promise removed the #1 reason people hesitate to buy ceramics online.',
    quietReason: 'Studio shelf shot without price or stock count got likes from potters, not store clicks.',
    metricsBase: [
      {
        id: 'm_clicks',
        label: 'Store link clicks (30d)',
        value: formatLocaleNumber(392),
        rawValue: 392,
        trend: '+27% vs prior 30d',
        trendDirection: 'up',
        updatedAt: '12 Dec 2026, 08:30 IST',
        source: 'Instagram & Shopify UTM clicks',
        period: '12 Nov – 11 Dec 2026',
        comparison: 'Up from 308 link clicks last month',
        meaning: 'Putting the exact ₹799 price and 48-hour dispatch note in captions lifted store visits.',
        blancTake: 'Keep batch counts honest (“40 sets”) and link directly to the product page.',
      },
      {
        id: 'm_reach',
        label: 'Instagram reach (30d)',
        value: formatLocaleNumber(4680),
        rawValue: 4680,
        trend: '+11%',
        trendDirection: 'up',
        updatedAt: '12 Dec 2026, 08:30 IST',
        source: 'Instagram Insights (connected)',
        period: '12 Nov – 11 Dec 2026',
        comparison: 'Up from 4,215 in the prior 30 days',
        meaning: 'Packing and kiln-opening reels reach new gifting shoppers outside Jaipur.',
        blancTake: 'Post one packing or glaze-detail reel every week.',
      },
      {
        id: 'm_saves',
        label: 'Product saves',
        value: formatLocaleNumber(168),
        rawValue: 168,
        trend: '+34 saves',
        trendDirection: 'up',
        updatedAt: '12 Dec 2026, 08:30 IST',
        source: 'Instagram Insights (connected)',
        period: '12 Nov – 11 Dec 2026',
        comparison: 'Up from 134 saves last month',
        meaning: 'Shoppers are bookmarking tumbler sets and dinner plates for December gifting.',
        blancTake: 'Follow saved posts with a clear 18 Dec shipping cutoff reminder.',
      },
      {
        id: 'm_repeat',
        label: 'WhatsApp gift inquiries',
        value: formatLocaleNumber(19),
        rawValue: 19,
        trend: '+6 inquiries',
        trendDirection: 'up',
        updatedAt: '11 Dec 2026, 20:00 IST',
        source: 'Owner-logged WhatsApp inquiries',
        period: 'Last 30 days',
        comparison: 'Up from 13 bulk/gift chats',
        meaning: 'Buyers want reassurance on gift notes and delivery dates before checkout.',
        blancTake: 'Mention the free handwritten gift card on orders above ₹1,500.',
      },
    ],
    kitFacts: [
      {
        title: 'Matte Chai Tumbler Set (2 pcs) · ₹799',
        guidance: '180ml each, wheel-thrown stoneware fired at 1,220°C. Microwave and dishwasher safe. Dispatches from Jaipur in 48 hours.',
        source: 'koraclay.in product page',
        excerpt: 'Set of 2 · 180ml · ₹799 · Microwave & dishwasher safe.',
        date: '10 Dec 2026',
      },
      {
        title: 'Shipping & breakage replacement',
        guidance: 'Pan-India courier in plastic-free honeycomb paper. Free replacement within 48 hours of delivery if a customer shares a photo of any chip.',
        source: 'koraclay.in shipping policy',
        excerpt: 'Free replacement on transit damage with one unboxing photo within 48 hours.',
        date: '09 Dec 2026',
      },
      {
        title: 'Gifting threshold',
        guidance: 'Free handwritten card and cotton wrap on orders over ₹1,500. Christmas metro dispatch cutoff is 18 Dec.',
        source: 'Owner confirmation',
        excerpt: 'Orders above ₹1,500 get free gift wrap; 18 Dec cutoff for metros.',
        date: '11 Dec 2026',
      },
    ],
    kitCustomers: [
      {
        title: 'Thoughtful home & housewarming gifters',
        guidance: 'Shop in ₹800–₹2,000 range. Their #1 fear is receiving broken pottery or missing a delivery date.',
        source: 'Instagram DMs & reviews',
        excerpt: '“Will this reach Bengaluru by Friday and what if it breaks?”',
        date: '07 Dec 2026',
      },
      {
        title: 'Daily coffee & chai lovers',
        guidance: 'Care about how the cup feels in the hand, capacity in ml, and whether it survives daily microwave use.',
        source: 'Product reviews',
        excerpt: '“Love that it fits 180ml cutting chai and doesn’t get too hot to hold.”',
        date: '03 Dec 2026',
      },
    ],
    kitWhyUs: [
      {
        title: 'Plastic-free packing with a no-fuss replacement guarantee',
        guidance: 'Most buyers dread broken pottery online. Showing our exact wrap and standing behind every box removes checkout doubt.',
        source: 'Website & buyer reviews',
        excerpt: 'Double-walled honeycomb paper; free replacement if chipped.',
        date: '07 Dec 2026',
      },
      {
        title: 'Honest small-batch stoneware',
        guidance: 'Wheel-thrown in Jaipur in numbered kiln batches—never factory slip-cast stock.',
        source: 'koraclay.in About',
        excerpt: 'Small kiln runs of 30–50 sets, fired at 1,220°C.',
        date: '10 Dec 2026',
      },
    ],
    voiceTraits: ['Calm and tactile', 'Honest about handmade details', 'Clear on size, care and delivery'],
    voiceUse: ['kiln batch', 'wheel-thrown', 'stoneware', 'packed plastic-free', 'ships in 48 hrs'],
    voiceAvoid: ['luxury', 'unbreakable', 'hurry limited flash sale', 'mass-produced'],
    voiceGood: '40 sets of Matte Chai Tumblers (₹799) just came out of kiln #19. Ships in 48 hours.',
    voiceBad: 'Hurry! Indulge in unbreakable luxury ceramics before this epic flash deal ends!',
    guardrails: [
      {
        title: 'Never call stoneware “unbreakable”',
        guidance: 'Say “fired at 1,220°C for daily use” and “free replacement if chipped in transit”.',
        source: 'Owner guardrail',
        excerpt: 'Ceramics can always break if dropped—promise replacement, not indestructibility.',
      },
      {
        title: 'Never invent stock scarcity',
        guidance: 'Only mention batch counts when confirmed from the actual kiln count.',
        source: 'Owner confirmation',
        excerpt: 'Only state real kiln counts—no fake “only 2 left” banners.',
      },
    ],
    calendarDates: [
      '14 Dec · Kiln #19 tumbler drop goes live',
      '18 Dec · Christmas metro shipping cutoff (6 pm)',
      '22 Dec · Last Jaipur studio pickup day',
      '25 Dec · Studio closed',
    ],
    rationalePairs: [
      {
        because: 'Our courier-packing post answered the #1 buyer objection and lifted store clicks 27%',
        doing: 'We are pairing every kiln drop with one shipping-trust or care post so first-time buyers check out.',
        source: 'Shopify & Instagram UTM · 12 Dec',
        weekTheme: 'Week 1 · Kiln #19 Launch & Packing Proof',
      },
      {
        because: 'Product saves jumped to 168 ahead of December gifting',
        doing: 'We are adding a clear 18 Dec metro shipping cutoff post and free gift-card reminder.',
        source: 'Instagram Insights · 12 Dec',
        weekTheme: 'Week 2 · Christmas Gifting Cutoff',
      },
    ],
  },
}

function buildSchedule(slug: BusinessSlug, state: SampleState): SchedulePostItem[] {
  const a = BUSINESS_ASSETS[slug]
  const days = [
    { dayLabel: 'Mon', dateLabel: '14 Dec', localTime: '10:30 am', platform: 'instagram' as const, platformLabel: 'Instagram', format: 'Reel' },
    { dayLabel: 'Tue', dateLabel: '15 Dec', localTime: '11:00 am', platform: 'google_business' as const, platformLabel: 'Google Business Profile', format: 'Photo update' },
    { dayLabel: 'Wed', dateLabel: '16 Dec', localTime: '12:30 pm', platform: 'instagram' as const, platformLabel: 'Instagram', format: 'Carousel' },
    { dayLabel: 'Thu', dateLabel: '17 Dec', localTime: '4:00 pm', platform: 'facebook' as const, platformLabel: 'Facebook', format: 'Feed post' },
    { dayLabel: 'Fri', dateLabel: '18 Dec', localTime: '3:30 pm', platform: 'whatsapp' as const, platformLabel: 'WhatsApp Status', format: 'Status handoff' },
    { dayLabel: 'Sat', dateLabel: '19 Dec', localTime: '9:30 am', platform: 'instagram' as const, platformLabel: 'Instagram', format: 'Story' },
    { dayLabel: 'Sun', dateLabel: '20 Dec', localTime: '11:00 am', platform: 'instagram' as const, platformLabel: 'Instagram', format: 'Feed post' },
  ]

  return days.map((d, idx): SchedulePostItem => {
    const baseDelivery = d.platform === 'whatsapp' ? 'ready_to_share' as const
      : d.platform === 'instagram' ? 'ready_to_share' as const
      : 'auto_publish' as const

    let status: SchedulePostItem['status'] = idx === 0
      ? 'sent_confirmed'
      : d.platform === 'whatsapp'
        ? 'ready_to_share'
        : 'scheduled'
    let holdReason: string | undefined
    let holdDeadline: string | undefined
    let holdFallback: string | undefined
    let failureReason: string | undefined

    if (state === 'first_week') {
      status = idx === 0 ? 'ready_to_share' : idx < 4 ? 'needs_review' : 'preparing'
    } else if (state === 'quiet') {
      status = idx < 2 ? 'sent_confirmed' : idx === 4 ? 'ready_to_share' : 'scheduled'
    } else if (state === 'failed' && idx === 1) {
      status = 'failed'
      failureReason = 'Google Business Profile session expired before posting. Reconnect or share the photo manually.'
    } else if (state === 'held' && idx === 2) {
      status = 'held'
      holdReason = 'New seasonal price needs your quick confirmation before this post can go out.'
      holdDeadline = '15 Dec, 12:30 pm IST (24h before slot)'
      holdFallback = 'If we don’t hear back, BLANC will swap in an evergreen review post.'
    } else if (state === 'paused' && idx >= 1) {
      status = 'held'
      holdReason = 'Paused until 22 Dec at your request.'
    }

    return {
      id: `${slug}_post_${idx + 1}`,
      deliveryId: `del_${slug}_${idx + 1}`,
      dayLabel: d.dayLabel,
      dateLabel: d.dateLabel,
      localTime: d.localTime,
      title: a.postTitles[idx],
      platform: d.platform,
      platformLabel: d.platformLabel,
      format: d.format,
      deliveryMode: baseDelivery,
      status,
      thumbnail: a.photos[idx],
      thumbnailAlt: a.alts[idx],
      headlineOverlay: a.headlines[idx],
      holdReason,
      holdDeadline,
      holdFallback,
      failureReason,
      liveUrl: status === 'sent_confirmed' ? `https://${BRANDS[slug].website}/posts/${idx + 1}` : undefined,
      canMove: status === 'scheduled' || status === 'ready_to_share' || status === 'needs_review',
      nextAvailableSlot: idx < 5 ? `${days[idx + 1].dayLabel} ${days[idx + 1].dateLabel}, 5:00 pm` : 'Mon 21 Dec, 11:00 am',
    }
  })
}

export function getHomeData(slug: BusinessSlug, state: SampleState): Omit<
  HomeScreenProps,
  | 'onAskAbout' | 'onOpenPost' | 'onOpenWeek' | 'onOpenConnectors' | 'onDoneTask'
  | 'onSkipTask' | 'onUndo' | 'onMakeMoreLikeThis' | 'onAddExperiment'
  | 'onCompetitorAction' | 'onConnectorAction' | 'onRetryJob' | 'onToggleAgent'
  | 'onSendMessage' | 'onPause' | 'onResume' | 'onShareNow' | 'onMovePost'
> {
  const brand = BRANDS[slug]
  const a = BUSINESS_ASSETS[slug]
  const posts = buildSchedule(slug, state)

  const whatsNext: WhatsNextData =
    state === 'paused'
      ? {
          mode: 'paused',
          title: 'Posting is paused until 22 Dec',
          dateTime: 'Paused on 12 Dec · 6 scheduled posts held',
          channelLabel: 'All channels',
          deliveryModeLabel: 'Held cleanly — nothing will send',
          detail: 'Evergreen posts will slide to the next open slot when you resume. You can review any dated offer first.',
          thumbnail: a.photos[0],
          thumbnailAlt: a.alts[0],
          actionLabel: 'Resume posting',
          secondaryActionLabel: 'Keep paused',
        }
      : state === 'failed'
        ? {
            mode: 'failed',
            postId: posts[1].id,
            title: posts[1].title,
            dateTime: `${posts[1].dayLabel} ${posts[1].dateLabel} · ${posts[1].localTime}`,
            channelLabel: posts[1].platformLabel,
            deliveryModeLabel: 'Publish failed — needs Fix or Share',
            detail: 'Google Business Profile asked to sign in again before we could publish. Your post and photo are ready.',
            thumbnail: posts[1].thumbnail,
            thumbnailAlt: posts[1].thumbnailAlt,
            actionLabel: 'Fix connection',
            secondaryActionLabel: 'Share it yourself now',
            holdOrFailureReason: posts[1].failureReason,
          }
        : state === 'held'
          ? {
              mode: 'held',
              postId: posts[2].id,
              title: posts[2].title,
              dateTime: `${posts[2].dayLabel} ${posts[2].dateLabel} · ${posts[2].localTime}`,
              channelLabel: posts[2].platformLabel,
              deliveryModeLabel: 'Held for one confirmation',
              detail: posts[2].holdReason ?? 'Waiting on a quick check.',
              thumbnail: posts[2].thumbnail,
              thumbnailAlt: posts[2].thumbnailAlt,
              actionLabel: 'Review held post',
              secondaryActionLabel: 'Open post detail',
              holdOrFailureReason: `${posts[2].holdDeadline} · ${posts[2].holdFallback}`,
            }
          : state === 'first_week'
            ? {
                mode: 'preparing',
                postId: posts[0].id,
                title: posts[0].title,
                dateTime: `${posts[0].dayLabel} ${posts[0].dateLabel} · ${posts[0].localTime}`,
                channelLabel: posts[0].platformLabel,
                deliveryModeLabel: 'Ready to share — first post of the month',
                detail: 'Your first post is designed and ready for one-tap sharing. Nothing goes out without your say-so.',
                thumbnail: posts[0].thumbnail,
                thumbnailAlt: posts[0].thumbnailAlt,
                actionLabel: 'Share now',
                secondaryActionLabel: 'Inspect post',
              }
            : {
                mode: 'post',
                postId: posts[4].id,
                title: posts[4].title,
                dateTime: `${posts[4].dayLabel} ${posts[4].dateLabel} · ${posts[4].localTime}`,
                channelLabel: posts[4].platformLabel,
                deliveryModeLabel: 'Ready to share via WhatsApp Status',
                detail: 'Image and caption are packed for one-tap sharing. Tuesday and Thursday posts are already scheduled.',
                thumbnail: posts[4].thumbnail,
                thumbnailAlt: posts[4].thumbnailAlt,
                actionLabel: 'Share now',
                secondaryActionLabel: 'Open post',
              }

  const metrics: MetricCardData[] =
    state === 'first_week'
      ? [
          {
            ...a.metricsBase[0],
            value: '—',
            rawValue: null,
            trend: 'Waiting for first 7 days',
            trendDirection: 'pending',
            meaning: 'Your first week of posts is just starting. Real reach numbers arrive 48 hours after your first post goes out.',
            blancTake: 'Share Monday’s post so we have a clean starting week to measure against.',
            missingReason: 'No posts published through BLANC yet.',
            unavailable: true,
          },
          {
            ...a.metricsBase[1],
            value: '—',
            rawValue: null,
            trend: 'First check on 18 Dec',
            trendDirection: 'pending',
            meaning: 'We’ll track saves automatically once two posts have been live for 48 hours.',
            blancTake: 'Nothing to fix here—just keep the first week moving.',
            missingReason: 'Needs at least two published posts.',
            unavailable: true,
          },
          {
            ...a.metricsBase[3],
            trend: 'Starting baseline',
            trendDirection: 'flat',
            meaning: 'This is your public Google baseline before our first month starts.',
            blancTake: 'We will compare new reviews against this number at month end.',
          },
        ]
      : state === 'failed'
        ? a.metricsBase.map((m, idx) =>
            idx === 3
              ? {
                  ...m,
                  trend: 'Last confirmed 09 Dec',
                  trendDirection: 'pending',
                  meaning: 'Google Business Profile disconnected on 10 Dec. Showing your last confirmed rating until reconnected.',
                  missingReason: 'Google Business Profile token expired.',
                  connectActionLabel: 'Reconnect Google profile',
                  unavailable: true,
                }
              : m,
          )
        : a.metricsBase

  const topPost: PerformancePostSummary =
    state === 'first_week'
      ? {
          id: `${slug}_top`,
          postId: posts[0].id,
          title: 'Too early to call a top post',
          publishedAt: 'First check 18 Dec',
          platformLabel: 'Instagram',
          thumbnail: a.photos[0],
          thumbnailAlt: a.alts[0],
          metricLabel: 'Comparable posts',
          metricValue: '0 of 3 live',
          comparisonNote: 'Needs at least 3 live posts in the same format to compare fairly.',
          reason: 'Once three posts have been out for 48 hours, BLANC will highlight what worked best and why.',
          source: 'Instagram Insights · next check 18 Dec',
          insufficientData: true,
          whenComparable: 'After Friday 18 Dec (3 live posts)',
        }
      : {
          id: `${slug}_top`,
          postId: posts[1].id,
          title: a.postTitles[1],
          publishedAt: '05 Dec 2026',
          platformLabel: 'Instagram Reel',
          thumbnail: a.photos[1],
          thumbnailAlt: a.alts[1],
          metricLabel: 'Saves & plays',
          metricValue: slug === 'grey-soul' ? '64 saves · 1,480 plays' : slug === 'northline' ? '41 saves · 690 plays' : '58 saves · 1,210 plays',
          comparisonNote: '2.1× your 30-day average',
          reason: a.topReason,
          source: 'Instagram Insights · 12 Dec 2026',
        }

  const quietestPost: PerformancePostSummary =
    state === 'first_week'
      ? {
          id: `${slug}_quiet`,
          postId: posts[2].id,
          title: 'No quietest post yet',
          publishedAt: 'First check 18 Dec',
          platformLabel: 'Instagram',
          thumbnail: a.photos[5],
          thumbnailAlt: a.alts[5],
          metricLabel: 'Comparison status',
          metricValue: 'Building baseline',
          comparisonNote: 'We never judge a single post in isolation.',
          reason: 'After three posts are measured, we’ll pair a calm lesson with one small experiment for next month.',
          source: 'Analyst · scheduled 18 Dec',
          insufficientData: true,
          whenComparable: 'After Friday 18 Dec',
        }
      : {
          id: `${slug}_quiet`,
          postId: posts[5].id,
          title: a.postTitles[5],
          publishedAt: '02 Dec 2026',
          platformLabel: 'Instagram Feed',
          thumbnail: a.photos[5],
          thumbnailAlt: a.alts[5],
          metricLabel: 'Saves & replies',
          metricValue: slug === 'grey-soul' ? '6 saves · 240 reach' : slug === 'northline' ? '4 saves · 180 reach' : '9 saves · 310 reach',
          comparisonNote: '45% below your 30-day median',
          reason: a.quietReason,
          source: 'Instagram Insights · 12 Dec 2026',
        }

  const tasks: OwnerTaskItem[] =
    state === 'quiet'
      ? []
      : state === 'failed'
        ? [
            {
              id: `${slug}_task_fix_gbp`,
              priority: 1,
              title: 'Reconnect Google Business Profile',
              unlocks: 'Unlocks Tuesday’s photo update and live review count on Home.',
              kind: 'fix',
              role: 'Analyst',
              deadline: 'Before Tue 15 Dec, 10:30 am',
              safeDefault: 'If not fixed in time, Tuesday’s post switches to Ready to share.',
              targetId: 'conn_gbp',
              canSkip: true,
              doneLabel: 'Reconnected',
            },
            {
              id: `${slug}_task_share_wa`,
              priority: 2,
              title: `Share Friday’s WhatsApp Status (“${a.postTitles[4]}”)`,
              unlocks: 'Reaches your regulars before the 4 pm cutoff.',
              kind: 'share',
              role: 'Writer',
              deadline: 'Fri 18 Dec, 4:00 pm',
              safeDefault: 'Marks Not shared at end of day so nothing stalls.',
              targetId: posts[4].id,
              canSkip: true,
              doneLabel: 'Marked shared',
            },
          ]
        : state === 'held'
          ? [
              {
                id: `${slug}_task_held_price`,
                priority: 1,
                title: `Confirm the price on “${a.postTitles[2]}”`,
                unlocks: 'Releases Wednesday’s held carousel into the schedule.',
                kind: 'confirm',
                role: 'Writer',
                deadline: '15 Dec, 12:30 pm IST',
                safeDefault: 'Swaps in an evergreen review post 24 hours before the slot.',
                targetId: posts[2].id,
                quickAnswers: ['Price is right, release it', 'Take the price out of the post'],
                canSkip: true,
                doneLabel: 'Confirmed & released',
              },
              {
                id: `${slug}_task_hours`,
                priority: 2,
                title: 'Confirm Christmas Day opening hours',
                unlocks: 'Lets Designer finish the 24 Dec holiday notice cleanly.',
                kind: 'answer',
                role: 'Strategist',
                deadline: '18 Dec, 6:00 pm IST',
                safeDefault: 'Leaves hours off the holiday post until confirmed.',
                targetId: 'kit_calendar',
                quickAnswers: ['Closed 25 Dec', 'Open morning only (9 am – 2 pm)'],
                canSkip: true,
                doneLabel: 'Hours saved',
              },
            ]
          : state === 'first_week'
            ? [
                {
                  id: `${slug}_task_first_share`,
                  priority: 1,
                  title: `Share your first post: “${a.postTitles[0]}”`,
                  unlocks: 'Starts your 30-day numbers so Analyst can compare formats.',
                  kind: 'share',
                  role: 'Designer',
                  deadline: 'Mon 14 Dec, end of day',
                  safeDefault: 'Waits for you—nothing publishes automatically yet.',
                  targetId: posts[0].id,
                  canSkip: true,
                  doneLabel: 'Marked shared',
                },
                {
                  id: `${slug}_task_kit_prod`,
                  priority: 2,
                  title: `Confirm photo for ${a.products[2].name}`,
                  unlocks: 'Lets Designer reuse the real product shot in Week 2.',
                  kind: 'confirm',
                  role: 'Designer',
                  targetId: a.products[2].id,
                  quickAnswers: ['Photo looks right', 'I’ll upload a sharper one'],
                  canSkip: true,
                  doneLabel: 'Product photo confirmed',
                },
              ]
            : state === 'paused'
              ? [
                  {
                    id: `${slug}_task_resume_check`,
                    priority: 1,
                    title: 'Confirm when you want posting to resume',
                    unlocks: 'Re-slots your 5 evergreen posts cleanly without double posting.',
                    kind: 'confirm',
                    role: 'Strategist',
                    targetId: 'pause_control',
                    quickAnswers: ['Keep paused until 22 Dec', 'Resume today'],
                    canSkip: false,
                    doneLabel: 'Resume preference saved',
                  },
                ]
              : [
                  {
                    id: `${slug}_task_wa_status`,
                    priority: 1,
                    title: `Share Friday’s WhatsApp Status (“${a.postTitles[4]}”)`,
                    unlocks: 'Sends your weekly reminder to regulars before 4 pm.',
                    kind: 'share',
                    role: 'Writer',
                    deadline: 'Fri 18 Dec, 4:00 pm IST',
                    safeDefault: 'Marks Not shared at end of Friday.',
                    targetId: posts[4].id,
                    canSkip: true,
                    doneLabel: 'Marked shared',
                  },
                  {
                    id: `${slug}_task_hours`,
                    priority: 2,
                    title: 'Are your hours changing on 25 Dec?',
                    unlocks: 'Lets Designer finish next week’s holiday post with exact times.',
                    kind: 'answer',
                    role: 'Strategist',
                    deadline: '17 Dec, 6:00 pm IST',
                    safeDefault: 'Leaves specific hours off the holiday card.',
                    targetId: 'kit_calendar',
                    quickAnswers: ['Closed all day', 'Open 9 am – 2 pm', 'Regular hours'],
                    canSkip: true,
                    doneLabel: 'Hours updated in Brand Kit',
                  },
                  {
                    id: `${slug}_task_product_confirm`,
                    priority: 3,
                    title: `Check price & photo for ${a.products[2].name}`,
                    unlocks: 'Clears Saturday’s post for the Week 2 batch.',
                    kind: 'confirm',
                    role: 'Designer',
                    deadline: '18 Dec, 12:00 pm IST',
                    safeDefault: 'Keeps the current confirmed product in Saturday’s slot.',
                    targetId: a.products[2].id,
                    quickAnswers: ['Looks right', 'Price changed'],
                    canSkip: true,
                    doneLabel: 'Confirmed in Brand Kit',
                  },
                ]

  const connectorsData = getConnectorsData(slug, state).connectors
  const connectors = connectorsData.slice(0, 5)

  const competitor: CompetitorHighlight =
    state === 'quiet'
      ? {
          id: `${slug}_comp_quiet`,
          rivalName: a.competitorName,
          platformLabel: 'Instagram & Google',
          observedAt: 'Checked 12 Dec 2026',
          exampleTitle: 'Nothing worth reacting to this week',
          finding: 'Watched rivals posted routine menu reminders with no new offers or format changes.',
          blancTake: 'Stay on your approved plan—no need to react when nothing shifts.',
          sourceLabel: 'Competitor watch · 2 verified profiles',
          isQuiet: true,
          checkedChannels: ['Instagram', 'Google Business Profile'],
          nextCheck: 'Thu 17 Dec, 09:00 IST',
        }
      : {
          id: `${slug}_comp_1`,
          rivalName: a.competitorName,
          platformLabel: 'Instagram Reel',
          observedAt: '10 Dec 2026',
          exampleTitle: a.competitorExample,
          finding: a.competitorFinding,
          blancTake: a.competitorTake,
          signal: '1,840 views · 24 comments in 3 days',
          deadline: 'Decide by Wed 16 Dec, 6:00 pm IST while timely',
          sourceLabel: `${a.competitorName} public Instagram · 10 Dec`,
          thumbnail: a.photos[3],
          thumbnailAlt: a.alts[3],
        }

  const teamActivity: TeamActivityItem[] = [
    {
      id: `${slug}_act_1`,
      role: 'Analyst',
      action: state === 'failed'
        ? 'Could not refresh Google Business Profile (token expired)'
        : 'Refreshed 30-day numbers across connected channels',
      outputLabel: state === 'failed' ? 'Reconnect Google profile' : 'Last 30 days summary',
      outputId: 'metrics',
      completedAt: 'Today, 08:30 am',
      nextRun: 'Tomorrow, 08:30 am',
      failed: state === 'failed',
      failureDetail: state === 'failed' ? 'Retry after reconnecting Google Business Profile.' : undefined,
    },
    {
      id: `${slug}_act_2`,
      role: 'Designer',
      action: `Prepared finished previews for ${a.postTitles[2]} and ${a.postTitles[4]}`,
      outputLabel: 'Open finished post',
      outputId: posts[2].id,
      completedAt: 'Yesterday, 04:15 pm',
      nextRun: 'Next design pass: 16 Dec',
    },
    {
      id: `${slug}_act_3`,
      role: 'Writer',
      action: 'Checked all 7 captions against your Brand Kit voice and guardrails',
      outputLabel: 'View this week',
      outputId: 'week',
      completedAt: 'Yesterday, 02:40 pm',
      nextRun: 'Before next month session',
    },
    {
      id: `${slug}_act_4`,
      role: 'Competitor watch',
      action: state === 'quiet' ? 'Scanned 2 watched rivals — no material moves' : `Spotted ${a.competitorName}’s new offer post`,
      outputLabel: 'See competitor take',
      outputId: competitor.id,
      completedAt: '11 Dec, 09:00 am',
      nextRun: '17 Dec, 09:00 am',
    },
  ]

  const agents: AgentControlItem[] = [
    { id: 'ag_strategist', role: 'Strategist', jobKey: 'autonomous_plan', summary: 'Plans the month, themes, and weekly adjustments.', cadence: 'Monthly + weekly check', lastOutput: 'Built December’s 7-day cadence.', optional: false, enabled: true, constraintNote: 'Required for planning' },
    { id: 'ag_writer', role: 'Writer', jobKey: 'copy_narrative', summary: 'Writes captions and checks every line against your Brand Kit.', cadence: 'Whenever posts are drafted', lastOutput: 'Checked all 7 captions for this week.', optional: false, enabled: true, constraintNote: 'Required for copy' },
    { id: 'ag_designer', role: 'Designer', jobKey: 'art_director', summary: 'Prepares finished platform layouts using your real product photos.', cadence: 'Whenever artwork is needed', lastOutput: `Rendered ${a.postTitles[2]}.`, optional: false, enabled: true, constraintNote: 'Required for previews' },
    { id: 'ag_trend', role: 'Trend scout', jobKey: 'moments', summary: 'Watches local dates and seasonal moments worth planning around.', cadence: 'Daily sweep', lastOutput: 'Flagged 24 Dec holiday cutoff.', optional: true, enabled: true },
    { id: 'ag_competitor', role: 'Competitor watch', jobKey: 'competitors', summary: 'Checks your confirmed rivals once a week for useful ideas.', cadence: 'Weekly check', lastOutput: state === 'quiet' ? 'Confirmed quiet week.' : `Flagged ${a.competitorName}.`, optional: true, enabled: true },
    { id: 'ag_analyst', role: 'Analyst', jobKey: 'refresh-metrics', summary: 'Refreshes numbers and prepares your 1-minute weekly note.', cadence: 'Daily refresh', lastOutput: 'Updated 30-day totals at 8:30 am.', optional: true, enabled: true },
  ]

  const pauseState: PauseState = {
    isPaused: state === 'paused',
    pausedUntil: state === 'paused' ? '22 Dec 2026' : undefined,
    reason: state === 'paused' ? 'Owner paused delivery while out of town.' : undefined,
    heldCount: state === 'paused' ? 6 : 0,
    heldTitles: state === 'paused' ? posts.slice(1).map((p) => p.title) : [],
    resumePreview: 'Resuming moves 4 evergreen posts to the next open slots this month, shelves 1 expired weekend reminder, and asks you to re-check 1 price post.',
    lastConfirmedAt: '12 Dec 2026, 08:35 IST',
    failedSync: state === 'failed',
  }

  return {
    brand,
    whatsNext,
    schedule: {
      weekRange: '14 – 20 Dec 2026',
      lastChecked: state === 'failed' ? 'Last confirmed 11 Dec, 06:00 pm IST' : 'Checked today, 08:30 am IST',
      failedToRefresh: state === 'failed',
      posts,
    },
    last30Days: {
      periodLabel: state === 'first_week' ? 'Week 1 starting baseline' : 'Last 30 days · 12 Nov – 11 Dec',
      stageNote: state === 'first_week'
        ? 'Showing starting baselines until your first three posts are measured.'
        : 'Every number shows where it came from and when it was checked.',
      views: ['All channels', 'Instagram', 'WhatsApp & Google'],
      activeView: 'All channels',
      metrics,
      sourceDelayed: state === 'failed',
      delayedDetail: state === 'failed'
        ? 'Google Business Profile couldn’t refresh today. Last confirmed numbers are kept below.'
        : undefined,
    },
    topPost,
    quietestPost,
    tasks,
    connectors,
    competitor,
    teamActivity,
    agents,
    chat: {
      turns: [
        {
          id: `${slug}_turn_1`,
          actor: 'blanc',
          role: 'Strategist',
          body: state === 'quiet'
            ? 'Morning. Everything for this week is on track and there is nothing urgent for you to decide.'
            : state === 'failed'
              ? 'Morning. Google Business Profile asked to reconnect before Tuesday’s post. Everything else is ready.'
              : state === 'paused'
                ? 'Posting is paused until 22 Dec. Nothing will go out until you resume.'
                : `Morning. Your week for ${brand.name} is lined up—click “Ask about this” on any section to talk about a specific item.`,
          timestamp: '08:30 am',
        },
      ],
      openPoints: tasks.slice(0, 2).map((t) => ({
        id: t.id,
        prompt: t.title,
        role: t.role,
        unlocks: t.unlocks,
      })),
      sendFailed: state === 'failed',
    },
    pauseState,
  }
}

export function getBrandKitData(slug: BusinessSlug, state: SampleState): Omit<
  BrandKitScreenProps,
  | 'onSelectSection' | 'onAddItem' | 'onEditItem' | 'onRemoveItem'
  | 'onReviewDecision' | 'onFinishReview' | 'onUndoRule' | 'onProductAction' | 'onAskAbout'
> {
  const brand = BRANDS[slug]
  const a = BUSINESS_ASSETS[slug]
  const isFirstWeek = state === 'first_week'

  const sections: KitSection[] = [
    {
      id: 'facts',
      number: 1,
      title: 'Facts',
      summary: 'Verified products, prices, hours, delivery rules and claims BLANC can stand behind.',
      status: state === 'held' ? 'needs_review' : 'ready',
      checkedCount: state === 'held' ? 2 : 3,
      totalCount: 3,
      emptyQuestion: 'What are your core products, current prices, and opening hours?',
      items: a.kitFacts.map((f, i) => ({
        id: `${slug}_fact_${i + 1}`,
        title: f.title,
        guidance: f.guidance,
        needsReview: state === 'held' && i === 0,
        reviewPrompt: state === 'held' && i === 0 ? 'Confirm this price matches today’s counter menu before Wednesday’s post.' : undefined,
        affectedPosts: i === 0 ? [a.postTitles[0], a.postTitles[2]] : undefined,
        evidence: {
          origin: f.source,
          excerpt: f.excerpt,
          sourceUrl: `https://${brand.website}`,
          observedDate: f.date,
          confidence: state === 'held' && i === 0 ? 'Needs check' : 'High',
          confirmed: !(state === 'held' && i === 0),
          confirmedBy: state === 'held' && i === 0 ? undefined : 'Owner',
          confirmedAt: state === 'held' && i === 0 ? undefined : f.date,
          history: [`Verified from ${f.source} on ${f.date}`],
        },
      })),
    },
    {
      id: 'customers',
      number: 2,
      title: 'Customers',
      summary: 'Short portraits of who buys from you, what brings them in, and what makes them hesitate.',
      status: 'ready',
      checkedCount: 2,
      totalCount: 2,
      emptyQuestion: 'Who buys from you most weeks, and what question do they ask first?',
      items: a.kitCustomers.map((c, i) => ({
        id: `${slug}_cust_${i + 1}`,
        title: c.title,
        guidance: c.guidance,
        evidence: {
          origin: c.source,
          excerpt: c.excerpt,
          observedDate: c.date,
          confidence: 'High',
          confirmed: true,
          confirmedBy: 'Owner',
          confirmedAt: '10 Dec 2026',
        },
      })),
    },
    {
      id: 'why_us',
      number: 3,
      title: 'Why us',
      summary: 'Real alternatives nearby and the provable reason customers choose you instead.',
      status: 'ready',
      checkedCount: 2,
      totalCount: 2,
      emptyQuestion: 'What do customers tell you made them pick you over nearby options?',
      items: a.kitWhyUs.map((w, i) => ({
        id: `${slug}_why_${i + 1}`,
        title: w.title,
        guidance: w.guidance,
        evidence: {
          origin: w.source,
          excerpt: w.excerpt,
          observedDate: w.date,
          confidence: 'High',
          confirmed: true,
          confirmedBy: 'Owner',
          confirmedAt: '10 Dec 2026',
        },
      })),
    },
    {
      id: 'voice',
      number: 4,
      title: 'Voice',
      summary: 'How BLANC writes in your tone—everyday words to use, clichés to drop, and real caption examples.',
      status: 'ready',
      checkedCount: 2,
      totalCount: 2,
      emptyQuestion: 'Write one sentence the way you would tell a regular what is new today.',
      items: [
        {
          id: `${slug}_voice_1`,
          title: 'Lead with the real item, price or time',
          guidance: 'Open with what is actually available today and one clear next step. Keep WhatsApp Status plain text without hashtags.',
          goodExample: a.voiceGood,
          badExample: a.voiceBad,
          evidence: {
            origin: 'Owner voice review',
            excerpt: 'Write the way we talk to customers at the counter—plain, helpful, zero hype.',
            observedDate: '09 Dec 2026',
            confidence: 'High',
            confirmed: true,
            confirmedBy: 'Owner',
            confirmedAt: '09 Dec 2026',
          },
        },
        {
          id: `${slug}_voice_2`,
          title: 'Language mix & punctuation',
          guidance: 'Indian English first with local place names and ₹ pricing. Cap Instagram hashtags at 3 useful local tags; max 1 emoji.',
          evidence: {
            origin: 'Published captions review',
            excerpt: 'English first, crisp ₹ formatting, no strings of fire emojis.',
            observedDate: '09 Dec 2026',
            confidence: 'High',
            confirmed: true,
          },
        },
      ],
    },
    {
      id: 'look',
      number: 5,
      title: 'Look',
      summary: 'Your logo, colour jobs, typography, photo direction and visual boundaries.',
      status: 'ready',
      checkedCount: 2,
      totalCount: 2,
      emptyQuestion: 'Which 2 or 3 real photos best show the light and mood of your business?',
      items: [
        {
          id: `${slug}_look_1`,
          title: 'Real daylight & true product colour',
          guidance: 'Use real workshop, studio or counter photos in natural light. Keep product labels untouched and readable.',
          evidence: {
            origin: 'Owner photo picks',
            excerpt: 'Warm natural light, clean surface, never fake studio gloss.',
            observedDate: '10 Dec 2026',
            confidence: 'High',
            confirmed: true,
          },
        },
        {
          id: `${slug}_look_2`,
          title: 'Visual guardrails',
          guidance: 'Never cover the product face with heavy text banners. Keep headlines in the margin or a clean strip.',
          evidence: {
            origin: 'Owner look board',
            excerpt: 'Keep the product clear; put the price on one crisp strip.',
            observedDate: '10 Dec 2026',
            confidence: 'High',
            confirmed: true,
          },
        },
      ],
    },
    {
      id: 'gold_examples',
      number: 6,
      title: 'Gold examples',
      summary: 'Real brand and competitor posts that worked, with the exact reason to repeat them.',
      status: isFirstWeek ? 'empty' : 'ready',
      checkedCount: isFirstWeek ? 0 : 2,
      totalCount: isFirstWeek ? 0 : 2,
      emptyQuestion: 'Which past post (yours or another shop’s) feels closest to what you want BLANC to make?',
      items: isFirstWeek
        ? []
        : [
            {
              id: `${slug}_gold_1`,
              title: `Our top post · ${a.postTitles[1]}`,
              guidance: a.topReason,
              metaTag: 'Brand post · High saves',
              evidence: {
                origin: 'Published result',
                excerpt: `05 Dec 2026 · 2.1× 30-day average saves.`,
                observedDate: '12 Dec 2026',
                confidence: 'High',
                confirmed: true,
              },
            },
            {
              id: `${slug}_gold_2`,
              title: `Watched rival · ${a.competitorName}`,
              guidance: a.competitorTake,
              metaTag: 'Competitor reference',
              evidence: {
                origin: 'Competitor watch',
                excerpt: a.competitorFinding,
                observedDate: '10 Dec 2026',
                confidence: 'Medium',
                confirmed: false,
              },
            },
          ],
    },
    {
      id: 'archetypes',
      number: 7,
      title: 'Post archetypes',
      summary: 'Repeatable post formats tied to specific customer moments.',
      status: 'ready',
      checkedCount: 2,
      totalCount: 2,
      emptyQuestion: 'What is one recurring weekly story you always want customers to see?',
      items: [
        {
          id: `${slug}_arch_1`,
          title: 'Practical how-to or care check',
          guidance: '3-slide carousel or 6-second reel answering one real customer question, ending with exact price and next step.',
          metaTag: 'Instagram Reel / Carousel',
          evidence: {
            origin: 'Strategist pattern',
            excerpt: 'Drives bookmarks and WhatsApp forwards among first-time buyers.',
            observedDate: '10 Dec 2026',
            confidence: 'High',
            confirmed: true,
          },
        },
        {
          id: `${slug}_arch_2`,
          title: 'Friday afternoon cutoff reminder',
          guidance: 'Single crisp photo with one cutoff time and a reply prompt for regulars.',
          metaTag: 'WhatsApp Status',
          evidence: {
            origin: 'Owner workflow',
            excerpt: 'Sent Fridays at 3:30 pm before weekend demand.',
            observedDate: '11 Dec 2026',
            confidence: 'High',
            confirmed: true,
          },
        },
      ],
    },
    {
      id: 'calendar',
      number: 8,
      title: 'Calendar',
      summary: 'Local milestones, weekly posting rhythm, channels, and format mix.',
      status: 'ready',
      checkedCount: 2,
      totalCount: 2,
      emptyQuestion: 'Which local dates, closures, or launches should BLANC plan around this month?',
      items: [
        {
          id: `${slug}_cal_1`,
          title: 'Agreed posting rhythm',
          guidance: '4 Instagram placements, 1 Google Business Profile photo, 1 Facebook mirror, and 1 WhatsApp Status handoff per week.',
          evidence: {
            origin: 'Agreed posting plan',
            excerpt: '7 weekly slots · 40% photo, 30% reel, 30% carousel/status.',
            observedDate: '01 Dec 2026',
            confidence: 'High',
            confirmed: true,
          },
        },
        {
          id: `${slug}_cal_2`,
          title: 'Key December dates',
          guidance: a.calendarDates.join(' · '),
          evidence: {
            origin: 'Owner calendar input',
            excerpt: a.calendarDates[0],
            observedDate: '10 Dec 2026',
            confidence: 'High',
            confirmed: true,
          },
        },
      ],
    },
    {
      id: 'guardrails',
      number: 9,
      title: 'Guardrails',
      summary: 'Do and don’t lines on consent, claims, prices, competitors and banned words—all editable here.',
      status: 'ready',
      checkedCount: a.guardrails.length,
      totalCount: a.guardrails.length,
      emptyQuestion: 'What should BLANC never claim, discount, or show in your marketing?',
      items: a.guardrails.map((g, i) => ({
        id: `${slug}_guard_${i + 1}`,
        title: g.title,
        guidance: g.guidance,
        evidence: {
          origin: g.source,
          excerpt: g.excerpt,
          observedDate: '10 Dec 2026',
          confidence: 'High',
          confirmed: true,
          confirmedBy: 'Owner',
          confirmedAt: '10 Dec 2026',
        },
      })),
    },
    {
      id: 'learned',
      number: 10,
      title: 'Learned from your edits',
      summary: 'Rules BLANC learned from your real caption edits and rejections—each reversible with Undo.',
      status: isFirstWeek ? 'empty' : 'ready',
      checkedCount: isFirstWeek ? 0 : 1,
      totalCount: isFirstWeek ? 0 : 1,
      emptyQuestion: 'When you edit your first draft caption, BLANC will ask if it should become a rule here.',
      items: isFirstWeek
        ? []
        : [
            {
              id: `${slug}_learned_1`,
              title: 'Put the price once on the picture, keep caption focused on timing',
              guidance: 'Applied after you removed the repeated price line from Friday’s pickup reminder.',
              beforeText: `Available today for ${a.products[0].priceFormatted}. Reply before 4 pm to reserve yours.`,
              afterText: 'Fresh batch is ready. Reply before 4 pm and we’ll keep yours aside.',
              ruleStatus: 'active',
              affectedPosts: [a.postTitles[4], a.postTitles[6]],
              evidence: {
                origin: 'Owner caption edit',
                excerpt: '“The price is already clear on the picture—use the caption to tell people the cutoff.”',
                observedDate: '08 Dec 2026',
                confidence: 'High',
                confirmed: true,
                confirmedBy: 'Owner',
                confirmedAt: '09 Dec 2026',
              },
            },
          ],
    },
  ]

  return {
    brand,
    kitStatus: {
      ready: state !== 'held' && state !== 'first_week',
      version: isFirstWeek ? 'v1 · Initial review' : 'v4 · Ready',
      reviewedCount: state === 'held' ? 7 : isFirstWeek ? 5 : 8,
      totalReviewCount: 8,
      lastUpdated: '12 Dec 2026, 08:20 IST',
      pendingImpactNote: state === 'held'
        ? '1 unconfirmed price fact is holding Wednesday’s carousel.'
        : 'Edits here automatically recheck upcoming posts before they go out.',
      saveError: state === 'failed'
        ? 'Last background sync failed to reach the draft checker. Your edits are still saved safely in this browser.'
        : undefined,
    },
    sections,
    products: a.products,
    voiceSpec: {
      traits: a.voiceTraits,
      languageMix: 'Indian English first · ₹ pricing · Local neighbourhood references',
      useWords: a.voiceUse,
      avoidWords: a.voiceAvoid,
    },
    lookSpec: {
      displayFont: 'Funnel Display 700',
      bodyFont: 'Funnel Sans 400 / 700',
      photoApproach: 'Real counter, product, or studio daylight photos with unedited labels.',
      swatches: [
        { name: 'Primary mark', hex: brand.brandColors.primary, job: 'Headlines & wordmark' },
        { name: 'Warm accent', hex: brand.brandColors.accent, job: 'Price strips & dates' },
        { name: 'Soft surface', hex: brand.brandColors.surface, job: 'Quote & info panels' },
      ],
    },
  }
}

export function getWeekData(slug: BusinessSlug, state: SampleState): Omit<
  WeekScreenProps,
  | 'onOpenPost' | 'onMovePost' | 'onSharePost' | 'onMarkNoteRead'
  | 'onDecisionAction' | 'onApplyLessonsBatch' | 'onSkipLessonsBatch'
  | 'onUndoLesson' | 'onReviseGoal' | 'onAskAbout'
> {
  const brand = BRANDS[slug]
  const a = BUSINESS_ASSETS[slug]
  const days = buildSchedule(slug, state)

  const weeklyNote: WeeklyNoteData =
    state === 'quiet'
      ? {
          id: `${slug}_note_quiet`,
          weekRange: '14 – 20 Dec 2026',
          dateLabel: '12 Dec 2026',
          isQuiet: true,
          headline: 'A steady, quiet week — nothing needs changing.',
          summary: `Your two scheduled posts went out cleanly and engagement held steady. Competitor watch saw no local moves worth answering, so we are keeping next week’s approved plan as is.`,
          credits: ['Analyst', 'Competitor watch'],
          evidencePoints: [
            { id: 'ev1', label: a.metricsBase[0].label, value: a.metricsBase[0].value, source: a.metricsBase[0].source },
            { id: 'ev2', label: a.metricsBase[1].label, value: a.metricsBase[1].value, source: a.metricsBase[1].source },
          ],
          read: false,
          nextCheckLabel: 'Next weekly note: Sat 19 Dec, 08:30 IST',
        }
      : {
          id: `${slug}_note_main`,
          weekRange: '14 – 20 Dec 2026',
          dateLabel: '12 Dec 2026',
          isQuiet: false,
          headline: state === 'first_week'
            ? 'Your first week is lined up and ready to start.'
            : state === 'failed'
              ? 'Strong week on Instagram; Google profile needs a quick reconnect.'
              : 'Practical how-to posts drove twice your usual saves this week.',
          summary: state === 'first_week'
            ? 'Your first 7-day cadence is built from your Brand Kit. Share Monday’s post first so Analyst can collect your real starting numbers.'
            : `${a.topReason} ${a.competitorName} also ran a new offer post, and we drafted one optional response below.`,
          credits: ['Analyst', 'Strategist', 'Competitor watch'],
          evidencePoints: [
            { id: 'ev1', label: a.metricsBase[0].label, value: state === 'first_week' ? 'Baseline pending' : a.metricsBase[0].value, source: a.metricsBase[0].source },
            { id: 'ev2', label: a.metricsBase[1].label, value: state === 'first_week' ? 'Checks 18 Dec' : a.metricsBase[1].value, source: a.metricsBase[1].source },
            { id: 'ev3', label: 'Competitor watch', value: a.competitorName, source: 'Public Instagram · 10 Dec' },
          ],
          read: false,
          delayedInputsNote: state === 'failed'
            ? 'Google Business Profile numbers could not refresh today (session expired). Next automatic check runs after reconnect.'
            : undefined,
          nextCheckLabel: 'Next weekly note: Sat 19 Dec, 08:30 IST',
        }

  const decision: WeeklyDecisionData | null =
    state === 'quiet'
      ? null
      : {
          id: `${slug}_dec_1`,
          question: state === 'held'
            ? `Release Wednesday’s held post (“${a.postTitles[2]}”) with the current price?`
            : `Swap Thursday’s evergreen slot for our answer to ${a.competitorName}?`,
          proposedAnswer: state === 'held'
            ? `Keep ${a.products[0].priceFormatted} on the visual and publish Wednesday at 12:30 pm.`
            : a.competitorTake,
          reason: state === 'held'
            ? 'Price is verified against your website, but flagged for your quick sign-off.'
            : a.competitorFinding,
          deadline: 'Wed 16 Dec, 6:00 pm IST',
          safeDefault: state === 'held'
            ? 'If you don’t reply by the deadline, BLANC swaps in an evergreen review post.'
            : 'If you don’t reply by the deadline, BLANC keeps your originally approved Thursday post.',
          affectedPostTitle: state === 'held' ? a.postTitles[2] : a.postTitles[3],
        }

  const editLessons: EditLessonCandidate[] =
    state === 'first_week' || state === 'quiet'
      ? []
      : [
          {
            id: `${slug}_lesson_1`,
            postTitle: a.postTitles[4],
            editedAt: '10 Dec 2026',
            before: `Order now before stock runs out! Only ${a.products[0].priceFormatted}.`,
            after: 'Reply on WhatsApp before 4 pm and we’ll keep yours aside.',
            proposedRule: 'Avoid urgency phrases like “before stock runs out”; name the exact cutoff time instead.',
            reason: 'Matches your Voice rule and keeps Friday reminders calm.',
            status: 'pending',
          },
          {
            id: `${slug}_lesson_2`,
            postTitle: a.postTitles[0],
            editedAt: '11 Dec 2026',
            before: 'Drop by our store anytime this week to check out our range.',
            after: `Available at the counter Tue–Sun, starting ${a.products[0].priceFormatted}.`,
            proposedRule: 'Include actual opening days instead of saying “anytime this week”.',
            reason: 'Prevents Monday drop-ins when you are closed.',
            status: 'pending',
          },
        ]

  const resultsAndTargets: GoalTargetProgress = {
    goalName: a.goalName,
    signalLabel: a.signalLabel,
    isProxy: true,
    proxyNote: 'Measures customer interest (saves & replies) rather than cash register sales.',
    startingValue: state === 'first_week' ? 'Starting this week' : slug === 'grey-soul' ? '172 saves · 22 holds' : slug === 'northline' ? '34 booking chats' : '308 store clicks',
    currentValue: state === 'first_week' ? 'Pending first 7 days' : slug === 'grey-soul' ? '214 saves · 31 holds' : slug === 'northline' ? '46 booking chats' : '392 store clicks',
    targetValue: slug === 'grey-soul' ? '240 saves · 35 holds / 30d' : slug === 'northline' ? '50 booking chats / 30d' : '450 store clicks / 30d',
    comparisonPeriod: state === 'first_week' ? 'First comparison ready 18 Dec' : 'Last 30 days vs prior 30 days',
    source: a.metricsBase[0].source,
    pendingReason: state === 'first_week'
      ? 'We will fill in current values once three posts have been live for 48 hours.'
      : state === 'failed'
        ? 'Google review count is paused until you reconnect Google Business Profile.'
        : undefined,
    impactNote: 'Strategist used this trend to add one extra how-to post and keep the Friday WhatsApp cutoff in next month’s plan.',
  }

  return {
    brand,
    weekRange: '14 – 20 Dec 2026',
    isPaused: state === 'paused',
    pausedNotice: state === 'paused'
      ? 'Delivery is paused until 22 Dec. No posts will publish automatically until you resume on Home.'
      : undefined,
    days,
    weeklyNote,
    decision,
    editLessons,
    resultsAndTargets,
  }
}

export function getMonthData(slug: BusinessSlug, state: SampleState): Omit<
  MonthScreenProps,
  | 'onApproveBatch' | 'onUndoApproveBatch' | 'onResolveFlag' | 'onOpenPost'
  | 'onRethinkSubmit' | 'onRethinkDecision' | 'onIdeaAction' | 'onOpenNextMonth' | 'onAskAbout'
> {
  const brand = BRANDS[slug]
  const a = BUSINESS_ASSETS[slug]
  const layouts: Array<MonthPostPreview['layoutStyle']> = ['editorial', 'strip', 'split', 'quote', 'editorial', 'strip']

  const allPosts: MonthPostPreview[] = [0, 1, 2, 3, 4, 5].map((idx) => {
    const flags: ReviewFlagItem[] = []
    if (idx === 0) {
      flags.push({
        id: `${slug}_flag_price`,
        postId: `${slug}_month_${idx + 1}`,
        postTitle: a.postTitles[idx],
        type: 'price',
        label: 'Price check',
        detail: `Shows ${a.products[0].priceFormatted} on the finished graphic.`,
        proofOrConsent: `Matches ${brand.website} on 10 Dec 2026.`,
        status: state === 'quiet' ? 'confirmed' : 'needs_check',
      })
    }
    if (idx === 2) {
      flags.push({
        id: `${slug}_flag_product`,
        postId: `${slug}_month_${idx + 1}`,
        postTitle: a.postTitles[idx],
        type: 'new_product',
        label: 'New product',
        detail: `Features ${a.products[2].name} for the first time this month.`,
        proofOrConsent: 'Uses your confirmed product photo; needs one confirmation on price.',
        status: state === 'held' ? 'left_held' : 'needs_check',
      })
    }
    if (idx === 3) {
      flags.push({
        id: `${slug}_flag_claim`,
        postId: `${slug}_month_${idx + 1}`,
        postTitle: a.postTitles[idx],
        type: 'claim',
        label: 'Claim proof',
        detail: 'Mentions turnaround / care guarantee in the subline.',
        proofOrConsent: 'Backed by your confirmed Brand Kit policy.',
        status: 'needs_check',
      })
    }
    if (idx === 5) {
      flags.push({
        id: `${slug}_flag_face`,
        postId: `${slug}_month_${idx + 1}`,
        postTitle: a.postTitles[idx],
        type: 'face',
        label: 'Person / face consent',
        detail: 'Shows a staff member’s hands and side profile at the counter.',
        proofOrConsent: state === 'held' ? 'Consent not logged yet — post held until confirmed.' : 'Staff consent logged on 08 Dec.',
        status: state === 'held' ? 'left_held' : 'needs_check',
      })
    }

    const isHeld = (state === 'held' && (idx === 2 || idx === 5)) || (state === 'failed' && idx === 1)
    return {
      id: `${slug}_month_${idx + 1}`,
      deliveryId: `del_month_${slug}_${idx + 1}`,
      dateLabel: `${14 + idx * 3} Dec`,
      dayLabel: ['Mon', 'Thu', 'Sun', 'Wed', 'Sat', 'Tue'][idx],
      localTime: ['10:30 am', '11:00 am', '12:30 pm', '4:00 pm', '3:30 pm', '9:30 am'][idx],
      weekNumber: idx < 3 ? 1 : 2,
      title: a.postTitles[idx],
      platform: idx === 4 ? 'whatsapp' : idx === 1 ? 'google_business' : 'instagram',
      platformLabel: idx === 4 ? 'WhatsApp Status' : idx === 1 ? 'Google Business Profile' : 'Instagram',
      format: ['Reel', 'Photo update', 'Carousel', 'Feed post', 'Status handoff', 'Story'][idx],
      deliveryMode: idx === 1 ? 'auto_publish' : 'ready_to_share',
      status: state === 'paused' ? 'held' : isHeld ? 'held' : state === 'quiet' ? 'scheduled' : 'needs_review',
      thumbnail: a.photos[idx],
      thumbnailAlt: a.alts[idx],
      headline: a.headlines[idx],
      subline: a.sublines[idx],
      caption: a.captions[idx],
      flags,
      holdReason: state === 'failed' && idx === 1
        ? 'Picture check needed a retry on label alignment; Designer is redoing it now.'
        : isHeld
          ? 'Waiting on your confirmation for the flagged item before joining the queue.'
          : undefined,
      holdDeadline: isHeld ? `${13 + idx * 3} Dec, 12:00 pm IST` : undefined,
      holdFallback: isHeld ? 'Swaps in an evergreen post 24h before the slot if left held.' : undefined,
      isRedo: state === 'failed' && idx === 1,
      layoutStyle: layouts[idx],
    }
  })

  const heldPosts = allPosts.filter((p) => p.status === 'held' && state !== 'paused')
  const readyPosts = allPosts.filter((p) => !heldPosts.some((h) => h.id === p.id))

  const ideas: MonthBriefIdea[] = [
    {
      id: `${slug}_idea_1`,
      title: `Make more like “${a.postTitles[1]}”`,
      source: 'From Top post on Home · 12 Dec',
      targetMonth: 'January 2027',
      note: 'Another short 3-step visual guide answering one common buyer question.',
    },
    {
      id: `${slug}_idea_2`,
      title: `Answer ${a.competitorName} without discounting`,
      source: 'From Competitor watch · 10 Dec',
      targetMonth: 'January 2027',
      note: a.competitorTake,
    },
  ]

  return {
    brand,
    monthLabel: 'December 2026',
    planSummary: {
      themes: [
        { week: 1, title: a.rationalePairs[0].weekTheme, focus: 'Practical proof and clear pricing.' },
        { week: 2, title: a.rationalePairs[1].weekTheme, focus: 'Regulars, gifting cutoffs and weekend slots.' },
      ],
      formatMix: '2 Reels · 1 Carousel · 2 Photo posts · 1 WhatsApp Status handoff',
      keyDates: a.calendarDates,
      rationales: a.rationalePairs.map((r, i) => ({
        id: `${slug}_rat_${i + 1}`,
        ...r,
      })),
      stageNote: state === 'first_week'
        ? 'Your first month is ready to approve in one go. Nothing goes out before you tap Approve.'
        : state === 'paused'
          ? 'Delivery is currently paused until 22 Dec. You can still review or edit December’s finished posts.'
          : undefined,
    },
    posts: readyPosts,
    heldPosts,
    batchApproval: {
      readyCount: readyPosts.length,
      heldCount: heldPosts.length,
      redoCount: state === 'failed' ? 1 : 0,
      deliverySummary: 'Google Business Profile publishes directly; Instagram and WhatsApp Status prepare one-tap sharing handoffs.',
      approved: state === 'quiet',
      firstPostSummary: `Mon 14 Dec at 10:30 am IST on Instagram (Ready to share)`,
      isFirstMonth: state === 'first_week',
      saveError: state === 'failed'
        ? '1 post is being redone by Designer. You can approve the other 5 ready posts now—the redo returns as a single exception.'
        : undefined,
    },
    rethink: {
      remainingThisMonth: 1,
      proposedDirection: `Shift December toward behind-the-scenes proof and exact ${a.products[0].priceFormatted} bundles, keeping your Friday WhatsApp reminder intact.`,
      samples: [
        {
          id: `${slug}_rethink_1`,
          title: '60-second counter walkthrough',
          format: 'Instagram Reel',
          thumbnail: a.photos[0],
          thumbnailAlt: a.alts[0],
          caption: a.captions[0],
        },
        {
          id: `${slug}_rethink_2`,
          title: 'Customer question answered in 3 slides',
          format: 'Instagram Carousel',
          thumbnail: a.photos[2],
          thumbnailAlt: a.alts[2],
          caption: a.captions[1],
        },
      ],
    },
    nextMonth: {
      monthLabel: 'January 2027',
      opensOn: '27 Dec 2026 (5 days before month end)',
      prepStep: 'Strategist starts drafting January on 23 Dec using December’s real numbers.',
      unapprovedNotice: 'Nothing goes out from 1 Jan until you approve. It takes about 2 minutes.',
      evergreenOptIn: false,
      evergreenNote: 'Evergreen continuity is off—nothing publishes in January without your approval.',
      readyToOpen: false,
    },
    ideas,
  }
}

export function getPostDetailData(slug: BusinessSlug, state: SampleState): Omit<
  PostDetailScreenProps,
  | 'onBack' | 'onApproveException' | 'onOpenMonthApproval' | 'onSaveCaption'
  | 'onRequestChange' | 'onSwapPicture' | 'onUseMyPhoto' | 'onMoveSlot'
  | 'onRemovePost' | 'onRestorePost' | 'onShareNow' | 'onCarryLessonForward'
  | 'onUndo' | 'onAskAbout'
> {
  const brand = BRANDS[slug]
  const a = BUSINESS_ASSETS[slug]

  const status: PostDetailScreenProps['post']['status'] =
    state === 'held'
      ? 'held'
      : state === 'failed'
        ? 'failed'
        : state === 'quiet'
          ? 'sent_confirmed'
          : state === 'paused'
            ? 'held'
            : 'ready_to_share'

  return {
    brand,
    post: {
      id: `${slug}_post_detail_1`,
      deliveryId: `del_${slug}_detail_1`,
      title: a.postTitles[0],
      status,
      dateLabel: 'Wed 16 Dec 2026',
      localTime: '12:30 pm IST',
      revision: 'Rev 2 · Checked against Brand Kit v4',
      deliveryMode: 'ready_to_share',
      variants: [
        {
          platform: 'instagram',
          platformLabel: 'Instagram Feed',
          formatLabel: '4:5 Portrait Feed',
          aspectRatio: '4:5',
          dimensions: '1080 × 1350 px',
          supported: true,
          image: a.photos[0],
          imageAlt: a.alts[0],
          headline: a.headlines[0],
          caption: a.captions[0],
          deliveryMode: 'ready_to_share',
        },
        {
          platform: 'whatsapp',
          platformLabel: 'WhatsApp Status',
          formatLabel: '9:16 Vertical Status',
          aspectRatio: '9:16',
          dimensions: '1080 × 1920 px',
          supported: true,
          image: a.photos[4],
          imageAlt: a.alts[4],
          headline: a.headlines[4],
          caption: a.captions[4],
          deliveryMode: 'ready_to_share',
        },
        {
          platform: 'google_business',
          platformLabel: 'Google Business Profile',
          formatLabel: '16:9 Local Update',
          aspectRatio: '16:9',
          dimensions: '1200 × 675 px',
          supported: true,
          image: a.photos[1],
          imageAlt: a.alts[1],
          headline: a.headlines[1],
          caption: a.captions[1],
          deliveryMode: 'auto_publish',
        },
        {
          platform: 'linkedin',
          platformLabel: 'LinkedIn',
          formatLabel: '1:1 Square Update',
          aspectRatio: '1:1',
          dimensions: '1080 × 1080 px',
          supported: false,
          unsupportedReason: 'Instagram Reel audio cuts aren’t supported natively on LinkedIn in this slot.',
          fallbackExportLabel: 'Export as 1:1 still image + caption',
          image: a.photos[2],
          imageAlt: a.alts[2],
          headline: a.headlines[0],
          caption: a.captions[0],
          deliveryMode: 'manual_only',
        },
      ],
      whyThisPost: {
        goal: a.goalName,
        observedNumbers: state === 'first_week'
          ? 'Using your starting Brand Kit facts—no prior BLANC posts measured yet.'
          : `${a.metricsBase[0].label}: ${a.metricsBase[0].value} (${a.metricsBase[0].trend}). ${a.topReason}`,
        kitFactsUsed: [
          { id: 'kf1', label: a.kitFacts[0].title, source: `${a.kitFacts[0].source} · ${a.kitFacts[0].date}` },
          { id: 'kf2', label: a.kitFacts[2].title, source: `${a.kitFacts[2].source} · ${a.kitFacts[2].date}` },
          { id: 'kf3', label: 'Voice: plain & specific', source: 'Owner voice review · 09 Dec' },
        ],
        missingProof: state === 'held'
          ? `Price (${a.products[0].priceFormatted}) was updated recently and needs one owner confirmation before release.`
          : undefined,
      },
      exceptionFlag: state === 'held'
        ? {
            id: `${slug}_exc_1`,
            postId: `${slug}_post_detail_1`,
            postTitle: a.postTitles[0],
            type: 'price',
            label: 'Price confirmation needed',
            detail: `Confirm ${a.products[0].priceFormatted} is still current before this post enters the queue.`,
            proofOrConsent: `Cutoff: Tue 15 Dec, 12:30 pm IST. Otherwise BLANC swaps in an evergreen review post.`,
            status: 'left_held',
          }
        : undefined,
      alternatives: [
        { id: 'alt_1', label: 'Current finished visual', src: a.photos[0], alt: a.alts[0], sourceNote: 'Designer pass · Rev 2' },
        { id: 'alt_2', label: 'Closer detail angle', src: a.photos[1], alt: a.alts[1], sourceNote: 'Approved product photo' },
        { id: 'alt_3', label: 'Counter context shot', src: a.photos[2], alt: a.alts[2], sourceNote: 'Approved studio photo' },
      ],
      productPhotos: a.products.map((p) => ({
        id: p.id,
        label: `${p.name} (${p.priceFormatted})`,
        src: p.photo,
        alt: p.photoAlt,
        sourceNote: `Brand Kit product library · ${p.updatedAt}`,
      })),
      eligibleSlots: [
        { id: 'slot_thu', label: 'Thu 17 Dec, 4:00 pm IST', note: 'Open slot within weekly cadence' },
        { id: 'slot_sat', label: 'Sat 19 Dec, 10:00 am IST', note: 'Weekend morning slot' },
        { id: 'slot_mon', label: 'Mon 21 Dec, 11:00 am IST', note: 'Next week opening slot' },
      ],
      shareHandoff: {
        channelLabel: 'Instagram & WhatsApp Status',
        instructions: [
          'Download the finished image below (label and headline already laid out).',
          'Copy the caption with one tap.',
          'Open Instagram or WhatsApp Status, paste, and post—then tap “Mark as shared” here.',
        ],
        assetFilename: `${slug}-dec-16-finished.jpg`,
      },
      publishedResult: state === 'quiet' || state === 'normal' || state === 'failed'
        ? {
            confirmedBy: state === 'quiet' ? 'provider' : 'owner_manual',
            liveUrl: `https://${brand.website}/posts/dec-05`,
            publishedAt: '05 Dec 2026, 11:30 am IST',
            metricsLastChecked: '12 Dec 2026, 08:30 am IST',
            metrics: [
              { label: a.metricsBase[0].label, value: a.metricsBase[0].value, source: a.metricsBase[0].source },
              { label: a.metricsBase[1].label, value: a.metricsBase[1].value, source: a.metricsBase[1].source },
            ],
            lesson: a.topReason,
            delayedNote: state === 'failed' ? 'Latest insights refresh is delayed; showing last confirmed check.' : undefined,
          }
        : undefined,
      failureNote: state === 'failed'
        ? 'Publishing failed because Google Business Profile session expired. Reconnect or use Share now below—we will not send a duplicate.'
        : undefined,
      pictureFailed: state === 'failed',
    },
  }
}

export function getConnectorsData(slug: BusinessSlug, state: SampleState): Omit<
  ConnectorsScreenProps,
  | 'onConnect' | 'onSkipConnect' | 'onFix' | 'onUpdateHandle'
  | 'onShareHandoff' | 'onDisconnect' | 'onDeleteBrand' | 'onAskAbout'
> {
  const brand = BRANDS[slug]
  const a = BUSINESS_ASSETS[slug]
  const gbpBroken = state === 'failed'

  const connectors: ConnectorCardDetail[] = [
    {
      id: 'conn_instagram',
      platform: 'instagram',
      label: 'Instagram',
      handle: brand.handle,
      readStatus: state === 'first_week' ? 'public_only' : 'connected',
      readDetail: state === 'first_week'
        ? 'Public profile numbers read on 12 Dec. Connect Instagram Insights for reach and saves.'
        : 'Connected via Meta Insights · refreshed today at 08:30 IST.',
      postStatus: 'share_only',
      postDetail: 'Share-only until Meta publishing review is verified. BLANC prepares finished posts for one-tap sharing.',
      lastChecked: '12 Dec 2026, 08:30 IST',
      limitationNote: 'Direct Instagram publishing opens once Meta verification finishes. Public/Insights reading works separately.',
      canConnect: state === 'first_week',
      canDisconnect: state !== 'first_week',
      capabilities: {
        readNumbers: { state: state === 'first_week' ? 'public_only' : 'available', label: state === 'first_week' ? 'Public numbers only' : 'Connected Insights' },
        directPublish: { state: 'share_only', label: 'Share-only (pending Meta verification)' },
        manualShare: { state: 'available', label: 'Ready: image + caption handoff' },
      },
      expectedPermissions: ['Read post reach, saves, likes and comments', 'Verify your connected Instagram Business account'],
      disconnectConsequences: [
        '30-day Instagram Insights stop refreshing on Home (historical snapshots stay saved).',
        'Scheduled Instagram posts continue as Ready to share handoffs.',
      ],
    },
    {
      id: 'conn_whatsapp',
      platform: 'whatsapp',
      label: 'WhatsApp Status',
      handle: `${brand.name} Business WhatsApp`,
      readStatus: 'unavailable',
      readDetail: 'WhatsApp does not share Status view counts automatically. Log replies in 10 seconds on Home.',
      postStatus: 'share_only',
      postDetail: 'One-tap WhatsApp Status handoff on phone, or Download + Copy caption on desktop.',
      lastChecked: 'Always ready',
      isShareOnly: true,
      capabilities: {
        readNumbers: { state: 'unavailable', label: 'Not provided by WhatsApp' },
        directPublish: { state: 'share_only', label: 'One-tap share handoff' },
        manualShare: { state: 'available', label: 'OS share sheet + Download & Copy' },
      },
      expectedPermissions: ['No account password or Meta login required'],
      disconnectConsequences: ['WhatsApp Status uses sharing only—nothing to revoke.'],
      shareHandoffPreview: {
        readyPostTitle: a.postTitles[4],
        captionSnippet: a.captions[4],
        steps: [
          'Tap “Share to WhatsApp Status” (or Download image + Copy caption).',
          'Post to your Business Status before 4 pm.',
          'Tap “Mark as shared” so BLANC stops reminding you.',
        ],
      },
    },
    {
      id: 'conn_gbp',
      platform: 'google_business',
      label: 'Google Business Profile',
      handle: `${brand.name} · ${brand.location}`,
      readStatus: gbpBroken ? 'disconnected' : 'connected',
      readDetail: gbpBroken
        ? 'Session expired on 10 Dec. Showing last confirmed rating until reconnected.'
        : 'Reads verified rating, review count and direction taps.',
      postStatus: gbpBroken ? 'needs_fix' : 'direct',
      postDetail: gbpBroken
        ? 'Direct local photo posts paused until reconnected.'
        : 'Direct local photo & offer updates active for your verified location.',
      lastChecked: gbpBroken ? 'Last confirmed 09 Dec 2026' : '12 Dec 2026, 08:15 IST',
      affectedPostsCount: gbpBroken ? 2 : 0,
      affectedPostTitles: gbpBroken ? [a.postTitles[1], a.postTitles[5]] : [],
      needsFixReason: gbpBroken
        ? 'Google asked for a fresh sign-in. Reconnect now, or switch those 2 posts to Ready to share.'
        : undefined,
      nextCheck: gbpBroken ? 'Will retry right after reconnect' : 'Tomorrow, 08:15 IST',
      canConnect: gbpBroken,
      canDisconnect: !gbpBroken,
      capabilities: {
        readNumbers: { state: gbpBroken ? 'unavailable' : 'available', label: gbpBroken ? 'Needs reconnect' : 'Connected reviews & taps' },
        directPublish: { state: gbpBroken ? 'unavailable' : 'available', label: gbpBroken ? 'Paused (fix needed)' : 'Direct local posts active' },
        manualShare: { state: 'available', label: 'Fallback Download & Copy' },
      },
      expectedPermissions: ['Read Google reviews and direction counts', 'Publish local photo updates to your chosen location'],
      disconnectConsequences: [
        '2 scheduled local photo updates move to Ready to share.',
        'Google rating and new-review alerts pause on Home.',
      ],
    },
    {
      id: 'conn_facebook',
      platform: 'facebook',
      label: 'Facebook Page',
      handle: `${brand.name} Page`,
      readStatus: 'public_only',
      readDetail: 'Public Page details visible. Connect your Page to mirror feed posts.',
      postStatus: state === 'normal' ? 'direct' : 'not_connected',
      postDetail: state === 'normal'
        ? 'Direct publishing enabled for approved feed posts.'
        : 'Not connected yet. Connect Page or skip if you do not post on Facebook.',
      lastChecked: '12 Dec 2026, 08:30 IST',
      canConnect: state !== 'normal',
      canDisconnect: state === 'normal',
      capabilities: {
        readNumbers: { state: 'public_only', label: 'Page insights when connected' },
        directPublish: { state: state === 'normal' ? 'available' : 'unavailable', label: state === 'normal' ? 'Direct Page publishing' : 'Connect Page to enable' },
        manualShare: { state: 'available', label: 'Manual download & copy' },
      },
      expectedPermissions: ['Publish approved posts to the selected Facebook Page', 'Read Page post impressions'],
      disconnectConsequences: ['1 scheduled Facebook mirror moves to Ready to share.'],
    },
    {
      id: 'conn_linkedin',
      platform: 'linkedin',
      label: 'LinkedIn',
      handle: slug === 'kora-clay' ? 'Kora Clay Goods Company Page' : `${brand.name} Profile`,
      readStatus: 'unavailable',
      readDetail: 'Connect LinkedIn if you want founder or studio updates tracked.',
      postStatus: 'not_connected',
      postDetail: 'Direct publishing is available once connected with supported still images.',
      lastChecked: 'Not connected',
      canConnect: true,
      canDisconnect: false,
      capabilities: {
        readNumbers: { state: 'unavailable', label: 'Connect to read' },
        directPublish: { state: 'unavailable', label: 'Direct once connected' },
        manualShare: { state: 'available', label: 'Download & copy' },
      },
      expectedPermissions: ['Post approved updates to your personal profile or Page'],
      disconnectConsequences: ['No scheduled LinkedIn posts are currently affected.'],
    },
    {
      id: 'conn_youtube_pinterest',
      platform: slug === 'kora-clay' ? 'pinterest' : 'youtube',
      label: slug === 'kora-clay' ? 'Pinterest' : 'YouTube Shorts',
      handle: brand.handle,
      readStatus: 'unavailable',
      readDetail: slug === 'kora-clay'
        ? 'Trial access active for visual catalog pins.'
        : 'Shorts uploads stay private until YouTube project review is confirmed.',
      postStatus: 'private_only',
      postDetail: slug === 'kora-clay'
        ? 'Pinterest Trial Pins are creator-only until Standard access is approved.'
        : 'BLANC uploads privately until YouTube project review is confirmed—you flip visibility in Studio.',
      lastChecked: '12 Dec 2026',
      limitationNote: slug === 'kora-clay'
        ? 'Pinterest Trial Pins are creator-only. Public publishing opens after Standard access is approved.'
        : 'BLANC will upload privately until its YouTube project review is confirmed.',
      canConnect: true,
      canDisconnect: false,
      capabilities: {
        readNumbers: { state: 'unavailable', label: 'Unavailable in trial mode' },
        directPublish: { state: 'private_only', label: 'Private / trial upload only' },
        manualShare: { state: 'available', label: 'Download file to upload publicly' },
      },
      expectedPermissions: ['Upload private drafts for your review'],
      disconnectConsequences: ['Stops private draft uploads; existing drafts on the platform stay untouched.'],
    },
    {
      id: 'conn_website',
      platform: 'website',
      label: 'Website',
      handle: brand.website,
      readStatus: 'connected',
      readDetail: 'Reads your public menu, prices, hours, and product pages so Brand Kit stays accurate.',
      postStatus: 'share_only',
      postDetail: 'Read-only source — BLANC never edits your website.',
      lastChecked: '11 Dec 2026, 09:00 IST',
      capabilities: {
        readNumbers: { state: 'available', label: 'Reads public menu & prices' },
        directPublish: { state: 'unavailable', label: 'Read-only (never edits site)' },
        manualShare: { state: 'not_needed', label: 'Not applicable' },
      },
      expectedPermissions: ['Public page read only — no login needed'],
      disconnectConsequences: ['BLANC stops checking your site for menu or price updates.'],
    },
  ]

  return {
    brand,
    connectors,
    deleteBrandInfo: {
      isOwnerAuthorized: true,
      authorityNote: 'Only the workspace owner can delete a brand.',
      scheduledPostsCount: state === 'paused' ? 6 : 5,
      connectedCount: connectors.filter((c) => c.canDisconnect).length,
      consequences: [
        'Cancels all upcoming scheduled posts and stops background team runs immediately.',
        'Revokes saved BLANC connections to Google, Meta, and LinkedIn.',
        'Deletes your Brand Kit, saved drafts, uploaded photos, and conversation history in BLANC.',
        'Posts already published on Instagram, Google, Facebook, or WhatsApp stay on those external accounts.',
      ],
    },
  }
}
