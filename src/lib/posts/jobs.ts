import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Lane } from '@/lib/v1/contract'
import { getAdmin, isMissingTable } from '@/lib/server/admin'
import { sanitizePlainError } from './state'
import type { PostJobKind, PostJobRow, PostJobStatus } from './types'

export const JOB_DEADLINE_MS: Record<PostJobKind, number> = {
  // A post may take up to three drafts and two reviews at medium effort (see writeMonthPost).
  copy: 300_000,
  picture: 250_000,
  slides: 250_000,
  reel: 240_000,
  publish: 90_000,
}

export const DEFAULT_MAX_ATTEMPTS = 3

function getDb(client?: SupabaseClient | null): SupabaseClient | null {
  return client || getAdmin()
}

/** Stable SHA-256 hash so identical active jobs for the same (post, kind, input) deduplicate. */
export function computeJobInputHash(
  postId: string,
  kind: PostJobKind,
  payload: unknown,
): string {
  const canonical = JSON.stringify({ postId, kind, payload: payload ?? null })
  return createHash('sha256').update(canonical).digest('hex').slice(0, 32)
}

/** Plain, human-readable error message for a failed post job (contract section 5). */
export function toPlainJobError(kind: PostJobKind, rawError?: unknown): string {
  const text = rawError instanceof Error ? rawError.message : typeof rawError === 'string' ? rawError : ''
  if (/timeout|timed out|deadline|aborted/i.test(text)) {
    switch (kind) {
      case 'copy': return "I took too long writing this post. Try again."
      case 'picture': return "The picture took too long to finish. Try again."
      case 'slides': return "The carousel slides took too long to finish. Try again."
      case 'reel': return "The reel took too long to render. Try again."
      case 'publish': return "The platform didn't reply in time. Try again in a minute."
    }
  }
  if (/instagram|meta|facebook/i.test(text) && /network|reach|fetch|5\d\d|unavailable/i.test(text)) {
    return "I couldn't reach Instagram right now. Try again in a minute."
  }
  if (/linkedin/i.test(text) && /network|reach|fetch|5\d\d|unavailable/i.test(text)) {
    return "I couldn't reach LinkedIn right now. Try again in a minute."
  }
  if (/rate.?limit|overloaded|429|busy/i.test(text)) {
    return "Things are busy right now. Try again in a minute."
  }
  if (/credit|billing|quota|insufficient/i.test(text)) {
    return "I hit a usage limit on this step. Check your plan and try again."
  }
  return sanitizePlainError(text)
}

export interface EnqueueJobInput {
  brandId: string
  postId: string
  kind: PostJobKind
  lane?: Lane
  inputHash?: string
  payload?: Record<string, unknown>
  maxAttempts?: number
  deadlineMs?: number
}

/**
 * Enqueue a durable `post_jobs` row.
 * Deduplicates against any active (`queued` or `running`) job with the same `(post_id, kind, input_hash)`.
 */
export async function enqueuePostJob(
  input: EnqueueJobInput,
  client?: SupabaseClient | null,
): Promise<{ ok: true; job: PostJobRow; reused: boolean } | { ok: false; error: string; missingTable?: boolean }> {
  const db = getDb(client)
  if (!db) return { ok: false, error: 'Database is not available.' }

  const inputHash = input.inputHash || computeJobInputHash(input.postId, input.kind, input.payload)
  const now = Date.now()
  const nowIso = new Date(now).toISOString()
  const deadlineIso = new Date(now + (input.deadlineMs ?? JOB_DEADLINE_MS[input.kind])).toISOString()

  // Fast-path dedupe check for existing active job.
  const { data: existing, error: readErr } = await db
    .from('post_jobs')
    .select('*')
    .eq('post_id', input.postId)
    .eq('kind', input.kind)
    .eq('input_hash', inputHash)
    .in('status', ['queued', 'running'])
    .limit(1)

  if (readErr) {
    return { ok: false, error: readErr.message, missingTable: isMissingTable(readErr) }
  }
  if (existing && existing.length > 0) {
    return { ok: true, job: existing[0] as PostJobRow, reused: true }
  }

  const { data: inserted, error: insertErr } = await db
    .from('post_jobs')
    .insert({
      post_id: input.postId,
      brand_id: input.brandId,
      kind: input.kind,
      status: 'queued' as PostJobStatus,
      lane: input.lane || 'now',
      attempt: 0,
      max_attempts: input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
      input_hash: inputHash,
      deadline_at: deadlineIso,
      result: input.payload ? { input: input.payload } : null,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select('*')
    .single()

  if (insertErr) {
    // Handle concurrent race hitting the unique partial index on (post_id, kind, input_hash).
    if (insertErr.code === '23505') {
      const { data: winner } = await db
        .from('post_jobs')
        .select('*')
        .eq('post_id', input.postId)
        .eq('kind', input.kind)
        .eq('input_hash', inputHash)
        .in('status', ['queued', 'running'])
        .limit(1)
      if (winner && winner.length > 0) {
        return { ok: true, job: winner[0] as PostJobRow, reused: true }
      }
    }
    return { ok: false, error: insertErr.message, missingTable: isMissingTable(insertErr) }
  }

  return { ok: true, job: inserted as PostJobRow, reused: false }
}

/** Atomically claim a queued job so only one worker runs it. Increments `attempt`. */
export async function claimPostJob(
  jobId: string,
  client?: SupabaseClient | null,
  now = Date.now(),
): Promise<PostJobRow | null> {
  const db = getDb(client)
  if (!db) return null

  const { data: current } = await db
    .from('post_jobs')
    .select('*')
    .eq('id', jobId)
    .eq('status', 'queued')
    .maybeSingle()

  if (!current) return null
  const job = current as PostJobRow
  const nowIso = new Date(now).toISOString()
  const deadlineIso = new Date(now + JOB_DEADLINE_MS[job.kind]).toISOString()

  const { data: claimed } = await db
    .from('post_jobs')
    .update({
      status: 'running',
      attempt: job.attempt + 1,
      started_at: nowIso,
      deadline_at: deadlineIso,
      updated_at: nowIso,
      error: null,
    })
    .eq('id', jobId)
    .eq('status', 'queued')
    .eq('attempt', job.attempt)
    .select('*')
    .maybeSingle()

  return (claimed as PostJobRow | null) || null
}

/** Mark a running job as completed cleanly. */
export async function completePostJob(
  jobId: string,
  result: Record<string, unknown> | null,
  client?: SupabaseClient | null,
  now = Date.now(),
): Promise<boolean> {
  const db = getDb(client)
  if (!db) return false
  const nowIso = new Date(now).toISOString()
  const { error } = await db
    .from('post_jobs')
    .update({
      status: 'done',
      result,
      error: null,
      error_detail: null,
      finished_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', jobId)
    .in('status', ['queued', 'running'])
  return !error
}

/**
 * Record a job failure.
 * If attempts remain and not marked terminal, requeues it for retry with a short backoff.
 * Otherwise marks it `failed` with plain words for the owner and raw details for us.
 */
export async function failPostJob(
  jobId: string,
  rawError: unknown,
  client?: SupabaseClient | null,
  options?: { terminal?: boolean; retryDelayMs?: number; now?: number },
): Promise<{ status: 'queued' | 'failed'; plainError: string } | null> {
  const db = getDb(client)
  if (!db) return null
  const { data: current } = await db.from('post_jobs').select('*').eq('id', jobId).maybeSingle()
  if (!current) return null

  const job = current as PostJobRow
  const now = options?.now ?? Date.now()
  const nowIso = new Date(now).toISOString()
  const plainError = toPlainJobError(job.kind, rawError)
  const errorDetail = rawError instanceof Error ? `${rawError.name}: ${rawError.message}` : String(rawError || 'Unknown failure')

  const canRetry = !options?.terminal && job.attempt < (job.max_attempts || DEFAULT_MAX_ATTEMPTS)
  if (canRetry) {
    const nextDeadline = new Date(now + (options?.retryDelayMs ?? 15_000)).toISOString()
    await db
      .from('post_jobs')
      .update({
        status: 'queued',
        deadline_at: nextDeadline,
        error: null,
        error_detail: errorDetail,
        updated_at: nowIso,
      })
      .eq('id', jobId)
    return { status: 'queued', plainError }
  }

  await db
    .from('post_jobs')
    .update({
      status: 'failed',
      error: plainError,
      error_detail: errorDetail,
      finished_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', jobId)
  return { status: 'failed', plainError }
}

/** Cancel active jobs for a post (optionally scoped by kind). */
export async function cancelPostJobs(
  postId: string,
  kind?: PostJobKind,
  client?: SupabaseClient | null,
): Promise<void> {
  const db = getDb(client)
  if (!db) return
  let query = db
    .from('post_jobs')
    .update({ status: 'cancelled', finished_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('post_id', postId)
    .in('status', ['queued', 'running'])
  if (kind) query = query.eq('kind', kind)
  await query
}

/** List jobs for a brand (most recent first, bounded). */
export async function listPostJobsForBrand(
  brandId: string,
  client?: SupabaseClient | null,
): Promise<PostJobRow[]> {
  const db = getDb(client)
  if (!db) return []
  const { data, error } = await db
    .from('post_jobs')
    .select('*')
    .eq('brand_id', brandId)
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) return []
  return (data || []) as PostJobRow[]
}

/** List jobs for a single post. */
export async function listPostJobsForPost(
  postId: string,
  client?: SupabaseClient | null,
): Promise<PostJobRow[]> {
  const db = getDb(client)
  if (!db) return []
  const { data, error } = await db
    .from('post_jobs')
    .select('*')
    .eq('post_id', postId)
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) return []
  return (data || []) as PostJobRow[]
}

export interface SweepReport {
  swept: number
  retried: number
  failed: number
  dispatched: number
}

/**
 * Sweeper (Phase 1, Item B):
 * Picks up jobs past their `deadline_at` (crashed/timed-out workers or closed tabs).
 * - If `attempt < max_attempts`: resets to `queued` and dispatches them for retry.
 * - If `attempt >= max_attempts`: marks `failed` with a plain-English reason for the owner.
 * Also picks up any pending `queued` jobs ready to run.
 */
export async function sweepStalePostJobs(
  client?: SupabaseClient | null,
  deps?: {
    now?: number
    limit?: number
    dispatchJob?: (job: PostJobRow) => Promise<void>
  },
): Promise<SweepReport> {
  const db = getDb(client)
  const report: SweepReport = { swept: 0, retried: 0, failed: 0, dispatched: 0 }
  if (!db) return report

  const now = deps?.now ?? Date.now()
  const nowIso = new Date(now).toISOString()
  const limit = deps?.limit ?? 25

  // 1. Find overdue running jobs (crashed or timed out).
  const { data: overdueRunning, error: overdueErr } = await db
    .from('post_jobs')
    .select('*')
    .eq('status', 'running')
    .lte('deadline_at', nowIso)
    .order('deadline_at', { ascending: true })
    .limit(limit)

  if (overdueErr) return report

  const toDispatch: PostJobRow[] = []

  for (const raw of (overdueRunning || []) as PostJobRow[]) {
    report.swept++
    const maxAttempts = raw.max_attempts || DEFAULT_MAX_ATTEMPTS
    if (raw.attempt < maxAttempts) {
      const nextDeadline = new Date(now + JOB_DEADLINE_MS[raw.kind]).toISOString()
      const { data: requeued } = await db
        .from('post_jobs')
        .update({
          status: 'queued',
          deadline_at: nextDeadline,
          error_detail: `Sweeper retried attempt ${raw.attempt} after deadline passed`,
          updated_at: nowIso,
        })
        .eq('id', raw.id)
        .eq('status', 'running')
        .select('*')
        .maybeSingle()

      if (requeued) {
        report.retried++
        toDispatch.push(requeued as PostJobRow)
      }
    } else {
      const plainError = toPlainJobError(raw.kind, 'timeout')
      const { data: failedRow } = await db
        .from('post_jobs')
        .update({
          status: 'failed',
          error: plainError,
          error_detail: `Exhausted ${maxAttempts} attempts past deadline`,
          finished_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', raw.id)
        .eq('status', 'running')
        .select('id')
        .maybeSingle()
      if (failedRow) report.failed++
    }
  }

  // 2. Also pick up queued jobs waiting to be executed (prioritize 'now' lane first).
  const { data: queuedRows } = await db
    .from('post_jobs')
    .select('*')
    .eq('status', 'queued')
    .order('created_at', { ascending: true })
    .limit(limit)

  const seenIds = new Set(toDispatch.map((j) => j.id))
  const laneRank: Record<Lane, number> = { now: 0, tonight: 1, background: 2 }
  const orderedQueued = ((queuedRows || []) as PostJobRow[])
    .filter((j) => !seenIds.has(j.id))
    .sort((a, b) => (laneRank[a.lane] ?? 2) - (laneRank[b.lane] ?? 2))

  for (const job of orderedQueued) {
    toDispatch.push(job)
  }

  if (deps?.dispatchJob) {
    for (const job of toDispatch.slice(0, limit)) {
      await deps.dispatchJob(job)
      report.dispatched++
    }
  }

  return report
}
