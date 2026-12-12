import { withApiTelemetry } from '@/lib/monitoring/telemetry'
import { after, NextRequest, NextResponse } from 'next/server'
import { workspaceAiFor } from '@/lib/billing/ai-usage'
import { automationPaused } from '@/lib/monitoring/automation'
import { runMonitoring } from '@/lib/monitoring/run'
import type { BrandData } from '@/stores/brand'
import { brandMayRun } from '@/lib/billing/entitlements'
import { publishCaption } from '@/lib/sales/redirects'
import { prepareOfferMedia } from '@/lib/offers/publish'
import { readLiveOffer } from '@/lib/offers/shopify'
import { getAdmin } from '@/lib/server/admin'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { getConnection } from '@/lib/server/connections'
import { refuseUnlessCron } from '@/lib/server/cron-auth'
import { claimPublish, finishPublish } from '@/lib/server/ledger'
import { notePublishedCheck } from '@/lib/agents/published-check'
import { deliverChannel, pollChannelDeliveries } from '@/lib/channels/delivery'
import { CHANNELS, channelEnabled } from '@/lib/channels/catalog'
import { checkedReelForPublish } from '@/lib/reels/records'
import { runScheduledPost, takeDueRow } from '@/lib/server/scheduler'
import {
  calendarPostFromRow,
  checkExpiringConnectionsAndAsk,
  createOwnerQuestion,
  getPostRow,
  isBrandDocumentPostsMigrated,
  runPostJob,
  sweepStalePostJobs,
  updatePostRowVersioned,
} from '@/lib/posts'
import { deliverDueBrandChats } from '@/lib/brand-chat/schedule'
import { progressDueChatMonths } from '@/lib/brand-chat/month-runtime'
import { mergeCalendarPublishResult } from '@/lib/publish-contract'

export const maxDuration = 300
export const dynamic = 'force-dynamic'

/**
 * Publishes posts whose time has come, sweeps stalled `post_jobs` (retrying up to 3 times),
 * and checks for expiring social logins (24h warning). Called every 5 minutes via Supabase pg_cron.
 */
export const GET = withApiTelemetry('api/cron/publish-due', async function GET(req: NextRequest) {
  const refused = refuseUnlessCron(req)
  if (refused) return refused
  const admin = getAdmin()
  if (!admin) return NextResponse.json({ error: 'Not configured.' }, { status: 503 })

  after(() => runMonitoring(admin, new Date()).catch(() => undefined))
  if (process.env.BLANC_CHAT_ONBOARDING === '1') after(async () => {
    await Promise.allSettled([progressDueChatMonths(admin), deliverDueBrandChats(admin, new Date())])
  })

  // 1. Sweep stalled/overdue post_jobs and check for logins expiring within 24 hours.
  const [sweep, connections] = await Promise.all([
    sweepStalePostJobs(admin, {
      dispatchJob: async (job) => {
        await runPostJob(job.id, { db: admin })
      },
    }).catch(() => ({ swept: 0, retried: 0, failed: 0, dispatched: 0 })),
    checkExpiringConnectionsAndAsk(admin).catch(() => ({ checked: 0, asked: 0 })),
  ])

  // 2. A run that was cut off leaves its post "running": it may be live, so a person must look.
  await admin
    .from('scheduled_posts')
    .update({ status: 'unknown', note: 'Publishing was interrupted. Check the account before trying again.', updated_at: new Date().toISOString() })
    .eq('status', 'running')
    .lt('updated_at', new Date(Date.now() - 10 * 60_000).toISOString())

  if (CHANNELS.some(channelEnabled)) await pollChannelDeliveries(admin, new Date()).catch(() => {})

  const results: Record<string, string> = {}
  const started = Date.now()
  while (Date.now() - started < 170_000) {
    const row = await takeDueRow(admin, new Date().toISOString())
    if (!row) break
    try {
      results[row.id] = await runScheduledPost(row, {
        readBrand: async (id) => {
          const doc = ((await admin.from('brand_documents').select('data').eq('brand_id', id).maybeSingle()).data?.data as BrandData) || null
          if (!doc) return null
          // Prefer per-row `posts` for the scheduled post on migrated brands.
          const postLookup = await getPostRow(id, row.post_id, admin)
          if (postLookup.row && postLookup.fromTable) {
            const projected = calendarPostFromRow(postLookup.row)
            const rest = (doc.calendar || []).filter((p) => p.id !== projected.id)
            return { ...doc, calendar: [projected, ...rest] }
          }
          return doc
        },
        updateBrand: async (brandId, change) => {
          // Persist published URL & result directly onto the single `posts` row when present.
          const postLookup = await getPostRow(brandId, row.post_id, admin)
          if (postLookup.row && postLookup.fromTable) {
            const currentPost = calendarPostFromRow(postLookup.row)
            const synthetic = change({ id: brandId, calendar: [currentPost] } as BrandData)
            const nextPost = synthetic?.calendar?.find((p) => p.id === row.post_id)
            if (nextPost) {
              const publishedEntry = Object.values(nextPost.publishResults || {}).find((r) => r?.status === 'published')
              await updatePostRowVersioned(
                brandId,
                row.post_id,
                (existing) => ({
                  published_at: publishedEntry?.at || existing.published_at,
                  published_url: publishedEntry?.url || existing.published_url,
                  content: {
                    ...existing.content,
                    ...nextPost,
                    ...(publishedEntry
                      ? mergeCalendarPublishResult(existing.content, row.platform, publishedEntry)
                      : {}),
                  },
                }),
                admin,
              )
            }
            // Only update non-calendar fields if the brand is not yet migrated.
            const snap = (await admin.from('brand_documents').select('data').eq('brand_id', brandId).maybeSingle()).data?.data as BrandData | undefined
            if (isBrandDocumentPostsMigrated(snap)) return true
          }
          return updateBrandDocument(brandId, change)
        },
        askReconnect: async (brandId, provider, postId) => {
          const label = provider === 'meta' ? 'Instagram and Facebook' : 'LinkedIn'
          await createOwnerQuestion(
            {
              brandId,
              postId,
              kind: 'question',
              source: 'post',
              prompt: `Your ${label} login needs to be reconnected before I can send this post. I'm holding it until you reconnect.`,
              answers: [{ label: `Reconnect ${label}`, value: `reconnect:${provider}` }],
              multi: false,
              allowText: false,
              allowVoice: false,
            },
            admin,
          )
        },
        readOffer: readLiveOffer,
        prepareOfferMedia,
        checkedReel: (brand, post) => checkedReelForPublish(admin, brand, post),
        mayPublish: async (r) => {
          const { data: brand } = await admin.from('brands').select('workspace_id, archived_at').eq('id', r.brand_id).maybeSingle()
          if (!brand || brand.archived_at || !r.created_by) return false
          if (await automationPaused(admin, r.brand_id)) return 'Automation is paused for this brand.'
          const billing = await brandMayRun(admin, r.brand_id)
          if (!billing.ok) return billing.reason
          const budget = await workspaceAiFor(admin, r.brand_id).catch(() => ({ blocked: "I couldn't check your plan limit right now." }))
          if (budget?.blocked) return budget.blocked
          const { data: m } = await admin.from('workspace_members').select('role, can_publish').eq('workspace_id', brand.workspace_id).eq('user_id', r.created_by).maybeSingle()
          return Boolean(m && (m.role === 'admin' || (m.role === 'marketer' && m.can_publish)))
        },
        publish: { readBrandCookie: (provider, id) => getConnection(id, provider), claim: claimPublish, finish: finishPublish },
        sendChannel: (scheduled, brand, post, channel, input) => deliverChannel(admin, brand, post, channel, {
          ...input,
          approval: scheduled.channel_approval || undefined,
          scheduleId: scheduled.id,
          queued: async () => true,
        }),
        autopilotAuthorized: async (r) => {
          const result = await admin.from('agent_autopilot_settings').select('authorized_by').eq('brand_id', r.brand_id)
            .eq('post_type', r.autopilot_type!).maybeSingle()
          return !result.error && result.data?.authorized_by === r.created_by
        },
        prepareText: (brandId, offer, postId, platform, text, catalog) => publishCaption(admin, brandId, offer, postId, platform, text, catalog),
        afterPublished: (scheduled, post, result, sentText) => notePublishedCheck(admin, scheduled.brand_id, post,
          scheduled.platform, result.externalId, post.reel ? 1 : scheduled.image_urls.length, result.url, sentText),
        finishRow: async (id, patch) => {
          await admin.from('scheduled_posts').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id).eq('status', 'running')
        },
      })
    } catch {
      results[row.id] = 'unknown'
      await admin.from('scheduled_posts').update({ status: 'unknown', note: 'Something went wrong while posting. Check the account before trying again.', updated_at: new Date().toISOString() }).eq('id', row.id)
    }
  }
  return NextResponse.json({ ok: true, sweep, connections, results })
})
