/**
 * Composable Sector Cartridges
 *
 * Pairs BLANC's core creative team (Creative Director, Planner, Copywriter, Art Director)
 * with a Sector Cartridge + optional Weekly Sector Pulse.
 */

export type SectorKey =
  | 'd2c_fnb'
  | 'd2c_beauty_fashion'
  | 'b2b_saas'
  | 'fintech_bfsi'
  | 'real_estate_local'
  | 'health_wellness'
  | 'dynamic_general'

export interface SectorCartridge {
  key: SectorKey
  label: string
  specialistTitles: {
    niks: string
    planner: string
    copywriter: string
    artDirector: string
  }
  buyingPsychology: string[]
  categoryClichesToBan: string[]
  winningFormats: string[]
  visualGrammar: string[]
  indiaCulturalOverlay: string[]
  qcDomainChecks: string[]
}

export interface SectorPulse {
  sectorKey: SectorKey
  updatedAt: string
  risingFormats: string[]
  saturatedAngles: string[]
  culturalHooks: string[]
  summary: string
}

export const SECTOR_CARTRIDGES: Record<SectorKey, SectorCartridge> = {
  d2c_fnb: {
    key: 'd2c_fnb',
    label: 'D2C Food & Beverage',
    specialistTitles: {
      niks: 'BLANC (F&B Creative Director)',
      planner: 'Planner (D2C Social Calendar)',
      copywriter: 'Copywriter (Consumer F&B)',
      artDirector: 'Art Director (Packaging & Taste)',
    },
    buyingPsychology: [
      'Sensory craving + convenience guilt-relief (tastes indulgent, fits daily routine)',
      'Ingredient honesty beats vague "healthy/natural" claims',
      'Price-per-serving comparisons against delivery apps (Swiggy/Zomato/cafes) trigger immediate saves',
    ],
    categoryClichesToBan: [
      'guilt-free indulgence',
      'crafted with love',
      'elevate your morning ritual',
      'artisan perfection',
      'taste the magic',
      'handpicked finest ingredients',
    ],
    winningFormats: [
      'Receipt/unit-economics comparison statics',
      '12-second ritual / pour / unboxing carousels',
      'Ingredient myth-buster slides with stark typography',
      'Founder batch-testing & raw kitchen honesty posts',
    ],
    visualGrammar: [
      'Warm directional daylight, tactile surfaces (wood, ceramic, stainless, kraft)',
      'Real condensation, crumbs, steam, and unretouched texture, never plastic AI gloss',
      'Packaging label must remain crisp, legible, and physically accurate',
    ],
    indiaCulturalOverlay: [
      'Anchor value in realistic INR per serving vs. cafe/delivery orders',
      'Tap into real urban routines: 8:30 AM rush, 4 PM chai/slump, monsoon cravings, late-night work sprints',
      'Use crisp Indian English or natural Hinglish only when brand tone supports it, never forced slang',
    ],
    qcDomainChecks: [
      'Never invent unverified menu items, flavors, macros, or health claims',
      'Avoid generic sommelier jargon unless the brand is explicitly luxury connoisseur',
    ],
  },

  d2c_beauty_fashion: {
    key: 'd2c_beauty_fashion',
    label: 'Beauty, Skincare & Apparel',
    specialistTitles: {
      niks: 'BLANC (Beauty & Culture CD)',
      planner: 'Planner (Drop & Aesthetic Calendar)',
      copywriter: 'Copywriter (Editorial Consumer)',
      artDirector: 'Art Director (Visual Identity)',
    },
    buyingPsychology: [
      'Identity signaling + visible proof over clinical buzzword dumps',
      'Skepticism of over-promised miracle claims: specific actives/fabrics and honest timelines win trust',
      'Real skin texture & relatable styling contexts outperform sterile studio perfection',
    ],
    categoryClichesToBan: [
      'unlock your glow',
      'radiant beauty from within',
      'timeless elegance',
      'redefine your wardrobe',
      'must-have essential',
      'self-care revolution',
    ],
    winningFormats: [
      'Before/routine/ingredient-myth carousels',
      'Macro texture & fabric-detail hero statics',
      'Editorial styling / real-body fit comparisons',
      'Unfiltered founder formulation stories',
    ],
    visualGrammar: [
      'Editorial fashion lighting, real skin grain, intentional negative space',
      'Consistent color grading across grid with zero harsh AI airbrushing',
      'Clean typography never covering faces or product silhouette',
    ],
    indiaCulturalOverlay: [
      'Account for Indian climate realities (humidity, heat, pollution, skin tones) authentically',
      'Festive/wedding & office-to-dinner versatility without stereotypical cliches',
    ],
    qcDomainChecks: [
      'No unsubstantiated dermatological/medical cure claims',
      'Exact SKU shade/size/ingredient fidelity from verified catalog',
    ],
  },

  b2b_saas: {
    key: 'b2b_saas',
    label: 'B2B SaaS & Tech',
    specialistTitles: {
      niks: 'BLANC (B2B Tech Creative Director)',
      planner: 'Planner (LinkedIn & X Demand)',
      copywriter: 'Copywriter (Operator & Founder Voice)',
      artDirector: 'Art Director (Editorial Diagrams & UI)',
    },
    buyingPsychology: [
      'Buyers ignore feature lists and stop for painfully specific operational problems they lived this week',
      'Founder POV, transparent benchmarks, and teardown diagrams build pipeline faster than corporate brand posts',
      'Peer proof & quantified time/cost saved beat abstract ROI adjectives',
    ],
    categoryClichesToBan: [
      'seamless workflow',
      'game-changing AI-powered platform',
      'unlock 10x productivity',
      'empowering teams to scale',
      "in today's fast-paced digital landscape",
      'delve into',
      'supercharge your growth',
    ],
    winningFormats: [
      'Counterintuitive operator hot-takes on LinkedIn/X',
      'Clean architectural/before-after teardown carousels (PDF slides)',
      'Real customer workflow & metric breakdowns',
      'Product-in-action UI crops with 1 crisp callout',
    ],
    visualGrammar: [
      'Swiss-grid diagrams, crisp monospace annotations, generous whitespace',
      'Dark or warm-paper editorial cards, zero cheesy stock-photo handshakes or glowing blue AI brains',
    ],
    indiaCulturalOverlay: [
      'Speak globally for US/EU SaaS buyers while respecting pragmatic founder frugality and execution speed',
      'Avoid stiff corporate LinkedIn bro-etry ("Agree? Thoughts?")',
    ],
    qcDomainChecks: [
      'Ban engagement-bait endings ("Agree?", "Drop a fire emoji")',
      'Verify every product capability/integration against uploaded docs, zero vaporware claims',
    ],
  },

  fintech_bfsi: {
    key: 'fintech_bfsi',
    label: 'Fintech & Financial Services',
    specialistTitles: {
      niks: 'BLANC (Fintech Creative Director)',
      planner: 'Planner (Trust & Education Calendar)',
      copywriter: 'Copywriter (Financial Clarity)',
      artDirector: 'Art Director (Data Visuals & Trust)',
    },
    buyingPsychology: [
      'Trust, clarity, and fear-of-hidden-fees dominate every purchase decision',
      'Simple concrete rupee/dollar math beats intimidating financial jargon',
    ],
    categoryClichesToBan: [
      'financial freedom awaits',
      'smart money moves',
      'revolutionizing finance',
      'secure your future today',
      'seamless banking experience',
    ],
    winningFormats: [
      'Concrete INR/USD math comparison cards',
      'Hidden-fee & fine-print explainer carousels',
      'Myth-busting tax/credit/savings threads',
    ],
    visualGrammar: [
      'Clean editorial charts, calm high-trust typography, zero loud casino/crypto neon',
    ],
    indiaCulturalOverlay: [
      'Ground examples in real Indian rails: UPI, SIPs, credit card rewards, GST, Indian salary brackets',
      'Respect SEBI/RBI-conscious phrasing and never promise guaranteed returns',
    ],
    qcDomainChecks: [
      'Flag any unverified yield/return promise or regulatory risk language',
      'Double-check arithmetic in every number-led hook',
    ],
  },

  real_estate_local: {
    key: 'real_estate_local',
    label: 'Real Estate, Hospitality & Local',
    specialistTitles: {
      niks: 'BLANC (Spaces & Local CD)',
      planner: 'Planner (Local Discovery Calendar)',
      copywriter: 'Copywriter (Place & Lifestyle)',
      artDirector: 'Art Director (Architectural Visuals)',
    },
    buyingPsychology: [
      'Specific neighborhood truth, light, commute reality, and trust beat brochure superlatives',
      'Visual walk-throughs and honest price/area breakdowns drive qualified inbound DMs',
    ],
    categoryClichesToBan: [
      'luxurious living redefined',
      'nestled in the heart of',
      'world-class amenities',
      'dream home awaits',
      'unparalleled opulence',
    ],
    winningFormats: [
      'Neighborhood & buyer-checklist carousels',
      'Honest walkthrough / space-detail statics',
      'Local insider guides that earn bookmarks & WhatsApp shares',
    ],
    visualGrammar: [
      'Architectural photography framing, natural golden-hour interior light, real proportions',
    ],
    indiaCulturalOverlay: [
      'Reference real city micro-markets, RERA/transparency signals, and family decision dynamics',
    ],
    qcDomainChecks: [
      'Never fabricate square footage, pricing, distances, or RERA numbers',
    ],
  },

  health_wellness: {
    key: 'health_wellness',
    label: 'Health, Fitness & Supplements',
    specialistTitles: {
      niks: 'BLANC (Wellness Creative Director)',
      planner: 'Planner (Habit & Proof Calendar)',
      copywriter: 'Copywriter (Evidence-First Wellness)',
      artDirector: 'Art Director (Clean Clinical Editorial)',
    },
    buyingPsychology: [
      'Consumers are exhausted by wellness hype: transparent dosing, real routines, and honest framing win',
      'Consistency beats extreme transformations',
    ],
    categoryClichesToBan: [
      'transform your life',
      'boost your immunity naturally',
      'holistic wellness journey',
      'unlock peak performance',
      'miracle formula',
    ],
    winningFormats: [
      'Label-reading & dosage-comparison carousels',
      'Habit friction & science-in-plain-English posts',
      'Customer routine stories',
    ],
    visualGrammar: [
      'Crisp clinical-meets-warm editorial style, readable supplement labels, natural movement',
    ],
    indiaCulturalOverlay: [
      'Address Indian diet realities (protein gaps, sleep, stress, heat) without preaching',
    ],
    qcDomainChecks: [
      'Strict guard against unverified medical/cure claims',
    ],
  },

  dynamic_general: {
    key: 'dynamic_general',
    label: 'General Brand & Creative',
    specialistTitles: {
      niks: 'BLANC (Creative Director)',
      planner: 'Planner (Social Calendar)',
      copywriter: 'Copywriter (Brand Voice)',
      artDirector: 'Art Director (Brand Visuals)',
    },
    buyingPsychology: [
      'Specificity beats cleverness; concrete customer tension beats feature summaries',
      'Clear point-of-view and honest proof earn organic saves and shares',
    ],
    categoryClichesToBan: [
      'elevate',
      'game-changer',
      'seamless',
      'unleash',
      'cutting-edge',
      'best-in-class',
      "in today's fast-paced world",
      'delve into',
    ],
    winningFormats: [
      'POV / Anti-Thesis carousels',
      'Concrete proof & behind-the-scenes statics',
      'Sharp founder observations',
    ],
    visualGrammar: [
      'Clean typography, strong focal point, generous negative space, brand-consistent palette',
    ],
    indiaCulturalOverlay: [
      'Write crisp, natural modern English (or brand-approved regional phrasing) with concrete local examples when relevant',
    ],
    qcDomainChecks: [
      'Verify product facts against uploaded brand docs and research dossier',
    ],
  },
}

/**
 * Deterministically select the best-matching Sector Cartridge using weighted
 * keyword scoring. Explicit `industry` matches carry 5x weight over `summary`
 * matches so an AI/SaaS app whose copy mentions "morning coffee" is never
 * misclassified as D2C Food & Beverage.
 */
export function detectSectorCartridge(industry?: string, summary?: string): SectorCartridge {
  const ind = (industry || '').toLowerCase()
  const sum = (summary || '').toLowerCase()

  const rules: Array<{ key: SectorKey; patterns: RegExp[] }> = [
    {
      key: 'b2b_saas',
      patterns: [
        /\b(saas|b2b|software|developer|devtools|ai|artificial intelligence|mac app|desktop app|mobile app|productivity|summariz\w*|summaries|cloud|analytics|crm|cyber|tech|technology|workflow|workspace|copilot|agent|chrome extension|extension|browser tool|knowledge work)\b/g,
      ],
    },
    {
      key: 'fintech_bfsi',
      patterns: [
        /\b(fintech|finance|financial|banking|bank|payments?|upi|credit card|insurance|wealth|bfsi|investing|investment|loan|tax|accounting|payroll)\b/g,
      ],
    },
    {
      key: 'd2c_fnb',
      patterns: [
        /\b(food|beverage|f&b|horeca|restaurant|cafe|bakery|snack|cold brew|coffee roaster|coffee brand|tea brand|packaged food|kitchenware|chocolate|fmcg|qsr|cloud kitchen|d2c coffee|d2c food)\b/g,
        /\b(coffee|tea|drink|brew|kitchen)\b/g,
      ],
    },
    {
      key: 'd2c_beauty_fashion',
      patterns: [
        /\b(beauty|skincare|cosmetics?|fashion|apparel|clothing|jewel\w*|sneakers?|personal care|makeup|fragrance|streetwear|athleisure|eyewear)\b/g,
      ],
    },
    {
      key: 'health_wellness',
      patterns: [
        /\b(health|fitness|wellness|supplements?|protein|gym|nutrition|clinic|medical|ayurveda|pharma|healthcare|diagnostics)\b/g,
      ],
    },
    {
      key: 'real_estate_local',
      patterns: [
        /\b(real estate|property|housing|hotel|hospitality|travel|interior design|architecture|resort|co-living|coworking)\b/g,
      ],
    },
  ]

  let bestKey: SectorKey = 'dynamic_general'
  let bestScore = 0

  for (const rule of rules) {
    let score = 0
    for (let i = 0; i < rule.patterns.length; i++) {
      const pat = rule.patterns[i]
      // Secondary looser F&B words (like bare "coffee") only count strongly in industry, not casually in summary
      const indMultiplier = i === 0 ? 6 : 4
      const sumMultiplier = i === 0 ? 2 : 0.5
      const indHits = (ind.match(pat) || []).length
      const sumHits = (sum.match(pat) || []).length
      score += indHits * indMultiplier + sumHits * sumMultiplier
    }
    if (score > bestScore) {
      bestScore = score
      bestKey = rule.key
    }
  }

  return bestScore >= 1.5 ? SECTOR_CARTRIDGES[bestKey] : SECTOR_CARTRIDGES.dynamic_general
}

/**
 * Render the Sector Cartridge (+ optional live Weekly Sector Pulse) into a prompt section.
 */
export function buildSectorContextPrompt(cartridge: SectorCartridge, pulse?: SectorPulse | null): string {
  const lines: string[] = [
    `=== SECTOR CARTRIDGE: ${cartridge.label.toUpperCase()} ===`,
    `Buying Psychology:\n${cartridge.buyingPsychology.map((x) => `- ${x}`).join('\n')}`,
    `Category Cliches (STRICTLY BANNED):\n- ${cartridge.categoryClichesToBan.join(', ')}`,
    `High-Signal Formats:\n${cartridge.winningFormats.map((x) => `- ${x}`).join('\n')}`,
    `Visual Grammar:\n${cartridge.visualGrammar.map((x) => `- ${x}`).join('\n')}`,
    `Regional & Cultural Nuance:\n${cartridge.indiaCulturalOverlay.map((x) => `- ${x}`).join('\n')}`,
  ]

  if (pulse && pulse.summary) {
    lines.push(
      `\n[LIVE WEEKLY SECTOR PULSE: Updated ${pulse.updatedAt}]`,
      `Summary: ${pulse.summary}`,
      pulse.risingFormats?.length ? `Rising Formats: ${pulse.risingFormats.join('; ')}` : '',
      pulse.saturatedAngles?.length ? `Saturated Angles to Avoid: ${pulse.saturatedAngles.join('; ')}` : '',
      pulse.culturalHooks?.length ? `Current Cultural Hooks: ${pulse.culturalHooks.join('; ')}` : ''
    )
  }

  lines.push('=== END SECTOR CARTRIDGE ===')
  return lines.filter(Boolean).join('\n')
}
