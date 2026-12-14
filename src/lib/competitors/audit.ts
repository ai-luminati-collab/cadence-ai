import { median } from '@/lib/agents/learning'
import type { CompetitorPost } from './data'

/**
 * The onboarding audit (brief 3, section 6): for the brand and each approved competitor, per platform, what their
 * best posts share that their worst posts do not. Signals to try, never proof.
 *
 * The method agreed with Yash: about 20 recent posts per account, each judged against that account's own usual (so no
 * follower counts are needed), best 5 against worst 5, posts under a week old and giveaways left out, and a pattern
 * only counts when at least 3 of the best have it and none of the worst. Too few posts means "not enough data", no winners.
 */

export type AuditPlatform = 'instagram' | 'linkedin' | 'facebook'
export const AUDIT_PLATFORMS: AuditPlatform[] = ['instagram', 'linkedin', 'facebook']

export type AuditPost = {
  link: string
  date: string
  format: string
  firstLine?: string
  likes?: number
  comments?: number
  picture?: string
}

export type AuditAccount = {
  side: 'brand' | 'competitor'
  name: string
  platform: AuditPlatform
  status: 'read' | 'failed' | 'skipped'
  postsRead: number
  usual: number | null
  enoughData: boolean
  best: AuditPost[]
  worst: AuditPost[]
  tryThis: string[]
  note?: string
}

export type OnboardingAudit = { ranAt: string; accounts: AuditAccount[] }

export type AuditTarget = {
  side: 'brand' | 'competitor'
  name: string
  handles: Partial<Record<AuditPlatform, string>>
}

export type PullPosts = (platform: AuditPlatform, profile: string) => Promise<{ posts: CompetitorPost[]; reason?: string } | null>

const ENOUGH = 10
const SHOW = 5
const NEEDED_IN_BEST = 3
const dayMs = 86_400_000
const GIVEAWAY = /\b(giveaway|give away|contest|sweepstakes?|enter to win|win an?|chance to win|raffle)\b/i
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const PLATFORM_NAME: Record<AuditPlatform, string> = { instagram: 'Instagram', linkedin: 'LinkedIn', facebook: 'Facebook' }

const interactions = (post: CompetitorPost) => (post.likes ?? 0) + (post.comments ?? 0)
const toAuditPost = (post: CompetitorPost): AuditPost => ({
  link: post.link, date: post.date, format: post.format, firstLine: post.firstLine,
  likes: post.likes, comments: post.comments, picture: post.picture,
})

/** What a post has that could explain why it did well. Each key maps to a plain "Try …" line. */
function traits(post: CompetitorPost): string[] {
  const line = post.firstLine?.trim() || ''
  const out = ['format:' + post.format]
  if (line.includes('?')) out.push('question')
  if (/\d/.test(line)) out.push('number')
  if (line && line.length <= 60) out.push('short')
  if (line.length > 120) out.push('long')
  const day = new Date(post.date + 'T12:00:00Z').getUTCDay()
  if (Number.isFinite(day)) out.push('day:' + day)
  return out
}

function tryLine(trait: string): string {
  if (trait.startsWith('format:')) return `Try more ${trait.slice(7)} posts`
  if (trait.startsWith('day:')) return `Try posting on ${DAYS[Number(trait.slice(4))]}s`
  return {
    question: 'Try opening with a question',
    number: 'Try a number in the first line',
    short: 'Try a short first line (under 60 characters)',
    long: 'Try a longer first line that says the whole point',
  }[trait] || ''
}

/** What an account with no readable posts means, in the owner's words. */
export function emptyNote(base: Pick<AuditAccount, 'side' | 'name' | 'platform'>): string {
  const platform = PLATFORM_NAME[base.platform]
  return base.side === 'brand'
    ? `${base.name} hasn't posted on ${platform} yet, or the account is private. That's fine: your plan starts from zero.`
    : `${base.name} has no public ${platform} posts BLANC could read.`
}

export function judgeAccount(
  base: Pick<AuditAccount, 'side' | 'name' | 'platform'>, posts: CompetitorPost[], now: Date,
): AuditAccount {
  const cutoff = new Date(now.getTime() - 7 * dayMs).toISOString().slice(0, 10)
  const eligible = posts.filter(post => post.date <= cutoff && post.likes !== undefined && post.comments !== undefined &&
    !GIVEAWAY.test(post.firstLine || ''))
  const usual = eligible.length >= 5 ? median(eligible.map(interactions)) : null
  const account: AuditAccount = {
    ...base, status: 'read', postsRead: posts.length, usual, enoughData: eligible.length >= ENOUGH,
    best: [], worst: [], tryThis: [],
  }
  if (!posts.length) return { ...account, note: emptyNote(base) }
  if (!account.enoughData) {
    // Too few to call winners, but the owner still sees what there is: best half against the rest.
    const usable = posts.filter(post => post.likes !== undefined && !GIVEAWAY.test(post.firstLine || ''))
      .sort((a, b) => interactions(b) - interactions(a) || b.date.localeCompare(a.date))
    if (usable.length < 2) {
      return { ...account, note: `Only ${usable.length} post with likes so far, too few to compare.` }
    }
    const top = Math.min(SHOW, Math.ceil(usable.length / 2))
    return {
      ...account,
      best: usable.slice(0, top).map(toAuditPost),
      worst: usable.slice(top).slice(-SHOW).reverse().map(toAuditPost),
      note: `Only ${usable.length} posts with likes, so this is a first look, not a verdict.`,
    }
  }

  const ranked = [...eligible].sort((a, b) => interactions(b) - interactions(a) || b.date.localeCompare(a.date))
  const best = ranked.slice(0, SHOW)
  const worst = ranked.slice(-SHOW).reverse()
  if (interactions(best[best.length - 1]) <= interactions(worst[0])) {
    return { ...account, note: 'The groups overlap on likes and comments. There’s no clear pattern to test.' }
  }
  const inBest = new Map<string, number>()
  for (const post of best) for (const trait of new Set(traits(post))) inBest.set(trait, (inBest.get(trait) || 0) + 1)
  const inWorst = new Set(worst.flatMap(traits))
  const tryThis = [...inBest.entries()]
    .filter(([trait, count]) => count >= NEEDED_IN_BEST && !inWorst.has(trait))
    .sort((a, b) => b[1] - a[1])
    .map(([trait]) => tryLine(trait)).filter(Boolean).slice(0, 3)

  return {
    ...account,
    best: best.map(toAuditPost),
    worst: worst.map(toAuditPost),
    tryThis,
    note: `${eligible.length} posts compared with this account's usual of ${usual} likes and comments. ` +
      (tryThis.length ? 'These are things to test, not proof.' : 'The best and worst posts share no clear pattern yet.'),
  }
}

/**
 * Pull and judge every account. A few pulls run at once (the Apify plan allows 5 runs at a time), a fixed number of
 * pulls per audit, and no pull starts so late that it could outlive the server's time limit: those are "skipped".
 */
export async function runAudit(
  targets: AuditTarget[], pull: PullPosts, now: Date,
  options: { concurrency?: number; maxPulls?: number; startCutoffMs?: number; clock?: () => number } = {},
): Promise<OnboardingAudit> {
  const { concurrency = 4, maxPulls = 18, startCutoffMs = 160_000, clock = Date.now } = options
  const started = clock()
  const jobs = targets.flatMap(target => AUDIT_PLATFORMS.flatMap(platform => {
    const profile = target.handles[platform]
    return profile ? [{ side: target.side, name: target.name, platform, profile }] : []
  }))
  const accounts: AuditAccount[] = new Array(jobs.length)
  let next = 0
  let pulls = 0

  const worker = async () => {
    while (next < jobs.length) {
      const index = next++
      const job = jobs[index]
      const base = { side: job.side, name: job.name, platform: job.platform }
      if (pulls >= maxPulls || clock() - started > startCutoffMs) {
        accounts[index] = { ...base, status: 'skipped', postsRead: 0, usual: null, enoughData: false, best: [], worst: [], tryThis: [],
          note: `Didn't get to ${PLATFORM_NAME[job.platform]} for ${job.name} this time.` }
        continue
      }
      pulls++
      const result = await pull(job.platform, job.profile).catch(() => null)
      accounts[index] = result
        ? result.posts.length || !result.reason ? judgeAccount(base, result.posts, now)
          : judgeAccount(base, [], now)
        : { ...base, status: 'failed', postsRead: 0, usual: null, enoughData: false, best: [], worst: [], tryThis: [],
          note: `Couldn't read ${PLATFORM_NAME[job.platform]} for ${job.name}, moving on.` }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, jobs.length)) }, worker))
  return { ranAt: new Date(now).toISOString(), accounts }
}
