import type { SupabaseClient } from '@supabase/supabase-js'
import type { OwnerQuestion, QuestionKind, QuestionSource } from '@/lib/v1/contract'
import { getAdmin, isMissingTable } from '@/lib/server/admin'
import { appendOwnerFact } from '@/lib/owner-facts'
import { updatePostRowVersioned } from './store'
import { mapOwnerQuestionRow, type OwnerQuestionRow } from './types'

export { mapOwnerQuestionRow }

function getDb(client?: SupabaseClient | null): SupabaseClient | null {
  return client || getAdmin()
}

export interface CreateOwnerQuestionInput {
  brandId: string
  postId?: string | null
  kind?: QuestionKind
  source: QuestionSource
  prompt: string
  why?: string
  answers?: Array<{ label: string; value: string; imageUrl?: string }>
  multi?: boolean
  allowText?: boolean
  allowVoice?: boolean
  action?: OwnerQuestion['action']
  savesTo?: OwnerQuestion['savesTo']
  expiresAt?: string | null
}

/**
 * Create an `owner_questions` row, deduplicating any already-open question with the
 * same `(brandId, postId, prompt)` so BLANC never asks the same question twice.
 */
export async function createOwnerQuestion(
  input: CreateOwnerQuestionInput,
  client?: SupabaseClient | null,
): Promise<{ ok: true; question: OwnerQuestion; reused: boolean } | { ok: false; error: string; missingTable?: boolean }> {
  const db = getDb(client)
  if (!db) return { ok: false, error: 'Database is not available.' }

  const prompt = input.prompt.trim()
  if (!prompt) return { ok: false, error: 'Question prompt is required.' }

  let check = db
    .from('owner_questions')
    .select('*')
    .eq('brand_id', input.brandId)
    .eq('status', 'open')
    .eq('prompt', prompt)
  check = input.postId ? check.eq('post_id', input.postId) : check.is('post_id', null)

  const { data: existing, error: checkErr } = await check.limit(1)
  if (checkErr) {
    return { ok: false, error: checkErr.message, missingTable: isMissingTable(checkErr) }
  }
  if (existing && existing.length > 0) {
    return { ok: true, question: mapOwnerQuestionRow(existing[0] as OwnerQuestionRow), reused: true }
  }

  const { data: inserted, error: insertErr } = await db
    .from('owner_questions')
    .insert({
      brand_id: input.brandId,
      post_id: input.postId ?? null,
      kind: input.kind || 'question',
      source: input.source,
      prompt,
      why: input.why ?? null,
      answers: input.answers ?? [],
      multi: Boolean(input.multi),
      allow_text: input.allowText !== false,
      allow_voice: Boolean(input.allowVoice),
      action: input.action ?? null,
      saves_to: input.savesTo ?? null,
      status: 'open',
      expires_at: input.expiresAt ?? null,
      created_at: new Date().toISOString(),
    })
    .select('*')
    .single()

  if (insertErr) {
    return { ok: false, error: insertErr.message, missingTable: isMissingTable(insertErr) }
  }
  return { ok: true, question: mapOwnerQuestionRow(inserted as OwnerQuestionRow), reused: false }
}

/** List open `owner_questions` for a brand (optionally filtered to one post). */
export async function listOpenOwnerQuestions(
  brandId: string,
  client?: SupabaseClient | null,
  postId?: string,
): Promise<OwnerQuestion[]> {
  const db = getDb(client)
  if (!db) return []
  let query = db
    .from('owner_questions')
    .select('*')
    .eq('brand_id', brandId)
    .eq('status', 'open')
    .order('created_at', { ascending: true })
  if (postId) query = query.eq('post_id', postId)
  const { data, error } = await query
  if (error) return []
  return ((data || []) as OwnerQuestionRow[]).map(mapOwnerQuestionRow)
}

/**
 * Mark an `owner_questions` row as answered.
 * If attached to a post, saves the confirmed fact onto that post's `content.ownerFacts`
 * via a single-post version-checked update (never touching `brand_documents`).
 */
export async function answerOwnerQuestion(
  questionId: string,
  answer: { values?: string[]; text?: string },
  userId: string | null,
  client?: SupabaseClient | null,
): Promise<{ ok: true; question: OwnerQuestion } | { ok: false; error: string }> {
  const db = getDb(client)
  if (!db) return { ok: false, error: 'Database is not available.' }

  const nowIso = new Date().toISOString()
  const { data: updated, error } = await db
    .from('owner_questions')
    .update({
      status: 'answered',
      answer,
      answered_at: nowIso,
      answered_by: userId,
    })
    .eq('id', questionId)
    .select('*')
    .single()

  if (error || !updated) {
    return { ok: false, error: error?.message || 'Question not found.' }
  }

  const row = updated as OwnerQuestionRow
  const question = mapOwnerQuestionRow(row)

  const answerText = [
    ...(answer.values || []),
    ...(answer.text?.trim() ? [answer.text.trim()] : []),
  ].join(', ').trim()

  if (row.post_id && answerText) {
    const factLine = `${row.prompt} ${answerText}`
    await updatePostRowVersioned(
      row.brand_id,
      row.post_id,
      (postRow) => ({
        content: {
          ...postRow.content,
          ownerFacts: appendOwnerFact(postRow.content?.ownerFacts, factLine, 'answer'),
          pendingQuestions: [],
          pendingQuestionFields: [],
          automaticMissingFacts: [],
          needsDetails: false,
        },
      }),
      db,
    )
  }

  return { ok: true, question }
}

/** Mark an `owner_questions` row as skipped. */
export async function skipOwnerQuestion(
  questionId: string,
  userId: string | null,
  client?: SupabaseClient | null,
): Promise<boolean> {
  const db = getDb(client)
  if (!db) return false
  const { error } = await db
    .from('owner_questions')
    .update({
      status: 'skipped',
      answered_at: new Date().toISOString(),
      answered_by: userId,
    })
    .eq('id', questionId)
  return !error
}

const EXPIRY_WARNING_MS = 24 * 60 * 60 * 1000

/**
 * Phase 1, Item H:
 * A day before a social login expires, ask the owner to reconnect as an `owner_questions` row.
 * Posts wait instead of failing.
 */
export async function checkExpiringConnectionsAndAsk(
  client?: SupabaseClient | null,
  now = Date.now(),
): Promise<{ checked: number; asked: number }> {
  const db = getDb(client)
  if (!db) return { checked: 0, asked: 0 }

  const warnUntilIso = new Date(now + EXPIRY_WARNING_MS).toISOString()
  const { data: rows, error } = await db
    .from('brand_connections')
    .select('brand_id, provider, expires_at')
    .not('expires_at', 'is', null)
    .lte('expires_at', warnUntilIso)

  if (error || !rows?.length) return { checked: 0, asked: 0 }

  let asked = 0
  for (const conn of rows as Array<{ brand_id: string; provider: string; expires_at: string }>) {
    const label = conn.provider === 'meta' ? 'Instagram and Facebook' : 'LinkedIn'
    const expired = Date.parse(conn.expires_at) <= now
    const prompt = expired
      ? `Your ${label} login expired. Reconnect it so I can send your waiting posts.`
      : `Your ${label} login expires tomorrow. Reconnect it so your scheduled posts go out on time.`
    const res = await createOwnerQuestion(
      {
        brandId: conn.brand_id,
        postId: null,
        kind: 'question',
        source: 'post',
        prompt,
        why: 'Scheduled posts wait until your account is reconnected instead of failing.',
        answers: [
          { label: `Reconnect ${label}`, value: `reconnect:${conn.provider}` },
          { label: 'Remind me later', value: 'later' },
        ],
        multi: false,
        allowText: false,
        allowVoice: false,
        expiresAt: new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString(),
      },
      db,
    )
    if (res.ok && !res.reused) asked++
  }

  return { checked: rows.length, asked }
}
