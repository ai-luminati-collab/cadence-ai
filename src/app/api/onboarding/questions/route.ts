import { z } from 'zod'
import { access } from '@/lib/plan/server'
import { createBelief } from '@/actions/beliefs'
const text = z.string().trim().min(1).max(1000)
const definition = z.object({
  id: z.uuid(),
  brandId: text,
  prompt: text,
  answers: z.array(z.object({ label: text, value: text, imageUrl: z.url().optional() })).max(12),
  multi: z.boolean(),
  allowText: z.boolean(),
  allowVoice: z.boolean(),
  savesTo: z.object({
    plan: z.enum(['goal', 'pushProducts']).optional(),
    belief: z
      .object({ kind: z.enum(['rule', 'fact', 'audience_trait']), polarity: z.enum(['do', 'neutral', 'avoid']) })
      .optional(),
  }),
})
const input = z.object({
  q: definition,
  status: z.enum(['open', 'skipped', 'answered']),
  answer: z.object({ values: z.array(text).max(12), text: text.optional() }).optional(),
})
export async function POST(req: Request) {
  try {
    const { q, status, answer } = input.parse(await req.json())
    const { admin, user } = await access(q.brandId, true)
    const table = () => admin.from('owner_questions')
    if (status === 'open') {
      const { error } = await table().upsert(
        {
          id: q.id,
          brand_id: q.brandId,
          source: 'onboarding',
          kind: 'question',
          prompt: q.prompt,
          answers: q.answers,
          multi: q.multi,
          allow_text: q.allowText,
          allow_voice: q.allowVoice,
          saves_to: q.savesTo,
          status,
        },
        { onConflict: 'id', ignoreDuplicates: true },
      )
      if (error) throw error
      return Response.json({ ok: true })
    }
    const match = () =>
      table().select('*').eq('id', q.id).eq('brand_id', q.brandId).eq('source', 'onboarding').single()
    const { data: row } = await match()
    if (!row || row.status !== 'open') throw Error('Closed')
    const dest = row.saves_to as typeof q.savesTo
    const values = answer?.values || []
    let beliefId: string | undefined
    if (status === 'answered') {
      if (
        !answer ||
        (!values.length && !answer.text) ||
        (!row.multi && values.length > 1) ||
        (!row.allow_text && answer.text) ||
        values.some((v) => !row.answers.some((a: { value: string }) => a.value === v))
      )
        throw Error('Invalid choice')
      if (dest.belief) {
        const r = await createBelief(q.brandId, {
          ...dest.belief,
          statement: row.prompt + ' ' + [...values, answer.text].filter(Boolean).join(', '),
          origin: 'user',
          status: 'active',
          originKey: 'question:' + q.id,
          evidence: [{ sourceType: 'user', sourceRef: q.id }],
        })
        beliefId = r.ok
          ? r.data.id
          : (
              await admin
                .from('beliefs')
                .select('id')
                .eq('brand_id', q.brandId)
                .eq('origin_key', 'question:' + q.id)
                .maybeSingle()
            ).data?.id
        if (!beliefId) throw Error('Could not save')
      }
    }
    const { error } = await table()
      .update({
        status,
        answer: status === 'skipped' ? null : answer,
        answered_by: user.id,
        answered_at: new Date().toISOString(),
      })
      .eq('brand_id', q.brandId)
      .eq('id', q.id)
      .eq('source', 'onboarding')
      .eq('status', 'open')
      .select('id')
      .single()
    if (error) throw error
    return Response.json({ ok: true, beliefId })
  } catch {
    return Response.json({ error: 'I couldn’t save that answer. Try again.' }, { status: 400 })
  }
}
