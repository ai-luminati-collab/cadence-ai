import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { getAdmin } from '@/lib/server/admin'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { readBrandDocument } from '@/lib/server/brand-document'
import { readSite } from '@/lib/plan/reader'
import { businessLink } from '@/lib/brand-chat/business-link'
import { chatProviders } from '@/lib/brand-chat/providers'
import { chatRpc, reserveBrandChatWorkspace } from '@/lib/brand-chat/production'
import { chatFailureDetails } from '@/lib/brand-chat/chat-failure'
import { synthesizeBrandKit, type ChatBrandKit } from '@/lib/brand-chat/brand-kit-document'
import { monthSlots, planMonth, seededMonthPost, writeMonthPost, type MonthPlan } from '@/lib/brand-chat/month'
import { gistPreview, reviewBudget } from '@/lib/brand-chat/review-budget'
import { chatMarkets, monthMoments } from '@/lib/brand-chat/month-moments'
import { makeFinishedPostPictures } from '@/lib/server/post-picture-pipeline'
import type { CalendarPost } from '@/stores/brand'

export const maxDuration = 300

const input = z.object({
  brandId: z.string().regex(/^brand_chat_[a-f0-9]{32}$/),
  step: z.number().int().min(0).max(8),
  // Each post is two requests, as in production: the caption job, then the picture job.
  stage: z.enum(['caption', 'picture']).optional(),
  packet: z.string().max(500000).optional(),
  signature: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  draft: z.string().max(200000).optional(),
  draftSignature: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(body => body.step === 0 ? !body.stage : !!body.stage)
type Plan = { kit: ChatBrandKit; posts: CalendarPost[]; version: number; expires: number }
const send = (body: object, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })

// Private dry run. No mutation of a brand, creation of posts, upload, job queue or publishing.
export async function POST(request: Request) {
  if (!gistPreview()) return new Response(null, { status: 404 })
  if (request.headers.get('origin') !== new URL(request.url).origin || !request.headers.get('content-type')?.startsWith('application/json')) {
    return send({ error: 'Open the protected review page.' }, 403)
  }
  const parsed = input.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return send({ error: 'Open the review from the Gist brand.' }, 400)
  const { brandId, step, stage, packet, signature, draft, draftSignature } = parsed.data
  const permission = await checkBrandAccess(brandId, 'edit')
  if (!permission.ok || !permission.userId || !permission.workspaceId) return send({ error: 'Sign in as the workspace owner.' }, 403)
  const db = getAdmin()
  const secret = process.env.CRON_SECRET?.trim()
  if (!db || !secret || !process.env.ANTHROPIC_API_KEY?.trim()) return send({ error: 'Preview configuration is incomplete.' }, 503)
  const { data: owner } = await db.from('workspaces').select('created_by').eq('id', permission.workspaceId).maybeSingle()
  if (owner?.created_by !== permission.userId) return send({ error: 'Only the workspace owner can start this test.' }, 403)
  const snapshot = await readBrandDocument(brandId, db)
  const setup = snapshot?.data.chatOnboarding
  if (!snapshot || !setup || !setup.goal || !setup.scopeProposal || setup.monthSession ||
      businessLink(setup.website).key !== 'readthegist.app') return send({ error: 'This review needs the Gist setup with its pending plan.' }, 409)
  const scope = setup.scopeProposal
  const goal = setup.goal
  const version = snapshot.version
  // Authenticate the exact server-created plan across requests. The browser cannot supply its own prompts, facts or assets.
  const key = Buffer.from(hkdfSync('sha256', secret, permission.userId, 'blanc/gist-review/v1/' + brandId, 32))
  const sign = (text: string) => createHmac('sha256', key).update(text).digest()
  const { claude } = chatProviders(chatRpc(db), { brandId, id: null }, amount => reserveBrandChatWorkspace(db, brandId, amount))
  return reviewBudget(step, stage, async usage => {
    const totals = () => ({ settled: usage.settled, open: usage.open, photo: usage.photo })
    let phase = 'website'
    try {
      if (step === 0) {
        const facts = await readSite(businessLink(setup.website).url, 'site')
        if (!facts.some(row => row.type === 'Voice' || row.type === 'Product')) return send({ error: 'No usable description on the Gist site. No charge.' }, 422)
        const postingScope = { ...scope, channels: [{ channel: 'instagram' as const, postsPerWeek: 2, split: { static: 2, carousel: 0, reel: 0, text: 0 } }] }
        const draft = { ...setup, goal, postingScope, facts: [...setup.facts ?? [], ...facts.filter(row => row.type === 'Voice'
          && !setup.facts?.some(saved => saved.value === row.value))] }
        const now = new Date()
        const slots = monthSlots(brandId, postingScope, setup.timeZone, now)
        if (slots.length !== 8) return send({ error: 'The proposed calendar did not produce eight slots.' }, 422)
        phase = 'Brand Kit'
        const kit = await synthesizeBrandKit(draft, claude)
        phase = 'calendar'
        const plan = await planMonth(slots, kit, draft, claude, [], monthMoments(chatMarkets(draft), slots[0].date, slots[7].date))
        const session: MonthPlan = { id: crypto.randomUUID(), kitVersion: kit.version, status: 'building',
          startedAt: now.toISOString(), cutoff: slots[7].date, postIds: slots.map(slot => slot.id), strategy: plan.strategy }
        const posts = slots.map(slot => {
          const idea = plan.slots.get(slot.id)!
          return seededMonthPost(slot, session, idea.idea, idea.moment, idea)
        })
        const text = JSON.stringify({ version, kit, posts, expires: Date.now() + 86_400_000 } satisfies Plan)
        return send({ packet: text, signature: sign(text).toString('hex'), goal, strategy: plan.strategy, ...totals() })
      }
      if (!packet || !signature || !timingSafeEqual(sign(packet), Buffer.from(signature, 'hex'))) return send({ error: 'Invalid review plan.' }, 400)
      const plan = JSON.parse(packet) as Plan
      if (plan.expires < Date.now() || plan.version !== version) return send({ error: 'The review expired or the saved brand changed.' }, 409)
      const { kit, posts } = plan
      const seeded = posts[step - 1]
      if (stage === 'caption') {
        phase = 'caption'
        const written = await writeMonthPost(seeded, kit, claude)
        if (written.chatMonth?.held || !written.stage2Ready || !written.outerCaption) return send({ error: written.chatMonth?.held?.question || 'Caption incomplete.', ...totals() }, 422)
        // The picture request may only design this exact, checked caption.
        const text = JSON.stringify(written)
        return send({ caption: written.outerCaption, headline: written.innerCopyHeadline, brief: written.chatMonth?.brief,
          draft: text, draftSignature: sign('draft:' + signature + ':' + step + ':' + text).toString('hex'), checks: written.chatMonth?.reviewFlags ?? [], ...totals() })
      }
      if (!draft || !draftSignature || !timingSafeEqual(sign('draft:' + signature + ':' + step + ':' + draft), Buffer.from(draftSignature, 'hex'))) return send({ error: 'Invalid caption.' }, 400)
      const post = JSON.parse(draft) as CalendarPost
      if (post.id !== seeded.id || !post.stage2Ready || !post.outerCaption) return send({ error: 'Invalid caption.' }, 400)
      phase = 'design'
      const brand = { ...snapshot.data, chatOnboarding: { ...setup, brandKit: kit } }
      const batch = await makeFinishedPostPictures({ brand, post })
      if (batch.kitVersion !== kit.version || batch.slides.length !== 1 || !batch.slides[0].png.length) throw Error('Incomplete picture.')
      return send({ png: batch.slides[0].png.toString('base64'), checks: batch.faceVisible ? ['face'] : [], ...totals() })
    } catch (issue) {
      return send({ error: phase + ' stopped (' + chatFailureDetails(issue).reason + '). Check the ledger before another attempt.', ...totals() }, 422)
    }
  })
}
