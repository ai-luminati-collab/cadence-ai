import { after } from 'next/server'
import { z } from 'zod'
import { AuthError, requireUser } from '@/lib/auth/session'
import { withWorkspaceLimit } from '@/lib/billing/limits'
import { chatRpc, onboardingParameters } from '@/lib/brand-chat/production'
import { chatOnboardingOpen } from '@/lib/brand-chat/preview'
import { drainBrandChat } from '@/lib/brand-chat/schedule'
import type { RecommendationTask } from '@/lib/brand-chat/recommendation'
import type { ChatHome, ShowBrand } from '@/lib/brand-chat/workflow'
import { getAdmin } from '@/lib/server/admin'

export const maxDuration = 180
const brandId = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/)
const messageInput = z.object({ brandId, requestId: z.uuid(), body: z.string().trim().min(1).max(4000) })
const taskInput = z.object({ brandId, taskId: z.uuid(), choice: z.enum(['done', 'skip']) })
const setupInput = z.object({
  workspaceId: z.uuid(), website: z.string().trim().min(1).max(2000),
  instagram: z.string().trim().min(1).max(31), timeZone: z.string().min(1).max(100),
})

// The local acceptance runner owns a disposable Postgres and fixture providers.
function localTarget(request: Request) {
  const port = process.env.BLANC_CHAT_LOCAL_PORT
  const url = new URL(request.url)
  return process.env.NODE_ENV === 'development' && !process.env.NEXT_PUBLIC_SUPABASE_URL
    && port && /^\d{4,5}$/.test(port) && ['localhost','127.0.0.1'].includes(url.hostname)
    ? `http://127.0.0.1:${port}/api/brand-chat${url.search}` : null
}

function failed(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : null
  if (error instanceof AuthError) return Response.json({ error: 'Sign in to open this conversation.' }, { status: 401 })
  if (code === '42501') return Response.json({ error: 'Chat is unavailable for this brand.' }, { status: 404 })
  if (code === '23505') return Response.json({ error: 'That request was already used for a different message.' }, { status: 409 })
  return Response.json({ error: 'Chat is temporarily unavailable.' }, { status: 503 })
}

export async function GET(request: Request) {
  try {
    const local = localTarget(request)
    if (local) return await fetch(local, { cache: 'no-store' })
    const query = new URL(request.url).searchParams
    const { supabase, user } = await requireUser()
    if (query.get('action') === 'workspaces') {
      if (!chatOnboardingOpen()) return Response.json({ workspaces: [] })
      const { data, error } = await supabase.from('workspace_members').select('workspace_id,workspaces(name)')
        .eq('user_id', user.id).in('role', ['admin', 'marketer']).order('created_at')
      if (error) throw error
      return Response.json({ workspaces: data.map(row => ({
        id: row.workspace_id, name: (Array.isArray(row.workspaces) ? row.workspaces[0] : row.workspaces)?.name ?? 'Workspace',
      })) })
    }
    const brand = brandId.safeParse(query.get('brandId'))
    const before = query.get('before')
    const cursor = before === null ? null : Number(before)
    if (!brand.success || (cursor !== null && (!Number.isSafeInteger(cursor) || cursor < 1))) {
      return Response.json({ error: 'Choose a brand and a valid message cursor.' }, { status: 400 })
    }
    const rpc = chatRpc(supabase)
    const home = await rpc<ChatHome>('read_chat_home', {
      p_brand_id: brand.data, p_before: cursor,
    })
    if (cursor === null) {
      home.recommendationTasks = await rpc<RecommendationTask[]>('read_chat_recommendation_tasks', { p_brand_id: brand.data })
    }
    if (query.get('resume') === '1' && cursor === null && home.editable && home.pending && chatOnboardingOpen()) {
      const admin = getAdmin()
      if (admin) after(() => drainBrandChat(admin, brand.data).catch(() => undefined))
    }
    return Response.json(home)
  } catch (error) {
    return failed(error)
  }
}

export async function POST(request: Request) {
  try {
    const local = localTarget(request)
    const raw = await request.json().catch(() => null)
    if (local) return await fetch(local, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(raw),
    })
    const { supabase, user } = await requireUser()
    const action = new URL(request.url).searchParams.get('action')
    const admin = getAdmin()
    if (action === 'start') {
      if (!chatOnboardingOpen() || !admin) return failed(null)
      const input = setupInput.safeParse(raw)
      if (!input.success) return Response.json({ error: 'Enter a website, Instagram handle and time zone.' }, { status: 400 })
      let params: ReturnType<typeof onboardingParameters>
      try { params = onboardingParameters(input.data, user.id) } catch {
        return Response.json({ error: 'Check the website, Instagram handle and time zone.' }, { status: 400 })
      }
      const permission = await supabase.rpc('ws_can', { ws: input.data.workspaceId, need: 'edit' })
      if (permission.data !== true) return failed({ code: '42501' })
      const rpc = chatRpc(admin)
      const matched = await rpc<ShowBrand | null>('find_chat_brand', {
        p_workspace: params.p_workspace, p_actor: params.p_actor, p_domain: params.p_domain,
      })
      if (matched) {
        if (matched.chat) after(() => drainBrandChat(admin, matched.brandId).catch(() => undefined))
        return Response.json(matched)
      }
      const started = await withWorkspaceLimit(admin, input.data.workspaceId, 'brands', undefined,
        () => rpc<ShowBrand>('start_chat_brand', params))
      if (!started.ok) return Response.json({ error: started.error }, { status: 409 })
      if (started.value.chat) after(() => drainBrandChat(admin, started.value.brandId).catch(() => undefined))
      return Response.json(started.value)
    }

    if (action === 'recommendation-task') {
      const input = taskInput.safeParse(raw)
      if (!input.success) return Response.json({ error: 'Choose Done or Skip on this task.' }, { status: 400 })
      const task = await chatRpc(supabase)<RecommendationTask>('resolve_chat_recommendation_task', {
        p_brand_id: input.data.brandId, p_task_id: input.data.taskId, p_choice: input.data.choice,
      })
      return Response.json({ task })
    }
    const input = messageInput.safeParse(raw)
    if (!input.success) return Response.json({ error: 'Enter a message of up to 4,000 characters.' }, { status: 400 })
    const { data, error } = await supabase.rpc('send_chat_owner_message', {
      p_brand_id: input.data.brandId, p_request_id: input.data.requestId, p_body: input.data.body,
    }).select('id,seq,actor,kind,body,payload,created_at').single()
    if (error) throw error
    if (admin) after(() => drainBrandChat(admin, input.data.brandId).catch(() => undefined))
    return Response.json({ message: data })
  } catch (error) {
    return failed(error)
  }
}
