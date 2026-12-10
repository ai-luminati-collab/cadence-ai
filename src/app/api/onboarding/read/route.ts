import { createHash } from 'node:crypto'
import { access } from '@/lib/plan/server'
import { ownerSite } from '@/lib/offers/website'
import { readSite, social, shortFetch } from '@/lib/plan/reader'
import { readApifyPosts, apifyToken } from '@/lib/competitors/apify'
import { createBelief } from '@/actions/beliefs'
import { z } from 'zod'

export const maxDuration = 45
const input = z.object({
  brandId: z.string().max(100),
  part: z.enum(['feed', 'site', 'style', 'products', 'social', 'peer']),
  url: z.string().max(2000),
})
export async function POST(req: Request) {
  try {
    const { brandId, part, url } = input.parse(await req.json())
    const { supabase } = await access(brandId, true)
    if (part === 'peer')
      return Response.json((await readApifyPosts(apifyToken(), 'instagram', url, shortFetch))?.posts || [])
    const facts = part === 'social' ? await social(brandId, url) : await readSite(ownerSite(url), part)
    const unique = new Map(
      facts.map((f) => [
        'v1:' +
          createHash('sha256')
            .update(JSON.stringify([f.type, f.source, f.value, f.image]))
            .digest('hex'),
        f,
      ]),
    )
    const saved = await Promise.all(
      [...unique].map(async ([key, f]) => {
        const { data } = await supabase
          .from('beliefs')
          .select('id,status,valid_to')
          .eq('brand_id', brandId)
          .eq('origin_key', key)
          .maybeSingle()
        if (data) return data.status === 'retired' || data.valid_to ? null : { ...f, id: data.id }
        const r = await createBelief(brandId, {
          kind: 'fact',
          statement: f.type + ' · ' + (f.type === 'Photo' ? f.image : f.value),
          scope: { onboarding: f.type, productId: f.productId, image: f.image },
          origin: 'research',
          status: 'proposed',
          originKey: key,
          evidence: [{ sourceType: 'research', sourceRef: f.source }],
        })
        if (!r.ok) throw Error('Save failed')
        return { ...f, id: r.data.id }
      }),
    )
    return Response.json(saved.filter(Boolean))
  } catch {
    return Response.json({ error: 'I couldn’t read that page. Try again.' }, { status: 503 })
  }
}
