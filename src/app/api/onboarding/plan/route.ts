import { access } from '@/lib/plan/server'
import { schema, issue } from '@/lib/plan/model'

export async function GET(request: Request) {
  try {
    const brandId = new URL(request.url).searchParams.get('brandId') || ''
    const { limits, supabase } = await access(brandId, false)
    const { data, error } = await supabase.from('brand_plans').select('plan').eq('brand_id', brandId).maybeSingle()
    if (error) throw error
    return Response.json({ limits, plan: data?.plan ?? null })
  } catch {
    return Response.json({ error: 'I couldn’t load your plan. Try again.' }, { status: 503 })
  }
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'Check the plan and try again.' }, { status: 400 })
  const plan = parsed.data
  try {
    const { admin, user, limits } = await access(plan.brandId, true)
    const problem = issue(plan, limits)
    if (problem) return Response.json({ error: problem }, { status: 400 })
    plan.updatedAt = new Date().toISOString()
    const { error } = await admin
      .from('brand_plans')
      .upsert({ brand_id: plan.brandId, plan, updated_at: plan.updatedAt, updated_by: user.id })
    if (error) throw error
    return Response.json({ plan, limits })
  } catch {
    return Response.json({ error: 'I couldn’t save the plan. Try again.' }, { status: 503 })
  }
}
