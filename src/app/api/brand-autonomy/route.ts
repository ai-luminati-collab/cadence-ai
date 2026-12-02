import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getAdmin, isMissingTable } from '@/lib/server/admin'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { canUseAutopilot, postTypes, uninterruptedApprovals, type AutonomyMode, type PostType } from '@/lib/agents/autonomy-rules'
import type { BrandData } from '@/stores/brand'

export const GET = withApiTelemetry("api/brand-autonomy", async function GET(req: Request) {
  const brandId = new URL(req.url).searchParams.get('brandId') || ''
  const access = await checkBrandAccess(brandId, 'read')
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status })
  if (!access.userId) return Response.json({ modes: {}, counts: {}, experiment: false, autopilotReady: false })
  const admin = getAdmin()
  if (!admin) return Response.json({ error: 'Brand settings are unavailable.' }, { status: 503 })
  const [brand, schedule, policy] = await Promise.all([
    admin.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle(),
    admin.from('scheduled_posts').select('autopilot_type').limit(1),
    admin.from('agent_autopilot_settings').select('post_type').eq('brand_id', brandId).limit(1),
  ])
  const doc = brand.data?.data as BrandData | undefined
  if (!doc) return Response.json({ error: 'The brand is unavailable.' }, { status: 404 })
  return Response.json({ modes: doc.autonomy?.modes || {}, experiment: !!doc.autonomy?.experiment,
    counts: Object.fromEntries(postTypes.map(type => [type, uninterruptedApprovals(doc, type)])),
    autopilotReady: !schedule.error && !policy.error && Boolean(process.env.CRON_SECRET),
  })
})

export const POST = withApiTelemetry("api/brand-autonomy", async function POST(req: Request) {
  const input = await req.json().catch(() => null)
  if (typeof input?.brandId !== 'string') return Response.json({ error: 'Choose a brand.' }, { status: 400 })
  const toggleExperiment = typeof input.experiment === 'boolean'
  const type = input.type as PostType
  const mode = input.mode as AutonomyMode
  if (!toggleExperiment && (!postTypes.includes(type) || !['suggest','draft','autopilot'].includes(mode))) {
    return Response.json({ error: 'Choose a post type and level.' }, { status: 400 })
  }
  const access = await checkBrandAccess(input.brandId, mode === 'autopilot' ? 'publish' : 'edit')
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status })
  if (!access.userId) return Response.json({ error: 'Sign in to save these settings.' }, { status: 401 })
  const admin = getAdmin()
  if (!admin) return Response.json({ error: 'Brand settings are unavailable.' }, { status: 503 })
  if (!toggleExperiment && mode === 'autopilot') {
    if (!canUseAutopilot(type)) return Response.json({ error: 'This type always needs approval.' }, { status: 400 })
    const [probe, policy] = await Promise.all([
      admin.from('scheduled_posts').select('autopilot_type').limit(1),
      admin.from('agent_autopilot_settings').select('post_type').limit(1),
    ])
    if (probe.error || policy.error || !process.env.CRON_SECRET) return Response.json({ error: 'Autopilot setup is unavailable.' }, { status: 503 })
  }
  if (!toggleExperiment && mode !== 'autopilot' && canUseAutopilot(type)) {
    const removed = await admin.from('agent_autopilot_settings').delete().eq('brand_id', input.brandId).eq('post_type', type)
    if (removed.error && !isMissingTable(removed.error)) return Response.json({ error: 'Autopilot could not be turned off.' }, { status: 503 })
  }
  let changed = false
  const saved = await updateBrandDocument(input.brandId, doc => {
    changed = false
    if (mode === 'autopilot' && uninterruptedApprovals(doc, type) < 10) return null
    changed = true
    const old = doc.autonomy || { modes: {}, autopilotBy: {} }
    if (toggleExperiment) return { ...doc, autonomy: { ...old, experiment: input.experiment } }
    return { ...doc, autonomy: { ...old, modes: { ...old.modes, [type]: mode },
      autopilotBy: { ...old.autopilotBy, [type]: mode === 'autopilot' ? access.userId! : undefined } } }
  })
  if (!saved || !changed) return Response.json({ error: mode === 'autopilot' ?
    'Autopilot needs 10 posts of this type approved without edits.' : 'Brand settings could not be saved.' }, { status: 409 })
  if (!toggleExperiment && mode === 'autopilot') {
    const result = await admin.from('agent_autopilot_settings').upsert({
      brand_id: input.brandId, post_type: type, authorized_by: access.userId, authorized_at: new Date().toISOString(),
    })
    if (result.error) return Response.json({ error: 'Autopilot could not be enabled.' }, { status: 503 })
  }
  return Response.json({ ok: true })
})
