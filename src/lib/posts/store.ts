import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData, CalendarPost, PostPerformanceMetrics } from '@/stores/brand'
import { getAdmin, isMissingTable } from '@/lib/server/admin'
import { readBrandDocument, updateBrandDocumentVersioned } from '@/lib/server/brand-document'
import { getOpenPostQuestions } from '@/lib/post-questions'
import {
  calendarPostFromRow,
  rowFieldsFromCalendarPost,
  stripLegacyCopyJobFields,
  type PostRow,
} from './types'

export interface BrandPostsReadResult {
  rows: PostRow[]
  posts: CalendarPost[]
  migrated: boolean
  tableAvailable: boolean
}

function getDb(client?: SupabaseClient | null): SupabaseClient | null {
  return client || getAdmin()
}

/** True when a brand document has already been migrated to per-row `posts`. */
export function isBrandDocumentPostsMigrated(doc?: Partial<BrandData> | null): boolean {
  return Boolean((doc as (Partial<BrandData> & { postsMigratedAt?: string }) | null)?.postsMigratedAt)
}

/**
 * List posts for a brand.
 * - Reads from `posts` table first.
 * - Falls back to `brand_documents.data.calendar` ONLY when the brand has not been migrated yet
 *   and has no rows in `posts` (or the migration hasn't been applied yet).
 */
export async function listBrandPosts(
  brandId: string,
  client?: SupabaseClient | null,
): Promise<BrandPostsReadResult> {
  const db = getDb(client)
  if (!db) return { rows: [], posts: [], migrated: false, tableAvailable: false }

  const { data, error } = await db
    .from('posts')
    .select('*')
    .eq('brand_id', brandId)
    .order('scheduled_for', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true })

  if (error) {
    if (isMissingTable(error)) {
      const snap = await readBrandDocument(brandId, db)
      const legacy = snap?.data?.calendar || []
      const synthRows = legacy.map((p) => ({
        ...rowFieldsFromCalendarPost(brandId, p),
        version: 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }))
      return { rows: synthRows, posts: legacy, migrated: false, tableAvailable: false }
    }
    return { rows: [], posts: [], migrated: false, tableAvailable: true }
  }

  const rows = (data || []) as PostRow[]
  if (rows.length > 0) {
    return {
      rows,
      posts: rows.map(calendarPostFromRow),
      migrated: true,
      tableAvailable: true,
    }
  }

  // Zero rows in `posts` — check whether the brand was already migrated (legitimately empty)
  // or still lives in `brand_documents.data.calendar`.
  const snap = await readBrandDocument(brandId, db)
  if (isBrandDocumentPostsMigrated(snap?.data)) {
    return { rows: [], posts: [], migrated: true, tableAvailable: true }
  }

  const legacy = snap?.data?.calendar || []
  const synthRows = legacy.map((p) => ({
    ...rowFieldsFromCalendarPost(brandId, p),
    version: 1,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }))
  return { rows: synthRows, posts: legacy, migrated: false, tableAvailable: true }
}

/** Read a single post row from `posts`, falling back to legacy calendar only if not migrated. */
export async function getPostRow(
  brandId: string,
  postId: string,
  client?: SupabaseClient | null,
): Promise<{ row: PostRow | null; fromTable: boolean; tableAvailable: boolean }> {
  const db = getDb(client)
  if (!db) return { row: null, fromTable: false, tableAvailable: false }

  const { data, error } = await db
    .from('posts')
    .select('*')
    .eq('brand_id', brandId)
    .eq('id', postId)
    .maybeSingle()

  if (!error && data) {
    return { row: data as PostRow, fromTable: true, tableAvailable: true }
  }

  const tableAvailable = !error || !isMissingTable(error)
  const snap = await readBrandDocument(brandId, db)
  if (isBrandDocumentPostsMigrated(snap?.data)) {
    return { row: null, fromTable: true, tableAvailable }
  }
  const legacy = (snap?.data?.calendar || []).find((p) => p.id === postId)
  if (!legacy) return { row: null, fromTable: false, tableAvailable }
  return {
    row: {
      ...rowFieldsFromCalendarPost(brandId, legacy),
      version: 1,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    fromTable: false,
    tableAvailable,
  }
}

/** Insert a single post row into `posts`. Never touches `brand_documents`. */
export async function insertPostRow(
  row: Omit<PostRow, 'version' | 'created_at' | 'updated_at'>,
  client?: SupabaseClient | null,
): Promise<{ ok: true; row: PostRow } | { ok: false; error: string; missingTable?: boolean }> {
  const db = getDb(client)
  if (!db) return { ok: false, error: 'Database is not available.' }
  const nowIso = new Date().toISOString()
  const { data, error } = await db
    .from('posts')
    .insert({
      ...row,
      content: stripLegacyCopyJobFields(row.content),
      version: 1,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select('*')
    .single()

  if (error) {
    return { ok: false, error: error.message, missingTable: isMissingTable(error) }
  }
  return { ok: true, row: data as PostRow }
}

/**
 * Optimistically version-checked update of ONE post row.
 * Retries up to 5 times on THIS post only — never touches or rewrites `brand_documents`,
 * so concurrent saves on different posts for the same brand can never collide.
 */
export async function updatePostRowVersioned(
  brandId: string,
  postId: string,
  change: (row: PostRow) => Partial<Omit<PostRow, 'id' | 'brand_id' | 'version' | 'created_at'>> | null,
  client?: SupabaseClient | null,
): Promise<{ ok: boolean; row?: PostRow; version?: number; missing?: boolean; missingTable?: boolean }> {
  const db = getDb(client)
  if (!db) return { ok: false }

  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: current, error: readErr } = await db
      .from('posts')
      .select('*')
      .eq('brand_id', brandId)
      .eq('id', postId)
      .maybeSingle()

    if (readErr) {
      if (isMissingTable(readErr)) return { ok: false, missingTable: true }
      return { ok: false }
    }
    if (!current) return { ok: false, missing: true }

    const currentRow = current as PostRow
    const patch = change(currentRow)
    if (!patch) return { ok: true, row: currentRow, version: currentRow.version }

    const nextVersion = currentRow.version + 1
    const cleanPatch = {
      ...patch,
      ...(patch.content ? { content: stripLegacyCopyJobFields(patch.content) } : {}),
      version: nextVersion,
      updated_at: new Date().toISOString(),
    }

    const { data: saved, error: saveErr } = await db
      .from('posts')
      .update(cleanPatch)
      .eq('id', postId)
      .eq('brand_id', brandId)
      .eq('version', currentRow.version)
      .select('*')

    if (saveErr) return { ok: false }
    if (saved && saved.length > 0) {
      return { ok: true, row: saved[0] as PostRow, version: nextVersion }
    }
  }

  return { ok: false }
}

/** Delete one post row (cascades its `post_jobs` and `owner_questions`). */
export async function deletePostRow(
  brandId: string,
  postId: string,
  client?: SupabaseClient | null,
): Promise<{ ok: boolean; missingTable?: boolean }> {
  const db = getDb(client)
  if (!db) return { ok: false }
  const { error } = await db
    .from('posts')
    .delete()
    .eq('brand_id', brandId)
    .eq('id', postId)
  if (error) return { ok: false, missingTable: isMissingTable(error) }
  return { ok: true }
}

/**
 * Update a post's performance metrics on its `posts` row (Item J).
 * Falls back to `brand_documents` ONLY if the brand has not been migrated yet.
 */
export async function writePostMetricsToRow(
  brandId: string,
  postId: string,
  metrics: PostPerformanceMetrics,
  client?: SupabaseClient | null,
): Promise<boolean> {
  const db = getDb(client)
  if (!db) return false
  const updated = await updatePostRowVersioned(
    brandId,
    postId,
    (row) => ({
      content: {
        ...row.content,
        performanceMetrics: {
          ...metrics,
          snapshots: row.content?.performanceMetrics?.snapshots || [],
        },
      },
    }),
    db,
  )
  if (updated.ok) return true
  if (updated.missingTable || updated.missing) {
    const snap = await readBrandDocument(brandId, db)
    if (isBrandDocumentPostsMigrated(snap?.data)) return false
    const res = await updateBrandDocumentVersioned(
      brandId,
      (doc) => ({
        ...doc,
        calendar: (doc.calendar || []).map((p) =>
          p.id === postId
            ? {
                ...p,
                performanceMetrics: {
                  ...metrics,
                  snapshots: p.performanceMetrics?.snapshots || [],
                },
              }
            : p,
        ),
      }),
      db,
    )
    return res.ok
  }
  return false
}

/**
 * One-time idempotent migration for a brand:
 * 1. Reads `brand_documents.data.calendar`.
 * 2. Upserts every post into `public.posts` (preserving IDs, stripping `copyJob*` flags).
 * 3. Migrates open `pendingQuestions` / `automaticMissingFacts` into `public.owner_questions`.
 * 4. Marks `postsMigratedAt` on `brand_documents.data` and empties `brand_documents.data.calendar`,
 *    so nothing writes posts into the brand record again.
 */
export async function migrateBrandPostsToTable(
  brandId: string,
  client?: SupabaseClient | null,
  options?: { dryRun?: boolean },
): Promise<{
  ok: boolean
  brandId: string
  migratedPosts: number
  migratedQuestions: number
  alreadyMigrated?: boolean
  error?: string
}> {
  const db = getDb(client)
  if (!db) return { ok: false, brandId, migratedPosts: 0, migratedQuestions: 0, error: 'Database not configured.' }

  const snap = await readBrandDocument(brandId, db)
  if (!snap) return { ok: false, brandId, migratedPosts: 0, migratedQuestions: 0, error: 'Brand document not found.' }

  const legacyPosts = Array.isArray(snap.data.calendar) ? snap.data.calendar : []
  if (isBrandDocumentPostsMigrated(snap.data) && legacyPosts.length === 0) {
    return { ok: true, brandId, migratedPosts: 0, migratedQuestions: 0, alreadyMigrated: true }
  }

  const nowIso = new Date().toISOString()
  let migratedPosts = 0
  let migratedQuestions = 0

  for (const post of legacyPosts) {
    if (!post?.id) continue
    const openQs = getOpenPostQuestions(post)
    const cleanPost: CalendarPost = stripLegacyCopyJobFields({
      ...post,
      pendingQuestions: [],
      pendingQuestionFields: [],
      automaticMissingFacts: [],
      needsDetails: false,
    })

    const approvedTask = (snap.data.agencyTasks || []).find(
      (t) => t.status === 'approved' && (t.payload?.postId === post.id || t.id === post.id),
    )

    const fields = rowFieldsFromCalendarPost(brandId, cleanPost, {
      source: 'plan',
      approvedAt: approvedTask ? (approvedTask.updatedAt || nowIso) : null,
    })

    if (!options?.dryRun) {
      const { error: upsertErr } = await db
        .from('posts')
        .upsert(
          {
            ...fields,
            created_at: nowIso,
            updated_at: nowIso,
          },
          { onConflict: 'id', ignoreDuplicates: true },
        )
      if (upsertErr) {
        return { ok: false, brandId, migratedPosts, migratedQuestions, error: upsertErr.message }
      }

      for (const q of openQs) {
        const { data: existing } = await db
          .from('owner_questions')
          .select('id')
          .eq('brand_id', brandId)
          .eq('post_id', post.id)
          .eq('status', 'open')
          .eq('prompt', q.prompt)
          .limit(1)
        if (!existing?.length) {
          await db.from('owner_questions').insert({
            brand_id: brandId,
            post_id: post.id,
            kind: 'question',
            source: 'post',
            prompt: q.prompt,
            answers: [],
            multi: false,
            allow_text: true,
            allow_voice: true,
            saves_to: q.field ? { postField: q.field } : null,
            status: 'open',
            created_at: nowIso,
          })
          migratedQuestions++
        }
      }
    } else {
      migratedQuestions += openQs.length
    }
    migratedPosts++
  }

  if (!options?.dryRun) {
    const marked = await updateBrandDocumentVersioned(
      brandId,
      (doc) => ({
        ...doc,
        calendar: [],
        postsMigratedAt: nowIso,
      } as BrandData & { postsMigratedAt: string }),
      db,
    )
    if (!marked.ok) {
      return { ok: false, brandId, migratedPosts, migratedQuestions, error: 'Could not mark brand as migrated.' }
    }
  }

  return { ok: true, brandId, migratedPosts, migratedQuestions }
}
