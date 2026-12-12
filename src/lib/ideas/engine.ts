import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  BeliefKind,
  BeliefOrigin,
  BrandPlan,
  OwnerQuestion,
  Platform,
  PostFormat,
  PostRequest,
  QuestionSource,
} from '@/lib/v1/contract'
import type { BrandData } from '@/stores/brand'
import { createBelief, type Belief, type EvidenceSource, type Polarity } from '@/actions/beliefs'
import { runAsSystem } from '@/lib/auth/system-context'
import { workspaceEntitlement } from '@/lib/billing/entitlements'
import { monthStart } from '@/lib/billing/limits'
import { billingEnabled, findPlan, planConfig } from '@/lib/billing/plans'
import { suggest, type Limits } from '@/lib/plan/model'
import { isMissingTable } from '@/lib/server/admin'
import { cleanBlancText, extractUrlsFromQuestion, findVoiceViolations, isVerifiedHttpsUrl } from './voice'

export { extractUrlsFromQuestion, isVerifiedHttpsUrl }

export const MAX_IDEAS_PER_WEEK = 3
export const MAX_NEW_QUESTIONS_PER_DAY = 1
const DAY_MS = 86_400_000

export interface IdeaCandidate {
  source: 'competitor' | 'trend'
  prompt: string
  why: string
  sourceUrl: string
  topic: string
  angle?: string
  preferredFormat?: PostFormat
  preferredPlatform?: Platform
  dedupeKey?: string
}

export interface OwnerQuestionRow {
  id: string
  brand_id: string
  post_id?: string | null
  kind: OwnerQuestion['kind']
  source: OwnerQuestion['source']
  prompt: string
  why?: string | null
  answers: OwnerQuestion['answers']
  multi: boolean
  allow_text: boolean
  allow_voice: boolean
  action?: OwnerQuestion['action'] | null
  saves_to?: OwnerQuestion['savesTo'] | null
  status: OwnerQuestion['status']
  answer?: OwnerQuestion['answer'] | null
  answered_at?: string | null
  answered_by?: string | null
  expires_at?: string | null
  created_at: string
}

export function toOwnerQuestion(row: OwnerQuestionRow): OwnerQuestion {
  return {
    id: row.id,
    brandId: row.brand_id,
    postId: row.post_id ?? null,
    kind: row.kind,
    source: row.source,
    prompt: row.prompt,
    why: row.why ?? undefined,
    answers: Array.isArray(row.answers) ? row.answers : [],
    multi: Boolean(row.multi),
    allowText: Boolean(row.allow_text),
    allowVoice: Boolean(row.allow_voice),
    action: row.action ?? undefined,
    savesTo: row.saves_to ?? undefined,
    status: row.status,
    answer: row.answer ?? undefined,
    expiresAt: row.expires_at ?? null,
    createdAt: row.created_at,
  }
}

export function toOwnerQuestionRow(q: OwnerQuestion): OwnerQuestionRow {
  return {
    id: q.id,
    brand_id: q.brandId,
    post_id: q.postId ?? null,
    kind: q.kind,
    source: q.source,
    prompt: q.prompt,
    why: q.why ?? null,
    answers: q.answers,
    multi: q.multi,
    allow_text: q.allowText,
    allow_voice: q.allowVoice,
    action: q.action ?? null,
    saves_to: q.savesTo ?? null,
    status: q.status,
    answer: q.answer ?? null,
    expires_at: q.expiresAt ?? null,
    created_at: q.createdAt,
  }
}

export function normalizeSourceUrl(url: string): string {
  try {
    const parsed = new URL(url.trim())
    parsed.hash = ''
    for (const param of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'igshid']) {
      parsed.searchParams.delete(param)
    }
    return (parsed.origin.toLowerCase() + parsed.pathname.replace(/\/+$/, '') + parsed.search).toLowerCase()
  } catch {
    return url.trim().toLowerCase()
  }
}

export function normalizeIdeaKey(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .slice(0, 140)
}

export function isoWeekLabel(date: Date): string {
  const copy = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const dayNum = copy.getUTCDay() || 7
  copy.setUTCDate(copy.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(copy.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil(((copy.getTime() - yearStart.getTime()) / DAY_MS + 1) / 7)
  return `${copy.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`
}

export function nextWeekMondayUtc(now: Date): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 9, 0, 0, 0))
  const day = d.getUTCDay() || 7 // 1 = Monday .. 7 = Sunday
  const daysUntilNextMonday = 8 - day
  d.setUTCDate(d.getUTCDate() + daysUntilNextMonday)
  return d
}

function mapBrandPlatforms(brand: BrandData): Platform[] {
  const raw = [
    ...(brand.brandInfo?.platforms || []),
    ...Object.keys(brand.brandInfo?.platformHandles || {}),
  ]
  const out: Platform[] = []
  for (const entry of raw) {
    const lower = entry.toLowerCase().trim()
    const mapped: Platform | null =
      lower === 'instagram'
        ? 'instagram'
        : lower === 'facebook'
          ? 'facebook'
          : lower === 'linkedin'
            ? 'linkedin'
            : lower === 'x' || lower === 'twitter' || lower === 'x (twitter)'
              ? 'x'
              : null
    if (mapped && !out.includes(mapped)) out.push(mapped)
  }
  return out.length ? out : ['instagram']
}

export function fallbackBrandPlan(brand: BrandData, limits: Limits, now = new Date()): BrandPlan {
  const rawGoal = (brand.brandInfo?.primaryGoals?.[0] || '').toLowerCase()
  const goal: BrandPlan['goal'] = rawGoal.includes('order') || rawGoal.includes('sale')
    ? 'more_orders'
    : rawGoal.includes('launch')
      ? 'launch'
      : rawGoal.includes('premium')
        ? 'look_premium'
        : rawGoal.includes('follow') || rawGoal.includes('reach')
          ? 'more_followers'
          : 'stay_consistent'

  const base = suggest(
    {
      brandId: brand.id,
      goal,
      pushProducts: (brand.brandInfo?.coreProducts || []).slice(0, 6),
      industry: brand.brandInfo?.industry || '',
      linked: mapBrandPlatforms(brand),
      peers: brand.brandInfo?.competitorHandles || [],
      involvement: 'weekly',
      direction: brand.strategy?.oneLineStrategy ?? brand.brandInfo?.onboardingPlanBrief,
    },
    limits,
  )
  return { ...base, updatedAt: now.toISOString() }
}

export async function resolveBrandPlanAndLimits(
  admin: SupabaseClient,
  brand: BrandData,
  now = new Date(),
): Promise<{
  plan: BrandPlan
  fromTable: boolean
  limits: Limits
  ownerId: string | null
  usedReelsThisMonth: number
  remainingReelsThisMonth: number
}> {
  const brandMeta = await admin
    .from('brands')
    .select('workspace_id, created_by')
    .eq('id', brand.id)
    .maybeSingle()

  const workspaceId = (brandMeta.data?.workspace_id as string | undefined) ?? null
  const ownerId = (brandMeta.data?.created_by as string | undefined) ?? null

  const entitlement =
    billingEnabled() && workspaceId ? await workspaceEntitlement(admin, workspaceId).catch(() => null) : null
  const billingPlan = entitlement?.plan ?? findPlan('starter') ?? planConfig().plans[0]

  const limits: Limits = {
    name: billingPlan.name,
    channels: billingPlan.limits.channels,
    reelsPerMonth: billingPlan.limits.reelsPerMonth,
    email: Boolean(process.env.RESEND_API_KEY?.trim()),
  }

  let savedPlan: BrandPlan | null = null
  const planRes = await admin.from('brand_plans').select('plan').eq('brand_id', brand.id).maybeSingle()
  if (!planRes.error && planRes.data?.plan && typeof planRes.data.plan === 'object') {
    savedPlan = planRes.data.plan as BrandPlan
  }

  const startOfMonth = monthStart(now)
  let usedReels = 0

  const reelJobsRes = await admin
    .from('reel_jobs')
    .select('id', { count: 'exact', head: true })
    .eq('brand_id', brand.id)
    .gte('created_at', startOfMonth)
  if (!reelJobsRes.error && typeof reelJobsRes.count === 'number') {
    usedReels = Math.max(usedReels, reelJobsRes.count)
  }

  const postsReelRes = await admin
    .from('posts')
    .select('id', { count: 'exact', head: true })
    .eq('brand_id', brand.id)
    .eq('format', 'reel')
    .gte('created_at', startOfMonth)
  if (!postsReelRes.error && typeof postsReelRes.count === 'number') {
    usedReels = Math.max(usedReels, postsReelRes.count)
  }

  const remainingReelsThisMonth = Math.max(0, limits.reelsPerMonth - usedReels)
  const plan = savedPlan ?? fallbackBrandPlan(brand, limits, now)

  return {
    plan,
    fromTable: Boolean(savedPlan),
    limits,
    ownerId,
    usedReelsThisMonth: usedReels,
    remainingReelsThisMonth,
  }
}

export function pickIdeaSlotFromPlan(
  plan: BrandPlan,
  options: {
    now: Date
    preferredPlatform?: Platform
    preferredFormat?: PostFormat
    remainingReelsThisMonth: number
    limits: Limits
    takenSlots?: ReadonlySet<string>
    slotOffset?: number
  },
): { platform: Platform; format: PostFormat; planSlot: string; scheduledFor: string } {
  const allowedPlatforms = plan.platforms.slice(0, options.limits.channels)
  const platformRow =
    (options.preferredPlatform
      ? allowedPlatforms.find((row) => row.platform === options.preferredPlatform)
      : undefined) || allowedPlatforms[0] || {
      platform: 'instagram' as Platform,
      postsPerWeek: 3,
      split: { static: 1, carousel: 1, reel: 1, text: 0 },
    }

  const canReel = options.remainingReelsThisMonth > 0 && platformRow.split.reel > 0
  const candidates: PostFormat[] = []
  if (options.preferredFormat) {
    if (options.preferredFormat !== 'reel' || canReel) {
      if (platformRow.split[options.preferredFormat] > 0) {
        candidates.push(options.preferredFormat)
      }
    }
  }
  const orderedFormats: PostFormat[] = ['carousel', 'static', 'reel', 'text']
  for (const fmt of orderedFormats) {
    if (fmt === 'reel' && !canReel) continue
    if (fmt === 'text' && platformRow.platform !== 'linkedin') continue
    if (platformRow.split[fmt] > 0 && !candidates.includes(fmt)) {
      candidates.push(fmt)
    }
  }
  const format: PostFormat = candidates[0] ?? (platformRow.platform === 'linkedin' ? 'text' : 'static')

  const monday = nextWeekMondayUtc(options.now)
  const week = isoWeekLabel(monday)
  const taken = options.takenSlots ?? new Set<string>()
  let slotNum = (options.slotOffset ?? 0) + 1
  while (taken.has(`${week}:${platformRow.platform}:${slotNum}`) && slotNum < 28) {
    slotNum++
  }
  const dayOffset = (slotNum - 1) % 7
  const scheduled = new Date(monday.getTime() + dayOffset * DAY_MS)

  return {
    platform: platformRow.platform,
    format,
    planSlot: `${week}:${platformRow.platform}:${slotNum}`,
    scheduledFor: scheduled.toISOString(),
  }
}

export async function readAvoidRules(admin: SupabaseClient, brandId: string): Promise<string[]> {
  const res = await admin
    .from('beliefs')
    .select('statement')
    .eq('brand_id', brandId)
    .eq('status', 'active')
    .eq('polarity', 'avoid')
    .limit(20)
  if (res.error || !res.data) return []
  return res.data.map((r) => String(r.statement || '').trim()).filter(Boolean)
}

export async function upsertBrainBelief(
  admin: SupabaseClient,
  brandId: string,
  ownerId: string | null,
  input: {
    kind: BeliefKind
    polarity?: Polarity
    statement: string
    status?: 'proposed' | 'active'
    origin: BeliefOrigin
    originKey: string
    confidence?: number
    evidence?: Array<{ sourceType: EvidenceSource; sourceRef?: string; note?: string }>
  },
): Promise<Belief | null> {
  const statement = cleanBlancText(input.statement).slice(0, 480)
  if (!statement) return null

  const existing = await admin
    .from('beliefs')
    .select('id, brand_id, kind, polarity, statement, scope, confidence, status, needs_review, review_reason, subject_user_id, origin, current_version, valid_from, valid_to, created_at, updated_at')
    .eq('brand_id', brandId)
    .eq('origin_key', input.originKey)
    .maybeSingle()

  if (existing.error && isMissingTable(existing.error)) return null
  if (existing.data) {
    const r = existing.data as Record<string, unknown>
    return {
      id: String(r.id),
      brandId: String(r.brand_id),
      kind: r.kind as BeliefKind,
      polarity: (r.polarity as Polarity) ?? 'neutral',
      statement: String(r.statement),
      scope: (r.scope as Record<string, unknown>) ?? {},
      confidence: Number(r.confidence ?? 0.7),
      status: (r.status as 'proposed' | 'active' | 'retired') ?? 'proposed',
      needsReview: Boolean(r.needs_review),
      reviewReason: (r.review_reason as string | null) ?? null,
      subjectUserId: (r.subject_user_id as string | null) ?? null,
      origin: r.origin as BeliefOrigin,
      version: Number(r.current_version ?? 1),
      validFrom: String(r.valid_from ?? new Date().toISOString()),
      validTo: (r.valid_to as string | null) ?? null,
      createdAt: String(r.created_at ?? new Date().toISOString()),
      updatedAt: String(r.updated_at ?? new Date().toISOString()),
    }
  }

  let actorId = ownerId
  if (!actorId) {
    const brandRow = await admin.from('brands').select('created_by, workspace_id').eq('id', brandId).maybeSingle()
    actorId = (brandRow.data?.created_by as string | undefined) ?? null
    if (!actorId && brandRow.data?.workspace_id) {
      const member = await admin
        .from('workspace_members')
        .select('user_id')
        .eq('workspace_id', brandRow.data.workspace_id)
        .limit(1)
        .maybeSingle()
      actorId = (member.data?.user_id as string | undefined) ?? null
    }
  }

  const created = await runAsSystem(admin, actorId || '00000000-0000-0000-0000-000000000000', () =>
    createBelief(brandId, {
      kind: input.kind,
      polarity: input.polarity ?? 'neutral',
      statement,
      status: input.status ?? 'proposed',
      origin: input.origin,
      originKey: input.originKey,
      confidence: input.confidence ?? 0.75,
      evidence: input.evidence,
    }),
  )
  return created.ok ? created.data : null
}

/**
 * Saves up to 3 ideas a week for a brand (`kind: 'idea'`, `source: 'trend' | 'competitor'`).
 * Never re-creates any idea whose source URL or topic key was ever skipped, answered or asked before.
 */
export async function saveWeeklyIdeas(
  admin: SupabaseClient,
  brand: BrandData,
  candidates: IdeaCandidate[],
  now = new Date(),
): Promise<OwnerQuestion[]> {
  if (!candidates.length) return []

  const historyRes = await admin
    .from('owner_questions')
    .select('*')
    .eq('brand_id', brand.id)
    .eq('kind', 'idea')
    .order('created_at', { ascending: false })
    .limit(250)

  if (historyRes.error) {
    if (isMissingTable(historyRes.error)) return []
    throw new Error("I couldn't read this brand's saved ideas.")
  }

  const history = ((historyRes.data || []) as OwnerQuestionRow[]).map(toOwnerQuestion)
  const weekCutoffMs = now.getTime() - 7 * DAY_MS
  const ideasThisWeek = history.filter((item) => Date.parse(item.createdAt) >= weekCutoffMs).length
  const remainingSlots = Math.max(0, MAX_IDEAS_PER_WEEK - ideasThisWeek)
  if (remainingSlots <= 0) return []

  const seenUrls = new Set<string>()
  const seenKeys = new Set<string>()
  const takenPlanSlots = new Set<string>()

  for (const item of history) {
    for (const url of extractUrlsFromQuestion(item)) {
      seenUrls.add(normalizeSourceUrl(url))
    }
    const priorTopic = item.action?.makePost?.brief?.topic
    if (priorTopic) {
      seenKeys.add(`${item.source}:${normalizeIdeaKey(priorTopic)}`)
    }
    const storedDedupe = item.action?.undo?.dedupeKey
    if (typeof storedDedupe === 'string' && storedDedupe) {
      seenKeys.add(storedDedupe)
    }
    if (item.status !== 'skipped' && item.status !== 'expired' && item.action?.makePost?.planSlot) {
      takenPlanSlots.add(item.action.makePost.planSlot)
    }
  }

  const { plan, limits, remainingReelsThisMonth } = await resolveBrandPlanAndLimits(admin, brand, now)
  const avoid = await readAvoidRules(admin, brand.id)
  let reelsLeft = remainingReelsThisMonth
  const created: OwnerQuestion[] = []

  for (const candidate of candidates) {
    if (created.length >= remainingSlots) break
    if (!isVerifiedHttpsUrl(candidate.sourceUrl)) continue

    const normUrl = normalizeSourceUrl(candidate.sourceUrl)
    const keyBasis = normalizeIdeaKey(candidate.topic) || normalizeIdeaKey(candidate.dedupeKey || '') || normUrl
    const normTopicKey = `${candidate.source}:${keyBasis}`
    if (seenUrls.has(normUrl) || seenKeys.has(normTopicKey)) continue

    const cleanPrompt = cleanBlancText(candidate.prompt)
    const cleanReason = cleanBlancText(candidate.why)
    const cleanTopic = cleanBlancText(candidate.topic).slice(0, 160)
    if (!cleanPrompt || !cleanTopic || findVoiceViolations(cleanPrompt).length > 0) continue

    const whyWithSource = cleanReason.includes(candidate.sourceUrl)
      ? cleanReason
      : `${cleanReason.replace(/[.\s]+$/, '')}. Source: ${candidate.sourceUrl}`

    const slot = pickIdeaSlotFromPlan(plan, {
      now,
      preferredPlatform: candidate.preferredPlatform,
      preferredFormat: candidate.preferredFormat,
      remainingReelsThisMonth: reelsLeft,
      limits,
      takenSlots: takenPlanSlots,
      slotOffset: ideasThisWeek + created.length,
    })
    if (slot.format === 'reel') reelsLeft = Math.max(0, reelsLeft - 1)
    takenPlanSlots.add(slot.planSlot)

    const id = randomUUID()
    const makePost: PostRequest = {
      brandId: brand.id,
      platform: slot.platform,
      format: slot.format,
      source: 'idea',
      lane: 'now',
      ideaId: id,
      planSlot: slot.planSlot,
      scheduledFor: slot.scheduledFor,
      brief: {
        topic: cleanTopic,
        angle: candidate.angle ? cleanBlancText(candidate.angle).slice(0, 240) : undefined,
        productIds: plan.pushProducts.length ? plan.pushProducts.slice(0, 3) : undefined,
        avoid: avoid.length ? avoid : undefined,
      },
    }

    const question: OwnerQuestion = {
      id,
      brandId: brand.id,
      postId: null,
      kind: 'idea',
      source: candidate.source,
      prompt: cleanPrompt,
      why: whyWithSource,
      answers: [
        { label: 'Make it', value: 'make_it' },
        { label: 'Skip', value: 'skip' },
      ],
      multi: false,
      allowText: false,
      allowVoice: false,
      action: {
        makePost,
        undo: { dedupeKey: normTopicKey, sourceUrl: candidate.sourceUrl },
      },
      status: 'open',
      createdAt: now.toISOString(),
    }

    const ins = await admin.from('owner_questions').insert(toOwnerQuestionRow(question))
    if (ins.error) {
      if (isMissingTable(ins.error)) return created
      continue
    }

    seenUrls.add(normUrl)
    seenKeys.add(normTopicKey)
    created.push(question)
  }

  return created
}

export function utcDayBounds(now: Date): { startIso: string; endIso: string } {
  const day = now.toISOString().slice(0, 10)
  return {
    startIso: `${day}T00:00:00.000Z`,
    endIso: `${day}T23:59:59.999Z`,
  }
}

/**
 * Enforces:
 * 1. No brand gets more than 1 new question (`kind: 'question'`) a day.
 * 2. No question ever appears without answer buttons (`answers.length >= 2`).
 * 3. Every prompt passes Contract section 5 voice rules.
 */
export async function saveDailyQuestion(
  admin: SupabaseClient,
  input: {
    brandId: string
    postId?: string | null
    source: Extract<QuestionSource, 'post' | 'weekly' | 'monthly'>
    prompt: string
    why?: string
    answers: OwnerQuestion['answers']
    multi?: boolean
    allowText?: boolean
    allowVoice?: boolean
    savesTo?: OwnerQuestion['savesTo']
    meta?: Record<string, unknown>
  },
  now = new Date(),
): Promise<{ saved: boolean; question?: OwnerQuestion; reason?: 'daily_limit' | 'missing_buttons' | 'voice_violation' | 'missing_table' }> {
  const answers = (input.answers || [])
    .map((a) => ({
      label: cleanBlancText(a.label),
      value: a.value.trim(),
      ...(a.imageUrl ? { imageUrl: a.imageUrl } : {}),
    }))
    .filter((a) => a.label && a.value)

  if (answers.length < 2) {
    return { saved: false, reason: 'missing_buttons' }
  }

  const prompt = cleanBlancText(input.prompt)
  const why = input.why ? cleanBlancText(input.why) : undefined
  if (!prompt || findVoiceViolations(prompt).length > 0 || (why && findVoiceViolations(why).length > 0)) {
    return { saved: false, reason: 'voice_violation' }
  }

  const { startIso, endIso } = utcDayBounds(now)
  const todayCheck = await admin
    .from('owner_questions')
    .select('id')
    .eq('brand_id', input.brandId)
    .eq('kind', 'question')
    .gte('created_at', startIso)
    .lte('created_at', endIso)
    .limit(MAX_NEW_QUESTIONS_PER_DAY)

  if (todayCheck.error) {
    if (isMissingTable(todayCheck.error)) return { saved: false, reason: 'missing_table' }
    throw new Error("I couldn't check today's question limit.")
  }

  if ((todayCheck.data?.length ?? 0) >= MAX_NEW_QUESTIONS_PER_DAY) {
    return { saved: false, reason: 'daily_limit' }
  }

  // Only link post_id when that post actually exists in public.posts (foreign key safety).
  let verifiedPostId: string | null = null
  if (input.postId) {
    const postCheck = await admin.from('posts').select('id').eq('id', input.postId).eq('brand_id', input.brandId).maybeSingle()
    if (!postCheck.error && postCheck.data?.id) {
      verifiedPostId = String(postCheck.data.id)
    }
  }

  const question: OwnerQuestion = {
    id: randomUUID(),
    brandId: input.brandId,
    postId: verifiedPostId,
    kind: 'question',
    source: input.source,
    prompt,
    why,
    answers,
    multi: Boolean(input.multi),
    allowText: Boolean(input.allowText),
    allowVoice: Boolean(input.allowVoice),
    action: input.meta ? { undo: input.meta } : undefined,
    savesTo: input.savesTo,
    status: 'open',
    createdAt: now.toISOString(),
  }

  const ins = await admin.from('owner_questions').insert(toOwnerQuestionRow(question))
  if (ins.error) {
    if (isMissingTable(ins.error)) return { saved: false, reason: 'missing_table' }
    throw new Error("I couldn't save the question.")
  }

  return { saved: true, question }
}
