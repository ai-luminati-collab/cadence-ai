import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { CalendarPost } from '@/stores/brand'
import { appendOwnerFact } from '@/lib/owner-facts'
import { computeJobInputHash, enqueuePostJob, type EnqueueJobInput } from '@/lib/posts/jobs'
import { getPostRow, insertPostRow, updatePostRowVersioned } from '@/lib/posts/store'
import { calendarPostFromRow, rowFieldsFromCalendarPost } from '@/lib/posts/types'
import { readBrandDocument, updateBrandDocumentVersioned } from '@/lib/server/brand-document'
import { chatWeek } from './delivery'
import { localSlot, seededMonthPost } from './month'
import { monthPostReady, readChatMonth } from './month-runtime'
import { channelLabels, type RecommendationChannel } from './posting-scope'

const day = 86_400_000
const digest = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 24)

async function queueCopy(db: SupabaseClient, brandId: string, postId: string, key: object) {
  const input: EnqueueJobInput = { brandId, postId, kind: 'copy', lane: 'now', inputHash: computeJobInputHash(postId, 'copy', key) }
  const job = await enqueuePostJob(input, db)
  if (!job.ok) throw new Error(job.error)
  return job.job.id
}

export async function requestTimelyPost(db: SupabaseClient, brandId: string, input: {
  requestId: string; topic: string; quote: string; date: string; channel: RecommendationChannel; extra: boolean;
}, now = new Date()) {
  const brand = (await readBrandDocument(brandId, db))?.data
  const setup = brand?.chatOnboarding
  const session = setup?.monthSession
  const scope = setup?.postingScope?.channels.find(channel => channel.channel === input.channel)
  if (!brand || !setup || session?.status !== 'approved' || !scope || !scope.split.static) {
    throw new Error('Choose a channel that has still posts in your approved month.')
  }
  const zone = setup.timeZone
  const today = chatWeek(now, zone).date
  const target = Date.parse(input.date)
  if (target < Date.parse(today) || target > Date.parse(today) + 7 * day || !Number.isFinite(target)) {
    throw new Error('I can prepare a timely post for a day in the next week. Which day should I use?')
  }
  const slot = localSlot(input.date, zone)
  if (Date.parse(slot) <= now.getTime()) throw new Error('What’s the next day this can go out? Today’s posting slot has passed.')
  const id = 'post_chat_' + digest(brandId + ':timely:' + input.requestId)
  const snapshot = await readChatMonth(db, brand)
  const week = chatWeek(new Date(slot), zone).monday
  const replacement = !input.extra ? snapshot?.posts.find(row => {
    const metadata = row.post.chatMonth
    return row.post.platform === channelLabels[input.channel] && row.approvedAt && row.slot && Date.parse(row.slot) > now.getTime()
      && chatWeek(new Date(row.slot), zone).monday === week && metadata
      && !metadata.timelyUntil && !metadata.reviewFlags.length && !row.post.publishedAt
  }) : undefined
  if (!input.extra && !replacement) {
    throw new Error('I couldn’t find an evergreen post to make room for this. Should I add it as an extra?')
  }
  const seed = seededMonthPost({ id, date: input.date, scheduledFor: slot, channel: input.channel, format: 'static' },
    session, input.topic, 'A timely update from the owner')
  const post: CalendarPost = { ...seed, ownerFacts: appendOwnerFact([], input.quote, 'answer'),
    chatMonth: { ...seed.chatMonth!, timelyUntil: input.date, replacedPostId: replacement?.post.id, extra: input.extra,
      reviewFlags: ['product'] } }
  const found = await getPostRow(brandId, id, db)
  if (!found.row) {
    const row = rowFieldsFromCalendarPost(brandId, post, { source: 'manual', scheduledFor: slot, planSlot: 'chat:timely:' + id })
    const stored = await insertPostRow({ ...row, platform: input.channel as typeof row.platform }, db)
    if (!stored.ok && !(await getPostRow(brandId, id, db)).row) throw new Error(stored.error)
  }
  const saved = await updateBrandDocumentVersioned(brandId, live => {
    const liveSetup = live.chatOnboarding
    const current = liveSetup?.monthSession
    if (!current || current.id !== session.id || current.postIds.includes(id)) return null
    return { ...live, chatOnboarding: { ...liveSetup!, monthSession: { ...current, postIds: [...current.postIds, id] } } }
  }, db)
  if (!saved.ok || !saved.data?.chatOnboarding?.monthSession?.postIds.includes(id)) throw new Error('The month changed. Try again.')
  const job = await queueCopy(db, brandId, id, { timely: input.requestId })
  return { id, job }
}

export async function beginMonthRethink(db: SupabaseClient, brandId: string, reason: string, requestId: string) {
  const brand = (await readBrandDocument(brandId, db))?.data
  const month = brand && await readChatMonth(db, brand)
  if (!brand || !month || month.session.status !== 'review') throw new Error('Open the month review first.')
  if (month.session.rethink && month.session.rethink.requestId !== requestId) {
    throw new Error('This month already has a rethink. You can still change individual posts.')
  }
  const originals = month.posts.filter(row => row.ready && !row.approvedAt).slice(0, 2)
  if (originals.length < 2) throw new Error('I need two finished posts to show you a new direction.')
  const sampleIds = originals.map(({ post }) => 'post_chat_' + digest(brandId + ':rethink:' + month.session.id + ':' + post.id))
  const rationale = reason.trim()
  if (!rationale) throw new Error('Tell me in one line what should change.')
  const saved = await updateBrandDocumentVersioned(brandId, live => {
    const setup = live.chatOnboarding
    const current = setup?.monthSession
    if (!current || current.id !== month.session.id || current.status !== 'review' || current.rethink) return null
    return { ...live, chatOnboarding: { ...setup!, monthSession: {
      ...current, rethinks: 1, rethink: { requestId, reason: rationale, sampleIds, state: 'writing' },
    } } }
  }, db)
  if (!saved.ok || saved.data?.chatOnboarding?.monthSession?.rethink?.requestId !== requestId) {
    throw new Error('This month already has a rethink.')
  }
  const jobs: string[] = []
  for (const [i, original] of originals.entries()) {
    const id = sampleIds[i]
    const post: CalendarPost = {
      id, date: original.post.date, platform: original.post.platform, format: original.post.format, topic: original.post.topic,
      conceptSummary: 'Try a different direction', pillar: original.post.pillar, kitVersion: original.post.kitVersion, productionStatus: 'queued',
      chatMonth: { sessionId: month.session.id, evidence: [], reviewFlags: [], rethinkSample: true, creativeDirection: rationale },
    }
    if (!(await getPostRow(brandId, id, db)).row) {
      const stored = await insertPostRow(rowFieldsFromCalendarPost(brandId, post, {
        source: 'plan', planSlot: 'chat:rethink:' + id, scheduledFor: original.slot,
      }), db)
      if (!stored.ok && !(await getPostRow(brandId, id, db)).row) throw new Error(stored.error)
    }
    jobs.push(await queueCopy(db, brandId, id, { rethink: requestId }))
  }
  return { sampleIds, jobs }
}

export async function acceptMonthRethink(db: SupabaseClient, brandId: string, requestId: string) {
  const brand = (await readBrandDocument(brandId, db))?.data
  const session = brand?.chatOnboarding?.monthSession
  if (!brand || session?.rethink?.requestId !== requestId) throw new Error('That rethink has changed.')
  if (session.rethink.state === 'applied') return []
  for (const id of session.rethink.sampleIds) {
    const row = (await getPostRow(brandId, id, db)).row
    if (!row || !monthPostReady(brand, calendarPostFromRow(row))) throw new Error('The new designs are still being prepared.')
  }
  const ids: string[] = []
  const direction = session.rethink.reason
  for (const id of session.postIds) {
    const updated = await updatePostRowVersioned(brandId, id, row => {
      const current = calendarPostFromRow(row)
      if (row.approved_at || !current.chatMonth || current.chatMonth.creativeDirection === direction) return null
      return { content: { ...current, stage2Ready: false, productionStatus: 'queued', verificationReport: undefined, pictureStatus: undefined,
        finishedPictures: undefined, chatMonth: { ...current.chatMonth, held: undefined, creativeDirection: direction },
      } }
    }, db)
    if (!updated.ok) throw new Error('The draft changed while the new direction was being saved.')
    if (updated.row && !updated.row.approved_at) ids.push(await queueCopy(db, brandId, id, { rethink: requestId }))
  }
  const result = await updateBrandDocumentVersioned(brandId, document => {
    const state = document.chatOnboarding
    const latest = state?.monthSession
    const rethink = latest?.rethink
    if (!latest || rethink?.requestId !== requestId) return null
    return { ...document, chatOnboarding: { ...state!, monthSession: { ...latest, rethink: { ...rethink, state: 'applied' } },
      kitLessons: [...state?.kitLessons || [], { at: new Date().toISOString(), reason: direction, source: 'month rethink' }],
    } }
  }, db)
  if (!result.ok) throw new Error('Could not finish saving the rethink.')
  return ids
}

export function replacementFor(
  selected: { post: CalendarPost; slot: string | null },
  posts: { post: CalendarPost; slot: string | null; approvedAt: string | null; version: number }[],
  setup: NonNullable<Awaited<ReturnType<typeof readBrandDocument>>>['data']['chatOnboarding'],
  now = new Date(),
) {
  const replaced = selected.post.chatMonth?.replacedPostId
  if (!replaced || !setup || !selected.slot) return null
  const original = posts.find(row => row.post.id === replaced)
  if (!original?.approvedAt || !original.slot || original.post.publishedAt || Date.parse(original.slot) <= now.getTime()
    || original.post.chatMonth?.timelyUntil || original.post.chatMonth?.reviewFlags.length) {
    throw new Error('The evergreen post is no longer available to swap. Choose a new slot for this update.')
  }
  const zone = setup.timeZone
  const channel = setup.postingScope?.channels.find(row => channelLabels[row.channel] === selected.post.platform)
  if (!channel) throw new Error('The channel changed after this post was written.')
  const through = Date.parse(setup.monthSession?.cutoff || '')
  const insertedDate = chatWeek(new Date(selected.slot), zone).date
  const taken = posts.filter(row => row.post.id !== replaced && row.slot && row.post.platform === selected.post.platform
    && row.post.chatMonth?.shareState !== 'shelved').map(row => chatWeek(new Date(row.slot!), zone).date)
  let next: string | null = null
  for (let cursor = Date.parse(insertedDate) + day; cursor <= through; cursor += day) {
    const date = new Date(cursor).toISOString().slice(0, 10)
    const slot = localSlot(date, zone)
    const monday = chatWeek(new Date(slot), zone).monday
    if (Date.parse(slot) <= now.getTime() || taken.includes(date)
      || taken.filter(occupied => chatWeek(new Date(localSlot(occupied, zone)), zone).monday === monday).length >= channel.postsPerWeek) continue
    next = slot
    break
  }
  return { replace_id: original.post.id, replace_version: original.version, replace_at: next }
}
