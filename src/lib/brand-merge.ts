/**
 * Three-way merge for brand data (pure TypeScript).
 *
 * base   = what both sides last agreed on
 * local  = this browser
 * server = what is saved now (another tab, device, teammate or background job)
 *
 * Whatever only one side changed is kept. Lists with ids (posts, tasks, chats) merge item by item.
 * If both changed the same value, the person in front of this screen wins, except that a post
 * known to be live on a platform is never forgotten.
 */

type Obj = Record<string, unknown>

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const isObj = (v: unknown): v is Obj => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const hasIds = (v: unknown): v is Obj[] =>
  Array.isArray(v) && v.length > 0 && v.every((x) => isObj(x) && typeof x.id === 'string')

/** Values that only make sense whole. */
const ATOMIC = new Set(['verificationReport', 'qcReport', 'reelShootSheet'])
const PUBLISH_RANK: Record<string, number> = { failed: 1, publishing: 2, unknown: 3, published: 4 }
const SERVER_COPY_FIELDS = new Set([
  'stage1Approved',
  'stage2Ready',
  'productionStatus',
  'productionError',
  'copyJobId',
  'copyJobStatus',
  'copyJobStartedAt',
  'copyJobDeadlineAt',
  'copyJobUpdatedAt',
  'copyJobRequestId',
  'copyJobInputHash',
  'pendingQuestions',
  'pendingQuestionFields',
  'needsDetails',
  'holdReason',
  'automaticMissingFacts',
  'deliverableMode',
  'assetBrief',
  'visualLayout',
  'innerCopyHeadline',
  'innerCopySubcopy',
  'carouselSlides',
  'reelShootSheet',
  'platformCaptions',
  'qcScore',
  'qcPassed',
  'verificationReport',
])

function isServerCopyCompletion(base: Obj, local: Obj, server: Obj): boolean {
  const serverFinished =
    (server.copyJobStatus === 'ready' || server.copyJobStatus === 'questions' || server.copyJobStatus === 'failed') ||
    (server.stage2Ready === true && server.productionStatus === 'ready')
  if (!serverFinished) return false
  const localStaleInFlight =
    local.productionStatus === 'queued' ||
    local.productionStatus === 'producing' ||
    (!local.stage2Ready && Boolean(server.stage2Ready))
  const serverAdvanced =
    !same(server.productionStatus, base.productionStatus) ||
    !same(server.copyJobStatus, base.copyJobStatus) ||
    !same(server.stage2Ready, base.stage2Ready) ||
    !same(server.outerCaption, base.outerCaption)
  return localStaleInFlight && serverAdvanced
}

function mergePublishEntry(local: unknown, server: unknown): unknown {
  if (!isObj(local)) return server
  if (!isObj(server)) return local
  const a = PUBLISH_RANK[String(local.status)] || 0
  const b = PUBLISH_RANK[String(server.status)] || 0
  if (a !== b && Math.max(a, b) === 4) return a > b ? local : server
  return String(server.at || '') > String(local.at || '') ? server : local
}

function mergeLists(base: Obj[], local: Obj[], server: Obj[]): Obj[] {
  const baseById = new Map(base.map((x) => [x.id, x]))
  const localById = new Map(local.map((x) => [x.id, x]))
  const serverById = new Map(server.map((x) => [x.id, x]))
  const out: Obj[] = []
  for (const l of local) {
    const s = serverById.get(l.id)
    const b = baseById.get(l.id)
    if (s) out.push(mergeValue(b, l, s) as Obj)
    else if (!b || !same(l, b)) out.push(l) // new here, or changed here after the other side removed it
  }
  for (const s of server) {
    if (localById.has(s.id)) continue
    const b = baseById.get(s.id)
    if (!b || !same(s, b)) out.push(s)
  }
  return out
}

function mergeValue(base: unknown, local: unknown, server: unknown, key = ''): unknown {
  if (same(local, server) || same(server, base)) return local
  if (same(local, base)) return server
  if (ATOMIC.has(key)) return local
  if (key === 'publishStatus') return [local, server].find((v) => v === 'tracking' || v === 'published') ?? local

  const idLists = [base, local, server].filter((v) => v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0))
  if (Array.isArray(local) && Array.isArray(server)) {
    if (idLists.every(hasIds)) return mergeLists((base as Obj[]) || [], local as Obj[], server as Obj[])
    if ([...local, ...server].every((v) => typeof v === 'string')) {
      const b = new Set((Array.isArray(base) ? base : []) as string[])
      const s = new Set(server as string[])
      const kept = (local as string[]).filter((v) => s.has(v) || !b.has(v))
      return [...kept, ...(server as string[]).filter((v) => !b.has(v) && !kept.includes(v))]
    }
    return local
  }

  if (isObj(local) && isObj(server)) {
    const b = isObj(base) ? base : {}
    const serverWonCopy = isServerCopyCompletion(b, local, server)
    const out: Obj = {}
    for (const k of new Set([...Object.keys(local), ...Object.keys(server)])) {
      if (serverWonCopy && SERVER_COPY_FIELDS.has(k)) {
        if (server[k] !== undefined) out[k] = server[k]
        continue
      }
      if (serverWonCopy && k === 'outerCaption') {
        const localEditedNonEmpty = typeof b.outerCaption === 'string' && b.outerCaption.trim().length > 0 && !same(local.outerCaption, b.outerCaption)
        const chosen = localEditedNonEmpty ? local.outerCaption : server.outerCaption
        if (chosen !== undefined) out[k] = chosen
        continue
      }
      const value =
        key === 'publishResults' && !same(local[k], b[k]) && !same(server[k], b[k])
          ? mergePublishEntry(local[k], server[k])
          : mergeValue(b[k], local[k], server[k], k)
      if (value !== undefined) out[k] = value
    }
    return out
  }
  return local
}

export function mergeBrandThreeWay<T>(base: T | undefined, local: T, server: T): T {
  return mergeValue(base, local, server) as T
}

/**
 * Add newly planned posts to a calendar without touching anything already there.
 * A new post is skipped when its day and platform are taken or the day has passed.
 */
export function addPlannedPosts<P extends { id: string; date: string; platform: string }>(
  existing: P[],
  planned: P[],
  today: string
): { calendar: P[]; added: P[] } {
  const slot = (p: P) => `${p.date}|${p.platform.trim().toLowerCase()}`
  const taken = new Set(existing.map(slot))
  const added: P[] = []
  for (const p of planned) {
    if (p.date < today || taken.has(slot(p))) continue
    taken.add(slot(p))
    added.push(p)
  }
  return { calendar: [...existing, ...added], added }
}

/** First day after today (and after `notBefore`) with no post on it. */
export function nextFreeDate(posts: Array<{ date: string }>, today: string): string {
  const taken = new Set(posts.map((p) => p.date))
  const day = new Date(`${today}T12:00:00Z`)
  do day.setUTCDate(day.getUTCDate() + 1)
  while (taken.has(day.toISOString().slice(0, 10)))
  return day.toISOString().slice(0, 10)
}
