import { z } from 'zod'
import { access } from '@/lib/plan/server'
import { createBelief } from '@/actions/beliefs'

// Long scraped labels and long spoken answers used to fail validation, and the owner saw
// "I couldn't save the question". Labels are capped on the client; here we only reject nonsense.
const text = (max: number) => z.string().trim().min(1).max(max)
const definition = z.object({
  id: z.uuid(),
  brandId: text(200),
  prompt: text(1000),
  why: z.string().trim().max(400).optional(),
  answers: z.array(z.object({ label: text(600), value: text(600), imageUrl: z.string().max(4000).optional() })).max(16),
  multi: z.boolean(),
  allowText: z.boolean(),
  allowVoice: z.boolean(),
  savesTo: z.object({
    plan: z.enum(['goal', 'pushProducts']).optional(),
    belief: z
      .object({
        kind: z.enum(['rule', 'fact', 'audience_trait', 'user_preference']),
        polarity: z.enum(['do', 'neutral', 'avoid']),
      })
      .optional(),
  }),
})
const input = z.object({
  q: definition,
  status: z.enum(['open', 'skipped', 'answered']),
  answer: z.object({ values: z.array(text(600)).max(16), text: text(6000).optional() }).optional(),
})

class Refused extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

type Row = {
  id: string
  status: string
  prompt: string
  multi: boolean
  answers: { value: string; label?: string }[]
  saves_to: z.infer<typeof definition>['savesTo'] | null
}

export async function POST(req: Request) {
  let stage = 'parse'
  try {
    const parsed = input.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      console.error('[onboarding/questions] invalid body', z.prettifyError(parsed.error).slice(0, 500))
      throw new Refused(400, 'That answer didn’t come through right. Try again.')
    }
    const { q, status, answer } = parsed.data
    stage = 'access'
    const { admin, user } = await access(q.brandId, true).catch((e: unknown) => {
      console.error('[onboarding/questions] access', e instanceof Error ? e.message : e)
      throw new Refused(403, 'I can’t save answers for this brand. Try signing in again.')
    })
    const table = () => admin.from('owner_questions')
    const definitionRow = {
      id: q.id,
      brand_id: q.brandId,
      source: 'onboarding',
      kind: 'question',
      prompt: q.prompt,
      why: q.why || null,
      answers: q.answers,
      multi: q.multi,
      allow_text: q.allowText,
      allow_voice: q.allowVoice,
      saves_to: q.savesTo,
      status: 'open',
    }
    stage = 'open'
    // Opening is idempotent. Answering also opens the question first, so a lost "open" call can't block the owner.
    const opened = await table().upsert(definitionRow, { onConflict: 'id', ignoreDuplicates: true })
    if (opened.error) throw opened.error
    if (status === 'open') return Response.json({ ok: true })

    stage = 'read'
    const { data, error: readError } = await table()
      .select('id,status,prompt,multi,answers,saves_to')
      .eq('id', q.id)
      .eq('brand_id', q.brandId)
      .eq('source', 'onboarding')
      .maybeSingle()
    if (readError) throw readError
    const row = data as Row | null
    if (!row) throw new Refused(404, 'I lost that question. Refresh the page and try again.')
    if (row.status !== 'open') {
      // A double click or a retry after a slow reply. The first save already worked.
      const { data: belief } = await admin
        .from('beliefs')
        .select('id')
        .eq('brand_id', q.brandId)
        .eq('origin_key', 'question:' + q.id)
        .maybeSingle()
      return Response.json({ ok: true, beliefId: belief?.id })
    }

    const known = new Set((row.answers || []).map((a) => a.value))
    const chosen = (answer?.values || []).filter((v) => known.has(v))
    // Anything typed, or a choice we no longer recognise, is kept as the owner's own words.
    const extra = [...(answer?.values || []).filter((v) => !known.has(v)), answer?.text].filter(Boolean).join('. ')
    const values = row.multi ? chosen : chosen.slice(0, 1)
    const saved = status === 'answered' && (values.length || extra) ? { values, text: extra || undefined } : null
    const dest = row.saves_to || {}
    let beliefId: string | undefined
    if (saved && dest.belief) {
      stage = 'belief'
      // Save what the owner saw (labels), not internal ids like "more_orders".
      const labels = values.map((v) => row.answers.find((a) => a.value === v)?.label || v)
      const statement = (row.prompt + ' ' + [...labels, extra].filter(Boolean).join(', ')).slice(0, 4000)
      const r = await createBelief(q.brandId, {
        ...dest.belief,
        statement,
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
      if (!beliefId) {
        console.error('[onboarding/questions] belief', r.ok ? 'missing id' : r.error)
        throw new Refused(500, 'I couldn’t remember that answer. Try again.')
      }
    }
    stage = 'close'
    const { error } = await table()
      .update({
        status: saved ? 'answered' : 'skipped',
        answer: saved,
        answered_by: user.id,
        answered_at: new Date().toISOString(),
      })
      .eq('brand_id', q.brandId)
      .eq('id', q.id)
      .eq('source', 'onboarding')
      .eq('status', 'open')
    if (error) throw error
    return Response.json({ ok: true, beliefId })
  } catch (e) {
    if (e instanceof Refused) return Response.json({ error: e.message }, { status: e.status })
    const detail = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e)
    console.error('[onboarding/questions] failed at', stage, detail.slice(0, 300))
    return Response.json({ error: 'I couldn’t save that answer. Try again.' }, { status: 500 })
  }
}
