import { z } from 'zod'
import { access } from '@/lib/plan/server'

const input = z.object({ brandId: z.string().trim().min(1).max(100) })

/**
 * Running onboarding again used to stack a second set of sample posts on the calendar.
 * Before new samples are made, earlier ones the owner never liked, approved or published are removed.
 */
export async function POST(req: Request) {
  const parsed = input.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'Choose a brand first.' }, { status: 400 })
  const { brandId } = parsed.data
  try {
    const { admin } = await access(brandId, true)
    const { data, error } = await admin
      .from('posts')
      .select('id, content')
      .eq('brand_id', brandId)
      .eq('source', 'onboarding')
      .is('approved_at', null)
      .is('published_at', null)
    if (error) throw error
    const stale = (data || [])
      .filter((row) => !(row.content as { ownerLiked?: boolean } | null)?.ownerLiked)
      .map((row) => row.id as string)
    if (stale.length) {
      const removed = await admin.from('posts').delete().eq('brand_id', brandId).in('id', stale)
      if (removed.error) throw removed.error
    }
    return Response.json({ ok: true, removed: stale.length })
  } catch (e) {
    const detail = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e)
    console.error('[onboarding/samples] failed', detail.slice(0, 300))
    return Response.json({ error: 'I couldn’t tidy up the earlier samples.' }, { status: 500 })
  }
}
