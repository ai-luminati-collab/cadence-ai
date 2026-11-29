import { NextRequest, NextResponse } from 'next/server'
import { stripLongDashes } from '@/lib/text-hygiene'

/**
 * Unified Live Social Publishing API (`/api/publish`)
 *
 * Publishes an approved post directly to:
 * - LinkedIn (Direct LinkedIn REST API via LINKEDIN_ACCESS_TOKEN + LINKEDIN_AUTHOR_URN)
 * - X / Twitter (Direct X API v2 via X_ACCESS_TOKEN)
 * - Instagram / Facebook (Meta): supports Late (LATE_API_KEY), Ayrshare (AYRSHARE_API_KEY),
 *   or Direct Meta Graph API (META_ACCESS_TOKEN + META_IG_USER_ID).
 */

interface PublishBody {
  platform: string
  caption: string
  hook?: string
  hashtags?: string
  imageUrl?: string
  scheduledAt?: string
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as PublishBody
    const platform = (body.platform || '').toLowerCase()
    const text = stripLongDashes([body.hook, body.caption, body.hashtags].filter(Boolean).join('\n\n').trim())

    if (!platform || !text) {
      return NextResponse.json({ ok: false, error: 'Missing platform or post copy.' }, { status: 400 })
    }

    // 1. Direct LinkedIn Publishing via official versioned Posts API (`POST /rest/posts`)
    if (platform.includes('linkedin')) {
      let token = process.env.LINKEDIN_ACCESS_TOKEN?.trim() || ''
      let author = process.env.LINKEDIN_AUTHOR_URN?.trim() || ''
      const liVersion = process.env.LINKEDIN_API_VERSION?.trim() || '202611'

      const cookieRaw = req.cookies.get('blanc_linkedin_conn')?.value
      if (cookieRaw) {
        try {
          const parsed = JSON.parse(Buffer.from(cookieRaw, 'base64').toString('utf8'))
          if (parsed?.accessToken) token = String(parsed.accessToken)
          if (parsed?.personUrn) author = String(parsed.personUrn)
        } catch {
          // ignore malformed cookie
        }
      }

      if (!token || !author) {
        return NextResponse.json({
          ok: true,
          mode: 'queued_pending_oauth',
          message:
            'Approved & queued for LinkedIn. Click Connect via LinkedIn OAuth under Connectors & MCP to publish live.',
        })
      }

      const postPayload: Record<string, unknown> = {
        author,
        commentary: text,
        visibility: 'PUBLIC',
        distribution: {
          feedDistribution: 'MAIN_FEED',
          targetEntities: [],
          thirdPartyDistributionChannels: [],
        },
        lifecycleState: 'PUBLISHED',
        isReshareDisabledByAuthor: false,
      }

      const res = await fetch('https://api.linkedin.com/rest/posts', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Linkedin-Version': liVersion,
          'X-Restli-Protocol-Version': '2.0.0',
        },
        body: JSON.stringify(postPayload),
      })

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}))
        return NextResponse.json(
          { ok: false, error: stripLongDashes(errJson?.message || `LinkedIn Posts API returned HTTP ${res.status}.`) },
          { status: 502 }
        )
      }

      const postUrn = res.headers.get('x-restli-id') || null
      return NextResponse.json({
        ok: true,
        mode: 'published_live',
        platform: 'LinkedIn',
        externalId: postUrn,
        message: postUrn ? `Published live to LinkedIn (${postUrn}).` : 'Published live to LinkedIn.',
      })
    }

    // 2. Direct X (Twitter) API v2 Publishing
    if (platform === 'x' || platform.includes('twitter')) {
      const token = process.env.X_ACCESS_TOKEN?.trim()
      if (!token) {
        return NextResponse.json({
          ok: true,
          mode: 'queued_pending_oauth',
          message: 'Approved & queued for X. Add X_ACCESS_TOKEN in Vercel to auto-publish live.',
        })
      }
      const res = await fetch('https://api.twitter.com/2/tweets', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text: text.slice(0, 280) }),
      })
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: `X API returned HTTP ${res.status}.` }, { status: 502 })
      }
      const data = await res.json().catch(() => ({}))
      return NextResponse.json({ ok: true, mode: 'published_live', platform: 'X', externalId: data?.data?.id || null })
    }

    // 3. Meta (Instagram / Facebook) via Live Unified Login Token, Env Token, or Ayrshare
    if (platform.includes('instagram') || platform.includes('facebook') || platform.includes('meta')) {
      let metaToken = process.env.META_ACCESS_TOKEN?.trim() || ''
      let igUserId = process.env.META_IG_USER_ID?.trim() || ''
      let pageId = process.env.META_PAGE_ID?.trim() || ''

      const cookieRaw = req.cookies.get('blanc_meta_conn')?.value
      if (cookieRaw) {
        try {
          const parsed = JSON.parse(Buffer.from(cookieRaw, 'base64').toString('utf8'))
          if (parsed?.accessToken) metaToken = String(parsed.accessToken)
          if (parsed?.igUserId) igUserId = String(parsed.igUserId)
          if (parsed?.pageId) pageId = String(parsed.pageId)
        } catch {
          // ignore malformed cookie
        }
      }

      if (metaToken && igUserId && platform.includes('instagram')) {
        if (!body.imageUrl || !body.imageUrl.startsWith('https://')) {
          return NextResponse.json({
            ok: true,
            mode: 'queued_needs_hosted_media',
            message:
              'Connected to Instagram Graph API. Instagram publishing requires a public HTTPS JPEG/PNG image URL (upload or host the generated visual to publish live).',
          })
        }

        // Step 1: Create IG Media Container
        const createRes = await fetch(`https://graph.facebook.com/v22.0/${igUserId}/media`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            image_url: body.imageUrl,
            caption: text,
            access_token: metaToken,
          }),
        })
        const createJson = await createRes.json().catch(() => ({}))
        if (!createRes.ok || !createJson?.id) {
          return NextResponse.json(
            { ok: false, error: stripLongDashes(createJson?.error?.message || `Instagram container error (${createRes.status}).`) },
            { status: 502 }
          )
        }

        // Step 2: Publish IG Media Container
        const pubRes = await fetch(`https://graph.facebook.com/v22.0/${igUserId}/media_publish`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            creation_id: createJson.id,
            access_token: metaToken,
          }),
        })
        const pubJson = await pubRes.json().catch(() => ({}))
        if (!pubRes.ok || !pubJson?.id) {
          return NextResponse.json(
            { ok: false, error: stripLongDashes(pubJson?.error?.message || `Instagram publish error (${pubRes.status}).`) },
            { status: 502 }
          )
        }

        return NextResponse.json({
          ok: true,
          mode: 'published_live',
          platform: 'Instagram',
          externalId: pubJson.id,
          message: `Published live to Instagram (Media ID: ${pubJson.id}).`,
        })
      }

      if (metaToken && pageId && platform.includes('facebook')) {
        const fbRes = await fetch(`https://graph.facebook.com/v22.0/${pageId}/feed`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: text, access_token: metaToken }),
        })
        const fbJson = await fbRes.json().catch(() => ({}))
        if (fbRes.ok && fbJson?.id) {
          return NextResponse.json({
            ok: true,
            mode: 'published_live',
            platform: 'Facebook',
            externalId: fbJson.id,
            message: `Published live to Facebook Page (Post ID: ${fbJson.id}).`,
          })
        }
      }

      const ayrshareKey = process.env.AYRSHARE_API_KEY?.trim()
      if (ayrshareKey) {
        const res = await fetch('https://app.ayrshare.com/api/post', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ayrshareKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            post: text,
            platforms: [platform.includes('facebook') ? 'facebook' : 'instagram'],
            mediaUrls: body.imageUrl && body.imageUrl.startsWith('http') ? [body.imageUrl] : undefined,
            scheduleDate: body.scheduledAt || undefined,
          }),
        })
        if (!res.ok) {
          return NextResponse.json({ ok: false, error: `Meta bridge returned HTTP ${res.status}.` }, { status: 502 })
        }
        const data = await res.json().catch(() => ({}))
        return NextResponse.json({ ok: true, mode: 'published_live', platform: 'Meta', externalId: data.id || null })
      }

      return NextResponse.json({
        ok: true,
        mode: 'queued_pending_oauth',
        message:
          'Approved & queued for Instagram/Meta. Connect your Meta account under Connectors & MCP to publish live.',
      })
    }

    return NextResponse.json({
      ok: true,
      mode: 'queued_pending_oauth',
      message: `Approved & queued for ${body.platform}.`,
    })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? stripLongDashes(err.message) : 'Publish failed.' },
      { status: 500 }
    )
  }
}
