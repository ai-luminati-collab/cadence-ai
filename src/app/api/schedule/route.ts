import { manualChatDelivery } from '@/lib/brand-chat/manual-delivery'
import { sameArtworkUrls } from '@/lib/post-design'
import { brandMayRun } from '@/lib/billing/entitlements'
import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { NextRequest, NextResponse } from 'next/server'
import { channelEnabled, CHANNEL_NAMES, isChannel } from '@/lib/channels/catalog'
import { ChannelError } from '@/lib/channels/http'
import { channelPostSettings, savedChannelImages } from '@/lib/channels/post'
import type { BrandData } from '@/stores/brand'
import { getPublishText } from '@/lib/post-copy'
import { canStartPublish, getEffectivePublishEntry, normalizePublishPlatformKey } from '@/lib/publish-contract'
import { checkRunAt } from '@/lib/schedule-contract'
import { getAdmin, isMissingTable, SETUP_NEEDED } from '@/lib/server/admin'
import { checkBrandAccess } from '@/lib/server/brand-access'
import { getConnection } from '@/lib/server/connections'
import { resolvePublishArtwork } from '@/lib/post-artwork'
import { scheduleHash } from '@/lib/server/scheduler'
import { needsServiceRecheck, pausePromotion } from '@/lib/agents/autonomy-rules'
import { checkedReelForPublish } from '@/lib/reels/records'
import { getVerificationStatus } from '@/lib/verification-status'
import { calendarPostFromRow, createOwnerQuestion, getPostRow } from '@/lib/posts'

const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
const COLUMNS = 'id, post_id, platform, run_at, status, note'

export const GET = withApiTelemetry("api/schedule", async function GET(req: NextRequest) {
  const brandId = (req.nextUrl.searchParams.get('brandId') || '').trim()
  const access = await checkBrandAccess(brandId, 'read')
  if (!access.ok) return fail(access.status, access.error)
  const { data, error } = (await getAdmin()?.from('scheduled_posts').select(COLUMNS).eq('brand_id', brandId).neq('status', 'cancelled').order('created_at', { ascending: false }).limit(200)) || { data: null, error: { code: '42P01' } }
  return NextResponse.json({ ok: true, ready: !isMissingTable(error) && Boolean(process.env.CRON_SECRET), items: data || [] })
})

/** Schedule a post. The server checks the SAVED post itself: verified, not live, account connected. */
export const POST = withApiTelemetry("api/schedule", async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { brandId?: string; postId?: string; platform?: string; runAt?: string; imageUrls?: unknown }
  const brandId = String(body.brandId || '')
  const access = await checkBrandAccess(brandId, 'publish')
  if (!access.ok) return fail(access.status, access.error)
  const admin = getAdmin()
  if (!admin) return fail(503, SETUP_NEEDED)
  const billing = await brandMayRun(admin, brandId)
  if (!billing.ok) return fail(409, billing.reason)
  if (!process.env.CRON_SECRET) return fail(503, 'Scheduling is not set up yet: add CRON_SECRET in Vercel.')

  const when = checkRunAt(String(body.runAt || ''))
  if (when) return fail(400, when)
  const platform = normalizePublishPlatformKey(body.platform)
  const provider = platform === 'linkedin' ? 'linkedin' : platform === 'instagram' || platform === 'facebook' ? 'meta' : null
  const newChannel = isChannel(platform)
  if (newChannel && !channelEnabled(platform)) return fail(409, CHANNEL_NAMES[platform] + ' is turned off.')
  if (!provider && !newChannel) return fail(400, 'This platform cannot be scheduled yet.')
  const { data: row } = await admin.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle()
  const brand = row?.data as BrandData | undefined
  const postLookup = body.postId ? await getPostRow(brandId, String(body.postId), admin) : { row: null, fromTable: false }
  const post = postLookup.row ? calendarPostFromRow(postLookup.row) : brand?.calendar?.find((p) => p.id === body.postId)
  if (!brand || !post) return fail(404, 'This post is not saved yet. Wait a moment and try again.')
  if (post.chatMonth && !postLookup.row?.approved_at) return fail(409, 'Approve the finished post in Month first.')
  if (manualChatDelivery(brandId, Boolean(post.chatMonth))) return fail(409, 'Download the finished post and share it yourself.')
  if (getVerificationStatus(post) !== 'passed') return fail(409, 'Run the check and make sure it passes before scheduling.')
  if (pausePromotion(brand, post)) return fail(409, 'Sales and offers are paused while a service problem is open.')
  if (needsServiceRecheck(brand, post)) return fail(409, 'There is a new service alert. Check this draft again before scheduling.')
  if (!getPublishText(post, body.platform)) return fail(400, 'This post has no caption.')
  if (!canStartPublish(getEffectivePublishEntry(post, platform))) return fail(409, 'This post is already published, or may be.')
  // Browser-only connections cannot be used while you are away
  const connection = provider ? await getConnection(brandId, provider) : null
  const connected = connection && (platform === 'linkedin' ? connection.personUrn : platform === 'instagram' ? connection.igUserId : connection.pageId)
  if (!newChannel && !connected) return fail(409, 'Connect this account again under Connectors & MCP so BLANC can publish while you are away.')
  const runAt = new Date(String(body.runAt)).toISOString()
  if (connection?.expiresAt && connection.expiresAt <= runAt) {
    if (provider) {
      const label = provider === 'meta' ? 'Instagram and Facebook' : 'LinkedIn'
      await createOwnerQuestion(
        {
          brandId,
          postId: post.id,
          kind: 'question',
          source: 'post',
          prompt: `Your ${label} login expires before this post is due. Reconnect it so I can send it on time.`,
          answers: [{ label: `Reconnect ${label}`, value: `reconnect:${provider}` }],
          multi: false,
          allowText: false,
          allowVoice: false,
        },
        admin,
      ).catch(() => {})
    }
    return fail(409, 'Your account login ends before that time. Reconnect it first and your post will be ready to go out.')
  }

  const submitted = (Array.isArray(body.imageUrls) ? body.imageUrls : [])
    .filter((u): u is string => typeof u === 'string' && u.startsWith('https://')).slice(0, 20)
  const savedBrand = { ...brand, id: brandId }
  const approvedMedia = newChannel ? savedChannelImages(post, savedBrand, platform) : []
  if (newChannel && submitted.length && !sameArtworkUrls(submitted, approvedMedia)) return fail(409, 'Review the current pictures in the channel settings before scheduling.')
  const imageUrls = newChannel ? approvedMedia : submitted
  const artwork = resolvePublishArtwork(savedBrand, post, platform, imageUrls, Boolean(post.format !== 'Reel' && post.finishedPictures))
  if (!artwork.ok) return fail(409, artwork.error)
  if (post.format === 'Reel' && (imageUrls.length || !await checkedReelForPublish(admin, { ...brand, id: brandId }, post)))
    return fail(409, 'Render, verify and review the reel in Studio before scheduling.')
  if (post.format !== 'Reel' && platform === 'instagram' && imageUrls.length === 0) return fail(400, 'Instagram needs at least one image.')
  let channelApproval: string | undefined
  if (newChannel) {
    try { channelApproval = (await channelPostSettings(admin, savedBrand, post, platform)).key }
    catch (error) { return fail(409, error instanceof ChannelError ? error.message : 'Could not check channel publishing approval.') }
  }
  const { data, error } = await admin
    .from('scheduled_posts')
    .insert({ brand_id: brandId, post_id: post.id, platform, run_at: runAt, text_hash: scheduleHash(post, platform), image_urls: imageUrls, created_by: access.userId, ...(channelApproval ? { channel_approval: channelApproval } : {}) })
    .select(COLUMNS)
    .single()
  if (error) return isMissingTable(error) ? fail(503, SETUP_NEEDED) : fail(error.code === '23505' ? 409 : 500, error.code === '23505' ? 'This post is already scheduled there.' : 'Could not schedule. Please retry.')
  return NextResponse.json({ ok: true, item: data })
})

export const DELETE = withApiTelemetry("api/schedule", async function DELETE(req: NextRequest) {
  const brandId = (req.nextUrl.searchParams.get('brandId') || '').trim()
  const access = await checkBrandAccess(brandId, 'publish')
  if (!access.ok) return fail(access.status, access.error)
  const { data } = (await getAdmin()
    ?.from('scheduled_posts')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', req.nextUrl.searchParams.get('id') || '')
    .eq('brand_id', brandId)
    .in('status', ['scheduled', 'needs_attention', 'failed'])
    .select('id')) || { data: null }
  return data?.length ? NextResponse.json({ ok: true }) : fail(409, 'It is already being published, so it cannot be cancelled.')
})
