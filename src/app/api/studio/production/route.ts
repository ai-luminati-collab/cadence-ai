import { generateFalVisualAction, pollFalVisualAction, produceStage2PostAction, startFalVisualAction } from '@/actions/agencySuite'
import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { checkBrandAccess } from '@/lib/server/brand-access'

export const maxDuration = 300

type RequestBody =
  | { step: 'copy'; input: Parameters<typeof produceStage2PostAction>[0] }
  | { step: 'picture'; input: Parameters<typeof generateFalVisualAction>[0] }
  | { step: 'picture_start'; input: Parameters<typeof startFalVisualAction>[0] }
  | { step: 'picture_poll'; input: { brandId: string; jobToken: string } }

export const POST = withApiTelemetry('api/studio/production', async function POST(request: Request) {
  const body = await request.json().catch(() => null) as RequestBody | null
  if (!body || typeof body.input?.brandId !== 'string' || !body.input.brandId || !['copy', 'picture', 'picture_start', 'picture_poll'].includes(body.step)) {
    return Response.json({ success: false, error: 'Choose a brand and post first.' }, { status: 400 })
  }
  const access = await checkBrandAccess(body.input.brandId, 'edit')
  if (!access.ok) return Response.json({ success: false, error: access.error }, { status: access.status })
  try {
    if (body.step === 'picture_start') {
      return Response.json(await startFalVisualAction(body.input))
    }
    if (body.step === 'picture_poll') {
      if (typeof body.input.jobToken !== 'string' || !body.input.jobToken) {
        return Response.json({ success: false, error: 'The picture session expired. Please retry.' }, { status: 400 })
      }
      return Response.json(await pollFalVisualAction(body.input))
    }
    const result = body.step === 'copy'
      ? await produceStage2PostAction({ ...body.input, interactive: false })
      : await generateFalVisualAction(body.input)
    return Response.json(result)
  } catch {
    return Response.json({ success: false, error: 'Could not finish the post. Try again.' }, { status: 500 })
  }
})
