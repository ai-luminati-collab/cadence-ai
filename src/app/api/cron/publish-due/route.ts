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

export const maxDuration = 300
export const dynamic = 'force-dynamic'

/** Publishes posts whose time has come. Called every few minutes. */
export const GET = withApiTelemetry("api/cron/publish-due", async function GET(req: NextRequest) {
  const refused = refuseUnlessCron(req)
  if (refused) return refused
  const admin = getAdmin()
  if (!admin) return NextResponse.json({ error: 'Not configured.' }, { status: 503 })

  after(() => runMonitoring(admin, new Date()).catch(() => undefined))

  // A run that was cut off leaves its post "running": it may be live, so a person must look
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
        readBrand: async (id) => ((await admin.from('brand_documents').select('data').eq('brand_id', id).maybeSingle()).data?.data as BrandData) || null,
        updateBrand: updateBrandDocument,
        readOffer: readLiveOffer,
        prepareOfferMedia,
        checkedReel: (brand, post) => checkedReelForPublish(admin, brand, post),
        mayPublish: async (r) => {
          const { data: brand } = await admin.from('brands').select('workspace_id, archived_at').eq('id', r.brand_id).maybeSingle()
          if (!brand || brand.archived_at || !r.created_by) return false
          if (await automationPaused(admin, r.brand_id)) return 'Automation is paused for this brand.'
          const billing = await brandMayRun(admin, r.brand_id)
          if (!billing.ok) return billing.reason
          const budget = await workspaceAiFor(admin, r.brand_id).catch(() => ({ blocked: 'The AI budget could not be checked.' }))
          if (budget?.blocked) return budget.blocked
          const { data: m } = await admin.from('workspace_members').select('role, can_publish').eq('workspace_id', brand.workspace_id).eq('user_id', r.created_by).maybeSingle()
          return Boolean(m && (m.role === 'admin' || (m.role === 'marketer' && m.can_publish)))
        },
        publish: { readBrandCookie: (provider, id) => getConnection(id, provider), claim: claimPublish, finish: finishPublish },
        sendChannel: (scheduled, brand, post, channel, input) => deliverChannel(admin, brand, post, channel, {
          ...input, approval: scheduled.channel_approval || undefined, scheduleId: scheduled.id,
          queued: async () => true,
        }),
        autopilotAuthorized: async row => {
          const result = await admin.from('agent_autopilot_settings').select('authorized_by').eq('brand_id', row.brand_id)
            .eq('post_type', row.autopilot_type!).maybeSingle()
          return !result.error && result.data?.authorized_by === row.created_by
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
      await admin.from('scheduled_posts').update({ status: 'unknown', note: 'Something went wrong. Check the account before trying again.', updated_at: new Date().toISOString() }).eq('id', row.id)
    }
  }
  return NextResponse.json({ ok: true, results })
})
