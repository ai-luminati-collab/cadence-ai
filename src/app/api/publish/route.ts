import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/api-auth'
import { readBrandOAuthCookie } from '@/lib/oauth-brand-store'
import { executePublishRequest } from '@/lib/publish-service'

// Every outbound call is time-limited (28s total), so the platform never cuts this route mid-publish
export const maxDuration = 40

/**
 * Unified Live Social Publishing API (`/api/publish`)
 *
 * Strictly authenticated (`requireAuth()`), brand-isolated (`readBrandOAuthCookie`),
 * and contract-driven (`PublishResult` from `src/lib/publish-contract.ts`).
 * Never fakes a queue and never falls back to shared global tokens.
 */

export async function POST(req: NextRequest) {
  let rawBody: unknown
  try {
    rawBody = await req.json()
  } catch {
    const auth = await requireAuth()
    if (auth.error) return auth.error
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 })
  }

  const result = await executePublishRequest(rawBody, {
    authenticate: async () => {
      const auth = await requireAuth()
      if (auth.error) {
        return { errorStatus: 401, errorMessage: 'Sign in to publish.' }
      }
      return { userId: auth.user.id }
    },
    readBrandCookie: <T = Record<string, unknown>>(provider: 'meta' | 'linkedin', brandId?: string | null) =>
      readBrandOAuthCookie<T>(req, provider, brandId),
  })

  return NextResponse.json(result.body, { status: result.httpStatus })
}
