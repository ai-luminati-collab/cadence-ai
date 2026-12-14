import type { SupabaseClient } from '@supabase/supabase-js'
import { chatMarkets, monthMoments } from './month-moments'
import type { BrandData, CalendarPost } from '@/stores/brand'
import { getVerificationStatus } from '@/lib/verification-status'
import { checkedArtwork } from '@/lib/post-artwork'
import { usesPostPicture } from '@/lib/post-design'
import { computeJobInputHash, enqueuePostJob } from '@/lib/posts/jobs'
import { runPostJob } from '@/lib/posts/runner'
import { calendarPostFromRow, rowFieldsFromCalendarPost, type PostRow } from '@/lib/posts/types'
import { readBrandDocument, updateBrandDocumentVersioned } from '@/lib/server/brand-document'
import { AUDIT_PLATFORMS, runAudit } from '@/lib/competitors/audit'
import { profileLink } from '@/lib/competitors/data'
import { instagramHandle } from './business-link'
import { chatProviders } from './providers'
import { chatRpc, reserveBrandChatWorkspace } from './production'
import { monthReadiness } from './job-state'
import { ChatSpendLimit } from './spend'
import { chatWeek } from './delivery'
import { monthSlots, planMonth, seededMonthPost, writeMonthPost, type MonthPlan } from './month'
import { isProofMapPreview } from './preview'
import { logChatFailure } from './chat-failure'

const postRows = async (db: SupabaseClient, brandId: string, session: MonthPlan) => {
  if (!session.postIds.length) return []
  const rows = await db.from('posts').select('*').eq('brand_id', brandId).in('id', session.postIds)
  if (rows.error) throw rows.error
  return (rows.data || []) as PostRow[]
}

export function monthPostReady(brand: BrandData, post: CalendarPost) {
  if (post.chatMonth?.held || !post.stage2Ready || !post.outerCaption?.trim() || getVerificationStatus(post) !== 'passed') return false
  if (post.format === 'Reel') return Boolean(post.reel?.url)
  return !usesPostPicture(post, brand.brandInfo?.industry) || checkedArtwork(brand, post)?.author === 'claude'
}

export async function writeChatMonthPost(db: SupabaseClient, brand: BrandData, post: CalendarPost) {
  const setup = brand.chatOnboarding
  const month = setup?.monthSession
  const assigned = [month, ...setup?.priorMonths || []].find(candidate => candidate?.id === post.chatMonth?.sessionId)
  const kit = assigned?.kitSnapshot || setup?.brandKit
  if (!post.chatMonth || !assigned || !kit || kit.version !== post.kitVersion) {
    throw new Error('The Brand Kit version for this post is unavailable.')
  }
  const { claude } = chatProviders(chatRpc(db), { brandId: brand.id, id: null },
    amount => reserveBrandChatWorkspace(db, brand.id, amount))
  return writeMonthPost(post, kit, claude)
}

async function compareProfiles(links: string[], providers: ReturnType<typeof chatProviders>, now: Date) {
  const profiles = new Map<string, typeof AUDIT_PLATFORMS[number]>()
  for (const link of links) {
    for (const platform of AUDIT_PLATFORMS) {
      const url = profileLink(platform, link)
      if (url) profiles.set(url, platform)
    }
    if (profiles.size >= 3) break
  }
  if (!profiles.size) return []
  const targets = [...profiles].map(([name, platform]) => ({ side: 'competitor' as const, name, handles: { [platform]: name } }))
  const audit = await runAudit(targets, async (platform, url) => {
    if (platform !== 'instagram') return { posts: await providers.publicPosts(platform, url) }
    const handle = instagramHandle(url)
    return handle ? providers.instagram(handle) : null
  }, now)
  return audit.accounts.filter(row => row.enoughData && row.tryThis.length)
    .map(row => ({ profile: row.name, sample: row.postsRead, tests: row.tryThis }))
}

async function planFirstMonth(db: SupabaseClient, brandId: string, now: Date) {
  const lease = { id: crypto.randomUUID(), at: now.toISOString() }
  let claimed = false
  const snapshot = await updateBrandDocumentVersioned(brandId, doc => {
    claimed = false
    const setup = doc.chatOnboarding
    if (setup?.onboardingStep !== 'prepare_month' || !setup.brandKit?.readyAt || !setup.postingScope
      || setup.monthSession || setup.monthPlanFailure
      || setup.monthPlanLease && now.getTime() - Date.parse(setup.monthPlanLease.at) < 4 * 60_000) return null
    claimed = true
    return { ...doc, postsMigratedAt: doc.postsMigratedAt || lease.at, chatOnboarding: { ...setup, monthPlanLease: lease } }
  }, db)
  const setup = snapshot.data?.chatOnboarding
  if (!snapshot.ok || !claimed || !setup?.brandKit || !setup.postingScope) return
  const start = setup.renewal?.requestedAt || setup.firstMonthStartedAt || lease.at
  const slots = monthSlots(brandId, setup.postingScope, setup.timeZone, new Date(start), setup.trialWeeks || 4, setup.renewal?.start)
  try {
    const cutoff = slots.at(-1)?.date
    if (!cutoff) throw new Error('The confirmed plan has no posting slots.')
    const session: MonthPlan = {
      id: crypto.randomUUID(), status: 'building', cutoff, startedAt: start, postIds: slots.map(slot => slot.id),
      kitVersion: setup.brandKit.version, kitSnapshot: setup.brandKit, renewalMonth: setup.renewal?.reviewBy,
    }
    const providers = chatProviders(chatRpc(db), { brandId, id: null }, amount => reserveBrandChatWorkspace(db, brandId, amount))
    const comparisons = await compareProfiles(setup.postingScope.competitors, providers, now)
    // Festivals and other dated moments are options for the plan, chosen for where the brand's customers are.
    const moments = monthMoments(chatMarkets(setup), slots[0].date, cutoff)
    const plan = await planMonth(slots, setup.brandKit, setup, providers.claude, comparisons, moments)
    session.strategy = plan.strategy
    const rows = slots.map(slot => {
      const idea = plan.slots.get(slot.id)!
      const post = seededMonthPost(slot, session, idea.idea, idea.moment, idea)
      const row = rowFieldsFromCalendarPost(brandId, post, { source: 'plan', planSlot: 'chat:' + slot.id, scheduledFor: slot.scheduledFor })
      return { ...row, platform: slot.channel }
    })
    await chatRpc(db)('commit_chat_month_plan', { p_brand: brandId, p_lease: lease.id, p_session: session, p_posts: rows })
  } catch (error) {
    logChatFailure('month_plan', error, { brandId, id: lease.id, attempt: 1 })
    await updateBrandDocumentVersioned(brandId, doc => {
      const live = doc.chatOnboarding
      if (!live || live.monthPlanLease?.id !== lease.id) return null
      return { ...doc, chatOnboarding: { ...live, monthPlanLease: undefined,
        monthPlanFailure: error instanceof ChatSpendLimit ? error.message : 'I couldn’t finish planning the month. Your choices are saved.' } }
    }, db)
  }
}

export async function failedMonthPictureIds(db: SupabaseClient, brandId: string, postIds: string[]) {
  if (!postIds.length) return new Set<string>()
  const result = await db.from('post_jobs').select('post_id,status').eq('brand_id', brandId).eq('kind', 'picture')
    .in('post_id', postIds).order('created_at', { ascending: false })
  const latest = new Map<string, string>()
  for (const job of result.data || []) if (!latest.has(job.post_id)) latest.set(job.post_id, job.status)
  return new Set([...latest].filter(([, status]) => status === 'failed').map(([postId]) => postId))
}

export async function readChatMonth(db: SupabaseClient, brand: BrandData) {
  const session = brand.chatOnboarding?.monthSession
  if (!session) return null
  const rows = await postRows(db, brand.id, session)
  const samples = session.rethink?.sampleIds.length ? await postRows(db, brand.id, {
    ...session, postIds: session.rethink.sampleIds,
  }) : []
  const failedPictures = await failedMonthPictureIds(db, brand.id, session.postIds)
  return {
    session: { ...session, kitSnapshot: undefined },
    rethinkSamples: samples.map(row => monthPostSummary(brand, row)),
    posts: rows.map(row => monthPostSummary(brand, row, failedPictures.has(row.id))).sort((a, b) => (a.slot || '').localeCompare(b.slot || '')),
  }
}

export function monthPostSummary(brand: BrandData, row: PostRow, failedPicture = false) {
  const post = calendarPostFromRow(row)
  if (failedPicture && !post.finishedPictures) post.pictureError = 'I couldn’t finish this design. You can ask me to try again.'
  return { post, version: row.version, slot: row.scheduled_for, approvedAt: row.approved_at,
    publishedAt: row.published_at, publishedUrl: row.published_url, ready: monthPostReady(brand, post) }
}

export async function readChatHomePosts(db: SupabaseClient, brand: BrandData, now = new Date()) {
  const day = 86_400_000
  const since = new Date(now.getTime() - day).toISOString()
  const until = new Date(now.getTime() + 7 * day).toISOString()
  const pastMonth = new Date(now.getTime() - 30 * day).toISOString()
  const { data, error } = await db.from('posts').select('*').eq('brand_id', brand.id).like('plan_slot', 'chat:%')
    .not('plan_slot', 'like', 'chat:rethink:%')
    .or(`and(scheduled_for.gte.${since},scheduled_for.lt.${until}),published_at.gte.${pastMonth}`)
    .order('scheduled_for')
  if (error) throw error
  return ((data || []) as PostRow[]).map(row => monthPostSummary(brand, row))
}

export function nextChatMonth(setup: NonNullable<BrandData['chatOnboarding']>, now: Date) {
  const current = setup.monthSession
  if (current?.status !== 'approved' || setup.pause || !current.cutoff || setup.trialWeeks) return null
  const end = Date.parse(current.cutoff)
  if (!Number.isFinite(end)) return null
  const start = new Date(end + 86_400_000).toISOString().slice(0, 10)
  const reviewBy = start.slice(0, 7) + '-01'
  const local = chatWeek(now, setup.timeZone).date
  const prepare = new Date(Math.max(Date.parse(reviewBy) - 7 * 86_400_000, end - 10 * 86_400_000)).toISOString().slice(0, 10)
  if (local < prepare) return null
  return { start: start >= local ? start : local, reviewBy, requestedAt: now.toISOString() }
}

async function queueRenewal(db: SupabaseClient, brandId: string, now: Date) {
  await updateBrandDocumentVersioned(brandId, live => {
    const setup = live.chatOnboarding
    const next = setup && nextChatMonth(setup, now)
    if (!setup || !next || !setup.monthSession) return null
    return { ...live, chatOnboarding: {
      ...setup, priorMonths: [...setup.priorMonths || [], setup.monthSession].slice(-3), monthSession: undefined, renewal: next,
      monthPlanFailure: undefined, monthPlanLease: undefined, onboardingStep: 'prepare_month',
    } }
  }, db)
}

async function advanceChatReviewJobs(db: SupabaseClient, brandId: string, session: MonthPlan, now: Date) {
  const jobs = await db.from('post_jobs').select('id').eq('brand_id', brandId).in('post_id', session.postIds)
    .eq('lane', 'now').eq('status', 'queued').in('kind', ['copy', 'picture'])
    .or('attempt.eq.0,deadline_at.lte.' + now.toISOString()).order('created_at').limit(3)
  if (jobs.error) throw jobs.error
  await Promise.all(jobs.data.map(job => runPostJob(job.id, { db })))
}

export async function advanceChatMonth(db: SupabaseClient, brandId: string, now = new Date(), runJobs = true) {
  if (!brandId.startsWith('brand_chat_')) return
  const current = await readBrandDocument(brandId, db)
  if (!current?.data.chatOnboarding) return
  if (nextChatMonth(current.data.chatOnboarding, now)) await queueRenewal(db, brandId, now)
  if (!current.data.chatOnboarding.monthSession || current.data.chatOnboarding.monthSession.status === 'approved') await planFirstMonth(db, brandId, now)
  const brand = (await readBrandDocument(brandId, db))?.data
  const session = brand?.chatOnboarding?.monthSession
  if (!brand || !session) return
  if (session.status !== 'building') {
    if (runJobs) await advanceChatReviewJobs(db, brandId, session, now)
    return
  }
  const rows = await postRows(db, brandId, session)
  const states = rows.map(row => ({ row, post: calendarPostFromRow(row) }))
  const existing = await db.from('post_jobs').select('id,post_id,kind,status').eq('brand_id', brandId)
    .in('post_id', session.postIds)
  if (existing.error) throw existing.error
  const runningPosts = new Set(existing.data.filter(job => job.status === 'queued' || job.status === 'running').map(job => job.post_id))
  const terminal = new Set(existing.data.filter(job => job.status === 'failed' && !runningPosts.has(job.post_id)).map(job => job.post_id))
  for (const { post } of states) if (post.format === 'Reel' && existing.data.some(job => job.post_id === post.id && job.kind === 'reel' && job.status === 'done') && !post.reel?.url) {
    terminal.add(post.id)
  }
  const readiness = monthReadiness(session.postIds.length, states.map(({ post }) =>
    post.chatMonth?.held ? 'held' : monthPostReady(brand, post) ? 'ready'
      : post.productionStatus === 'failed' || terminal.has(post.id) ? 'failed' : 'pending'))
  if (readiness === 'blocked') {
    await chatRpc(db)('send_chat_blanc_message', {
      p_brand_id: brandId, p_event_key: 'month-blocked:' + session.id, p_kind: 'job_update',
      p_body: 'No posts are ready yet. Open Month to see what each draft needs.',
      p_payload: { version: 1, role: 'Designer', job: 'art_director' },
    })
    return
  }
  if (readiness === 'review') {
    await chatRpc(db)('open_chat_month_review', {
      p_brand: brandId, p_session: session.id, p_ready: new Date().toISOString(),
      p_measured: isProofMapPreview() && !brand.chatOnboarding?.trialWeeks && states.every(({ post }) => monthPostReady(brand, post)),
    })
    return
  }
  const runnable: string[] = []
  for (const { row, post } of states) {
    if (post.chatMonth?.held || monthPostReady(brand, post) || post.productionStatus === 'failed' || terminal.has(post.id)) continue
    const kind = !post.stage2Ready ? 'copy' : post.format === 'Reel' ? 'reel' : 'picture'
    const old = existing.data.filter(job => job.post_id === row.id && job.kind === kind).find(job => job.status === 'queued' || job.status === 'running')
      || existing.data.find(job => job.post_id === row.id && job.kind === kind)
    if (old?.status === 'queued') { runnable.push(old.id); continue }
    if (old?.status === 'failed') continue
    if (old) continue
    const created = await enqueuePostJob({
      postId: row.id, brandId, kind, lane: 'background',
      inputHash: computeJobInputHash(row.id, kind, { session: session.id, kit: session.kitVersion }),
    }, db)
    if (created.ok && created.job.status === 'queued') runnable.push(created.job.id)
  }
  if (runJobs && runnable.length) {
    await Promise.all(runnable.slice(0, 3).map(id => runPostJob(id, { db })))
    await advanceChatMonth(db, brandId, new Date(), false)
  }
}

export async function progressDueChatMonths(db: SupabaseClient) {
  const candidates = await db.from('brands').select('id,brand_documents(data)').eq('chat_enabled', true).is('archived_at', null).order('id').limit(150)
  if (candidates.error) throw candidates.error
  const ongoing = candidates.data.filter(({ brand_documents: doc }) => {
    const brand = (Array.isArray(doc) ? doc[0] : doc)?.data as BrandData | undefined
    const setup = brand?.chatOnboarding
    return setup?.onboardingStep === 'prepare_month' || setup?.monthSession?.status === 'building' || setup?.monthSession?.status === 'review' || Boolean(setup && nextChatMonth(setup, new Date()))
  })
  // Rotate the first batch so four stalled brands cannot starve other months.
  const start = Math.floor(Date.now() / 60_000) % Math.max(1, ongoing.length)
  const batch = [...ongoing.slice(start), ...ongoing.slice(0, start)].slice(0, 4)
  await Promise.allSettled(batch.map(brand => advanceChatMonth(db, brand.id)))
}

export async function retryChatMonthPost(db: SupabaseClient, brandId: string, postId: string, options: { skip?: boolean } = {}) {
  const { updatePostRowVersioned } = await import('@/lib/posts/store')
  const updated = await updatePostRowVersioned(brandId, postId, row => {
    const post = calendarPostFromRow(row)
    if (!post.chatMonth || row.approved_at || row.published_at) return null
    return { content: { ...post, stage2Ready: false, productionStatus: 'queued',
      chatMonth: { ...post.chatMonth, held: undefined, omitHeldClaim: options.skip || undefined },
    } }
  }, db)
  if (!updated.ok || !updated.row?.content.chatMonth || updated.row.approved_at) throw new Error('Open a held draft first.')
  const next = await enqueuePostJob({ brandId, postId, kind: 'copy', lane: 'now',
    inputHash: computeJobInputHash(postId, 'copy', { answer: updated.version }) }, db)
  if (!next.ok) throw new Error(next.error)
  return next.job.id
}
