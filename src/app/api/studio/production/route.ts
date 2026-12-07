import { generateFalVisualAction, produceStage2PostAction } from '@/actions/agencySuite'
import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { checkBrandAccess } from '@/lib/server/brand-access'

export const maxDuration = 300

type RequestBody =
  | { step: 'copy'; input: Parameters<typeof produceStage2PostAction>[0] }
  | { step: 'picture'; input: Parameters<typeof generateFalVisualAction>[0] }

export const POST = withApiTelemetry('api/studio/production', async function POST(request: Request) {
  const body = await request.json().catch(() => null) as RequestBody | null
  if (!body || typeof body.input?.brandId !== 'string' || !body.input.brandId || !['copy', 'picture'].includes(body.step)) {
    return Response.json({ success: false, error: 'Choose a brand and post first.' }, { status: 400 })
  }
  const access = await checkBrandAccess(body.input.brandId, 'edit')
  if (!access.ok) return Response.json({ success: false, error: access.error }, { status: access.status })

  // Stream RFC-8259 leading whitespace heartbeats every 15s so browsers/proxies never drop idle HTTP/2 connections
  // during long GPT Image 2 high-quality renders, while remaining 100% valid JSON for response.json().
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false
      const close = () => {
        if (closed) return
        closed = true
        clearInterval(heartbeat)
        try { controller.close() } catch { /* already closed */ }
      }
      const enqueue = (chunk: string) => {
        if (closed) return
        try { controller.enqueue(encoder.encode(chunk)) } catch { close() }
      }
      enqueue(' ')
      const heartbeat = setInterval(() => enqueue('\n'), 15_000)
      const work = body.step === 'copy'
        ? produceStage2PostAction({ ...body.input, interactive: false })
        : generateFalVisualAction(body.input)
      work
        .then(result => {
          enqueue(JSON.stringify(result))
          close()
        })
        .catch(() => {
          enqueue(JSON.stringify({ success: false, error: 'Could not finish the post. Try again.' }))
          close()
        })
    },
  })

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
    },
  })
})
