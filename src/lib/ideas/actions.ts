'use server'

import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandPlan, OwnerQuestion, PostView } from '@/lib/v1/contract'
import { createBelief, endBelief, revertBelief, updateBelief } from '@/actions/beliefs'
import { requireUser } from '@/lib/auth/session'
import { getAdmin, isMissingTable } from '@/lib/server/admin'
import { defaultPostAdapter, type PostAdapter } from './post-adapter'
import { toOwnerQuestion, type OwnerQuestionRow } from './engine'

const idSchema = z.string().trim().min(1).max(120)
const actInputSchema = z.object({
  brandId: idSchema,
  questionId: z.string().trim().min(1).max(120),
  values: z.array(z.string().trim().min(1).max(200)).max(12),
  text: z.string().trim().max(1000).optional(),
})

export interface IdeasFeedResult {
  ok: true
  items: OwnerQuestion[]
  posts: Record<string, PostView>
}

export interface IdeasErrorResult {
  ok: false
  error: string
}

export interface ActOnItemResult {
  ok: boolean
  status?: OwnerQuestion['status']
  postId?: string
  postView?: PostView | null
  undone?: boolean
  message?: string
  error?: string
}

async function authorizeBrand(
  brandId: string,
  needEdit: boolean,
): Promise<{ admin: SupabaseClient; userId: string } | { error: string }> {
  try {
    const { user, supabase } = await requireUser()
    const { data: brand } = await supabase
      .from('brands')
      .select('workspace_id')
      .eq('id', brandId)
      .is('archived_at', null)
      .maybeSingle()

    if (!brand?.workspace_id) {
      return { error: "I couldn't find that brand. Refresh the page and try again." }
    }
    if (needEdit) {
      const canEdit = await supabase.rpc('ws_can', { ws: brand.workspace_id, need: 'edit' })
      if (!canEdit.data) {
        return { error: "You don't have edit access for this brand." }
      }
    }
    const admin = getAdmin()
    if (!admin) {
      return { error: "I couldn't reach the server right now. Try again in a minute." }
    }
    return { admin, userId: user.id }
  } catch {
    return { error: 'Your session expired. Sign in again to continue.' }
  }
}

export async function listOpenIdeasAndNotesForAdmin(
  admin: SupabaseClient,
  brandId: string,
  options: { includeQuestions?: boolean; adapter?: PostAdapter } = {},
): Promise<IdeasFeedResult | IdeasErrorResult> {
  const kinds: OwnerQuestion['kind'][] = options.includeQuestions
    ? ['idea', 'note', 'question']
    : ['idea', 'note']

  const res = await admin
    .from('owner_questions')
    .select('*')
    .eq('brand_id', brandId)
    .eq('status', 'open')
    .in('kind', kinds)
    .neq('source', 'onboarding')
    .order('created_at', { ascending: false })
    .limit(30)

  if (res.error) {
    if (isMissingTable(res.error)) return { ok: true, items: [], posts: {} }
    return { ok: false, error: "I couldn't load your ideas right now. Try again in a moment." }
  }

  const items = ((res.data || []) as OwnerQuestionRow[]).map(toOwnerQuestion)
  const adapter = options.adapter ?? defaultPostAdapter
  const posts: Record<string, PostView> = adapter.listIdeaPostViews
    ? await adapter.listIdeaPostViews(brandId, admin).catch(() => ({}))
    : {}
  for (const draft of adapter.listRequested(brandId)) {
    const view = adapter.getPostViewSync(draft.postId)
    if (view) posts[draft.postId] = view
  }

  return { ok: true, items, posts }
}

export async function listOpenIdeasAndNotes(
  brandId: string,
  options: { includeQuestions?: boolean } = {},
): Promise<IdeasFeedResult | IdeasErrorResult> {
  const parsed = idSchema.safeParse(brandId)
  if (!parsed.success) {
    return { ok: false, error: 'Pick a brand first.' }
  }
  const auth = await authorizeBrand(parsed.data, false)
  if ('error' in auth) return { ok: false, error: auth.error }
  return listOpenIdeasAndNotesForAdmin(auth.admin, parsed.data, options)
}

export async function executeOwnerItemAction(
  deps: {
    admin: SupabaseClient
    userId: string
    adapter?: PostAdapter
    beliefOps?: {
      createBelief: typeof createBelief
      updateBelief: typeof updateBelief
      revertBelief: typeof revertBelief
      endBelief: typeof endBelief
    }
  },
  rawInput: z.infer<typeof actInputSchema>,
): Promise<ActOnItemResult> {
  const parsed = actInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    return { ok: false, error: 'Pick one of the options and try again.' }
  }
  const { brandId, questionId, values, text } = parsed.data
  const adapter = deps.adapter ?? defaultPostAdapter
  const beliefs = deps.beliefOps ?? { createBelief, updateBelief, revertBelief, endBelief }

  const rowRes = await deps.admin
    .from('owner_questions')
    .select('*')
    .eq('id', questionId)
    .eq('brand_id', brandId)
    .maybeSingle()

  if (rowRes.error || !rowRes.data) {
    return { ok: false, error: "I couldn't find that item. Refresh and try again." }
  }
  const item = toOwnerQuestion(rowRes.data as OwnerQuestionRow)
  if (item.status !== 'open') {
    return { ok: false, error: 'That one was already answered.' }
  }

  const cleanText = text?.trim() || undefined
  const validValues = new Set(item.answers.map((a) => a.value))
  const isSkipShortcut = values.length === 1 && values[0] === 'skip'

  if (!isSkipShortcut) {
    if (!values.length && !cleanText) {
      return { ok: false, error: 'Choose an answer first.' }
    }
    if (!item.multi && values.length > 1) {
      return { ok: false, error: 'Pick one option.' }
    }
    if (!item.allowText && cleanText) {
      return { ok: false, error: 'Pick one of the buttons for this item.' }
    }
    if (values.some((v) => !validValues.has(v))) {
      return { ok: false, error: 'That option is not available.' }
    }
  }

  const nowIso = new Date().toISOString()

  // 1. Idea actions: [Make it] -> RequestPost(lane: 'now'), [Skip] -> status: 'skipped' (never comes back)
  if (item.kind === 'idea') {
    const choice = values[0]
    if (choice === 'skip') {
      const upd = await deps.admin
        .from('owner_questions')
        .update({
          status: 'skipped',
          answer: { values: ['skip'] },
          answered_at: nowIso,
          answered_by: deps.userId,
        })
        .eq('id', item.id)
        .eq('brand_id', brandId)
        .eq('status', 'open')

      if (upd.error) {
        return { ok: false, error: "I couldn't skip that idea. Try again." }
      }
      return {
        ok: true,
        status: 'skipped',
        message: "Skipped. I won't suggest that one again.",
      }
    }

    if (choice === 'make_it') {
      const makePost = item.action?.makePost
      if (!makePost) {
        return { ok: false, error: 'This idea is missing its post brief. Skip it and pick another.' }
      }
      const requested = await adapter.requestPost({
        ...makePost,
        brandId,
        source: 'idea',
        lane: 'now',
        ideaId: item.id,
      })
      const postView = await adapter.getPostView(requested.postId, deps.admin)

      const upd = await deps.admin
        .from('owner_questions')
        .update({
          status: 'answered',
          answer: { values: ['make_it'], text: requested.postId },
          answered_at: nowIso,
          answered_by: deps.userId,
        })
        .eq('id', item.id)
        .eq('brand_id', brandId)
        .eq('status', 'open')

      if (upd.error) {
        return { ok: false, error: "I couldn't save your choice. Try again." }
      }
      return {
        ok: true,
        status: 'answered',
        postId: requested.postId,
        postView,
        message: "Making your post now. It'll be ready in a moment.",
      }
    }
  }

  // 2. Learning note actions: [Undo] -> revertBelief or endBelief, [Keep it] -> answered
  if (item.kind === 'note') {
    const choice = values[0]
    if (choice === 'undo') {
      const undoMeta = item.action?.undo || {}
      const beliefIds = Array.isArray(undoMeta.beliefIds)
        ? undoMeta.beliefIds.filter((x): x is string => typeof x === 'string')
        : typeof undoMeta.beliefId === 'string'
          ? [undoMeta.beliefId]
          : []
      const mode = undoMeta.mode === 'revert' ? 'revert' : 'end'
      const toVersion = typeof undoMeta.toVersion === 'number' ? undoMeta.toVersion : 1

      for (const beliefId of beliefIds) {
        if (mode === 'revert' && toVersion >= 1) {
          const rev = await beliefs.revertBelief(beliefId, toVersion)
          if (!rev.ok) {
            await beliefs.endBelief(beliefId, 'Owner undid weekly learning note')
          }
        } else {
          await beliefs.endBelief(beliefId, 'Owner undid weekly learning note')
        }
      }

      const upd = await deps.admin
        .from('owner_questions')
        .update({
          status: 'answered',
          answer: { values: ['undo'] },
          answered_at: nowIso,
          answered_by: deps.userId,
        })
        .eq('id', item.id)
        .eq('brand_id', brandId)
        .eq('status', 'open')

      if (upd.error) {
        return { ok: false, error: "I couldn't undo that rule right now. Try again." }
      }
      return {
        ok: true,
        status: 'answered',
        undone: true,
        message: 'Undone. I put that rule back how it was.',
      }
    }

    const upd = await deps.admin
      .from('owner_questions')
      .update({
        status: 'answered',
        answer: { values },
        answered_at: nowIso,
        answered_by: deps.userId,
      })
      .eq('id', item.id)
      .eq('brand_id', brandId)
      .eq('status', 'open')

    if (upd.error) {
      return { ok: false, error: "I couldn't save that right now. Try again." }
    }
    return {
      ok: true,
      status: 'answered',
      message: "Got it. I'll keep doing that.",
    }
  }

  // 3. Question actions (Week 1 proposed-fact confirmation, monthly questions, or re-asked onboarding skips)
  if (isSkipShortcut) {
    const upd = await deps.admin
      .from('owner_questions')
      .update({
        status: 'skipped',
        answer: null,
        answered_at: nowIso,
        answered_by: deps.userId,
      })
      .eq('id', item.id)
      .eq('brand_id', brandId)
      .eq('status', 'open')

    if (upd.error) {
      return { ok: false, error: "I couldn't skip that question. Try again." }
    }
    return { ok: true, status: 'skipped', message: 'Skipped for now.' }
  }

  const meta = item.action?.undo || {}
  const targetBeliefId = typeof meta.beliefId === 'string' ? meta.beliefId : undefined

  if (targetBeliefId) {
    if (values.includes('remove')) {
      await beliefs.endBelief(targetBeliefId, 'Owner asked to leave this out')
    } else if (cleanText) {
      await beliefs.updateBelief(targetBeliefId, { statement: cleanText, status: 'active', confidence: 0.95 }, 'Updated by owner')
    } else {
      await beliefs.updateBelief(targetBeliefId, { status: 'active', confidence: 0.95 }, 'Confirmed by owner')
    }
  } else if (item.savesTo?.belief) {
    const summary = [
      ...values.map((v) => item.answers.find((a) => a.value === v)?.label || v),
      cleanText,
    ]
      .filter(Boolean)
      .join(', ')
    await beliefs.createBelief(brandId, {
      kind: item.savesTo.belief.kind,
      polarity: item.savesTo.belief.polarity,
      statement: `${item.prompt} ${summary}`.slice(0, 480),
      origin: 'user',
      status: 'active',
      originKey: `question:${item.id}`,
      evidence: [{ sourceType: 'user', sourceRef: item.id }],
    })
  }

  if (item.savesTo?.plan === 'goal' && values[0]) {
    const planRes = await deps.admin.from('brand_plans').select('plan').eq('brand_id', brandId).maybeSingle()
    if (!planRes.error && planRes.data?.plan) {
      const currentPlan = planRes.data.plan as BrandPlan
      const validGoals: BrandPlan['goal'][] = [
        'more_orders',
        'launch',
        'look_premium',
        'stay_consistent',
        'more_followers',
        'other',
      ]
      if (validGoals.includes(values[0] as BrandPlan['goal'])) {
        await deps.admin
          .from('brand_plans')
          .update({
            plan: {
              ...currentPlan,
              goal: values[0] as BrandPlan['goal'],
              updatedAt: nowIso,
            },
            updated_at: nowIso,
            updated_by: deps.userId,
          })
          .eq('brand_id', brandId)
      }
    }
  }

  const upd = await deps.admin
    .from('owner_questions')
    .update({
      status: 'answered',
      answer: { values, ...(cleanText ? { text: cleanText } : {}) },
      answered_at: nowIso,
      answered_by: deps.userId,
    })
    .eq('id', item.id)
    .eq('brand_id', brandId)
    .eq('status', 'open')

  if (upd.error) {
    return { ok: false, error: "I couldn't save your answer. Try again." }
  }

  return {
    ok: true,
    status: 'answered',
    message: "Saved. I'll use that going forward.",
  }
}

export async function actOnOwnerItem(
  rawInput: z.infer<typeof actInputSchema>,
): Promise<ActOnItemResult> {
  const parsed = actInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    return { ok: false, error: 'Pick one of the options and try again.' }
  }
  const auth = await authorizeBrand(parsed.data.brandId, true)
  if ('error' in auth) return { ok: false, error: auth.error }
  return executeOwnerItemAction({ admin: auth.admin, userId: auth.userId }, parsed.data)
}

async function postBelongsToBrand(admin: SupabaseClient, brandId: string, postId: string): Promise<boolean> {
  const { data, error } = await admin.from('posts').select('id').eq('id', postId).eq('brand_id', brandId).maybeSingle()
  return !error && Boolean(data)
}

export async function checkIdeaPostStatus(
  brandId: string,
  postId: string,
): Promise<{ ok: true; view: PostView } | { ok: false; error: string }> {
  const auth = await authorizeBrand(brandId, false)
  if ('error' in auth) return { ok: false, error: auth.error }
  if (!(await postBelongsToBrand(auth.admin, brandId, postId))) {
    return { ok: false, error: "I couldn't find that post draft. Try making it again." }
  }
  const view = await defaultPostAdapter.getPostView(postId, auth.admin)
  if (!view) {
    return { ok: false, error: "I couldn't find that post draft. Try making it again." }
  }
  return { ok: true, view }
}

export async function retryIdeaPost(
  brandId: string,
  postId: string,
): Promise<{ ok: true; view: PostView } | { ok: false; error: string }> {
  const auth = await authorizeBrand(brandId, true)
  if ('error' in auth) return { ok: false, error: auth.error }
  if (!(await postBelongsToBrand(auth.admin, brandId, postId))) {
    return { ok: false, error: "I couldn't restart that draft. Try making it again." }
  }
  const view = await defaultPostAdapter.retryPost(postId)
  if (!view) {
    return { ok: false, error: "I couldn't restart that draft. Try making it again." }
  }
  return { ok: true, view }
}
