import { after } from 'next/server'
import { z } from 'zod'
import { ApifyHttpError, reconcileChatApifyCharges } from '@/lib/brand-chat/apify-run'
import { chatFailureDetails } from '@/lib/brand-chat/chat-failure'
import { chatOnboardingOpen } from '@/lib/brand-chat/preview'
import { access } from '@/lib/plan/server'
import { getOrRunPictureSet, savePicturePicks } from '@/lib/onboarding/pictures.server'

// A Pinterest search + vision curation takes 20-40s; 120s gives headroom for after() and polling.
export const maxDuration = 120

const postSchema = z.object({
  brandId: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
  start: z.boolean().optional(),
  more: z.boolean().optional(),
})

const pickSchema = z.object({
  imageUrl: z.string().trim().url().max(2000),
  pinUrl: z.string().trim().url().max(2000),
  title: z.string().trim().max(200),
  look: z.string().trim().max(120),
})

const putSchema = z.object({
  brandId: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
  picks: z.array(pickSchema).min(3).max(24),
  seenLooks: z.array(z.string().trim().max(120)).max(60).optional(),
})

export async function POST(req: Request) {
  if (!chatOnboardingOpen()) return Response.json({ error: 'This step is unavailable.' }, { status: 404 })
  try {
    const parsed = postSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return Response.json({ error: 'Missing or invalid brandId.' }, { status: 400 })
    }
    const { brandId, start, more } = parsed.data

    let admin
    try {
      const ctx = await access(brandId, true)
      admin = ctx.admin
    } catch (e) {
      console.error('[onboarding/pictures] access', e instanceof Error ? e.message : e)
      return Response.json({ error: 'You do not have access to this brand.' }, { status: 403 })
    }

    after(() => reconcileChatApifyCharges(admin, brandId).then(() => undefined).catch(() => undefined))
    if (start) {
      after(async () => {
        try {
          await getOrRunPictureSet(brandId, admin, { more: false })
        } catch (e) {
          console.error(
            '[onboarding/pictures] background start failed',
            e instanceof Error ? e.message.slice(0, 200) : String(e),
          )
        }
      })
      return Response.json({ ok: true, started: true }, { status: 202 })
    }

    const result = await getOrRunPictureSet(brandId, admin, {
      more: Boolean(more),
      signal: req.signal,
    })
    return Response.json(result)
  } catch (e) {
    console.error('[onboarding/pictures] POST failed', e instanceof ApifyHttpError ? { status: e.status, reason: e.reason }
      : e instanceof Error && /^(Pinterest search|Not enough Pinterest|Not enough strong|Could not verify capped|The picture search)/.test(e.message)
        ? e.message : chatFailureDetails(e))
    return Response.json(
      { error: 'I couldn’t load the Pinterest pictures. You can try again.' },
      { status: 500 },
    )
  }
}

export async function PUT(req: Request) {
  if (!chatOnboardingOpen()) return Response.json({ error: 'This step is unavailable.' }, { status: 404 })
  try {
    const parsed = putSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return Response.json({ error: 'Invalid style picks payload.' }, { status: 400 })
    }
    const { brandId, picks, seenLooks } = parsed.data

    let admin
    try {
      const ctx = await access(brandId, true)
      admin = ctx.admin
    } catch (e) {
      console.error('[onboarding/pictures] access', e instanceof Error ? e.message : e)
      return Response.json({ error: 'You do not have access to this brand.' }, { status: 403 })
    }

    const saved = await savePicturePicks(brandId, picks, admin, { seenLooks })
    return Response.json(saved)
  } catch (e) {
    console.error('[onboarding/pictures] PUT failed', e instanceof Error ? e.message.slice(0, 240) : e)
    return Response.json(
      { error: 'Could not save your style picks. Please try again.' },
      { status: 500 },
    )
  }
}
