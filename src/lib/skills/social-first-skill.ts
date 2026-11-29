/**
 * Curated Social-First Skill & Playbook
 *
 * Editable domain skill attached to BLANC's backend Social Specialists.
 * Encodes platform retention mechanics, anti-fluff conversational discipline,
 * and selective case-study retrieval by platform + format so open-source models
 * stay sharp without dumping 50k tokens into one prompt.
 */

export const SOCIAL_FIRST_CORE_SKILL = `SOCIAL-FIRST THINKING FRAMEWORK (NO STORYBOOK FLUFF):
1. STOP-THE-SCROLL REALITY: Nobody opens LinkedIn, Instagram, or X hoping to read a brand brochure. Every post earns attention in the first 1.5 seconds through concrete tension, a verifiable receipt, or an exact daily pain the buyer already feels.
2. HOW TO THINK (5-STEP DECISION TREE):
   - Signal: What real buyer friction, competitor gap, or live moment makes this worth posting THIS week?
   - Audience Trigger: Name the exact 5-second moment where the ICP stops scrolling.
   - Format Fit: Match the idea to the right container (Static = 1 sharp claim or receipt; Carousel = 5-slide progressive payoff; Reel = visual/spoken demo with rhythm; Text = tight operator story).
   - Inner vs. Outer Discipline: Text ON an image (Inner Copy) must be ultra-short (6-14 words headline, 12-22 words subcopy) so a phone user reads it in 2 seconds. Context and CTA belong in the Outer Caption.
   - Distribution Trigger: Build for Saves (checklists, receipts, breakdowns) and Replies (clear stance or real question), never vanity filler.
3. HARD ANTI-FLUFF RULES:
   - Write like a sharp founder or senior operator texting a smart peer.
   - Zero em-dashes, zero en-dashes, zero AI clichés (elevate, seamless, unleash, game-changer, delve, unlock, journey).
   - Never fabricate URLs, fake stats, or unverified product features.`

interface PlatformCaseStudy {
  platform: 'linkedin' | 'instagram' | 'x' | 'any'
  format: 'static' | 'carousel' | 'reel' | 'text' | 'any'
  title: string
  pattern: string
  example: string
}

const CURATED_CASE_STUDIES: PlatformCaseStudy[] = [
  {
    platform: 'linkedin',
    format: 'carousel',
    title: 'Receipt-First Teardown (High Save Rate)',
    pattern: 'Slide 1 states one costly mistake in <=10 words. Slides 2-4 show exact side-by-side proof (old broken habit vs real workflow). Slide 5 gives a 1-line takeaway + soft CTA.',
    example: 'Slide 1: "The 1 stat error that cost an analyst a client meeting." Slide 2: "Chatbots average table columns quietly." Slide 3: "Click-to-source verification catches it in 2 seconds."',
  },
  {
    platform: 'linkedin',
    format: 'text',
    title: 'Operator Build Log (High Dwell & Comments)',
    pattern: 'Line 1 = sharp 8-word observation (this IS the hook, no separate label). Short 1-2 sentence paragraphs. End with a real peer question, not "Agree? Thoughts?".',
    example: '"We deleted 40% of our onboarding screens last Tuesday. Activation jumped from 19% to 44% in 6 days."',
  },
  {
    platform: 'instagram',
    format: 'static',
    title: 'Stark Editorial Proof Card (High Share Rate)',
    pattern: 'Maximum 2 text blocks on the graphic: bold 8-word headline + 1 crisp proof line underneath. Zero paragraphs on images.',
    example: 'Headline: "Fast summaries are useless if one number is wrong." Subcopy: "Every bullet links straight to the exact source sentence."',
  },
  {
    platform: 'instagram',
    format: 'carousel',
    title: '5-Slide Swipe Loop (Retention > 65%)',
    pattern: 'Each slide ends with an open curiosity bridge to the next slide. Max 25 words per slide. Visual consistency across all 5 frames.',
    example: 'Slide 1: Bold claim -> Slide 2: Real example -> Slide 3: Why common fix fails -> Slide 4: Exact 3-step method -> Slide 5: Save-worthy checklist.',
  },
  {
    platform: 'instagram',
    format: 'reel',
    title: '22-Second Visual Proof Reel (3-Second Hook Hold)',
    pattern: '0-3s: Physical or screen movement + bold 5-word on-screen hook (never start with "Hey guys today I want to talk about"). 3-15s: Fast cuts every 2.5s showing real workflow. 15-22s: Payoff result + single CTA.',
    example: '0-3s: Over-the-shoulder screen shot highlighting a wrong AI stat ("Spot the lie in 3 seconds"). 3-15s: Double-shift click jumping to PDF page 42. 15-22s: Clean result.',
  },
  {
    platform: 'x',
    format: 'text',
    title: 'High-Signal Contrarian Receipt',
    pattern: 'Under 260 characters for single post, or crisp 4-post thread where Post 1 stands completely alone without "A thread 🧵".',
    example: '"Most AI tools optimize for sounding confident. Analysts only care about being right. Every summary needs a clickable receipt."',
  },
]

/**
 * Selectively retrieves only the 2 most relevant platform/format case studies
 * so specialist prompts stay tight (~1,200 tokens) and never lose sharpness.
 */
export function getSelectiveSocialSkill(params: {
  platform?: string
  format?: string
}): string {
  const p = (params.platform || '').toLowerCase()
  const f = (params.format || '').toLowerCase()

  const scored = CURATED_CASE_STUDIES.map((cs) => {
    let score = 0
    if (p && cs.platform !== 'any' && p.includes(cs.platform)) score += 3
    if (f && cs.format !== 'any' && f.includes(cs.format)) score += 3
    return { cs, score }
  })
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((x) => x.cs)

  const examplesBlock = scored
    .map(
      (cs, i) =>
        `CASE STUDY ${i + 1} (${cs.platform.toUpperCase()} ${cs.format.toUpperCase()} - ${cs.title}):\n- Pattern: ${cs.pattern}\n- Example: ${cs.example}`
    )
    .join('\n\n')

  return `${SOCIAL_FIRST_CORE_SKILL}\n\nSELECTED REFERENCE PATTERNS FOR THIS JOB:\n${examplesBlock}`
}
