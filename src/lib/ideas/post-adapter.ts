// RequestPost + PostView adapters following src/lib/v1/contract.ts verbatim.
// `createLivePostAdapter` uses Phase 1's real post engine (src/lib/posts) and is the default.
// `createFakePostAdapter` stays for tests. Neither spends picture credits (requestPost only
// starts a copy job) and neither schedules or publishes to a real social account.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Lane, Platform, PostFormat, PostRequest, PostView, RequestPost, ScreenState } from '@/lib/v1/contract'
import { getAdmin, isMissingTable } from '@/lib/server/admin'

export interface FakeDraftRecord {
  postId: string
  request: PostRequest & { lane: Lane }
  createdAt: number
  readyAt: number
  plainError?: string
  questionId?: string
  previewUrl?: string
}

export interface PostAdapter {
  requestPost: RequestPost
  getPostView: (postId: string, db?: SupabaseClient | null) => Promise<PostView | null>
  getPostViewSync: (postId: string) => PostView | null
  listRequested: (brandId?: string) => FakeDraftRecord[]
  retryPost: (postId: string) => Promise<PostView | null>
  failForTest: (postId: string, plainError: string) => void
  reset: () => void
  /** Live engine only: views of recent unapproved posts made from ideas, read from `posts`. */
  listIdeaPostViews?: (brandId: string, db?: SupabaseClient | null) => Promise<Record<string, PostView>>
}

const DEFAULT_DELAY_MS: Record<PostFormat, number> = {
  static: 1200,
  carousel: 1800,
  reel: 2400,
  text: 1000,
}

export function createFakePostAdapter(options: {
  delayMsByFormat?: Partial<Record<PostFormat, number>>
  now?: () => number
  db?: SupabaseClient | null
} = {}): PostAdapter {
  const clock = options.now ?? (() => Date.now())
  const delays: Record<PostFormat, number> = {
    ...DEFAULT_DELAY_MS,
    ...options.delayMsByFormat,
  }
  const drafts = new Map<string, FakeDraftRecord>()

  function toView(record: FakeDraftRecord): PostView {
    if (record.plainError) {
      return {
        postId: record.postId,
        platform: record.request.platform,
        format: record.request.format,
        state: 'couldnt_finish',
        plainError: record.plainError,
      }
    }
    if (record.questionId) {
      return {
        postId: record.postId,
        platform: record.request.platform,
        format: record.request.format,
        state: 'needs_you',
        questionId: record.questionId,
      }
    }
    const remainingMs = record.readyAt - clock()
    if (remainingMs > 0) {
      return {
        postId: record.postId,
        platform: record.request.platform,
        format: record.request.format,
        state: 'being_made',
        etaSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
      }
    }
    return {
      postId: record.postId,
      platform: record.request.platform,
      format: record.request.format,
      state: 'ready',
      etaSeconds: 0,
      previewUrl: record.previewUrl,
    }
  }

  const requestPost: RequestPost = async (req: PostRequest) => {
    const lane: Lane = req.lane ?? 'now'
    const postId = `post_${crypto.randomUUID()}`
    const createdAt = clock()
    const readyAt = createdAt + delays[req.format]
    const normalized: PostRequest & { lane: Lane } = {
      ...req,
      lane,
    }

    drafts.set(postId, {
      postId,
      request: normalized,
      createdAt,
      readyAt,
    })

    // If a database client is configured and the v1 `posts` table exists, store an unapproved
    // draft row so post-linked questions (`owner_questions.post_id`) and cross-request views work.
    // Never creates publish/schedule rows and never calls paid image/video providers.
    const db = options.db
    if (db) {
      const isoNow = new Date(createdAt).toISOString()
      const res = await db
        .from('posts')
        .upsert(
          {
            id: postId,
            brand_id: req.brandId,
            platform: req.platform,
            format: req.format,
            scheduled_for: req.scheduledFor ?? null,
            source: req.source,
            plan_slot: req.planSlot ?? null,
            idea_id: req.ideaId ?? null,
            content: {
              id: postId,
              topic: req.brief.topic,
              angle: req.brief.angle ?? null,
              productIds: req.brief.productIds ?? [],
              mustUse: req.brief.mustUse ?? [],
              avoid: req.brief.avoid ?? [],
              lane,
              fakePreviewReadyAt: new Date(readyAt).toISOString(),
            },
            created_at: isoNow,
            updated_at: isoNow,
          },
          { onConflict: 'id' },
        )
      if (res.error && !isMissingTable(res.error)) {
        // Keep in-memory fake working even if DB RLS/FK rejects a synthetic test brand id.
      }
    }

    return { postId }
  }

  function getPostViewSync(postId: string): PostView | null {
    const record = drafts.get(postId)
    return record ? toView(record) : null
  }

  async function getPostView(postId: string, dbOverride?: SupabaseClient | null): Promise<PostView | null> {
    const local = drafts.get(postId)
    if (local) return toView(local)

    const db = dbOverride ?? options.db
    if (!db) return null
    const postRes = await db
      .from('posts')
      .select('id, platform, format, content, approved_at, published_at, published_url')
      .eq('id', postId)
      .maybeSingle()
    if (postRes.error || !postRes.data) return null

    const row = postRes.data as {
      id: string
      platform: Platform
      format: PostFormat
      content: Record<string, unknown> | null
      approved_at: string | null
      published_at: string | null
      published_url: string | null
    }

    const [openQ, jobs] = await Promise.all([
      db.from('owner_questions').select('id').eq('post_id', postId).eq('status', 'open').limit(1).maybeSingle(),
      db.from('post_jobs').select('status, error, deadline_at').eq('post_id', postId).order('created_at', { ascending: false }).limit(5),
    ])

    let state: ScreenState = 'ready'
    let etaSeconds: number | undefined
    let plainError: string | undefined
    let questionId: string | undefined

    if (row.published_at && row.published_url) {
      state = 'posted'
    } else if (openQ.data?.id) {
      state = 'needs_you'
      questionId = openQ.data.id as string
    } else if (jobs.data?.some((j) => j.status === 'queued' || j.status === 'running')) {
      state = 'being_made'
      etaSeconds = 45
    } else if (jobs.data?.length && jobs.data[0].status === 'failed') {
      state = 'couldnt_finish'
      plainError = (jobs.data[0].error as string | null) || "I couldn't finish making this post. Try again."
    } else if (row.approved_at) {
      state = 'scheduled'
    } else {
      const readyIso = typeof row.content?.fakePreviewReadyAt === 'string' ? row.content.fakePreviewReadyAt : null
      const remainingMs = readyIso ? Date.parse(readyIso) - clock() : 0
      if (remainingMs > 0) {
        state = 'being_made'
        etaSeconds = Math.max(1, Math.ceil(remainingMs / 1000))
      } else {
        state = 'ready'
        etaSeconds = 0
      }
    }

    return {
      postId: row.id,
      platform: row.platform,
      format: row.format,
      state,
      etaSeconds,
      questionId,
      plainError,
    }
  }

  async function retryPost(postId: string): Promise<PostView | null> {
    const existing = drafts.get(postId)
    if (!existing) return null
    const updated: FakeDraftRecord = {
      ...existing,
      plainError: undefined,
      readyAt: clock() + delays[existing.request.format],
    }
    drafts.set(postId, updated)
    return toView(updated)
  }

  function failForTest(postId: string, plainError: string) {
    const existing = drafts.get(postId)
    if (!existing) return
    drafts.set(postId, { ...existing, plainError })
  }

  function listRequested(brandId?: string): FakeDraftRecord[] {
    const all = [...drafts.values()]
    return brandId ? all.filter((item) => item.request.brandId === brandId) : all
  }

  function reset() {
    drafts.clear()
  }

  return {
    requestPost,
    getPostView,
    getPostViewSync,
    listRequested,
    retryPost,
    failForTest,
    reset,
  }
}

const OPEN_DRAFT_STATES: ScreenState[] = ['being_made', 'needs_you', 'ready', 'couldnt_finish']
const IDEA_POST_WINDOW_MS = 14 * 24 * 60 * 60 * 1000

/**
 * Phase 1's real post engine behind the Phase 3 adapter shape.
 * The engine is imported lazily so tests that only use the fake never load it.
 */
export function createLivePostAdapter(options: { db?: SupabaseClient | null } = {}): PostAdapter {
  const dbFor = (override?: SupabaseClient | null) => override ?? options.db ?? getAdmin()

  async function brandOfPost(postId: string, db: SupabaseClient): Promise<string | null> {
    const { data, error } = await db.from('posts').select('brand_id').eq('id', postId).maybeSingle()
    if (error || !data) return null
    return (data as { brand_id: string }).brand_id
  }

  const requestPost: RequestPost = async (req) => {
    const db = dbFor()
    if (!db) throw new Error('Database is not available.')
    const { requestPostWithOptions } = await import('@/lib/posts')
    return requestPostWithOptions(req, { client: db })
  }

  async function getPostView(postId: string, dbOverride?: SupabaseClient | null): Promise<PostView | null> {
    const db = dbFor(dbOverride)
    if (!db) return null
    const brandId = await brandOfPost(postId, db)
    if (!brandId) return null
    const engine = await import('@/lib/posts')
    return engine.getPostView(brandId, postId, db)
  }

  async function retryPost(postId: string): Promise<PostView | null> {
    const db = dbFor()
    if (!db) return null
    const brandId = await brandOfPost(postId, db)
    if (!brandId) return null
    const { data: lastJob } = await db
      .from('post_jobs')
      .select('kind')
      .eq('post_id', postId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    const engine = await import('@/lib/posts')
    const kind = ((lastJob as { kind?: import('@/lib/posts').PostJobKind } | null)?.kind) || 'copy'
    const enqueued = await engine.enqueuePostJob(
      {
        brandId,
        postId,
        kind,
        lane: 'now',
        inputHash: engine.computeJobInputHash(postId, kind, { retryAt: Date.now() }),
      },
      db,
    )
    if (!enqueued.ok) return null
    if (!enqueued.reused) engine.dispatchPostJob(enqueued.job.id, { db })
    return engine.getPostView(brandId, postId, db)
  }

  async function listIdeaPostViews(brandId: string, dbOverride?: SupabaseClient | null): Promise<Record<string, PostView>> {
    const db = dbFor(dbOverride)
    if (!db) return {}
    const since = new Date(Date.now() - IDEA_POST_WINDOW_MS).toISOString()
    const { data, error } = await db
      .from('posts')
      .select('id')
      .eq('brand_id', brandId)
      .eq('source', 'idea')
      .is('approved_at', null)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(12)
    if (error || !data?.length) return {}
    const engine = await import('@/lib/posts')
    const views = await Promise.all(
      (data as Array<{ id: string }>).map((row) => engine.getPostView(brandId, row.id, db).catch(() => null)),
    )
    const out: Record<string, PostView> = {}
    for (const view of views) {
      if (view && OPEN_DRAFT_STATES.includes(view.state)) out[view.postId] = view
    }
    return out
  }

  return {
    requestPost,
    getPostView,
    getPostViewSync: () => null,
    listRequested: () => [],
    retryPost,
    failForTest: () => {},
    reset: () => {},
    listIdeaPostViews,
  }
}

export const defaultPostAdapter = createLivePostAdapter()
