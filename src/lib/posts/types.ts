import type {
  Lane,
  OwnerQuestion,
  Platform,
  PostFormat,
  PostSource,
  QuestionKind,
  QuestionSource,
} from '@/lib/v1/contract'
import type { CalendarPost } from '@/stores/brand'

export type PostJobKind = 'copy' | 'picture' | 'slides' | 'reel' | 'publish'
export type PostJobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'

export interface PostRow {
  id: string
  brand_id: string
  platform: Platform
  format: PostFormat
  scheduled_for: string | null
  source: PostSource
  plan_slot: string | null
  idea_id: string | null
  content: CalendarPost
  approved_at: string | null
  approved_by: string | null
  published_at: string | null
  published_url: string | null
  version: number
  created_at: string
  updated_at: string
}

export interface PostJobRow {
  id: string
  post_id: string
  brand_id: string
  kind: PostJobKind
  status: PostJobStatus
  lane: Lane
  attempt: number
  max_attempts: number
  input_hash: string
  deadline_at: string | null
  error: string | null
  error_detail: string | null
  result: Record<string, unknown> | null
  started_at: string | null
  finished_at: string | null
  created_at: string
  updated_at: string
}

export interface OwnerQuestionRow {
  id: string
  brand_id: string
  post_id: string | null
  kind: QuestionKind
  source: QuestionSource
  prompt: string
  why: string | null
  answers: Array<{ label: string; value: string; imageUrl?: string }>
  multi: boolean
  allow_text: boolean
  allow_voice: boolean
  action: OwnerQuestion['action'] | null
  saves_to: OwnerQuestion['savesTo'] | null
  status: OwnerQuestion['status']
  answer: OwnerQuestion['answer'] | null
  answered_at: string | null
  answered_by: string | null
  expires_at: string | null
  created_at: string
}

export interface ScheduledPostSummary {
  id: string
  post_id: string
  platform: string
  run_at: string
  status: string
  note?: string | null
  url?: string | null
}

/** Map a database `owner_questions` row to the contract `OwnerQuestion` shape. */
export function mapOwnerQuestionRow(row: OwnerQuestionRow): OwnerQuestion {
  return {
    id: row.id,
    brandId: row.brand_id,
    postId: row.post_id,
    kind: row.kind,
    source: row.source,
    prompt: row.prompt,
    ...(row.why ? { why: row.why } : {}),
    answers: Array.isArray(row.answers) ? row.answers : [],
    multi: Boolean(row.multi),
    allowText: row.allow_text !== false,
    allowVoice: Boolean(row.allow_voice),
    ...(row.action ? { action: row.action } : {}),
    ...(row.saves_to ? { savesTo: row.saves_to } : {}),
    status: row.status,
    ...(row.answer ? { answer: row.answer } : {}),
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  }
}

/** Normalize any legacy platform label into the v1 contract Platform union. */
export function normalizePlatform(raw?: string | null): Platform {
  const s = String(raw || '').trim().toLowerCase()
  if (s.includes('facebook') || s === 'fb') return 'facebook'
  if (s.includes('linkedin') || s === 'li') return 'linkedin'
  if (s === 'x' || s.includes('twitter')) return 'x'
  return 'instagram'
}

/** Human-readable platform label for UI & CalendarPost compatibility. */
export function displayPlatform(platform: Platform): string {
  switch (platform) {
    case 'instagram': return 'Instagram'
    case 'facebook': return 'Facebook'
    case 'linkedin': return 'LinkedIn'
    case 'x': return 'X'
  }
}

/** Normalize any legacy CalendarPost format into the v1 contract PostFormat union. */
export function normalizeFormat(raw?: string | null): PostFormat {
  const s = String(raw || '').trim().toLowerCase()
  if (s.includes('carousel')) return 'carousel'
  if (s.includes('reel') || s.includes('video') || s.includes('short')) return 'reel'
  if (s.includes('text') || s.includes('thread')) return 'text'
  return 'static'
}

/** Convert contract PostFormat back to CalendarPost['format']. */
export function displayFormat(format: PostFormat): CalendarPost['format'] {
  switch (format) {
    case 'carousel': return 'Carousel'
    case 'reel': return 'Reel'
    case 'text': return 'Text'
    case 'static': return 'Static'
  }
}

/** Strip legacy copyJob* fields from a CalendarPost before persisting to `posts.content`. */
export function stripLegacyCopyJobFields(post: CalendarPost): CalendarPost {
  const copy = { ...post }
  delete copy.copyJobId
  delete copy.copyJobStatus
  delete copy.copyJobStartedAt
  delete copy.copyJobDeadlineAt
  delete copy.copyJobUpdatedAt
  delete copy.copyJobRequestId
  delete copy.copyJobInputHash
  return copy
}

/** Derive an ISO timestamp for `posts.scheduled_for` from a YYYY-MM-DD date string or ISO timestamp. */
export function toScheduledForIso(dateOrIso?: string | null): string | null {
  if (!dateOrIso || !dateOrIso.trim()) return null
  const trimmed = dateOrIso.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T10:00:00.000Z`
  }
  const parsed = Date.parse(trimmed)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null
}

/** Extract YYYY-MM-DD from an ISO timestamp or date string. */
export function toDateOnly(isoOrDate?: string | null): string {
  if (!isoOrDate) return new Date().toISOString().slice(0, 10)
  if (/^\d{4}-\d{2}-\d{2}/.test(isoOrDate)) return isoOrDate.slice(0, 10)
  const parsed = Date.parse(isoOrDate)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10)
}

/** Project a `posts` row into a `CalendarPost` body for existing Studio UI components. */
export function calendarPostFromRow(row: PostRow): CalendarPost {
  const body = (row.content || {}) as Partial<CalendarPost>
  const publishResults = { ...(body.publishResults || {}) }
  if (row.published_at || row.published_url) {
    const existing = publishResults[row.platform]
    publishResults[row.platform] = {
      ...(existing || {}),
      status: 'published',
      at: row.published_at || existing?.at || row.updated_at,
      url: row.published_url || existing?.url,
    }
  }
  return {
    ...body,
    id: row.id,
    date: body.date || toDateOnly(row.scheduled_for),
    platform: body.platform || displayPlatform(row.platform),
    format: body.format || displayFormat(row.format),
    pillar: body.pillar || 'General',
    topic: body.topic || 'Untitled post',
    ...(Object.keys(publishResults).length ? { publishResults } : {}),
    ...(row.published_at || row.published_url ? { publishStatus: 'published' as const } : {}),
  } as CalendarPost
}

/** Extract top-level `posts` table columns from a `CalendarPost`. */
export function rowFieldsFromCalendarPost(
  brandId: string,
  post: CalendarPost,
  meta?: {
    source?: PostSource
    planSlot?: string | null
    ideaId?: string | null
    scheduledFor?: string | null
    approvedAt?: string | null
    approvedBy?: string | null
    publishedAt?: string | null
    publishedUrl?: string | null
  },
): Omit<PostRow, 'version' | 'created_at' | 'updated_at'> {
  const publishedEntry = Object.values(post.publishResults || {}).find((r) => r?.status === 'published')
  const publishedAt = meta?.publishedAt ?? (publishedEntry?.at || null)
  const publishedUrl = meta?.publishedUrl ?? (publishedEntry?.url || null)
  const scheduledFor = meta?.scheduledFor !== undefined ? meta.scheduledFor : toScheduledForIso(post.date)
  return {
    id: post.id,
    brand_id: brandId,
    platform: normalizePlatform(post.platform),
    format: normalizeFormat(post.format),
    scheduled_for: scheduledFor,
    source: meta?.source || 'manual',
    plan_slot: meta?.planSlot ?? null,
    idea_id: meta?.ideaId ?? null,
    content: stripLegacyCopyJobFields(post),
    approved_at: meta?.approvedAt ?? null,
    approved_by: meta?.approvedBy ?? null,
    published_at: publishedAt,
    published_url: publishedUrl,
  }
}
