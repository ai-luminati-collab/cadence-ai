import { z } from 'zod'
import { access } from '@/lib/plan/server'
import { ownerSite } from '@/lib/offers/website'
import { understandBrand } from '@/lib/plan/understand.server'
import type { Fact } from '@/lib/plan/reader'

// Reading the pages takes a few seconds and Claude needs up to about a minute.
export const maxDuration = 120

const input = z.object({
  brandId: z.string().trim().min(1).max(100),
  url: z.string().trim().min(1).max(2000),
  name: z.string().trim().max(120).default(''),
  facts: z
    .array(z.object({ type: z.string().max(40), value: z.string().max(2000) }).passthrough())
    .max(80)
    .default([]),
})

export async function POST(req: Request) {
  try {
    const parsed = input.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return Response.json({ error: 'Something was missing. Try again.' }, { status: 400 })
    const { brandId, url, name, facts } = parsed.data
    try {
      await access(brandId, true)
    } catch (e) {
      console.error('[onboarding/understand] access', e instanceof Error ? e.message : e)
      return Response.json({ error: 'I can’t read pages for this brand. Try signing in again.' }, { status: 403 })
    }
    const site = ownerSite(url)
    const fallbackName = name || site.hostname.replace(/^www\./, '').split('.')[0]
    const understanding = await understandBrand({
      url: site.href,
      name: fallbackName,
      facts: facts as Fact[],
      signal: req.signal,
    })
    return Response.json({ understanding })
  } catch (e) {
    console.error('[onboarding/understand] failed', e instanceof Error ? e.message.slice(0, 300) : e)
    return Response.json({ error: 'I couldn’t finish reading your pages. Try again.' }, { status: 500 })
  }
}
