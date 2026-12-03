import type { SupabaseClient } from '@supabase/supabase-js'
import { AsyncLocalStorage } from 'node:async_hooks'
import { addAgentItems } from '@/lib/agents/state'
import { agentBudget, dailyAgentBudget, modelReservation, reserveAutomaticModelCall } from '@/lib/agents/ai-budget'
import { getAdmin } from '@/lib/server/admin'
import { updateBrandDocument } from '@/lib/server/brand-document'
import { aiBudgetLevel, workspaceEntitlement } from './entitlements'
import { billingEnabled } from './plans'
import { billingLink, monthStart } from './limits'

export const monthlyBudgetMessage = 'Your workspace’s monthly AI budget has been reached. Review your plan in Studio Billing: ' + billingLink
const unavailable = 'Your workspace’s AI budget could not be checked. Please try again.'
export const ownerAi = new AsyncLocalStorage<{ reserve: (cost: number) => Promise<void> }>()

export async function workspaceAiFor(db: SupabaseClient, brandId: string, saveNotice = updateBrandDocument) {
  if (!billingEnabled()) return null
  const brand = await db.from('brands').select('workspace_id').eq('id', brandId).maybeSingle()
  if (!brand.data?.workspace_id) throw new Error(unavailable)
  const workspaceId = brand.data.workspace_id as string
  const entitlement = await workspaceEntitlement(db, workspaceId)
  if (!entitlement) throw new Error(unavailable)
  const month = monthStart()
  const usage = await db.from('workspace_ai_usage').select('spent_eur').eq('workspace_id', workspaceId).eq('month', month).maybeSingle()
  if (usage.error) throw new Error(unavailable)
  const level = aiBudgetLevel(Number(usage.data?.spent_eur ?? 0), entitlement.plan.limits)
  const warn = async (spent: number) => {
    if (!spent || aiBudgetLevel(spent, entitlement.plan.limits) === 'ok') return
    const target = await db.from('brands').select('id').eq('workspace_id', workspaceId).is('archived_at', null)
      .order('created_at').order('id').limit(1).maybeSingle()
    if (target.data) await saveNotice(target.data.id, live => addAgentItems(live, [{
      id: 'workspace-ai:' + month, agent: 'safety', summary: "BLANC used 80% of this month's AI budget", createdAt: new Date().toISOString(),
    }]))
  }
  if (level !== 'ok') await warn(Number(usage.data?.spent_eur ?? 0))
  return {
    blocked: entitlement.access === 'read_only' ? entitlement.reason + ' ' + billingLink : level === 'stop' ? monthlyBudgetMessage : null,
    async reserve(cost: number, runId?: string) {
      const reservation = await db.rpc('reserve_workspace_ai', {
        p_workspace: workspaceId, p_cost: cost, p_cap: entitlement.plan.limits.monthlyAiBudgetEur,
        p_run: runId, p_daily_cap: runId ? dailyAgentBudget() : undefined,
      })
      const outcome = reservation.data?.[0]
      if (reservation.error || !outcome) throw new Error(unavailable)
      await warn(Number(outcome.spent))
      if (outcome.result === 'monthly') throw new Error(monthlyBudgetMessage)
      return outcome.result === 'allowed'
    },
  }
}

export async function reserveTextCall(provider: string, model: string, textBytes: number, maxTokens: number) {
  if (agentBudget.getStore()) await reserveAutomaticModelCall(provider, model, textBytes, maxTokens)
  else await ownerAi.getStore()?.reserve(modelReservation(model, textBytes, maxTokens))
}

export async function reserveJobAi(db: SupabaseClient, brandId: string, runId: string, cost: number) {
  const budget = await workspaceAiFor(db, brandId)
  if (budget?.blocked) throw new Error(budget.blocked)
  if (budget) return budget.reserve(cost, runId)
  const result = await db.rpc('reserve_agent_cost', { run_id: runId, expected_cost: cost, daily_cap: dailyAgentBudget() })
  if (result.error) throw new Error('The daily AI budget could not be checked.')
  return result.data === true
}

export async function withOwnerAi<T>(brandId: string, task: () => Promise<T>): Promise<T | { success: false; error: string }> {
  if (agentBudget.getStore() || ownerAi.getStore() || !billingEnabled()) return task()
  const { getSystemContext } = await import('@/lib/auth/system-context')
  const { checkBrandAccess } = await import('@/lib/server/brand-access')
  const access = !getSystemContext() && await checkBrandAccess(brandId, 'edit')
  if (access && (!access.ok || !access.userId)) return { success: false, error: 'Sign in with edit access to this brand.' }
  const db = getAdmin()
  if (!db) return { success: false, error: unavailable }
  let issue: string | undefined
  try {
    const budget = await workspaceAiFor(db, brandId)
    if (!budget || budget.blocked) return { success: false, error: budget?.blocked ?? unavailable }
    const result = await ownerAi.run({ reserve: async cost => {
      if (issue) throw new Error(issue)
      try { await budget.reserve(cost) } catch (error) {
        issue = error instanceof Error && error.message === monthlyBudgetMessage ? monthlyBudgetMessage : unavailable
        throw new Error(issue)
      }
    } }, task)
    return issue ? { success: false, error: issue } : result
  } catch (error) {
    if (issue || (error instanceof Error && error.message === unavailable)) return { success: false, error: issue ?? unavailable }
    throw error
  }
}
