import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData } from '@/stores/brand'
import { applyOwnerEditReview } from '@/lib/learning/review'
import type { EditPattern } from '@/lib/learning/owner-edits'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { automationPaused } from '@/lib/monitoring/automation'
import { notifyOnce } from '@/lib/monitoring/alerts'
import { scrubInboxText } from '@/lib/inbox/understanding'

export const feedbackKinds = ['draft', 'reply', 'reel'] as const
type FeedbackKind = typeof feedbackKinds[number]

export function cleanFeedbackNote(note: string) {
  return scrubInboxText(note.normalize('NFKC'))
    .replace(/https?:\/\/\S+|\b(?:bearer\s+\S+|(?:api[_ -]?key|token|password|secret)\s*[:=]\s*\S+)/giu, '[private detail]').trim().slice(0, 500)
}

const themes = [
  ['tone', /\b(?:tone|warmer|formal|casual|friendly|pushy)\b/i],
  ['length', /\b(?:shorter|longer|length|wordy|brief)\b/i],
  ['accuracy', /\b(?:wrong|accurate|fact|price|incorrect)\b/i],
  ['format', /\b(?:format|layout|caption|template|hashtags?|emojis?)\b/i],
  ['media', /\b(?:video|visual|music|audio|footage|image|cover)\b/i],
] as const

export function feedbackTheme(note: string) {
  return themes.find(([, pattern]) => pattern.test(note))?.[0] ?? (note ? 'other' : 'no note')
}

function stylePattern(note: string): EditPattern | undefined {
  if (/^(?:no|remove|avoid|too many) emojis?[.!]?$/i.test(note)) return { kind: 'emoji', operation: 'remove' }
  if (/^(?:no|remove|avoid|too many) hashtags?[.!]?$/i.test(note)) return { kind: 'hashtags', operation: 'remove' }
  const tone = note.toLowerCase().replace(/[.!]$/, '')
  if (tone === 'more direct' || tone === 'warmer' || tone === 'more formal' || tone === 'more casual' || tone === 'less promotional') {
    return { kind: 'tone', direction: tone }
  }
}

export async function feedbackSubject(db: SupabaseClient, brandId: string, kind: FeedbackKind, subject: string) {
  if (kind === 'draft') {
    const result = await db.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle()
    const data = result.data?.data as BrandData | undefined
    return !result.error && Boolean(data?.calendar?.some(post => post.id === subject))
  }
  const result = await db.from(kind === 'reel' ? 'reel_jobs' : 'inbox_messages')
    .select('id').match({ brand_id: brandId, id: subject }).maybeSingle()
  return !result.error && Boolean(result.data)
}

export async function suggestFeedbackRule(db: SupabaseClient, brandId: string, kind: FeedbackKind, subject: string, note: string) {
  const pattern = stylePattern(note)
  if (!pattern || await automationPaused(db, brandId)) return
  const id = 'rated:' + kind + ':' + subject
  await updateBrandDocument(brandId, doc => {
    const prior = doc.ownerDraftEdits || []
    if (prior.some(edit => edit.id === id)) return null
    const now = new Date()
    const format = kind === 'reel' ? 'Reel' : doc.calendar?.find(post => post.id === subject)?.format ?? 'Static'
    return applyOwnerEditReview({ ...doc, ownerDraftEdits: [...prior, { id, postId: subject, format, before: '', after: '',
      at: now.toISOString(), assessed: true, pattern }].slice(-100) }, [], now)
  })
}

type DigestRow = { kind: string; rating: string; theme: string; total: number }
export function digestText(rows: DigestRow[]) {
  const topics = ['tone', 'length', 'accuracy', 'format', 'media', 'other', 'no note']
  const lines = rows.filter(row => feedbackKinds.some(kind => kind === row.kind) && ['up', 'down'].includes(row.rating) && topics.includes(row.theme))
    .map(row => row.kind + ' · ' + (row.rating === 'up' ? 'thumbs up' : 'thumbs down') + ' · ' + row.theme + ' · ' + Number(row.total))
  return lines.length ? ['BLANC weekly feedback themes', ...lines].join('\n') : ''
}

export async function weeklyFeedbackDigest(db: SupabaseClient, now: Date) {
  const end = new Date(now)
  end.setUTCDate(end.getUTCDate() - (end.getUTCDay() + 6) % 7)
  end.setUTCHours(0, 0, 0, 0)
  const begin = new Date(+end - 7 * 86_400_000)
  const result = await db.rpc('feedback_theme_counts', { p_begin: begin.toISOString(), p_end: end.toISOString() })
  if (result.error) return
  const text = digestText(result.data || [])
  if (text) await notifyOnce(db, { key: 'feedback:' + end.toISOString().slice(0, 10), text }, 8 * 86_400)
}
