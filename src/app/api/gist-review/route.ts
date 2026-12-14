import { createHmac, hkdfSync, randomUUID, timingSafeEqual } from 'node:crypto'
import sharp from 'sharp'
import type { SupabaseClient } from '@supabase/supabase-js'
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
import { gistPreview, reviewBudget, reviewSince, reviewTotal } from '@/lib/brand-chat/review-budget'
import { chatMarkets, monthMoments } from '@/lib/brand-chat/month-moments'
import { makeFinishedPostPictures } from '@/lib/server/post-picture-pipeline'
import type { CalendarPost } from '@/stores/brand'

export const maxDuration = 300

const input = z.object({
  brandId: z.string().regex(/^brand_chat_[a-f0-9]{32}$/),
  step: z.number().int().min(0).max(8),
  // A free check before anything is spent: the brand, the owner and the budget left.
  check: z.literal(true).optional(),
  // Each post is two requests, as in production: the caption job, then the picture job.
  stage: z.enum(['caption', 'picture']).optional(),
  // A failed part may be tried once more. The ledger total still bounds the whole review.
  attempt: z.number().int().min(0).max(1).optional(),
  packet: z.string().max(500000).optional(),
  signature: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  draft: z.string().max(200000).optional(),
  draftSignature: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(body => body.step === 0 ? !body.stage : !!body.stage && !body.check)
type Plan = { kit: ChatBrandKit; posts: CalendarPost[]; version: number; expires: number; run: string }
const send = (body: object, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })

type LedgerRow = { currency: string; reserved: number; actual: number | null }
type LedgerPage = PromiseLike<{ data: LedgerRow[] | null; error: unknown }>
// Same arithmetic as reserve_chat_spend: settled rows at their real cost, open rows at their hold, EUR with its envelope.
async function ledgerCost(page: (from: number) => LedgerPage) {
  let total = 0
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from)
    if (error || !data) throw Error('The spend ledger could not be read.')
    for (const row of data) total += row.currency === 'EUR' ? Math.ceil((row.actual ?? row.reserved) * 1.5) : row.actual ?? row.reserved
    if (data.length < 1000) return total
  }
}
/** What the account has left of BLANC's $30 a month, and what the review has used since it began. */
async function reviewSpend(db: SupabaseClient, ownerId: string, brandId: string) {
  const month = new Date().toISOString().slice(0, 7) + '-01'
  const rows = () => db.from('chat_provider_usage').select('currency,reserved,actual')
  const [used, prior] = await Promise.all([
    ledgerCost(from => rows().eq('owner_id', ownerId).eq('month', month).order('id').range(from, from + 999)),
    ledgerCost(from => rows().eq('brand_id', brandId).gte('created_at', reviewSince).order('id').range(from, from + 999)),
  ])
  return { room: 30_000_000 - used, prior }
}

// Private dry run. No mutation of a brand, creation of posts, upload, job queue or publishing.
export async function POST(request: Request) {
  if (!gistPreview()) return new Response(null, { status: 404 })
  if (request.headers.get('origin') !== new URL(request.url).origin || !request.headers.get('content-type')?.startsWith('application/json')) {
    return send({ error: 'Open the protected review page.' }, 403)
  }
  const parsed = input.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return send({ error: 'Open the review from the Gist brand.' }, 400)
  const { brandId, step, check, stage, attempt = 0, packet, signature, draft, draftSignature } = parsed.data
  const permission = await checkBrandAccess(brandId, 'edit')
  if (!permission.ok || !permission.userId || !permission.workspaceId) return send({ error: 'Sign in as the workspace owner.' }, 403)
  const db = getAdmin()
  const secret = process.env.CRON_SECRET?.trim()
  if (!db || !secret || !process.env.ANTHROPIC_API_KEY?.trim()) return send({ error: 'Preview configuration is incomplete.' }, 503)
  const { data: owner } = await db.from('workspaces').select('created_by').eq('id', permission.workspaceId).maybeSingle()
  if (owner?.created_by !== permission.userId) return send({ error: 'Only the workspace owner can start this test.' }, 403)
  const snapshot = await readBrandDocument(brandId, db)
  const setup = snapshot?.data.chatOnboarding
  // The review writes nothing, so it can run before or after the owner accepts a plan or starts a month.
  const scope = setup?.scopeProposal ?? setup?.postingScope
  if (!snapshot || !setup || !setup.goal || !scope ||
      businessLink(setup.website).key !== 'readthegist.app') return send({ error: 'This review needs the Gist brand with its goal and posting plan. No charge.' }, 409)
  const goal = setup.goal
  const version = snapshot.version
  // Authenticate the exact server-created plan across requests. The browser cannot supply its own prompts, facts or assets.
  const key = Buffer.from(hkdfSync('sha256', secret, permission.userId, 'blanc/gist-review/v1/' + brandId, 32))
  const sign = (text: string) => createHmac('sha256', key).update(text).digest()
  let plan: Plan | undefined
  if (step > 0) {
    if (!packet || !signature || !timingSafeEqual(sign(packet), Buffer.from(signature, 'hex'))) return send({ error: 'Invalid review plan.' }, 400)
    plan = JSON.parse(packet) as Plan
    if (plan.expires < Date.now() || plan.version !== version || !/^[a-f0-9]{32}$/.test(plan.run ?? '')) return send({ error: 'The review expired or the saved brand changed.' }, 409)
  }
  let spend: Awaited<ReturnType<typeof reviewSpend>>
  try {
    spend = await reviewSpend(db, permission.userId, brandId)
    await reserveBrandChatWorkspace(db, brandId, 0)
  } catch (issue) {
    return send({ error: (issue instanceof Error && issue.name === 'ChatSpendLimit' ? issue.message : 'The budget could not be checked.') + ' No charge.' }, 409)
  }
  if (check) return send({ room: spend.room, left: reviewTotal - spend.prior })
  const run = plan?.run ?? randomUUID().replaceAll('-', '')
  const { claude } = chatProviders(chatRpc(db), { brandId, id: null }, amount => reserveBrandChatWorkspace(db, brandId, amount))
  return reviewBudget({ step, stage, run, attempt, prior: spend.prior }, async usage => {
    const totals = () => ({ settled: usage.settled, open: usage.open, photo: usage.photo,
      room: spend.room - usage.settled - usage.open, left: reviewTotal - spend.prior - usage.settled - usage.open })
    let phase = 'website'
    try {
      if (!plan) {
        const facts = await readSite(businessLink(setup.website).url, 'site')
        if (!facts.some(row => row.type === 'Voice' || row.type === 'Product')) return send({ error: 'No usable description on the Gist site. No charge.' }, 422)
        const postingScope = { ...scope, channels: [{ channel: 'instagram' as const, postsPerWeek: 2, split: { static: 2, carousel: 0, reel: 0, text: 0 } }] }
        const reviewSetup = { ...setup, goal, postingScope, facts: [...setup.facts ?? [], ...facts.filter(row => row.type === 'Voice'
          && !setup.facts?.some(saved => saved.value === row.value))] }
        const now = new Date()
        const slots = monthSlots(brandId, postingScope, setup.timeZone, now)
        if (slots.length !== 8) return send({ error: 'The proposed calendar did not produce eight slots.' }, 422)
        phase = 'Brand Kit'
        // The Brand Kit the owner already has, as the live month uses it; a fresh one only when none is ready.
        const kit = setup.brandKit?.readyAt ? setup.brandKit : await synthesizeBrandKit(reviewSetup, claude)
        phase = 'calendar'
        const month = await planMonth(slots, kit, reviewSetup, claude, [], monthMoments(chatMarkets(reviewSetup), slots[0].date, slots[7].date))
        const session: MonthPlan = { id: crypto.randomUUID(), kitVersion: kit.version, status: 'building',
          startedAt: now.toISOString(), cutoff: slots[7].date, postIds: slots.map(slot => slot.id), strategy: month.strategy }
        const posts = slots.map(slot => {
          const idea = month.slots.get(slot.id)!
          return seededMonthPost(slot, session, idea.idea, idea.moment, idea)
        })
        const text = JSON.stringify({ version, kit, posts, expires: Date.now() + 86_400_000, run } satisfies Plan)
        return send({ packet: text, signature: sign(text).toString('hex'), goal, strategy: month.strategy, ...totals() })
      }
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
      // A photo PNG can pass the 4.5 MB response limit once encoded, so a large one comes back as a high-quality JPEG.
      const png = batch.slides[0].png
      const jpeg = png.length > 2_400_000
      const image = jpeg ? await sharp(png).jpeg({ quality: 92 }).toBuffer() : png
      return send({ image: 'data:image/' + (jpeg ? 'jpeg' : 'png') + ';base64,' + image.toString('base64'),
        checks: batch.faceVisible ? ['face'] : [], ...totals() })
    } catch (issue) {
      const reason = chatFailureDetails(issue).reason
      // Only uncategorised stops log their message: those are BLANC's own checks, not provider or model text.
      const own = reason === 'unexpected_step_failure' && issue instanceof Error ? issue.message.slice(0, 120) : undefined
      console.warn('blanc_review_failed ' + JSON.stringify({ brand: brandId, step, stage: stage ?? 'plan', attempt, phase, reason, own }))
      return send({ error: phase + ' stopped (' + reason + ').', ...totals() }, 422)
    }
  })
}
