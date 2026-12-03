import { automationPaused } from '@/lib/monitoring/automation'
import { monitorEvent } from '@/lib/monitoring/telemetry'
import { runBoostLearning } from '@/lib/boosts/learning'
import { readSalesActivity, weeklySalesItems } from '@/lib/sales/results'
import { brandPlanGate } from '@/lib/billing/limits'
import { brandMayRun } from '@/lib/billing/entitlements'
import { boostsEnabled } from '@/lib/boosts/rules'
import { runWebsiteOfferReview } from '@/lib/offers/website'
import { runOwnerEditLearning } from '@/lib/learning/review'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { BrandData } from '@/stores/brand'
import { isMissingTable } from '@/lib/server/admin'
import { shopifyEnabled, syncShopCatalog } from '@/lib/offers/shopify'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { monthlyBudgetMessage, reserveJobAi, workspaceAiFor } from '@/lib/billing/ai-usage'
import { agentBudget } from './ai-budget'
import { runSafety } from './safety'
import { runAutopilot } from './autopilot'
import { runCompetitors } from '@/lib/competitors/agent'
import { runMomentSafety } from '@/lib/moments/safety'
import { momentMenuWaitingForSweep, runMomentMenu, runMomentSweep } from '@/lib/moments/agent'
import { runReport } from './report'
import { runPlan } from './plan'
import { learningReview } from './learning'
import { addAgentItems, type AgentItem, type AgentName } from './state'

interface JobResult {
  summary: string
  items?: AgentItem[]
  change?: (live: BrandData) => BrandData
  afterSave?: () => Promise<unknown>
}

export type AgentJob = {
  name: AgentName
  frequency: 'daily' | 'weekly' | 'monthly' | 'half-year'
  hour: number
  run: (brand: BrandData, now: Date, admin: SupabaseClient) => Promise<JobResult>
}

const jobs: AgentJob[] = [
  { name: 'moments', frequency: 'daily', hour: 2, run: runMomentSafety },
  { name: 'safety', frequency: 'daily', hour: 3, run: runSafety },
  { name: 'competitors', frequency: 'weekly', hour: 3, run: runCompetitors },
  { name: 'moments', frequency: 'half-year', hour: 1, run: runMomentSweep },
  { name: 'moments', frequency: 'monthly', hour: 2, run: runMomentMenu },
  { name: 'owner-feedback', frequency: 'daily', hour: 4, run: runOwnerEditLearning },
  { name: 'safety', frequency: 'weekly', hour: 1, run: runWebsiteOfferReview },
  { name: 'report', frequency: 'daily', hour: 4, run: runReport },
  { name: 'learning', frequency: 'daily', hour: 3, run: runBoostLearning },
  { name: 'learning', frequency: 'weekly', hour: 5, run: async (brand, now, admin) => {
    const learning = learningReview(brand, now)
    const sales = weeklySalesItems(brand, await readSalesActivity(admin, brand.id, now), now)
    return { ...learning, items: [...learning.items, ...sales] }
  } },
  { name: 'plan', frequency: 'weekly', hour: 6, run: runPlan },
  { name: 'autopilot', frequency: 'daily', hour: 7, run: runAutopilot },
]

export function agentWindow(job: Pick<AgentJob, 'frequency' | 'hour'>, now: Date) {
  const date = new Date(now)
  date.setUTCHours(job.hour, 0, 0, 0)
  if (job.frequency === 'monthly' || job.frequency === 'half-year') {
    if (job.frequency === 'half-year' && ![0, 6].includes(now.getUTCMonth())) return null
    date.setUTCDate(1)
    return date <= now ? (job.frequency === 'monthly' ? 'menu:' : 'sweep:') + date.toISOString().slice(0, 7) : null
  }
  if (job.frequency === 'weekly') date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7)
  return date <= now ? date.toISOString().slice(0, 10) : null
}

export async function runDueAgents(admin: SupabaseClient, now: Date, timeoutMs = 180_000) {
  const started = Date.now()
  const probe = await admin.from('agent_runs').select('id').limit(1)
  if (isMissingTable(probe.error)) return { enabled: false, ran: 0 }
  if (probe.error) throw new Error('Agent runs could not be read.')
  let ran = 0
  for (let offset = 0; ; offset += 50) {
    const rows = await admin.from('brand_documents').select('brand_id, data, brands!inner (archived_at)')
      .is('brands.archived_at', null).order('brand_id').range(offset, offset + 49)
    if (rows.error) throw new Error('Brand documents could not be read.')
    for (const row of rows.data || []) {
      const brand = { ...(row.data as BrandData), id: row.brand_id as string }
      if (!brand.brandInfo) continue
      // Read-only billing state: no automatic work, nothing deleted.
      if (await automationPaused(admin, brand.id) || !(await brandMayRun(admin, brand.id)).ok || (await workspaceAiFor(admin, brand.id).catch(() => ({ blocked: true })))?.blocked) continue
      let current = brand
      if (shopifyEnabled() && Date.now() - started < timeoutMs - 20_000) {
        const shop = await admin.from('offer_shopify_connections').select('synced_at').eq('brand_id', brand.id).maybeSingle()
        if (shop.data && (!shop.data.synced_at || now.getTime() - Date.parse(shop.data.synced_at) >= 86_400_000)) {
          await syncShopCatalog(brand.id, now).catch(() => undefined)
          const fresh = await admin.from('brand_documents').select('data').eq('brand_id', brand.id).maybeSingle()
          if (fresh.data) current = { ...(fresh.data.data as BrandData), id: brand.id }
        }
      }
      for (const job of jobs) {
        if (Date.now() - started > timeoutMs) return { enabled: true, ran }
        const window = agentWindow(job, now)
        if (!window) continue
        if (job.run === runBoostLearning && (!boostsEnabled() || await brandPlanGate(admin, brand.id, 'boosts'))) continue
        if (job.run === runWebsiteOfferReview && !current.brandInfo?.offerWebsite) continue
        if (job.run === runOwnerEditLearning && !current.ownerDraftEdits?.length) continue
        if (job.run === runMomentMenu && momentMenuWaitingForSweep(current, now)) continue
        const shortlist = current.moments?.shortlist
        const continuingSweep = job.run === runMomentSweep && shortlist?.window === window.slice(-7) && shortlist.pending?.length
        const windowKey = job.run === runWebsiteOfferReview ? 'offer-website:' + window : job.run === runBoostLearning ? 'boost:' + window : continuingSweep ? window + ':' + now.toISOString().slice(0, 13) : window
        const claim = await admin.from('agent_runs').insert({
          brand_id: row.brand_id, agent: job.name, window_key: windowKey, status: 'running',
        }).select('id').single()
        if (claim.error?.code === '23505') continue
        if (claim.error || !claim.data) throw new Error('An agent run could not be reserved.')
        const runId = claim.data.id as string
        const context = {
          exhausted: false,
          deadline: started + timeoutMs,
          reserve: (amount: number) => reserveJobAi(admin, brand.id, runId, amount),
        }
        let status = 'completed'
        let summary = ''
        try {
          const outcome = await agentBudget.run(context, () => job.run(current, now, admin))
          summary = outcome.summary
          if (outcome.items?.length || outcome.change) {
            const saved = await updateBrandDocument(row.brand_id, live => {
              const canonical = live.id === row.brand_id ? live : { ...live, id: row.brand_id as string }
              current = addAgentItems(outcome.change?.(canonical) ?? canonical, outcome.items || [])
              return current === live ? null : current
            })
            if (!saved) throw new Error('The agent changes could not be saved.')
            await outcome.afterSave?.()
          }
        } catch (error) {
          const monthly = error instanceof Error && error.message === monthlyBudgetMessage
          status = monthly ? 'blocked' : 'failed'
          summary = monthly ? monthlyBudgetMessage : 'BLANC could not finish this run.'
          if (!monthly) await monitorEvent('worker_error', 'agent-' + job.name, brand.id, admin)
        }
        if (context.exhausted) {
          status = 'blocked'
          summary = 'The daily AI budget has been reached.'
          await updateBrandDocument(row.brand_id, live => addAgentItems(live, [{
            id: 'budget:' + job.name + ':' + windowKey, agent: job.name, summary, createdAt: now.toISOString(),
          }]))
        }
        if (job.name === 'learning' && summary.startsWith('Not enough posts yet')) {
          await updateBrandDocument(row.brand_id, live => addAgentItems(live, [{
            id: 'learning:' + windowKey, agent: job.name, summary, createdAt: now.toISOString(),
          }]))
        }
        await admin.from('agent_runs').update({
          status, summary, finished_at: new Date().toISOString(), error: status === 'failed' ? summary : null,
        }).eq('id', runId)
        ran++
      }
    }
    if ((rows.data?.length ?? 0) < 50) return { enabled: true, ran }
  }
}
