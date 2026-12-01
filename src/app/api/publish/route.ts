import { NextRequest, NextResponse } from 'next/server'
import { executePublishRequest } from '@/lib/publish-service'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getConnection } from '@/lib/server/connections'
import { claimPublish, finishPublish, markLive } from '@/lib/server/ledger'

// Preparing (60s) + publishing (15s) + link (3s) always end before this, and before the browser gives up
export const maxDuration = 100

/** Publish one post now. Needs publish permission for the brand; the database allows it only once. */
export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  const result = await executePublishRequest(rawBody, {
    authenticate: async (brandId) => {
      const access = await checkBrandAccess(brandId, 'publish')
      if (access.ok) return { userId: access.userId }
      return { errorStatus: access.status, errorMessage: access.status === 401 ? 'Sign in to publish.' : access.error }
    },
    readBrandCookie: (provider, brandId) => getConnection(brandId, provider, req),
    claim: claimPublish,
    finish: finishPublish,
  })
  return NextResponse.json(result.body, { status: result.httpStatus })
}

/** "It is live": the founder checked the account themselves. */
export async function PATCH(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { brandId?: string; postId?: string; platform?: string }
  if (!body.brandId || !body.postId || !body.platform) return NextResponse.json({ error: 'Missing details.' }, { status: 400 })
  const access = await checkBrandAccess(body.brandId, 'publish')
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status })
  await markLive(body.brandId, body.postId, body.platform)
  return NextResponse.json({ ok: true })
}
