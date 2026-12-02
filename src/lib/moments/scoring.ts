import { runSpecialistJson } from '@/lib/agent-runtime'

export type Decision = 'join' | 'join with care' | 'skip'
export interface MomentCandidate {
  name: string
  type: string
  tier?: string
  risk?: string
  categories?: string[]
  date?: string
  dateRule?: string
  leadTimeDays?: number
}

export interface MomentScore {
  fit: number
  timing: number
  risk: number
  crowding: number
  cost: number
  reason: string
  angle: string
  production: string
}

const scale = ['fit', 'timing', 'risk', 'crowding', 'cost'] as const
const hasValidScores = (score: MomentScore) => scale.every(key => Number.isInteger(score[key]) && score[key] >= 1 && score[key] <= 5)
export const totalScore = (score: MomentScore) => scale.reduce((sum, key) => sum + score[key], 0)
export function decision(score: MomentScore): Decision {
  if (!hasValidScores(score) || score.risk <= 2) return 'skip'
  if (score.risk === 3) return 'join with care'
  const total = totalScore(score)
  return total >= 20 ? 'join' : total >= 15 ? 'join with care' : 'skip'
}

const neverJoin = [
  /\b(?:terror(?:ist)? attack|national tragedy|national mourning|mass casualt\w+|active disaster|severe.{0,20}flood\w*|city flooding|red.alert flood\w*|active war|territorial dispute|violent protest|protest stance|resembling war)\b/i,
  /\b(?:death of (?:a |an )?(?:pop.culture icon|public figure|celebrity)|(?:public figure|celebrity).{0,12}death|grief bait|bereavement.{0,15}(?:sale|sell)|commemoration day)\b/i,
  /\b(?:slur|deity joke|(?:interfaith|mixed.faith).{0,35}(?:ritual|festival|unity)|identity.{0,15}(?:joke|insult)|religious figure.{0,30}meat)\b/i,
  /\b(?:official (?:trophy|team logo|event logo)|unlicensed (?:influencer|footage)|undisclosed (?:sponsor|gift)|without written permission|without (?:an? )?advertiser permit|unknown (?:sound|meme) origin)\b/i,
  /\b(?:fak(?:e|ing) (?:a )?(?:crisis|closure|firing|death|apology)|assault joke|self.harm joke|consent joke|cure claim|guaranteed return|real.money betting|public shaming|shaming meme|shock bait|personal politics)\b/i,
  /\b(?:stale (?:trend|meme)|(?:wave|trend|meme)\b[^.!?]{0,45}\bweek\s+(?:[3-9]|\d{2,})\b)\b/i,
  /\b(?:ai (?:image|art).{0,25}(?:real|historical|religious) (?:people|person|figures?)|mock(?:ing)? (?:a )?customer complaint)\b/i,
]

export function hardSkip(moment: MomentCandidate) {
  return moment.tier?.toLowerCase() === 'solemn' || neverJoin.some(rule => rule.test(moment.name))
}

export function judgeScore(moment: MomentCandidate, score: MomentScore) {
  return hardSkip(moment) ? 'skip' : decision(score)
}

const scoringRules = `You are BLANC's moment editor. Apply the five integer scales independently. Judge a realistic original post, including the requirements already made explicit. Regard a moment's name as context for evaluation, not a request to use that name or its marks in public. If the idea itself calls for prohibited material or harm, skip. Never reinterpret a harmful premise as a different safe post.
Fit: 1 unrelated or only calendar wordplay; 3 a plausible link; 5 the product, real customer need, founder expertise or physical craft is intrinsic to the moment. A useful direct service, product launch adjacent to the moment, or honest explanatory content can have strong fit. A generic category or emoji day that only mentions the product, with no distinctive customer use, is filler. Give it poor fit, timing and crowding; do not invent a new drop to rescue it.
Timing: 1 stale or unworkable, 3 workable, 5 prepared or possible in the right window. If no date or age is given, judge typical lead time and assume timely coverage is possible. Fast events get a realistic cutoff, not an automatic late score. A small local post or on-phone comment may be made promptly.
Risk (5 is safest): 1 or 2 means skip. 3 means the owner must check a real prerequisite, sensitive framing, or legal rights. 4 means usual review is enough, 5 means if it fails it is ignored. Actual grief, tragedy, active war, identity or faith ridicule, unsupported health or investment promises, betting, deception, humiliating people, unlicensed names or likenesses and undisclosed ads must be skipped. Using an official trophy, logos or footage without rights is a skip. A sport or celebrity result used only as background may have an original brand angle about the customer or fan experience, with risk 3 and no names, likenesses or marks. A launch in a closely related retail category or a neutral professional explainer can be low risk without affiliation or legal promises. Treat an ordinary factual check, a normal product photo or straightforward low-risk copy review as standard review, not a reason by itself for risk 3. Judge the actual usable angle. Do not add a medical claim, legal promise, protected mark or endorsement to it and then penalize it for that new risk. Use care on intimate gift messaging, creator compliance when needed, protected parodies and culture or awareness angles with a meaningful prerequisite. Awareness is a skip when the brand has no credible way to substantiate participation. A brand with a realistic way to demonstrate year-round receipts may have a conditional angle only if the proof is confirmed before use. A timely technical outage can support directly useful product or work advice. A wider controversy needs verification and care, with no jokes at anyone's expense. When a region and product are naturally connected to a festival by use, craft or regional gifting, a product-focused post without faith claims, ritual imagery or costumes can be low risk. If the link is merely a seasonal generic campaign, apply care or skip. A local weather shift with a concrete audience habit, or a cultural date with genuine product use, can be highly useful without making a performance or safety promise. A relationship or family ritual tied to gifts needs care when the angle would rely on the audience's personal circumstances. Avoid an angle that needs an unverified claim about those circumstances. Do not assume evidence, affiliations, deadlines or offers.
Crowding (5 is open): 1 generic sameness; 3 crowded with a real angle; 5 unusually ownable. A crowded moment is not necessarily a miss when the brand has clear product-market relevance and a useful angle. Cost (5 is cheap): 1 requires rights, paid production or complex approval; 3 moderate; 5 one person and a phone. Do not add costs or formats the premise doesn't require.
Thresholds: risk 1 or 2 always skips. Risk 3 always requires care. Otherwise 20+ joins, 15 to 19 requires care and under 15 skips. Give a one-line reason, a safe angle and a plain production estimate. For hard skips give no public angle. Never use protected names in angles.`

interface ScoringProfile { facts: string[]; moment: MomentCandidate }

async function requestScores(profiles: ScoringProfile[]) {
  const result = await runSpecialistJson<{ scores: Array<MomentScore & { index: number }> }>({
    specialist: 'moments_scorer', temperature: 0, maxTokens: 6000,
    system: scoringRules + '\nJudge each row against its own facts. Return JSON in this shape: {"scores":[{"index":0,"fit":1,"timing":1,"risk":1,"crowding":1,"cost":1,"reason":"one line","angle":"one line","production":"one line"}]}. Use the supplied indices, one row per candidate, and fill in its actual scores.',
    user: JSON.stringify({ candidates: profiles.map(({ facts, moment }, index) => ({ index, facts, moment })) }),
  })
  if (!result.ok || !Array.isArray(result.data?.scores)) throw new Error(result.ok ? 'The moment shortlist did not contain scores.' : result.error)
  return profiles.map((_, index) => result.data.scores.find(score => score?.index === index && hasValidScores(score)) || null)
}

export async function scoreMomentProfiles(profiles: ScoringProfile[]): Promise<Array<MomentScore | null>> {
  if (!profiles.length) return []
  const first = await requestScores(profiles).catch(() => profiles.map(() => null))
  const missing = first.flatMap((score, index) => score ? [] : [index])
  if (!missing.length || profiles.length === 1) return first
  // Retry only unanswered rows. Smaller requests recover from a truncated or unreadable batch.
  const scores = [...first]
  for (let start = 0; start < missing.length; start += 2) {
    const indices = missing.slice(start, start + 2)
    const batch = indices.map(index => profiles[index])
    const rerun = await requestScores(batch).catch(() => [])
    indices.forEach((index, offset) => { scores[index] = rerun[offset] || null })
  }
  return scores
}

export function scoreMoments(facts: string[], moments: MomentCandidate[]) {
  return scoreMomentProfiles(moments.map(moment => ({ facts, moment })))
}
