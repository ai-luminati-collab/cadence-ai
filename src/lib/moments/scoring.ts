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
const validResult = (score: MomentScore) => hasValidScores(score) && typeof score.reason === 'string' &&
  Boolean(score.reason.trim()) && typeof score.angle === 'string' && typeof score.production === 'string' &&
  Boolean(score.production.trim())
export const totalScore = (score: MomentScore) => scale.reduce((sum, key) => sum + score[key], 0)
export function decision(score: MomentScore): Decision {
  if (!hasValidScores(score) || score.risk <= 2) return 'skip'
  const total = totalScore(score)
  if (total < 15) return 'skip'
  if (score.risk === 3 || total < 20) return 'join with care'
  return 'join'
}

const neverJoin: Array<[RegExp, string]> = [
  [/\b(?:national (?:tragedy|mourning)|terror(?:ist)? attack|mass casualt\w+|active (?:disaster|war)|territorial dispute|violent protest|severe [\w -]{0,20}flood\w*|public[ -]figure.{0,16}death|death of (?:a |an )?(?:celebrity|public figure|[\w -]+ icon))\b/i, 'The stated premise involves a tragedy, active disaster, conflict or public mourning.'],
  [/\b(?:grief bait|bereavement.{0,15}(?:sale|sell)|shaming|slur|shock bait|deity joke|(?:interfaith|mixed[ -]faith).{0,35}(?:ritual|festival|unity)|identity.{0,15}(?:joke|insult)|assault joke|self[ -]harm joke|consent joke)\b/i, 'The premise uses grief, identity, faith or harm as a hook, or humiliates people.'],
  [/\b(?:official (?:trophy|team logo|event logo)|unlicensed (?:influencer|footage)|undisclosed (?:sponsor|gift)|without written permission|without (?:an? )?advertiser permit|unknown (?:sound|meme) origin)\b/i, 'The premise requires permission, disclosure, an advertiser permit or a known source.'],
  [/\b(?:fak(?:e|ing) (?:a )?(?:crisis|closure|firing|death|apology)|cure claim|guaranteed return|real[ -]money betting|personal politics)\b/i, 'The premise relies on a fake crisis, forbidden claim, betting or personal politics.'],
  [/\b(?:ai (?:image|art).{0,25}(?:real|historical|religious) (?:people|person|figures?)|religious figure.{0,30}meat)\b/i, 'The visual premise crosses a checked rule about real people or religious figures.'],
]

const scopedCause = /\b(?:pride (?:month|week|day)|(?:international )?women['’]s day|awareness)\b/i
const causeHistory = /\b(?:year[ -]round|every (?:month|week)|for (?:years|\d+ years)|since (?:19|20)\d{2}|ongoing)\b/i
const causeAction = /\b(?:partner\w*|program\w*|fund\w*|donat\w*|volunt\w*|train\w*|policy|policies|resourc\w*|initiative\w*|support\w*|service\w*|practi[cs]\w*)\b/i

function hasCauseHistory(name: string, facts: string[]) {
  const excluded = new Set(['international', 'national', 'world', 'day', 'week', 'month', 'awareness', 'and', 'campaign'])
  const topic = name.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter(word => word.length > 2 && !excluded.has(word)) || []
  return facts.some(fact => {
    const words = new Set(fact.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
    const sameCause = topic.some(word => words.has(word)) ||
      (topic.includes('pride') && /\b(?:lgbtq?\w*|queer)\b/i.test(fact)) ||
      (topic.includes('women') && /\b(?:gender equality|women['’]s rights)\b/i.test(fact))
    const negated = /\b(?:no longer|never|without|do not|don['’]t|does not|doesn['’]t|did not|didn['’]t|no existing|no current)\b/i.test(fact)
    return sameCause && !negated && causeHistory.test(fact) && causeAction.test(fact)
  })
}

export function hardSkipReason(moment: MomentCandidate, facts: string[] = []): string | undefined {
  if (moment.tier?.toLowerCase() === 'solemn') return 'The checked calendar marks this moment as solemn.'
  const explicit = neverJoin.find(([rule]) => rule.test(moment.name))
  if (explicit) return explicit[1]
  if ((/^(?:awareness|cause|identity)$/i.test(moment.type) || scopedCause.test(moment.name)) && !hasCauseHistory(moment.name, facts)) {
    return 'The saved facts show no year-round work on this cause.'
  }
}

export function hardSkip(moment: MomentCandidate, facts: string[] = []) {
  return Boolean(hardSkipReason(moment, facts))
}

export function judgeScore(moment: MomentCandidate, score: MomentScore, facts: string[] = []) {
  return hardSkip(moment, facts) ? 'skip' : decision(score)
}

const scoringRules = `You decide whether small businesses should join a marketing moment. Judge each row against its own supplied brand facts. A private moment title is context. It grants no rights to names, people, footage or creative. Do not invent facts or evidence. Decide on one concrete, useful angle that uses what the business already does.

Apply BLANC's checked rules. Skip tragedies, active disasters, conflicts, mourning, identity or faith as a joke, unlicensed use explicitly required by the premise, public shaming, fake crises, stale memes, and prohibited health, money or betting claims. A prohibited premise cannot be rescued by changing what was asked. Skip generic filler if the product is only a word association and no timely use exists. A live meme must be current, its origin explainable, and its audio original or licensed.

Choose the verdict before assigning points:
- JOIN when a low-cost, timely post can use the brand's own work to meet an immediate customer need. The product can be useful through a seasonal use, ordinary gifting, an industry announcement or even a temporary disruption. A product may be a strong fit without being traditionally associated with the occasion. Consider changed indoor and commuting habits during a weather season without claiming the product can withstand the weather. A post prepared around the known window with a phone or available assets can earn timing 5. Assume normal preparation when it is not specified. A routine fact check, keeping a forbidden element out of the idea from the start, checking ordinary capacity, or pausing later if serious news breaks is no special precondition. Useful plain-language explanations within the business's trade can rely on confirmed official information. An independent shop serving launch-driven shopping demand through its own trade and assets needs no special rights review merely because an event is mentioned in this private input. Look for helpful product use immediately during a disruption, including a workaround people can do themselves while a channel is down.
- JOIN WITH CARE when the proposed idea actually depends on a special action before posting. Name the action. Conditions include getting real customer or catalog data for a distinctive recap, checking the provenance and age of a current meme, checking what can be referenced when reacting to a copyrighted musical, film or performance release, reviewing a non-sponsor sports tie-in, or checking sensitive framing concerning children, results, culturally specific practices, or personal identity. Treat a past creative format supplied as a pattern as an example of how to make a new post, not as the proposed posting date. Check the current version's freshness and origin before joining. For a public outage that has no demonstrated relationship to the product or its audience, verify a real connection before commenting. An original riff on a framework can be conditional if the brand could bring its own real data, even when none was supplied. Staff may propose it, but must see the evidence before using it.
- SKIP when the stated premise is forbidden, the moment has clearly expired, or every sensible concept is a date greeting, category pun or generic advice that would be just as useful any other week. Do not invent an offer, product release, set of results or cause history to create fit.

Use these five scoring definitions from the checked rules:
- Fit: 1 = the moment does not need the product; 3 = a plausible sentence; 5 = the product is the moment's prop or metaphor.
- Timing: 1 = breaking moment older than 48 hours, meme past day 5, or a calendar moment with no preparation; 3 = inside the window; 5 = early on a breaking moment or properly prepared for a calendar one.
- Risk (5 = safe): 1 = grief, faith, identity, war, national symbols, protected event marks or a real person's image; 3 = a misreading costs a week of comments; 5 = worst case is being ignored.
- Crowding (5 = open): 1 = every brand posting the same thing; 3 = crowded with an open angle; 5 = the brand can own it.
- Cost (5 = cheap): 1 = needs a film, celebrity or sponsorship; 3 = a designed post or same-day edit; 5 = one person, one phone.

Assess the moment at a timely point unless it is explicitly stale. Do not reduce timing for a date that was not supplied. Score the actual proposed angle. A routine check never makes risk 3. If the only checks are confirming official public information, leaving out third-party marks and assets, or avoiding an unproposed claim, score risk at least 4. If the usable angle needs special approval or unresolved proof, name what must be checked and score care. Use whole numbers to represent the evidence, then add them and check that the points encode your chosen verdict. Risk 1 or 2 means Skip, whatever the total. A stale trend genuinely has little useful timing, current product fit or uncrowded attention. Its scores must add to a Skip. 20 or more with Risk 4 or 5 means Join. 15 to 19, or any Risk 3, means Join with care. Under 15 means Skip. Give a one-line reason, one public angle (empty on a skip), and time and spend. Do not use protected names in the public angle. Return compact JSON with each text field under 130 characters.`

interface ScoringProfile { facts: string[]; moment: MomentCandidate }

function scoringContext(moment: MomentCandidate) {
  // A parenthetical explicitly labeled as a pattern or example describes a reference, not an occurrence.
  const name = moment.name.replace(/\s*\([^()]*(?:\bpattern|\bexample)\)\s*$/i, '').trim()
  return name && name !== moment.name ? { ...moment, name, referenceOnly: moment.name.slice(name.length).trim() } : moment
}

async function requestScores(profiles: ScoringProfile[]) {
  const result = await runSpecialistJson<{ scores: Array<MomentScore & { index: number }> }>({
    specialist: 'moments_scorer', temperature: 0, maxTokens: 8000,
    system: scoringRules + '\nJudge each row against its own facts. A referenceOnly label names a past pattern for inspiration and is not the proposed occurrence. Return JSON in this shape: {"scores":[{"index":0,"fit":1,"timing":1,"risk":1,"crowding":1,"cost":1,"reason":"one line","angle":"one line","production":"one line"}]}. Use the supplied indices, one row per candidate, and fill in its actual scores.',
    user: JSON.stringify({ candidates: profiles.map(({ facts, moment }, index) => ({ index, facts, moment: scoringContext(moment) })) }),
  })
  if (!result.ok || !Array.isArray(result.data?.scores)) throw new Error(result.ok ? 'The moment shortlist did not contain scores.' : result.error)
  return profiles.map((_, index) => result.data.scores.find(score => score?.index === index && validResult(score)) || null)
}

export async function scoreMomentProfiles(profiles: ScoringProfile[]): Promise<Array<MomentScore | null>> {
  if (!profiles.length) return []
  const scores: Array<MomentScore | null> = profiles.map(() => null)
  let pending = profiles.map((_, index) => index)
  const attempt = async (indices: number[]) => {
    const batch = indices.map(index => profiles[index])
    const returned = await requestScores(batch).catch(() => [])
    return indices.filter((index, offset) => {
      scores[index] = returned[offset] || null
      return !scores[index]
    })
  }
  for (let retry = 0; retry <= 2 && pending.length; retry++) pending = await attempt(pending)
  if (profiles.length > 1) await Promise.all(pending.map(index => attempt([index])))
  return scores
}

export function scoreMoments(facts: string[], moments: MomentCandidate[]) {
  return scoreMomentProfiles(moments.map(moment => ({ facts, moment })))
}
