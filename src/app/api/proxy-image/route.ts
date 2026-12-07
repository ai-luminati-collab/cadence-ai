import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api-auth'

const ALLOWED_HOST_SUFFIXES = [
  '.fal.media',
  'fal.media',
  '.fal.ai',
  'fal.ai',
  '.supabase.co',
  '.supabase.in',
  'storage.googleapis.com',
  'oaidalleapiprodscus.blob.core.windows.net',
]

function isAllowedImageHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return false
  }
  return ALLOWED_HOST_SUFFIXES.some((suffix) =>
    suffix.startsWith('.') ? host.endsWith(suffix) : host === suffix
  )
}

export const GET = withApiTelemetry("api/proxy-image", async function GET(req: NextRequest) {
  const auth = await requireAuth()
  if (auth.error) return auth.error

  const rawUrl = req.nextUrl.searchParams.get('url') || ''
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return NextResponse.json({ error: 'Invalid image URL' }, { status: 400 })
  }

  if (parsed.protocol !== 'https:' || !isAllowedImageHost(parsed.hostname)) {
    return NextResponse.json({ error: 'Image host not permitted' }, { status: 403 })
  }

  try {
    let upstream: Response | null = null
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        upstream = await fetch(parsed.toString(), {
          headers: { Accept: 'image/*' },
          signal: AbortSignal.timeout(20000),
        })
        if (upstream.ok || upstream.status < 500) break
      } catch (err) {
        if (attempt === 1) throw err
      }
    }
    if (!upstream || !upstream.ok) {
      return NextResponse.json({ error: 'Failed to fetch image' }, { status: 502 })
    }
    const contentType = upstream.headers.get('content-type') || 'image/png'
    if (!contentType.startsWith('image/')) {
      return NextResponse.json({ error: 'Upstream response is not an image' }, { status: 415 })
    }
    const bytes = await upstream.arrayBuffer()
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'private, max-age=3600',
      },
    })
  } catch {
    return NextResponse.json({ error: 'Image proxy request failed' }, { status: 502 })
  }
})
