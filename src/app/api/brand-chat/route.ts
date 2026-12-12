import { after } from 'next/server'
import { z } from 'zod'
import { AuthError, requireUser } from '@/lib/auth/session'
import { withWorkspaceLimit } from '@/lib/billing/limits'
import { chatRpc, onboardingParameters } from '@/lib/brand-chat/production'
import { chatOnboardingOpen } from '@/lib/brand-chat/preview'
import { drainBrandChat, runBrandChatTeamNow } from '@/lib/brand-chat/schedule'
import type { RecommendationTask } from '@/lib/brand-chat/recommendation'
import type { ChatHome, ShowBrand } from '@/lib/brand-chat/workflow'
import { logChatFailure } from '@/lib/brand-chat/chat-failure'
import { setupActionSchema, updateSetup } from '@/lib/brand-chat/setup-actions'
import { settleKitLessons } from '@/lib/brand-chat/brand-kit-document'
import { readBrandDocument, updateBrandDocumentVersioned } from '@/lib/server/brand-document'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { acceptMonthRethink, beginMonthRethink, replacementFor, requestTimelyPost } from '@/lib/brand-chat/month-exceptions'
import { channelSchema } from '@/lib/brand-chat/posting-scope'
import { advanceChatMonth, failedMonthPictureIds, monthPostSummary, readChatHomePosts, readChatMonth, retryChatMonthPost } from '@/lib/brand-chat/month-runtime'
import { reconcileChatFalCharges } from '@/lib/brand-chat/picture-spend'
import { isProofMapPreview } from '@/lib/brand-chat/preview'
import { profileLink } from '@/lib/competitors/data'
import { newOffer } from '@/lib/offers/catalog'
import { editChatPost, isOwnerPhoto, postEditSchema } from '@/lib/brand-chat/post-edit'
import { getConnection } from '@/lib/server/connections'
import { scheduleHash } from '@/lib/server/scheduler'
import { channelArtworkUrls } from '@/lib/post-design'
import { answerOwnerQuestion, listOpenOwnerQuestions, skipOwnerQuestion } from '@/lib/posts/questions'
import { runPostJob } from '@/lib/posts/runner'
import type { LiveDashboard } from '@/app/lab/chat-v3/proof-map/home-data'
import { calendarPostFromRow } from '@/lib/posts/types'
import { getPostRow, updatePostRowVersioned } from '@/lib/posts/store'
import { normalizePublishPlatformKey } from '@/lib/publish-contract'
import { getAdmin } from '@/lib/server/admin'

export const maxDuration = 300
const brandId = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/)
const approvalInput = z.object({
  brandId, session: z.uuid(), posts: z.array(z.object({ id: z.string().min(1).max(96), version: z.number().int().positive() })).min(1).max(400),
})
const messageInput = z.object({ brandId, requestId: z.uuid(), body: z.string().trim().min(1).max(4000) })
const taskInput = z.object({ brandId, taskId: z.uuid(), choice: z.enum(['done', 'skip']) })
const setupInput = z.object({
  workspaceId: z.uuid(), website: z.string().trim().min(1).max(2000),
  instagram: z.string().trim().max(31).optional(), timeZone: z.string().min(1).max(100).optional(),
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
  if (code === '40001') return Response.json({ error: 'Your setup changed while you were working. Refresh and try again.' }, { status: 409 })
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
      const displayName = user.user_metadata?.first_name || user.user_metadata?.full_name || user.user_metadata?.name
      const firstName = typeof displayName === 'string' ? displayName.trim().split(/\s+/, 1)[0] : ''
      if (/^[\p{L}\p{M}’'-]{1,40}$/u.test(firstName)) home.ownerFirstName = firstName
      home.recommendationTasks = await rpc<RecommendationTask[]>('read_chat_recommendation_tasks', { p_brand_id: brand.data })
    }
    if (home.setup?.monthSession) home.setup.monthSession.kitSnapshot = undefined
    for (const previous of home.setup?.priorMonths || []) previous.kitSnapshot = undefined
    if (query.get('action') === 'dashboard' && cursor === null) {
      const admin = getAdmin()
      const doc = admin && await readBrandDocument(brand.data, admin)
      if (!admin || !doc || !home.setup) return Response.json({ dashboard: null })
      const scope = home.setup.postingScope?.channels || []
      const [posts, questions, meta, linkedin] = await Promise.all([
        readChatHomePosts(admin, doc.data), listOpenOwnerQuestions(brand.data, admin),
        getConnection(brand.data, 'meta'), getConnection(brand.data, 'linkedin'),
      ])
      const connectors: LiveDashboard['connectors'] = []
      for (const channel of scope) {
        const kind = channel.channel === 'whatsapp_status' ? 'whatsapp' : channel.channel === 'google_business_profile' ? 'google_business' : channel.channel
        if (kind === 'x') continue
        const connected = Boolean(kind === 'instagram' && meta?.igUserId || kind === 'facebook' && meta?.pageId || kind === 'linkedin' && linkedin?.personUrn)
        const baseline = home.setup.channelBaselines?.[channel.channel] ?? (kind === 'instagram' ? home.setup.baseline : null)
        const publicOnly = baseline?.type === 'public'
        const direct = connected && kind !== 'instagram' && !isProofMapPreview() && home.setup.sharePreference === 'done' && !home.setup.shareOnlyChannels?.includes(kind)
        const label = kind === 'instagram' ? 'Instagram' : kind === 'linkedin' ? 'LinkedIn' : kind === 'facebook' ? 'Facebook'
          : kind === 'whatsapp' ? 'WhatsApp Status' : kind === 'google_business' ? 'Google Business Profile'
            : kind === 'tiktok' ? 'TikTok' : kind === 'youtube' ? 'YouTube Shorts' : 'Pinterest'
        connectors.push({ id: kind, platform: kind, label, handle: kind === 'instagram' && home.setup.instagram ? '@' + home.setup.instagram : '',
          readStatus: connected ? 'connected' : publicOnly ? 'public_only' : 'disconnected',
          readDetail: connected ? 'Connected' : publicOnly ? 'Public numbers' : 'No connected account',
          postStatus: direct ? 'direct' : 'share_only', postDetail: direct ? 'BLANC can schedule approved posts.' : 'Share the finished post yourself.',
          lastChecked: baseline?.date || '', canConnect: !isProofMapPreview() && !connected && ['instagram', 'facebook', 'linkedin'].includes(kind), canDisconnect: connected, isShareOnly: !direct,
        })
      }
      const snapshot: LiveDashboard = {
        category: doc.data.brandInfo?.industry || 'Your business',
        location: home.setup.facts?.find(fact => fact.type === 'Location')?.value || '',
        logoUrl: doc.data.visualKit?.logoDataUrl || home.setup.facts?.find(fact => fact.type === 'Logo')?.image,
        posts,
        products: (doc.data.brandInfo?.productImages || []).map(asset => ({
          id: asset.id, name: asset.linkedProductName || asset.name, priceFormatted: '', photo: asset.url || '',
          photoAlt: asset.name, isCurrent: true, confirmed: Boolean(asset.linkedProductName), usedInPostsCount: 0, updatedAt: asset.addedAt || '',
        })),
        questions: questions.map(({ id, prompt, postId, expiresAt, answers }) => ({ id, prompt, postId, expiresAt,
          choices: answers.map(answer => answer.label) })),
        connectors,
        team: {
          checkedAt: doc.data.chatTeam?.weekly?.finishedAt,
          pausedJobs: Object.entries(doc.data.chatTeam?.enabled || {}).filter(([, enabled]) => enabled === false).map(([job]) => job),
          failedJobs: doc.data.chatTeam?.weekly?.failures || [],
          currentSignal: home.setup.goalSignal && doc.data.chatTeam?.weekly?.current?.[home.setup.goalSignal.metric],
          readings: doc.data.chatTeam?.weekly?.channels,
        },
      }
      return Response.json({ dashboard: snapshot })
    }
    if (query.get('action') === 'post' && cursor === null) {
      const admin = getAdmin()
      const id = z.string().regex(/^post_chat_[a-f\d]+$/).safeParse(query.get('postId'))
      const doc = admin && await readBrandDocument(brand.data, admin)
      const found = id.success && admin && doc ? await getPostRow(brand.data, id.data, admin) : null
      if (!doc || !found?.row) return Response.json({ error: 'I couldn’t find that post.' }, { status: 404 })
      const failedPictures = await failedMonthPictureIds(admin!, brand.data, [found.row.id])
      return Response.json({ post: monthPostSummary(doc.data, found.row, failedPictures.has(found.row.id)) })
    }
    if (query.get('action') === 'month' && cursor === null) {
      const admin = getAdmin()
      const brandDoc = admin && await readBrandDocument(brand.data, admin)
      const month = admin && brandDoc ? await readChatMonth(admin, brandDoc.data) : null
      if (admin && month && month.session.status !== 'building' && home.editable && isProofMapPreview()) {
        after(async () => {
          await Promise.allSettled([reconcileChatFalCharges(admin, brand.data), advanceChatMonth(admin, brand.data)])
        })
      }
      return Response.json({ month })
    }
    if (query.get('resume') === '1' && cursor === null && home.editable && chatOnboardingOpen()) {
      const admin = getAdmin()
      if (admin && home.pending) after(() => drainBrandChat(admin, brand.data).catch(() => undefined))
      if (admin && (home.setup?.onboardingStep === 'prepare_month' || home.setup?.onboardingStep === 'approve_month')) after(() => advanceChatMonth(admin, brand.data).catch(() => undefined))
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
      if (!input.success) return Response.json({ error: 'Paste a website, Instagram profile or business listing.' }, { status: 400 })
      let params: ReturnType<typeof onboardingParameters>
      try { params = onboardingParameters(input.data, user.id) } catch {
        return Response.json({ error: 'Check that the business link is public.' }, { status: 400 })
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

    if (action === 'setup') {
      const input = setupActionSchema.safeParse(raw)
      if (!input.success) return Response.json({ error: 'Check the setup details and try again.' }, { status: 400 })
      if (!admin || !chatOnboardingOpen()) return failed(null)
      const { brandId, requestId, version, change } = input.data
      const permission = await checkBrandAccess(brandId, 'edit')
      if (!permission.ok || permission.userId !== user.id) return failed({ code: '42501' })
      const brand = await readBrandDocument(brandId, admin)
      if (!brand || brand.version !== version) return failed({ code: '40001' })
      let next: ReturnType<typeof updateSetup>
      try {
        next = updateSetup(brand.data, change, rawUrl => {
          const storage = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://not-configured.invalid')
          const photo = new URL(rawUrl)
          return photo.origin === storage.origin && photo.pathname.startsWith(`/storage/v1/object/public/brand-media/${user.id}/${brandId}/`)
            && /\.(?:png|webp|jpe?g)$/i.test(photo.pathname)
        })
      } catch (error) {
        return Response.json({ error: error instanceof Error ? error.message : 'Could not save setup.' }, { status: 422 })
      }
      if (change.action === 'reopen_look') {
        // Reopening a picker adds no chat event or job. Keep the main checkpoint RPC for forward progress.
        const reopened = await admin.from('brand_documents').update({
          data: { ...brand.data, chatOnboarding: next.setup }, version: version + 1,
          updated_at: new Date().toISOString(), updated_by: user.id,
        }).eq('brand_id', brandId).eq('version', version).select('version').maybeSingle()
        if (reopened.error) {
          logChatFailure('reopen_look', reopened.error, { brandId, id: requestId, attempt: 1 })
          return failed(reopened.error)
        }
        if (!reopened.data) return failed({ code: '40001' })
        return Response.json({ setup: next.setup, version: reopened.data.version })
      }
      const saved = await chatRpc(admin)('save_chat_setup_checkpoint', {
        p_brand: brandId, p_actor: user.id, p_version: version, p_request: requestId,
        p_setup: next.setup, p_info: next.info ?? null, p_body: next.message ?? null, p_job: next.job ?? null,
      })
      if (next.job) after(() => drainBrandChat(admin, brandId).catch(() => undefined))
      if (next.setup.onboardingStep === 'prepare_month') after(() => advanceChatMonth(admin, brandId).catch(() => undefined))
      return Response.json(saved)
    }

    if (action === 'rethink-month' || action === 'use-rethink' || action === 'timely-post' || action === 'run-team') {
      const base = z.object({ brandId, requestId: z.uuid().optional() }).safeParse(raw)
      if (!base.success || !admin || !chatOnboardingOpen()) return failed(null)
      const target = base.data.brandId
      const access = await checkBrandAccess(target, 'edit')
      if (!access.ok || access.userId !== user.id) return failed({ code: '42501' })
      try {
        if (action === 'run-team') {
          if (!isProofMapPreview() && process.env.BLANC_CHAT_ONBOARDING !== '1') return failed(null)
          after(() => runBrandChatTeamNow(admin, target, new Date()).catch(() => undefined))
          return Response.json({ started: true })
        }
        if (!base.data.requestId) return Response.json({ error: 'Try opening the task again.' }, { status: 422 })
        if (action === 'rethink-month') {
          const reason = z.string().trim().min(1).max(300).safeParse(raw?.reason)
          if (!reason.success) return Response.json({ error: 'Tell me in one line what you want to change.' }, { status: 422 })
          const result = await beginMonthRethink(admin, target, reason.data, base.data.requestId)
          after(async () => { await Promise.allSettled(result.jobs.map(job => runPostJob(job, { db: admin }))) })
          return Response.json({ sampleIds: result.sampleIds })
        }
        if (action === 'use-rethink') {
          const jobs = await acceptMonthRethink(admin, target, base.data.requestId)
          after(async () => { await Promise.allSettled(jobs.slice(0, 3).map(job => runPostJob(job, { db: admin }))) })
          return Response.json({ saved: true })
        }
        const timely = z.object({ topic: z.string().trim().min(3).max(160), quote: z.string().trim().min(3).max(1200),
          date: z.iso.date(), channel: channelSchema, extra: z.boolean() }).safeParse(raw)
        if (!timely.success) return Response.json({ error: 'Add the update, the day and the channel.' }, { status: 422 })
        const result = await requestTimelyPost(admin, target, { ...timely.data, requestId: base.data.requestId })
        after(() => runPostJob(result.job, { db: admin }).then(() => undefined).catch(() => undefined))
        return Response.json({ id: result.id })
      } catch (problem) {
        return Response.json({ error: problem instanceof Error ? problem.message : 'Could not save the change.' }, { status: 422 })
      }
    }
    if (action === 'kit-product' || action === 'connector-profile' || action === 'share-only') {
      const parsed = brandId.safeParse(raw?.brandId)
      if (!parsed.success || !parsed.data.startsWith('brand_chat_') || !admin || !chatOnboardingOpen()) return failed(null)
      const brand = parsed.data
      const permission = await checkBrandAccess(brand, action === 'share-only' ? 'publish' : 'edit')
      if (!permission.ok || permission.userId !== user.id) return failed({ code: '42501' })
      try {
        if (action === 'kit-product') {
          const change = z.object({ id: z.string().max(96), operation: z.enum(['add', 'replace', 'rename', 'confirm', 'remove']),
            name: z.string().trim().min(1).max(100).optional(), photo: z.url({ protocol: /^https$/ }).optional() }).parse(raw)
          if ((change.operation === 'add' || change.operation === 'replace') && (!change.photo || !isOwnerPhoto(change.photo, user.id, brand))) {
            throw new Error('Upload the product picture first.')
          }
          const saved = await updateBrandDocumentVersioned(brand, doc => {
            if (!doc.brandInfo || !doc.chatOnboarding?.brandKit) return null
            const assets = doc.brandInfo.productImages || []
            const previous = assets.find(asset => asset.id === change.id)
            if (change.operation !== 'add' && !previous) throw new Error('That photo is no longer in your Brand Kit.')
            const id = previous?.id || crypto.randomUUID()
            const name = change.name || previous?.linkedProductName || previous?.name
            const url = change.photo || previous?.url
            if (!name || !url) throw new Error('Give the product a name and a photo.')
            const next = { ...previous, id, name, url, type: 'image' as const, linkedProductName: name, addedAt: new Date().toISOString() }
            const addingPhoto = change.operation !== 'remove'
            const photos = addingPhoto ? [{ id, url, role: 'main' as const, ownPhoto: true, grade: 'use_as_is' as const }] : []
            const offers = (doc.brandInfo.offers || []).map(offer => ({
              ...offer, photos: offer.photos.filter(photo => photo.id !== id),
            }))
            if (photos.length) {
              const offer = offers.find(item => item.name.toLowerCase() === name.toLowerCase())
              if (offer) offer.photos.push(...photos)
              else offers.push({ ...newOffer(crypto.randomUUID(), name, 'product'), confirmedAt: next.addedAt, photos })
            }
            return { ...doc, brandInfo: { ...doc.brandInfo, offers,
              productImages: [...assets.filter(asset => asset.id !== id), ...(addingPhoto ? [next] : [])] } }
          }, admin)
          if (!saved.ok) throw new Error('I couldn’t save the product photo.')
          return Response.json({ saved: true })
        }
        const channel = z.enum(['instagram','facebook','linkedin']).parse(raw?.channel)
        if (action === 'share-only') {
          const held = await admin.from('scheduled_posts').update({ status: 'needs_attention', note: 'Switched to manual sharing.' })
            .eq('brand_id', brand).eq('platform', channel).eq('status', 'scheduled')
          if (held.error) throw new Error('I couldn’t update this channel’s scheduled posts.')
          const saved = await updateBrandDocumentVersioned(brand, doc => doc.chatOnboarding ? {
            ...doc, chatOnboarding: { ...doc.chatOnboarding, shareOnlyChannels: [...new Set([...(doc.chatOnboarding.shareOnlyChannels || []), channel])] },
          } : null, admin)
          if (!saved.ok) throw new Error('I couldn’t update this channel.')
          return Response.json({ saved: true })
        }
        const url = profileLink(channel, z.string().trim().min(1).max(300).parse(raw?.handle))
        if (!url) throw new Error('Enter the full public profile link.')
        const saved = await updateBrandDocumentVersioned(brand, doc => {
          const setup = doc.chatOnboarding
          if (!setup) return null
          const facts = (setup.facts || []).filter(fact => fact.type !== 'Account' || fact.platform !== channel)
          return { ...doc, chatOnboarding: { ...setup,
            ...(channel === 'instagram' ? { instagram: new URL(url).pathname.replaceAll('/', ''), baseline: undefined } : {}),
            channelBaselines: { ...setup.channelBaselines, [channel]: undefined },
            facts: [...facts, { type: 'Account', value: url, source: url, platform: channel, review: 'fixed' }] } }
        }, admin)
        if (!saved.ok) throw new Error('I couldn’t update the profile.')
        return Response.json({ saved: true })
      } catch (issue) {
        return Response.json({ error: issue instanceof z.ZodError ? 'Check your choices and try again.' : issue instanceof Error ? issue.message : 'Could not save.' }, { status: 422 })
      }
    }
    if (action === 'post-edit') {
      const input = postEditSchema.safeParse(raw)
      if (!input.success || !admin || !chatOnboardingOpen()) return failed(null)
      const permission = await checkBrandAccess(input.data.brandId, 'edit')
      if (!permission.ok || permission.userId !== user.id) return failed({ code: '42501' })
      try {
        const result = await editChatPost(admin, input.data, user.id)
        if (result.job) after(() => runPostJob(result.job!, { db: admin }).then(() => undefined))
        return Response.json(result)
      } catch (issue) {
        return Response.json({ error: issue instanceof Error ? issue.message : 'I couldn’t save the post.' }, { status: 422 })
      }
    }
    if (action === 'review-flag') {
      const input = z.object({ brandId, postId: z.string().regex(/^post_chat_[a-f\d]+$/), version: z.number().int().positive(),
        flag: z.enum(['price', 'face', 'product', 'claim']), decision: z.enum(['confirm', 'leave_held']) }).safeParse(raw)
      if (!input.success || !admin || !chatOnboardingOpen()) return failed(null)
      const { brandId: brand, postId, version, flag, decision } = input.data
      const permission = await checkBrandAccess(brand, 'edit')
      if (!permission.ok || permission.userId !== user.id) return failed({ code: '42501' })
      let applied = false
      const saved = await updatePostRowVersioned(brand, postId, row => {
        applied = false
        const month = row.content.chatMonth
        if (row.version !== version || row.approved_at || !month?.reviewFlags.includes(flag)) return null
        applied = true
        return { content: { ...row.content, chatMonth: { ...month,
          ...(decision === 'confirm' ? { confirmedFlags: [...new Set([...(month.confirmedFlags || []), flag])] }
            : { held: { question: 'You left this post on hold during Month review.', discoveredAt: new Date().toISOString() } }),
        } } }
      }, admin)
      if (!saved.ok || !applied) return failed({ code: '40001' })
      return Response.json({ saved: true })
    }
    if (action === 'approve-month') {
      const input = approvalInput.safeParse(raw)
      if (!input.success) return Response.json({ error: 'Choose the finished posts to approve.' }, { status: 400 })
      const { brandId, session, posts } = input.data
      if (!admin || !chatOnboardingOpen()) return failed(null)
      const permission = await checkBrandAccess(brandId, 'publish')
      if (!permission.ok || permission.userId !== user.id) return failed({ code: '42501' })
      const brand = await readBrandDocument(brandId, admin)
      const current = brand && await readChatMonth(admin, brand.data)
      if (!current || current.session.id !== session || current.session.status === 'building') return failed({ code: '40001' })
      const deliver = !isProofMapPreview() && brand?.data.chatOnboarding?.sharePreference === 'done'
      const [linkedin, meta] = deliver ? await Promise.all([getConnection(brandId, 'linkedin'), getConnection(brandId, 'meta')]) : [null, null]
      const selected = posts.map(wanted => {
        const row = current.posts.find(item => item.post.id === wanted.id)
        if (!row?.ready || !row.approvedAt && (wanted.version !== row.version ||
          row.post.chatMonth?.reviewFlags.some(flag => !row.post.chatMonth!.confirmedFlags?.includes(flag)))) return null
        const post = row.post
        const platform = post.platform.toLowerCase()
        const schedule = !brand?.data.chatOnboarding?.shareOnlyChannels?.includes(platform)
          && Boolean(platform === 'linkedin' && linkedin?.personUrn || platform === 'facebook' && meta?.pageId)
        const urls = post.format === 'Reel' ? [] : channelArtworkUrls(post.finishedPictures?.urls || [], platform)
        const replacement = !row.approvedAt && replacementFor(row, current.posts, brand?.data.chatOnboarding)
        return { id: wanted.id, version: wanted.version, schedule, hash: scheduleHash(post, platform), urls, ...(replacement || {}) }
      })
      if (selected.some(row => row === null)) return failed({ code: '40001' })
      const result = await chatRpc(admin)('approve_chat_month_posts', {
        p_brand: brandId, p_actor: user.id, p_session: session, p_posts: selected,
      })
      // Approved finished revisions no longer depend on earlier missing-fact questions.
      const expired = await admin.from('owner_questions').update({ status: 'expired' })
        .eq('brand_id', brandId).eq('source', 'post').eq('kind', 'question').eq('status', 'open')
        .in('post_id', posts.map(post => post.id))
      if (expired.error) logChatFailure('close_obsolete_post_questions', expired.error)
      return Response.json(result)
    }
    if (action === 'mark-shared') {
      const input = z.object({ brandId, postId: z.string().min(1).max(90), liveUrl: z.url({ protocol: /^https$/ }).max(1000).optional() }).safeParse(raw)
      if (!input.success || !admin || !chatOnboardingOpen()) return failed(null)
      const { brandId: target, postId, liveUrl } = input.data
      const access = await checkBrandAccess(target, 'publish')
      if (!access.ok || access.userId !== user.id || !target.startsWith('brand_chat_')) return failed({ code: '42501' })
      let accepted = false
      const updated = await updatePostRowVersioned(target, postId, row => {
        accepted = false
        const post = calendarPostFromRow(row)
        const month = post.chatMonth
        if (!month || !row.approved_at || month.shareState === 'shelved') return null
        if (liveUrl) {
          const address = new URL(liveUrl)
          const domains: Record<string, string[]> = {
            instagram: ['instagram.com'], facebook: ['facebook.com', 'fb.watch'], linkedin: ['linkedin.com'],
            x: ['x.com', 'twitter.com'], youtube: ['youtube.com', 'youtu.be'], tiktok: ['tiktok.com'],
            pinterest: ['pinterest.com', 'pin.it'], google_business_profile: ['google.com', 'share.google', 'goo.gl'],
          }
          const allowed = domains[normalizePublishPlatformKey(post.platform)] || []
          if (address.username || address.password || !allowed.some(host => address.hostname === host || address.hostname.endsWith('.' + host))) return null
        }
        if (row.published_at) { accepted = true; return null }
        if (month.shareState === 'shared' && month.sharedLink === liveUrl) { accepted = true; return null }
        accepted = true
        return { content: { ...row.content, chatMonth: { ...month, shareState: 'shared', sharedAt: new Date().toISOString(), sharedLink: liveUrl } } }
      }, admin)
      if (!updated.ok || !accepted) return Response.json({ error: 'Open an approved post and paste its link from the right channel.' }, { status: 409 })
      return Response.json({ saved: true })
    }
    if (action === 'team-setting') {
      const input = z.object({ brandId, job: z.enum(['moments', 'competitors', 'refresh-metrics']), enabled: z.boolean() }).safeParse(raw)
      if (!input.success || !admin || !chatOnboardingOpen()) return failed(null)
      const { brandId: target, job, enabled } = input.data
      const access = await checkBrandAccess(target, 'edit')
      if (!access.ok || access.userId !== user.id || !target.startsWith('brand_chat_')) return failed({ code: '42501' })
      const saved = await updateBrandDocumentVersioned(target, live => {
        if (!live.chatOnboarding?.firstMonthApprovedAt) return null
        return { ...live, chatTeam: { ...live.chatTeam, enabled: { ...live.chatTeam?.enabled, [job]: enabled } } }
      }, admin)
      if (!saved.ok || saved.data?.chatTeam?.enabled?.[job] !== enabled) return failed({ code: '40001' })
      return Response.json({ enabled })
    }
    if (action === 'kit-lessons') {
      const input = z.object({ brandId, kitVersion: z.string().min(1), ids: z.array(z.uuid()).min(1).max(20),
        choice: z.enum(['apply', 'skip', 'undo']) }).safeParse(raw)
      if (!input.success || !admin || !chatOnboardingOpen()) return failed(null)
      const { brandId: targetBrandId, kitVersion, ids, choice } = input.data
      const access = await checkBrandAccess(targetBrandId, 'edit')
      if (!access.ok || access.userId !== user.id) return failed({ code: '42501' })
      let saved = false
      const next = await updateBrandDocumentVersioned(targetBrandId, document => {
        saved = false
        const current = document.chatOnboarding
        const kit = current?.brandKit
        if (!current || !kit || kit.version !== kitVersion) return null
        const brandKit = settleKitLessons(kit, ids, choice)
        saved = true
        return { ...document, chatOnboarding: { ...current, brandKit } }
      }, admin)
      if (!next.ok || !saved) return failed({ code: '40001' })
      return Response.json({ kit: next.data?.chatOnboarding?.brandKit })
    }
    if (action === 'undo-pause') {
      const input = z.object({ brandId, undoId: z.uuid() }).safeParse(raw)
      if (!input.success || !admin) return failed(null)
      const undone = await chatRpc(admin)('undo_chat_pause_recovery', {
        p_brand: input.data.brandId, p_actor: user.id, p_undo: input.data.undoId,
      })
      return Response.json({ undone })
    }
    if (action === 'held-question') {
      const input = z.object({ brandId, id: z.uuid(), choice: z.enum(['answer', 'skip']),
        answer: z.string().trim().min(1).max(800).optional() }).safeParse(raw)
      if (!input.success || !admin) return failed(null)
      const { brandId: targetBrandId, id, choice, answer } = input.data
      const access = await checkBrandAccess(targetBrandId, 'edit')
      if (!access.ok || access.userId !== user.id) return failed({ code: '42501' })
      const row = (await listOpenOwnerQuestions(targetBrandId, admin)).find(question => question.id === id)
      if (!row?.postId) return failed({ code: '40001' })
      const post = (await getPostRow(targetBrandId, row.postId, admin)).row
      if (post?.content.chatMonth?.held?.question !== row.prompt || post.approved_at) return failed({ code: '40001' })
      if (choice === 'answer' && !answer) return Response.json({ error: 'Enter the detail first.' }, { status: 422 })
      if (choice === 'answer') {
        const selected = row.answers.find(option => option.label === answer)
        const result = await answerOwnerQuestion(id, selected ? { values: [selected.value] } : { text: answer }, user.id, admin)
        if (!result.ok) return Response.json({ error: 'Could not save the answer.' }, { status: 409 })
      } else if (!await skipOwnerQuestion(id, user.id, admin)) return failed({ code: '40001' })
      const next = await retryChatMonthPost(admin, targetBrandId, row.postId, { skip: choice === 'skip' })
      after(() => runPostJob(next, { db: admin }).then(() => undefined).catch(() => undefined))
      return Response.json({ saved: true })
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
