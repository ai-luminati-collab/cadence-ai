import { safeLog, withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api-auth'
import { generateContentCalendar } from '@/actions/calendar'

// Vercel Hobby plan: 60s max. Pro: 300s.
// We use streaming with heartbeats to keep the connection alive regardless of plan.

function sanitizeRouteError(msg: any): string {
  if (!msg || typeof msg !== 'string') return 'An unexpected error occurred.';
  const patterns = [
    [/credit balance|insufficient.?funds|billing/i, 'AI service temporarily unavailable.'],
    [/rate.?limit|too many requests|overloaded/i, 'AI engine is busy. Please try again.'],
    [/invalid.?api.?key|authentication|permission/i, 'Service configuration error.'],
    [/context.?length|too.?long|token.?limit/i, 'Content too large for processing.'],
    [/timeout|timed.?out|ETIMEDOUT/i, 'Request timed out.'],
    [/not valid JSON|Unexpected token/i, 'AI returned unexpected response.'],
    [/sk-[a-zA-Z0-9]/i, 'An unexpected error occurred.'],
  ];
  for (const [pat, safe] of (patterns as [RegExp, string][])) { if (pat.test(msg)) return safe; }
  if (msg.startsWith('{') || msg.length > 200) return 'An unexpected error occurred.';
  return msg;
}

export const maxDuration = 300 // Capped at 60s on Hobby, 300s on Pro

export const POST = withApiTelemetry("api/generate-calendar", async function POST(req: NextRequest) {
  const auth = await requireAuth()
  if (auth.error) return auth.error

  // Parse request body first (fast, won't timeout)
  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid request body' }, { status: 400 })
  }

  const {
    brandInfo,
    strategy,
    startDate,
    endDate,
    frequency,
    customEvents,
    topicals,
    tractionData,
    contentMatrix,
    selectedBuckets,
    bucketMode
  } = body

  if (!brandInfo || !strategy) {
    return NextResponse.json(
      { success: false, error: 'Missing brandInfo or strategy' },
      { status: 400 }
    )
  }

  // ═══ STREAMING RESPONSE ═══
  // Send heartbeat whitespace every 5s to keep the connection alive on Vercel Hobby.
  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      const heartbeat = setInterval(() => {
        try { controller.enqueue(encoder.encode(' ')) } catch {}
      }, 5000)

      try {
        const result = await generateContentCalendar(
          brandInfo,
          strategy,
          startDate,
          endDate,
          frequency || 'custom',
          customEvents || '',
          topicals || [],
          tractionData || '',
          undefined,
          undefined,
          contentMatrix,
          selectedBuckets,
          bucketMode
        )
        clearInterval(heartbeat)
        controller.enqueue(encoder.encode('\n__JSON__\n' + JSON.stringify(result)))
        controller.close()
      } catch (error: any) {
        clearInterval(heartbeat)
        safeLog('failed')
        const errorPayload = {
          success: false,
          error: sanitizeRouteError(error.message) || 'Calendar generation failed'
        }
        controller.enqueue(encoder.encode('\n__JSON__\n' + JSON.stringify(errorPayload)))
        controller.close()
      }
    }
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache, no-store',
    }
  })
})
