import { manualChatDelivery } from '@/lib/brand-chat/manual-delivery'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData } from '@/stores/brand'
import { channelArtworkUrls } from '@/lib/post-design'
import { calendarPostFromRow, type PostRow } from '@/lib/posts/types'
import { updatePostRowVersioned } from '@/lib/posts/store'
import { updateBrandDocumentVersioned } from '@/lib/server/brand-document'
import { getConnection } from '@/lib/server/connections'
import { scheduleHash } from '@/lib/server/scheduler'
import { chatRpc } from './production'
import { isProofMapPreview } from './preview'
import { continuityNote, permitsEvergreenContinuity } from './evergreen'
import { recoverPausedPosts, type RecoveryAction } from './owner-loops'
import { chatWeek } from './delivery'
import { monthPostReady } from './month-runtime'

export async function settleChatDeliverySlots(db: SupabaseClient, brand: BrandData, rows: PostRow[], now: Date) {
  const setup = brand.chatOnboarding
  if (!setup?.firstMonthApprovedAt || setup.pause) return
  const soon = now.getTime() + 86_400_000
  const rpc = chatRpc(db)
  const link = (id: string) => '/brand-chat?' + new URLSearchParams({ brandId: brand.id, tab: 'week', postId: id })
  for (const row of rows) {
    if (!row.scheduled_for || row.published_at || Date.parse(row.scheduled_for) > soon) continue
    const post = calendarPostFromRow(row)
    if (post.chatMonth?.held && post.chatMonth.shareState !== 'shelved' && !row.approved_at) {
      const saved = await updatePostRowVersioned(brand.id, row.id, current => {
        if (current.version !== row.version || current.approved_at || current.published_at || !current.content.chatMonth?.held) return null
        return { scheduled_for: null, content: { ...current.content,
          chatMonth: { ...current.content.chatMonth, shareState: 'shelved' } } }
      }, db)
      if (saved.ok && saved.version === row.version + 1) {
        await rpc('deliver_chat_owner_loop', {
          p_brand: brand.id, p_date: row.content.date, p_category: 'reminder', p_key: 'shelved:' + row.id,
          p_body: `I shelved “${post.topic}” because I couldn’t confirm the detail before its slot.`,
          p_payload: { role: 'Writer', job: 'copy_narrative', references: [{ label: 'Open the shelved draft', href: link(row.id), role: 'Writer' }] },
        })
      }
      continue
    }
    if (manualChatDelivery(brand.id, Boolean(post.chatMonth))) continue
    if (row.approved_at || Date.parse(row.scheduled_for) < now.getTime() || isProofMapPreview() || !permitsEvergreenContinuity(brand, post)
      || !monthPostReady(brand, post) || setup.sharePreference !== 'done') continue
    // Only the reviewed connector paths are scheduled. Instagram remains ready to share.
    const platform = row.platform
    if (setup.shareOnlyChannels?.includes(platform)) continue
    if (platform !== 'facebook' && platform !== 'linkedin') continue
    const connection = await getConnection(brand.id, platform === 'facebook' ? 'meta' : 'linkedin')
    if (!(platform === 'facebook' ? connection?.pageId : connection?.personUrn)) continue
    const owner = await db.from('posts').select('approved_by').eq('brand_id', brand.id)
      .not('approved_by', 'is', null).order('approved_at', { ascending: false }).limit(1).maybeSingle()
    if (owner.error || !owner.data?.approved_by) continue
    const scheduled = await db.from('scheduled_posts').insert({
      brand_id: brand.id, post_id: row.id, platform, run_at: row.scheduled_for, text_hash: scheduleHash(post, platform),
      image_urls: channelArtworkUrls(post.finishedPictures?.urls || [], platform), created_by: owner.data.approved_by, note: continuityNote,
    }).select('id').maybeSingle()
    if (!scheduled.error && scheduled.data?.id) {
      await updatePostRowVersioned(brand.id, row.id, current => current.content.chatMonth ? {
        content: { ...current.content, chatMonth: { ...current.content.chatMonth, continuityUsedAt: now.toISOString() } },
      } : null, db)
    }
  }
}

export type TimedRecovery = {
  id: string; message: string;
  changes: Array<RecoveryAction & {
    slot: string | null; approval: string | null; approvedBy: string | null; month: PostRow['content']['chatMonth'];
  }>;
}
const pausedNote = 'Paused in BLANC. This post is held.'

export async function resumeTimedChatPause(db: SupabaseClient, brand: BrandData, now: Date) {
  const setup = brand.chatOnboarding
  const pause = setup?.pause
  if (!setup || !pause?.until || Date.parse(pause.until) > now.getTime()) return false
  let recovery = pause.recovery
  if (!recovery) {
    const selected = await db.from('posts').select('*').eq('brand_id', brand.id).gte('scheduled_for', pause.at)
    if (selected.error) throw selected.error
    const rows = (selected.data || []) as PostRow[]
    const proposed = recoverPausedPosts(setup, rows.map(row => ({
      id: row.id, post: calendarPostFromRow(row), version: row.version, slot: row.scheduled_for,
      approvedAt: row.approved_at, publishedAt: row.published_at, ready: true,
    })), now)
    const pending: TimedRecovery = { id: crypto.randomUUID(), message: proposed.message,
      changes: proposed.actions.flatMap(action => {
        const row = rows.find(candidate => candidate.id === action.id)
        return row ? [{ ...action, slot: row.scheduled_for, approval: row.approved_at,
          approvedBy: row.approved_by, month: row.content.chatMonth }] : []
      }),
    }
    const saved = await updateBrandDocumentVersioned(brand.id, live => {
      const current = live.chatOnboarding
      if (current?.pause?.at !== pause.at || current.pause.recovery) return null
      return { ...live, chatOnboarding: { ...current, pause: { ...current.pause, recovery: pending } } }
    }, db)
    if (!saved.ok) return false
    recovery = saved.data?.chatOnboarding?.pause?.recovery
  }
  if (!recovery) return false
  const completed: TimedRecovery['changes'] = []
  let changedElsewhere = 0
  for (const move of recovery.changes) {
    const update = await updatePostRowVersioned(brand.id, move.id, row => {
      if (row.version !== move.version || row.published_at || !row.content.chatMonth) return null
      return {
        scheduled_for: move.next, approved_at: move.state === 'review' ? null : row.approved_at,
        approved_by: move.state === 'review' ? null : row.approved_by,
        content: { ...row.content, chatMonth: { ...row.content.chatMonth, recoveryId: recovery!.id,
          ...(move.state === 'shelve' ? { shareState: 'shelved' as const } : {}) } },
      }
    }, db)
    if (!update.ok) throw new Error('The schedule is still catching up.')
    if (update.row?.content.chatMonth?.recoveryId !== recovery.id) { changedElsewhere++; continue }
    if (move.next) {
      const retimed = await db.from('scheduled_posts').update({ run_at: move.next, updated_at: now.toISOString() })
        .eq('brand_id', brand.id).eq('post_id', move.id).eq('status', 'needs_attention').eq('note', pausedNote)
      if (retimed.error) throw retimed.error
    }
    completed.push(move)
  }
  const active = await db.from('scheduled_posts').select('id,post_id').eq('brand_id', brand.id)
    .eq('status', 'needs_attention').eq('note', pausedNote).gt('run_at', now.toISOString())
  if (active.error) throw active.error
  for (const row of active.data || []) {
    const post = await db.from('posts').select('approved_at,scheduled_for,published_at').eq('brand_id', brand.id).eq('id', row.post_id).maybeSingle()
    if (post.data?.approved_at && post.data.scheduled_for && !post.data.published_at) {
      await db.from('scheduled_posts').update({ status: 'scheduled', note: null, updated_at: now.toISOString() })
        .eq('id', row.id).eq('status', 'needs_attention').eq('note', pausedNote)
    }
  }
  const save = await updateBrandDocumentVersioned(brand.id, live => {
    const current = live.chatOnboarding
    if (current?.pause?.recovery?.id !== recovery.id) return null
    return { ...live, chatOnboarding: { ...current, pause: undefined,
      pauseUndo: completed.length ? { id: recovery.id, started: pause.at, changes: completed } : undefined,
    } }
  }, db)
  if (!save.ok) return false
  const body = changedElsewhere ? 'Delivery resumed. I left the posts that changed while you were away held for review.' : recovery.message
  await chatRpc(db)('deliver_chat_owner_loop', {
    p_brand: brand.id, p_date: chatWeek(now, setup.timeZone).date, p_category: 'reminder', p_key: 'resume:' + recovery.id,
    p_body: body, p_payload: { role: 'Strategist', job: 'autonomous_plan', ...(completed.length ? { pauseUndo: recovery.id } : {}) },
  })
  return true
}
